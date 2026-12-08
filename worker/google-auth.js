import { nextParam } from './auth-redirect.js';

const COOKIE = '__Host-m3google';
const cookieSettings = 'Path=/; HttpOnly; Secure; SameSite=Lax';
const random = () => [...crypto.getRandomValues(new Uint8Array(32))]
  .map(byte => byte.toString(16).padStart(2, '0')).join('');
const redirectUri = url => `${url.origin}/auth/google/callback`;

export const googleAvailable = env => Boolean(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET);
export const clearGoogleCookie = `${COOKIE}=; ${cookieSettings}; Max-Age=0`;

export async function startGoogle(url, env, headers, marketingOptIn = false) {
  const state = random();
  const verifier = random();
  const challenge = btoa(String.fromCharCode(...new Uint8Array(
    await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))
  ))).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
  const google = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  google.search = new URLSearchParams({
    client_id: env.GOOGLE_CLIENT_ID, redirect_uri: redirectUri(url),
    response_type: 'code', scope: 'openid email profile', state,
    code_challenge: challenge, code_challenge_method: 'S256',
  });
  const payload = encodeURIComponent(JSON.stringify({ state, verifier, marketingOptIn, next: nextParam(url.searchParams.get('next')) }));
  return new Response(null, { status: 302, headers: {
    ...headers, location: google.href, 'set-cookie': `${COOKIE}=${payload}; ${cookieSettings}; Max-Age=600`,
    'referrer-policy': 'no-referrer',
  } });
}

export async function finishGoogle(req, url, env, existingSession, allowSignup) {
  const raw = (req.headers.get('cookie') || '').split(';').map(value => value.trim()).find(value => value.startsWith(`${COOKIE}=`));
  const code = url.searchParams.get('code');
  if (!raw || !code) throw new Error('google_attempt_missing');
  let attempt;
  try { attempt = JSON.parse(decodeURIComponent(raw.slice(COOKIE.length + 1))); }
  catch { throw new Error('google_attempt_invalid'); }
  if (!/^[a-f0-9]{64}$/.test(attempt?.state) || attempt.state !== url.searchParams.get('state') ||
      !/^[a-f0-9]{64}$/.test(attempt.verifier)) throw new Error('google_state_mismatch');

  // Use manual redirects so OAuth credentials stay on the original Google endpoint.
  const token = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST', redirect: 'manual',
    body: new URLSearchParams({
      code, client_id: env.GOOGLE_CLIENT_ID, client_secret: env.GOOGLE_CLIENT_SECRET,
      redirect_uri: redirectUri(url), grant_type: 'authorization_code', code_verifier: attempt.verifier,
    }),
    signal: AbortSignal.timeout(10000),
  });
  if (!token.ok) {
    const { error } = await token.json().catch(() => ({}));
    const reason = ['invalid_client', 'invalid_grant', 'redirect_uri_mismatch'].includes(error) ? error : 'rejected';
    throw new Error(`google_token_${reason}`);
  }
  const { access_token: accessToken } = await token.json();
  if (typeof accessToken !== 'string' || !accessToken) throw new Error('google_token_missing');
  const response = await fetch('https://openidconnect.googleapis.com/v1/userinfo', {
    redirect: 'manual', headers: { authorization: `Bearer ${accessToken}` }, signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) throw new Error('google_userinfo_rejected');
  const profile = await response.json();
  const email = typeof profile.email === 'string' ? profile.email.trim().toLowerCase() : '';
  if (typeof profile.sub !== 'string' || !profile.sub || profile.sub.length > 255 ||
      profile.email_verified !== true || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error('google_profile_unverified');

  if (!allowSignup && (!existingSession || existingSession.email !== email)) return { needsLink: true };

  const db = env.DB;
  const bySubject = () => db.prepare('SELECT id, crm_sync_pending FROM users WHERE google_subject = ?').bind(profile.sub).first();
  let account = await bySubject();
  if (!allowSignup && account && account.id !== existingSession.id) return { needsLink: true };
  if (!account) {
    const existing = await db.prepare('SELECT id FROM users WHERE email = ?').bind(email).first();
    if (existing) {
      // Google controls Gmail addresses. Other addresses require proof from the existing signed-in account.
      if (!email.endsWith('@gmail.com') && existingSession?.id !== existing.id) return { needsLink: true };
      await db.batch([
        db.prepare('DELETE FROM sessions WHERE user_id = ? AND EXISTS (SELECT 1 FROM users WHERE id = ? AND google_subject IS NULL AND email_verified_at IS NULL)')
          .bind(existing.id, existing.id),
        db.prepare('UPDATE OR IGNORE users SET google_subject = ?, email_verified_at = COALESCE(email_verified_at, CURRENT_TIMESTAMP) WHERE id = ? AND google_subject IS NULL')
          .bind(profile.sub, existing.id),
      ]);
    } else {
      const name = (typeof profile.name === 'string' ? profile.name.trim().slice(0, 120) : '') || email.split('@')[0].slice(0, 120);
      await db.prepare("INSERT OR IGNORE INTO users (id,email,full_name,pw_hash,pw_salt,pw_iter,email_verified_at,google_subject,marketing_opt_in,opt_in_at,crm_sync_pending) VALUES (?,?,?,'','',100000,CURRENT_TIMESTAMP,?,?,?,1)")
        .bind(`usr_${crypto.randomUUID()}`, email, name, profile.sub, attempt.marketingOptIn === true ? 1 : 0,
          attempt.marketingOptIn === true ? new Date().toISOString() : null).run();
    }
    account = await bySubject();
  }
  return account ? { account, next: nextParam(attempt.next) } : null;
}
