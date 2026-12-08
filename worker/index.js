import { clearGoogleCookie, finishGoogle, googleAvailable, startGoogle } from './google-auth.js';
import { trialEnabled, trialAccess, freeApiAllowed, paidToolAsset } from './trial-access.js';
import { appAccess, appBillingEnabled, appCheckout } from './app-billing.js';
import { nextParam } from './auth-redirect.js';
import { subscriptionRoutes, subscriptionWebhook, readSubscription, subscriptionReady } from './subscription.js';
import { musicRoutes } from './music.js';
import { billingRoutes, stripeWebhook } from './music-billing.js';
import { pushToCrm, syncConsent, retryCrmSync } from './crm.js';
// Copyright (c) 2026 M3DS AI. All rights reserved. See LICENSE.
export { LinkRoom, LinkBudget } from './link-room.js';
export { MpRoom } from './mp-room.js';
import { LINK_LIMIT_TEXT, utcDay } from './link-room.js';
import { normalizePhone, phoneFields } from './phone.js';
import { mintBoot, hostOk, CSP, corsHeaders, getCloudBlob, putCloudBlob, featureFlags, parseRekordboxXmlMeta } from './protect.js';
// Per-isolate memo of a day whose relay budget is spent: refuse without touching a Durable Object.
let linkLimitDay = null;
const PUBLIC = new Set(['/brand/wallpaper/tile-m3dsai.svg', '/brand/m3dsai-dj-logo-160.webp', '/brand/m3dsai-dj-logo-320.webp', '/brand/m3dsai-dj-logo-160.png', '/brand/m3dsai-dj-logo-320.png', '/brand/m3dsai-logo-160.webp', '/brand/m3dsai-logo-320.webp', '/brand/m3dsai-logo-160.png', '/brand/m3dsai-logo-320.png', '/icon-512.png', '/favicon.svg', '/favicon-32.png', '/apple-touch-icon.png', '/robots.txt', '/og-image.png']);
const PUBLIC_LEGAL = new Set([
  '/LICENSE',
  '/LICENSE.txt',
  '/NOTICE',
  '/THIRD-PARTY-NOTICES.md',
  '/vendor/audiobox/LICENSE',
  '/vendor/flac-decoder-0.2.11/LICENSES.txt',
  '/vendor/mediabunny-1.56.2/LICENSE',
  '/vendor/mpg123-decoder-1.0.3/LICENSES.txt',
]);
const COOKIE = '__Host-m3sess';
const SESSION_TTL = 60 * 60 * 24 * 14;
const ITER = 100000;
const enc = new TextEncoder();
const b64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf)));
const hex = (buf) => [...new Uint8Array(buf)].map((x) => x.toString(16).padStart(2, '0')).join('');
const rand = (n) => crypto.getRandomValues(new Uint8Array(n));
const sha = async (s) => hex(await crypto.subtle.digest('SHA-256', enc.encode(s)));

async function pbkdf2(pw, saltB64, iter) {
  const key = await crypto.subtle.importKey('raw', enc.encode(pw), 'PBKDF2', false, ['deriveBits']);
  const salt = Uint8Array.from(atob(saltB64), (c) => c.charCodeAt(0));
  return b64(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: iter }, key, 256));
}
function safeEq(a, b) {
  if (a.length !== b.length) return false;
  let r = 0; for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const SEC = { 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'x-frame-options': 'DENY', 'referrer-policy': 'same-origin', 'content-security-policy': CSP, 'permissions-policy': 'camera=(), geolocation=(), payment=()' };

function page(title, body, status = 200, extra = {}) {
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)} · PRODJ3000</title><link rel="icon" href="/favicon.svg" type="image/svg+xml"><meta name="theme-color" content="#f7f8fa"><meta name="robots" content="noindex">
<style>
*{box-sizing:border-box}
body{margin:0;min-height:100vh;background:#f7f8fa;color:#0f1b2e;font:16px/1.55 system-ui,-apple-system,sans-serif}
.site-head{background:#fff;border-bottom:1px solid #e2e5e9;padding:15px clamp(20px,5vw,72px);display:flex;align-items:center;justify-content:space-between;gap:12px}
.site-head a{font-size:25px;font-weight:750;letter-spacing:-.065em;color:#0f1b2e;text-decoration:none}
.site-head a span{color:#b92e2b}
.site-head p{margin:0;color:#4c535d;font-size:14px;font-weight:650}
.card{width:min(100% - 32px,560px);margin:clamp(24px,7vw,90px) auto;padding:clamp(22px,5vw,48px);background:#fff;border:1px solid #e2e5e9;border-radius:16px;box-shadow:0 18px 48px -34px #0f1b2e50}
.product-label{margin:0 0 10px;color:#9f2422;font-size:13px;font-weight:750;letter-spacing:.08em;text-transform:uppercase}
h1{font-size:clamp(28px,6vw,45px);line-height:1.08;letter-spacing:-.055em;margin:0 0 16px}
p{color:#4c535d}
label{display:block;font-size:14px;color:#334155;margin:14px 0 6px}
input:not([type=checkbox]):not([type=hidden]),select{max-width:100%;padding:10px 12px;border:1px solid #8993a1;border-radius:7px;background:#fff;color:#0f1b2e;font:inherit}
input:not([type=checkbox]):not([type=hidden]){width:100%}
.optin{display:flex;align-items:flex-start;gap:10px;border:1px solid #e2e5e9;background:#f7f8fa;padding:10px 12px;border-radius:7px;color:#334155}
.optin input{accent-color:#b92e2b;flex:none;width:17px;height:17px;margin:3px 0 0}
button{margin-top:14px;width:100%;min-height:46px;padding:10px 15px;border:0;border-radius:7px;background:#b92e2b;color:#fff;font:inherit;font-weight:700;cursor:pointer}
button:hover{background:#9f2422}
a{color:#9f2422;text-underline-offset:3px}
:focus-visible{outline:3px solid #b92e2b;outline-offset:3px}
.err,.ok{background:#fff1f0!important;border:1px solid #edc8c2!important;color:#862322!important;padding:9px 12px;border-radius:7px;font-size:14px}
.ok{background:#e8f5ef!important;border-color:#aedac4!important;color:#155e40!important}
.alt{margin-top:14px;font-size:14px;color:#4c535d}
.foot{margin-top:18px;padding-top:12px;border-top:1px solid #e2e5e9;font-size:12px;color:#4c535d}
</style></head>
<body><header class="site-head"><a href="https://www.m3dsai.com/" aria-label="M3DS AI home">m3DS<span>ai</span></a><p>DJ workspace</p></header><main class="card"><p class="product-label">PRODJ3000</p>${body}
<div class="foot m3-ownership">© 2026 M3DS AI (<a href="https://www.m3dsai.com/">www.m3dsai.com</a>). Source available for noncommercial use.<br><a href="/LICENSE">Licence</a> · <a href="/NOTICE">Attribution</a> · <a href="https://github.com/captmeds/cdj3000-m3dsai">GitHub source</a> · <a href="/THIRD-PARTY-NOTICES.md">Third-party licences</a></div><div class="foot">One-time commercial licence: USD $29.95. <a href="https://m3dsai.com/contact/?goal=PRODJ3000">Contact us for licensing or support</a></div><div class="foot m3-disclaimer" style="font-size:10px;opacity:.8;margin-top:4px">CDJ, DJM and rekordbox are trademarks of AlphaTheta Corporation (Pioneer DJ). PRODJ3000 is an independent M3DS AI product and is not affiliated with, endorsed or sponsored by them.<br><a href="https://m3dsai.com/privacy-policy" target="_blank" rel="noopener">Privacy Policy</a> · <a href="https://m3dsai.com/terms-of-service" target="_blank" rel="noopener">Terms</a></div></main></body></html>`;
  return new Response(html, { status, headers: { 'content-type': 'text/html; charset=utf-8', ...SEC, ...extra } });
}

function loginForm(err = '', email = '', next = '/', resetOn = false, notice = '', googleSignup = false) {
  return page('Sign in', `<h1>Sign in</h1>${notice ? `<p role="status">${esc(notice)}</p>` : ''}${err ? `<div class="err">${esc(err)}</div>` : ''}<form method="post" action="/auth/login"><input type="hidden" name="next" value="${esc(next)}">
<label for="email">Email</label><input id="email" name="email" type="email" autocomplete="email" required maxlength="254" value="${esc(email)}">
<label for="password">Password</label><input id="password" name="password" type="password" autocomplete="current-password" required maxlength="200">
<button type="submit">Sign in</button></form>${googleSignup ? `<div class="alt"><a href="/auth/google?next=${encodeURIComponent(next)}">Continue with Google</a><p>Google registration records your verified email in the M3DS AI CRM. It does not subscribe you to marketing.</p></div>` : ''}<div class="alt">${resetOn ? '<a href="/auth/forgot">Forgot password?</a>' : 'Forgot password? Visit <a href="https://m3dsai.com/contact">m3dsai.com</a>'}</div><div class="alt">New here? <a href="/auth/register">Create an account</a></div>`, err ? 400 : 200);
}
function registerForm(err = '', v = {}, paid = false, trial = false) {
  return page('Create account', `<h1>Create your account</h1>${trial ? '<p><strong>Try the CDJ-3000 decks and mixer free for 3 days.</strong> No card required. Then subscribe for US$3 per month for full access, or keep using CDJs and mixer only in repeatable 30-minute signed-in free sessions. Recording and all other features are disabled on the free plan.</p>' : paid ? '<p><strong>$3 USD per month</strong> for new accounts. After creating your account, subscribe securely through Stripe to open the app. Renews monthly until canceled. Applicable tax is shown at checkout. Existing users keep free access.</p>' : '<p><strong>Free membership with full platform access.</strong> Create an account to use recording and every tool. No card required and no 30-minute session limit. Paid membership is paused while the platform is being completed.</p>'}${err ? `<div class="err">${esc(err)}</div>` : ''}<form method="post" action="/auth/register">
<label for="full_name">Full name *</label><input id="full_name" name="full_name" required maxlength="120" autocomplete="name" value="${esc(v.full_name)}">
<label for="email">Email *</label><input id="email" name="email" type="email" required maxlength="254" autocomplete="email" value="${esc(v.email)}">
${phoneFields(v, /WhatsApp/.test(err))}
<label for="password">Password * (min 10 characters)</label><input id="password" name="password" type="password" required minlength="10" maxlength="200" autocomplete="new-password">
<label class="optin" style="display:flex;gap:8px;align-items:flex-start;font-size:13px;color:#b9b3c7;margin-top:14px"><input type="checkbox" id="marketing_opt_in" name="marketing_opt_in" value="1" style="width:auto;margin-top:3px"${v.marketing_opt_in ? ' checked' : ''}> <span>Send me PRODJ3000 product updates and news (unsubscribe anytime)</span></label>
<p class="alt" style="font-size:12px">By signing up you agree to the <a href="https://m3dsai.com/terms-of-service" target="_blank" rel="noopener">Terms</a> and <a href="https://m3dsai.com/privacy-policy" target="_blank" rel="noopener">Privacy Policy</a>.</p><button type="submit">Create account</button></form><div class="alt">Already registered? <a href="/auth/login">Sign in</a></div>`, err ? 400 : 200);
}

async function limited(env, key, max, windowSec) {
  const now = Math.floor(Date.now() / 1000);
  const row = await env.DB.prepare('SELECT n, window_start FROM rate_limits WHERE k = ?').bind(key).first();
  if (!row || now - row.window_start > windowSec) {
    await env.DB.prepare('INSERT INTO rate_limits (k, n, window_start) VALUES (?, 1, ?) ON CONFLICT(k) DO UPDATE SET n = 1, window_start = excluded.window_start').bind(key, now).run();
    return false;
  }
  if (row.n >= max) return true;
  await env.DB.prepare('UPDATE rate_limits SET n = n + 1 WHERE k = ?').bind(key).run();
  return false;
}
function cookieOf(req) {
  const m = (req.headers.get('cookie') || '').match(new RegExp(`(?:^|;\\s*)${COOKIE}=([A-Za-z0-9_-]{20,})`));
  return m ? m[1] : null;
}
const TERMS_HTML = `<h1>PRODJ3000 terms of use</h1>
<p style="font-size:13px">Copyright (c) 2026 M3DS AI (<a href="https://www.m3dsai.com/">www.m3dsai.com</a>). All rights reserved.</p>
<p style="font-size:13px">M3DS AI owns the original PRODJ3000 application code. Third-party components and trademarks retain their respective ownership.</p>
<p style="font-size:13px"><b>App membership:</b> A 3-day CDJ-and-mixer trial requires no card. After the trial, full access is US$3 per month; unpaid accounts can sign in for repeatable 30-minute CDJ-and-mixer sessions without recording or other features. Existing accounts with free access keep their unlimited full access. Membership is US$3 per month, billed monthly and renewed until canceled. Any applicable tax is shown before payment. Manage renewal and payment details from <a href="/auth/subscription">Subscription</a>. Cancel before the next renewal to stop future charges; access continues for the paid period shown in your account. Music storage upgrades are separate. Your applicable statutory rights are unaffected.</p>
<ol style="font-size:13px;padding-left:18px">
<li>You may use, modify and share the original application code for permitted noncommercial purposes under the <a href="/LICENSE.txt">PolyForm Noncommercial License 1.0.0</a>. Keep the <a href="/NOTICE">M3DS AI attribution notice</a> with redistributed copies and modifications. See the <a href="https://github.com/captmeds/cdj3000-m3dsai">source on GitHub</a>.</li>
<li>Commercial use of the original application requires a separate licence from M3DS AI. The fee is a one-time USD $29.95.</li>
<li><a href="https://m3dsai.com/contact/?goal=PRODJ3000">Contact M3DS AI for licensing or support</a>.</li>
<li>Third-party components remain under their own licences, listed in <a href="/THIRD-PARTY-NOTICES.md">Third-party notices</a>. Nothing here limits the rights those licences give you for those components.</li>
</ol>
<p style="font-size:12px"><b>No warranty.</b> The Software is provided "as is" and "as available", without warranty of any kind, express or implied, including merchantability, fitness for a particular purpose, title and non-infringement.</p>
<p style="font-size:12px"><b>Limitation of liability.</b> To the maximum extent permitted by law, M3DS AI and its owners, employees and contractors are not liable for any indirect, incidental, special, consequential or punitive damages, or any loss of data, profits, revenue or goodwill, arising from or in connection with the Software or its use, whether in contract, tort or otherwise, even if advised of the possibility. Where liability cannot be excluded, it is limited to the amount you paid M3DS AI for the Software in the 12 months before the claim.</p>
<p style="font-size:12px">See also the <a href="https://m3dsai.com/terms-of-service" target="_blank" rel="noopener">M3DS AI Terms of Service</a> and <a href="https://m3dsai.com/privacy-policy" target="_blank" rel="noopener">Privacy Policy</a>. Full licence text: <a href="/LICENSE.txt">/LICENSE.txt</a>.</p>
<div class="alt"><a href="/">Open PRODJ3000</a></div>`;
const termsPage = (env) => page('Terms of use', !appBillingEnabled(env) && !trialEnabled(env) ? TERMS_HTML.replace(/<p style="font-size:13px"><b>App membership:<\/b>.*?<\/p>/, '<p style="font-size:13px"><b>App membership:</b> Signup and sign-in are required. Membership currently includes free full platform access, including recording and all tools, without a trial countdown or 30-minute session limit. Paid membership is paused while the platform is being completed. No card is required. Music storage upgrades remain separate. Your applicable statutory rights are unaffected.</p>') : TERMS_HTML);
async function currentUser(req, env) {
  const tok = cookieOf(req); if (!tok) return null;
  const row = await env.DB.prepare('SELECT u.id, u.email, u.full_name, u.phone, u.email_verified_at, u.google_subject, u.created_at, u.marketing_opt_in, u.opt_in_at, u.opt_out_at, u.crm_consent_pending, u.crm_sync_pending, s.expires_at, s.id_hash AS sessionHash FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.id_hash = ?').bind(await sha(tok)).first();
  if (!row || row.expires_at < Math.floor(Date.now() / 1000)) return null;
  return row;
}
async function startSession(env, userId, location) {
  const tok = b64(rand(32)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  await env.DB.prepare('INSERT INTO sessions (id_hash, user_id, expires_at) VALUES (?, ?, ?)').bind(await sha(tok), userId, Math.floor(Date.now() / 1000) + SESSION_TTL).run();
  return new Response(null, { status: 303, headers: { location, ...SEC, 'set-cookie': `${COOKIE}=${tok}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${SESSION_TTL}` } });
}
const sameOrigin = (req, url) => { const o = req.headers.get('origin'); return !o || o === url.origin; };


const VERIFY_TTL = 60 * 60 * 24;
const mailReady = (env) => Boolean(env.MAIL_RELAY_URL && env.MAIL_RELAY_SECRET);
const verifyRequired = (env) => mailReady(env) || env.REQUIRE_VERIFY === '1';
// Accounts created before verification was switched on (owner, 21 Oct 2026 05:37 WIB)
// are grandfathered: they keep signing in without a verification step. D1 CURRENT_TIMESTAMP is UTC.
const VERIFY_CUTOFF_UTC = '2026-10-20 22:45:00';
const isVerified = (u) => Boolean(u && (u.email_verified_at || (u.created_at && String(u.created_at) < VERIFY_CUTOFF_UTC)));
const urlTok = () => b64(rand(32)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

async function sendMail(env, userId, kind, msg) {
  const log = (status, detail) => env.DB.prepare('INSERT INTO mail_log (user_id, kind, status, detail) VALUES (?, ?, ?, ?)').bind(userId, kind, status, String(detail ?? '').slice(0, 300)).run();
  if (!mailReady(env)) { console.log('mail skipped: relay not configured'); await log('skipped', 'relay not configured'); return false; }
  try {
    // Same signed relay protocol the m3DSai OS CRM uses for its mailcow adapter (src/email-provider.js).
    const body = JSON.stringify({ workspaceId: env.MAIL_WORKSPACE_ID || 'cdj3000', idempotencyKey: `${kind}:${userId}:${Date.now()}`, message: msg });
    const ts = String(Math.floor(Date.now() / 1000));
    const key = await crypto.subtle.importKey('raw', enc.encode(env.MAIL_RELAY_SECRET), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    const sig = hex(await crypto.subtle.sign('HMAC', key, enc.encode(`${ts}.${body}`)));
    const res = await fetch(env.MAIL_RELAY_URL, { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/json', 'x-mail-timestamp': ts, 'x-mail-signature': sig }, body });
    const t = await res.text();
    await log(res.ok ? 'sent' : 'failed', `${res.status} ${t.slice(0, 200)}`);
    if (!res.ok) console.error('mail failed', res.status);
    return res.ok;
  } catch (e) { console.error('mail error', e?.message); await log('error', e?.message); return false; }
}
async function sendVerification(env, origin, user) {
  const tok = urlTok();
  await env.DB.prepare('UPDATE verify_tokens SET used_at = ? WHERE user_id = ? AND used_at IS NULL').bind(Math.floor(Date.now() / 1000), user.id).run();
  await env.DB.prepare('INSERT INTO verify_tokens (token_hash, user_id, expires_at) VALUES (?, ?, ?)').bind(await sha(tok), user.id, Math.floor(Date.now() / 1000) + VERIFY_TTL).run();
  const link = `${origin}/auth/verify?token=${tok}`;
  const name = esc(user.full_name || '');
  return sendMail(env, user.id, 'verify', {
    from: 'PRODJ3000 <noreply@m3dsai.com>', reply_to: 'meds@m3dsai.com', to: [user.email],
    subject: 'Verify your email for PRODJ3000',
    text: `Hi ${user.full_name || ''},\n\nPlease confirm your email to start using PRODJ3000:\n${link}\n\nThis link works once and expires in 24 hours. If you didn't sign up, ignore this email.\n\nNeed help? Reply to this email or visit https://m3dsai.com/contact\n\n- PRODJ3000, prodj3000.m3dsai.com`,
    html: `<p>Hi ${name},</p><p>Please confirm your email to start using PRODJ3000:</p><p><a href="${link}" style="background:#e8845a;color:#14121c;padding:10px 16px;border-radius:6px;text-decoration:none;font-weight:bold">Verify my email</a></p><p style="color:#666;font-size:13px">Or paste this link: ${link}<br>It works once and expires in 24 hours. If you didn't sign up, ignore this email.</p><p style="color:#666;font-size:13px">Need help? Reply to this email or visit <a href="https://m3dsai.com/contact">m3dsai.com</a></p>`,
  });
}
function checkEmailPage(email, note = '', status = 200, showSupport = false) {
  return page('Check your email', `<h1>Check your email</h1>${note ? `<div class="err" style="background:#1f2a1f;border-color:#3d6b3d;color:#cfe9cf">${esc(note)}${showSupport ? ' Contact <a href="https://m3dsai.com/contact">m3dsai.com</a> for help.' : ''}</div>` : ''}<p>We sent a verification link to <b>${esc(email)}</b>. Open it to activate your account. The link expires in 24 hours.</p>
<form method="post" action="/auth/check-email"><button type="submit">Resend verification email</button></form><div class="alt">Wrong address? <a href="/auth/logout">Sign out</a> and register again.</div>`, status);
}

const RESET_TTL = 30 * 60;
const resetEnabled = (env) => mailReady(env) || env.REQUIRE_RESET === '1';
const SAME_FORGOT = 'If an account exists for that email, we have sent a password reset link. It expires in 30 minutes. Check your spam folder too.';
function forgotForm(note = '', status = 200) {
  return page('Reset password', `<h1>Reset your password</h1>${note ? `<div class="err" style="background:#1f2a1f;border-color:#3d6b3d;color:#cfe9cf">${esc(note)}</div>` : ''}<form method="post" action="/auth/forgot"><label for="email">Email</label><input id="email" name="email" type="email" required maxlength="254" autocomplete="email"><button type="submit">Send reset link</button></form><div class="alt"><a href="/auth/login">Back to sign in</a></div>`, status);
}
function resetForm(tok, err = '') {
  return page('Choose a new password', `<h1>Choose a new password</h1>${err ? `<div class="err">${esc(err)}</div>` : ''}<form method="post" action="/auth/reset"><input type="hidden" name="token" value="${esc(tok)}"><label for="password">New password (min 10 characters)</label><input id="password" name="password" type="password" required minlength="10" maxlength="200" autocomplete="new-password"><button type="submit">Set new password</button></form>`, err ? 400 : 200);
}
const resetBad = () => page('Link not valid', '<h1>This reset link is not valid</h1><p>It may have been used already or expired. You can request a new one.</p><div class="alt"><a href="/auth/forgot">Request a new link</a></div>', 400);
async function resetRow(env, tok) {
  if (!/^[A-Za-z0-9_-]{30,64}$/.test(tok || '')) return null;
  const row = await env.DB.prepare('SELECT token_hash, user_id, expires_at, used_at FROM reset_tokens WHERE token_hash = ?').bind(await sha(tok)).first();
  if (!row || row.used_at || row.expires_at < Math.floor(Date.now() / 1000)) return null;
  return row;
}
async function sendReset(env, origin, user) {
  const tok = urlTok();
  const now = Math.floor(Date.now() / 1000);
  await env.DB.prepare('UPDATE reset_tokens SET used_at = ? WHERE user_id = ? AND used_at IS NULL').bind(now, user.id).run();
  await env.DB.prepare('INSERT INTO reset_tokens (token_hash, user_id, expires_at) VALUES (?, ?, ?)').bind(await sha(tok), user.id, now + RESET_TTL).run();
  const link = `${origin}/auth/reset?token=${tok}`;
  return sendMail(env, user.id, 'reset', {
    from: 'PRODJ3000 <noreply@m3dsai.com>', reply_to: 'meds@m3dsai.com', to: [user.email],
    subject: 'Reset your PRODJ3000 password',
    text: `Hi ${user.full_name || ''},\n\nSomeone asked to reset the password for your PRODJ3000 account. To choose a new one, open:\n${link}\n\nThis link works once and expires in 30 minutes. If it wasn't you, ignore this email; your password stays the same.\n\nNeed help? Reply to this email or visit https://m3dsai.com/contact\n\n- PRODJ3000, prodj3000.m3dsai.com`,
    html: `<p>Hi ${esc(user.full_name || '')},</p><p>Someone asked to reset the password for your PRODJ3000 account.</p><p><a href="${link}" style="background:#e8845a;color:#14121c;padding:10px 16px;border-radius:6px;text-decoration:none;font-weight:bold">Choose a new password</a></p><p style="color:#666;font-size:13px">Or paste this link: ${link}<br>It works once and expires in 30 minutes. If it wasn't you, ignore this email.</p><p style="color:#666;font-size:13px">Need help? Reply to this email or visit <a href="https://m3dsai.com/contact">m3dsai.com</a></p>`,
  });
}

function accountPage(me, msg = '', useGoogle = false) {
  const on = !!me.marketing_opt_in;
  const since = on ? me.opt_in_at : me.opt_out_at;
  return page('Account', `<h1>Your account</h1>${msg ? `<div class="ok" style="background:#1d3b2a;border:1px solid #2e7a4f;color:#b4ffd0;padding:9px 12px;border-radius:8px;font-size:14px">${esc(msg)}</div>` : ''}<p style="font-size:14px;color:#b9b3c7">${esc(me.full_name || '')}<br>${esc(me.email)}</p><form method="post" action="/auth/account"><label class="optin" style="display:flex;gap:8px;align-items:flex-start;font-size:14px;color:#334155"><input type="checkbox" id="marketing_opt_in" name="marketing_opt_in" value="1" style="width:auto;margin-top:3px"${on ? ' checked' : ''}> <span>Send me PRODJ3000 product updates and news (unsubscribe anytime)</span></label>${since ? `<p class="alt" style="font-size:12px">${on ? 'Subscribed' : 'Unsubscribed'} on ${esc(String(since).slice(0, 10))}.</p>` : ''}<button type="submit">Save</button></form><div class="alt">${useGoogle ? '<a href="/auth/google?next=%2Fauth%2Faccount">Connect Google</a> · ' : ''}<a href="/auth/subscription">Subscription &amp; renewal</a> · <a href="/">Back to PRODJ3000</a> · <a href="/auth/logout">Sign out</a></div>`);
}


export default {
  async scheduled(event, env, ctx) {
    ctx.waitUntil(retryCrmSync(env));
  },
  async fetch(req, env, ctx) {
    const url = new URL(req.url);
    const p = url.pathname;
    const hasGoogle = googleAvailable(env);
    const useGoogle = hasGoogle && env.GOOGLE_AUTH_ENABLED === '1';
    const googleSignup = hasGoogle && (useGoogle || env.GOOGLE_SIGNUP_ENABLED === '1');
    if (useGoogle) env = { ...env, APP_TRIAL_ENABLED: '0', APP_BILLING_ENABLED: '0' };
    const renderRegister = (err = '', values = {}) => registerForm(err, values, appBillingEnabled(env), trialEnabled(env));
    if(p==='/api/subscription/webhook')return subscriptionWebhook(req,env,ctx);
    if(p==='/api/music-billing/webhook')return stripeWebhook(req,env);
    const ip = req.headers.get('cf-connecting-ip') || 'unknown';
    if (PUBLIC_LEGAL.has(p)) {
      const asset = await env.ASSETS.fetch(req);
      const response = new Response(asset.body, asset);
      response.headers.set('content-type', 'text/plain; charset=utf-8');
      return response;
    }
    if (PUBLIC.has(p)) return env.ASSETS.fetch(req);

    // The Pioneer DJ manuals are no longer hosted here; old links go to the official AlphaTheta pages.
    if (p.startsWith('/manuals/')) return new Response(null, { status: 301, headers: { location: /DJM/i.test(p) ? 'https://support.alphatheta.com/en-us/articles/15916598774553' : 'https://support.alphatheta.com/en-us/articles/4404617347865', ...SEC } });
    // In-app terms of use (public): the same licence terms as /LICENSE.
    if (p === '/terms' && (req.method === 'GET' || req.method === 'HEAD')) return termsPage(env);
    // Uptime check (Uptime Kuma): 200 'ok', nothing else, no session read.
    if (p === '/healthz' && (req.method === 'GET' || req.method === 'HEAD')) return new Response(req.method === 'HEAD' ? null : 'ok', { status: 200, headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' } });
    if (googleSignup && p === '/auth/login' && ['GET', 'HEAD'].includes(req.method) && (useGoogle || url.searchParams.get('legacy') !== '1')) {
      const next = esc(nextParam(url.searchParams.get('next')));
      return page('Sign in to PRODJ3000', `<h1>Your decks are ready</h1><p>Use your Google account to open PRODJ3000. Recording and all DJ tools are included.</p><form method="post" action="/auth/google"><input type="hidden" name="next" value="${next}"><label class="optin"><input type="checkbox" name="marketing_opt_in" value="1"> Email me PRODJ3000 news and product updates. I can unsubscribe anytime.</label><button type="submit">Continue with Google</button></form>${useGoogle ? '' : '<p class="alt"><a href="/auth/login?legacy=1">Sign in to an existing email account</a></p>'}<p class="alt"><a href="/terms">Terms of use</a> · <a href="https://m3dsai.com/privacy-policy/">Privacy policy</a></p>`, 200, {
        'content-security-policy': CSP.replace("form-action 'self'", "form-action 'self' https://accounts.google.com"),
      });
    }
    if (googleSignup && p === '/auth/google' && req.method === 'POST') {
      if (req.headers.get('origin') !== url.origin) return new Response('Forbidden', { status: 403 });
      const form = await req.formData();
      url.searchParams.set('next', nextParam(form.get('next')));
      return startGoogle(url, env, SEC, form.get('marketing_opt_in') === '1');
    }
    if (hasGoogle && p === '/auth/google' && req.method === 'GET') return startGoogle(url, env, SEC);
    if (hasGoogle && p === '/auth/google/callback' && req.method === 'GET') {
      let result;
      try { result = await finishGoogle(req, url, env, await currentUser(req, env), googleSignup); }
      catch (error) { result = { failure: /^google_[a-z0-9_]+$/.test(error.message) ? error.message : 'google_account_store' }; }
      if (!result?.account) {
        const message = result?.needsLink
          ? 'This address is already registered. Connect Google from an existing signed-in session or contact <a href="https://m3dsai.com/contact">m3dsai.com</a> for help.'
          : `Google sign-in could not be completed. Please try again. Reference: ${result?.failure || 'google_account_match'}.`;
        return page('Google sign-in', `<h1>Sign-in needs another step</h1><p>${message}</p><p><a href="/auth/login">Back to sign in</a></p>`, 400, {
          'set-cookie': clearGoogleCookie, 'referrer-policy': 'no-referrer',
        });
      }
      if (result.account.crm_sync_pending) ctx.waitUntil(pushToCrm(env, result.account));
      const session = await startSession(env, result.account.id, result.next);
      session.headers.append('set-cookie', clearGoogleCookie);
      session.headers.set('referrer-policy', 'no-referrer');
      return session;
    }
    if (useGoogle && ['/auth/login', '/auth/register', '/auth/forgot', '/auth/reset', '/auth/check-email', '/auth/verify', '/auth/phone'].includes(p)) {
      return new Response(null, { status: 303, headers: { ...SEC, location: '/auth/login' } });
    }
    if (p === '/auth/login') {
      if (req.method === 'GET') return loginForm('', '', nextParam(url.searchParams.get('next')), resetEnabled(env), url.searchParams.get('session') === 'expired' ? 'Your 30-minute free session has ended. Sign in for another free session, or subscribe for unlimited full access.' : '', googleSignup);
      if (req.method !== 'POST' || !sameOrigin(req, url)) return new Response('Forbidden', { status: 403 });
      if (await limited(env, `login:${ip}`, 10, 900)) return page('Slow down', '<h1>Too many attempts</h1><p>Please wait 15 minutes and try again.</p>', 429);
      const f = await req.formData();
      const email = String(f.get('email') || '').trim().toLowerCase().slice(0, 254);
      const pw = String(f.get('password') || '').slice(0, 200);
      const next = nextParam(String(f.get('next') || '/'));
      const u = await env.DB.prepare('SELECT id, pw_hash, pw_salt, pw_iter, email_verified_at, created_at, phone FROM users WHERE email = ?').bind(email).first();
      const ok = u ? safeEq(await pbkdf2(pw, u.pw_salt, u.pw_iter), u.pw_hash) : (await pbkdf2(pw, 'AAAAAAAAAAAAAAAAAAAAAA==', ITER), false);
      if (!ok) return loginForm('Email or password is incorrect.', email, next, resetEnabled(env), '', googleSignup);
      if (verifyRequired(env) && !isVerified(u)) return startSession(env, u.id, '/auth/check-email');
      if (!u.phone) return startSession(env, u.id, '/auth/phone');
      return startSession(env, u.id, next);
    }
    if (googleSignup && p === '/auth/register') return new Response(null, { status: 303, headers: { ...SEC, location: '/auth/login' } });
    if (p === '/auth/register') {
      if (req.method === 'GET') return renderRegister();
      if (req.method !== 'POST' || !sameOrigin(req, url)) return new Response('Forbidden', { status: 403 });
      if (await limited(env, `register:${ip}`, 5, 3600)) return page('Slow down', '<h1>Too many sign-ups</h1><p>Please try again later.</p>', 429);
      const f = await req.formData();
      const v = { full_name: String(f.get('full_name') || '').trim().replace(/\s+/g, ' '), email: String(f.get('email') || '').trim().toLowerCase(), phone: String(f.get('phone') || '').trim(), phone_cc: String(f.get('phone_cc') || '62'), marketing_opt_in: f.get('marketing_opt_in') === '1' };
      const pw = String(f.get('password') || '');
      if (v.full_name.length < 2 || v.full_name.length > 120 || /[<>]/.test(v.full_name)) return renderRegister('Please enter your full name (2–120 characters).', v);
      if (v.email.length > 254 || !/^[^\s@<>"'`]+@[^\s@<>"'`]+\.[^\s@<>"'`]{2,}$/.test(v.email)) return renderRegister('Please enter a valid email address.', v);
      const ph = normalizePhone(v.phone_cc, v.phone);
      if (ph.error) return renderRegister(ph.error.includes('WhatsApp') ? ph.error : `WhatsApp number: ${ph.error}`, v);
      if (pw.length < 10 || pw.length > 200) return renderRegister('Password must be 10–200 characters.', v);
      if (await env.DB.prepare('SELECT 1 FROM users WHERE email = ?').bind(v.email).first()) return renderRegister('That email is already registered. Please sign in.', v);
      const salt = b64(rand(16));
      const optAt = v.marketing_opt_in ? new Date().toISOString() : null;
      const user = { id: `usr_${crypto.randomUUID()}`, full_name: v.full_name, email: v.email, phone: ph.e164, marketing_opt_in: v.marketing_opt_in ? 1 : 0, opt_in_at: optAt };
      await env.DB.prepare('INSERT INTO users (id, email, full_name, phone, pw_hash, pw_salt, pw_iter, marketing_opt_in, opt_in_at, crm_sync_pending) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1)').bind(user.id, v.email, v.full_name, ph.e164, await pbkdf2(pw, salt, ITER), salt, ITER, user.marketing_opt_in, optAt).run();
      ctx.waitUntil(pushToCrm(env, user));
      if (verifyRequired(env)) { ctx.waitUntil(sendVerification(env, url.origin, user)); return startSession(env, user.id, '/auth/check-email'); }
      return startSession(env, user.id, appBillingEnabled(env) && !trialEnabled(env) ? '/auth/subscription' : '/');
    }
    if (p === '/auth/logout' || p === '/auth/session-expired') {
      const tok = cookieOf(req);
      if (tok) await env.DB.prepare('DELETE FROM sessions WHERE id_hash = ?').bind(await sha(tok)).run();
      return new Response(null, { status: 303, headers: { location: p === '/auth/session-expired' ? '/auth/login?session=expired' : '/auth/login', ...SEC, 'set-cookie': `${COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0` } });
    }

    if (p === '/auth/verify') {
      const tok = url.searchParams.get('token') || '';
      const bad = () => page('Link not valid', '<h1>This link is not valid</h1><p>It may have been used already or expired. Sign in to request a new one.</p><div class="alt"><a href="/auth/login">Sign in</a></div>', 400);
      if (!/^[A-Za-z0-9_-]{30,64}$/.test(tok)) return bad();
      if (await limited(env, `verify:${ip}`, 20, 900)) return page('Slow down', '<h1>Too many attempts</h1><p>Please try again later.</p>', 429);
      const now = Math.floor(Date.now() / 1000);
      const row = await env.DB.prepare('SELECT user_id, expires_at, used_at FROM verify_tokens WHERE token_hash = ?').bind(await sha(tok)).first();
      if (!row || row.used_at || row.expires_at < now) return bad();
      const upd = await env.DB.prepare('UPDATE verify_tokens SET used_at = ? WHERE token_hash = ? AND used_at IS NULL').bind(now, await sha(tok)).run();
      if (!upd.meta || upd.meta.changes !== 1) return bad();
      await env.DB.prepare("UPDATE users SET email_verified_at = COALESCE(email_verified_at, CURRENT_TIMESTAMP) WHERE id = ?").bind(row.user_id).run();
      return page('Email verified', '<h1>Email verified</h1><p>Your account is active. You can now use PRODJ3000.</p><form method="get" action="/"><button type="submit">Open PRODJ3000</button></form><div class="alt">Not signed in on this device? <a href="/auth/login">Sign in</a></div>');
    }
    if (p === '/auth/check-email') {
      const me = await currentUser(req, env);
      if (!me) return Response.redirect(`${url.origin}/auth/login`, 302);
      if (isVerified(me) || !verifyRequired(env)) return Response.redirect(`${url.origin}/`, 302);
      if (req.method === 'POST') {
        if (!sameOrigin(req, url)) return new Response('Forbidden', { status: 403 });
        if (await limited(env, `resend:${me.id}`, 3, 3600) || await limited(env, `resendip:${ip}`, 10, 3600)) return checkEmailPage(me.email, 'Resend limit reached. Please wait an hour and check your spam folder.', 429);
        const ok = await sendVerification(env, url.origin, me);
        return checkEmailPage(me.email, ok ? 'A new verification email is on its way.' : 'We could not send the email right now. Please try again later.', 200, !ok);
      }
      return checkEmailPage(me.email);
    }
    if (p === '/auth/forgot') {
      if (!resetEnabled(env)) return page('Reset password', '<h1>Forgot your password?</h1><p>Contact <a href="https://m3dsai.com/contact">m3dsai.com</a> and use the email address you registered with so we can help you get back in.</p><div class="alt"><a href="/auth/login">Back to sign in</a></div>');
      if (req.method === 'GET') return forgotForm();
      if (req.method !== 'POST' || !sameOrigin(req, url)) return new Response('Forbidden', { status: 403 });
      const f = await req.formData();
      const email = String(f.get('email') || '').trim().toLowerCase().slice(0, 254);
      if (await limited(env, `forgotip:${ip}`, 5, 3600)) return forgotForm('Too many requests. Please wait an hour and try again.', 429);
      if (email && !(await limited(env, `forgot:${await sha(email)}`, 3, 3600))) {
        const u = await env.DB.prepare('SELECT id, email, full_name FROM users WHERE email = ?').bind(email).first();
        if (u) ctx.waitUntil(sendReset(env, url.origin, u));
      }
      return forgotForm(SAME_FORGOT);
    }
    if (p === '/auth/reset') {
      if (await limited(env, `reset:${ip}`, 20, 900)) return page('Slow down', '<h1>Too many attempts</h1><p>Please try again later.</p>', 429);
      if (req.method === 'GET') { const tok = url.searchParams.get('token') || ''; return (await resetRow(env, tok)) ? resetForm(tok) : resetBad(); }
      if (req.method !== 'POST' || !sameOrigin(req, url)) return new Response('Forbidden', { status: 403 });
      const f = await req.formData();
      const tok = String(f.get('token') || ''); const pw = String(f.get('password') || '');
      const row = await resetRow(env, tok);
      if (!row) return resetBad();
      if (pw.length < 10 || pw.length > 200) return resetForm(tok, 'Password must be 10–200 characters.');
      const now = Math.floor(Date.now() / 1000);
      const upd = await env.DB.prepare('UPDATE reset_tokens SET used_at = ? WHERE token_hash = ? AND used_at IS NULL').bind(now, row.token_hash).run();
      if (!upd.meta || upd.meta.changes !== 1) return resetBad();
      const salt = b64(rand(16));
      await env.DB.batch([
        env.DB.prepare('UPDATE users SET pw_hash = ?, pw_salt = ?, pw_iter = ? WHERE id = ?').bind(await pbkdf2(pw, salt, ITER), salt, ITER, row.user_id),
        env.DB.prepare('DELETE FROM sessions WHERE user_id = ?').bind(row.user_id),
        env.DB.prepare('UPDATE reset_tokens SET used_at = ? WHERE user_id = ? AND used_at IS NULL').bind(now, row.user_id),
      ]);
      return page('Password updated', '<h1>Password updated</h1><p>Your password has been changed and you have been signed out everywhere. Sign in with your new password.</p><form method="get" action="/auth/login"><button type="submit">Sign in</button></form>', 200, { 'set-cookie': `${COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0` });
    }
    // WhatsApp number is mandatory (owner, 21 Oct 2026): an account without one is held here and the
    // app (and every asset/API) is blocked on the server until a valid number is saved. No codes are
    // ever sent by WhatsApp; verification and password resets stay on email.
    if (p === '/auth/phone') {
      const me = await currentUser(req, env);
      if (!me) return new Response(null, { status: 302, headers: { location: '/auth/login', ...SEC } });
      const form = (err = '', v = {}) => page('WhatsApp number', `<h1>Add your WhatsApp number</h1>${err ? `<div class="err">${esc(err)}</div>` : ''}<form method="post" action="/auth/phone">${phoneFields(v, !!err)}<button type="submit">Save and continue</button></form><p class="alt" style="font-size:12px">A WhatsApp number is required to use PRODJ3000. We never send codes by WhatsApp; verification and password resets stay on email.</p><div class="alt"><a href="/auth/logout">Sign out</a></div>`, err ? 400 : 200);
      if (req.method === 'GET') return form('', me.phone ? { phone: me.phone, phone_cc: 'other' } : {});
      if (req.method !== 'POST' || !sameOrigin(req, url)) return new Response('Forbidden', { status: 403 });
      if (await limited(env, `phone:${me.id}`, 10, 3600)) return page('Slow down', '<h1>Too many attempts</h1><p>Please try again later.</p>', 429);
      const f = await req.formData();
      const v = { phone: String(f.get('phone') || '').trim(), phone_cc: String(f.get('phone_cc') || '62') };
      const ph = normalizePhone(v.phone_cc, v.phone);
      if (ph.error) return form(ph.error, v);
      await env.DB.prepare('UPDATE users SET phone = ?, crm_sync_version = crm_sync_version + 1, crm_sync_pending = 1, crm_consent_pending = 1 WHERE id = ?').bind(ph.e164, me.id).run();
      ctx.waitUntil(pushToCrm(env, me));
      return new Response(null, { status: 303, headers: { location: '/?phone=saved', ...SEC } });
    }
    if (p === '/auth/subscribe') return new Response(null, {status:302, headers:{ location: '/auth/subscription' + url.search, ...SEC }});
    if (p === '/auth/subscription') {
      const me = await currentUser(req, env);
      if (!me) return new Response(null, { status: 302, headers: { location: '/auth/login?next=%2Fauth%2Fsubscription', ...SEC } });
      if (req.method !== 'GET' && req.method !== 'HEAD') return new Response('Method not allowed', { status: 405, headers: SEC });
      const sub = await readSubscription(env, me.id);
      const date = value => new Date(value * 1000).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'UTC' }) + ' UTC';
      const dateLabel = sub.cancelAt ? 'Access ends' : sub.renewsAt ? 'Next renewal' : sub.paidUntil ? 'Paid through' : '';
      const dateAt = sub.cancelAt ? Math.min(sub.cancelAt, sub.paidUntil) : sub.renewsAt || sub.paidUntil;
      const days = sub.renewsAt ? sub.daysUntilRenewal : sub.daysRemaining;
      if (!appBillingEnabled(env) && !trialEnabled(env)) return page('Free membership', `<h1>Your free PRODJ3000 membership</h1><p><strong>Full platform access is free for all registered users.</strong></p><p>Recording and all tools are included. There is no trial countdown or 30-minute session limit. No card required. Paid membership is paused while the platform is being completed.</p>${sub.canManage ? '<button type="button" data-billing-action="portal">Manage existing billing account</button><p id="subscription-message" role="status" aria-live="polite"></p><script type="module" src="/subscription.js"></script>' : ''}<p class="alt"><a href="/auth/account">Account</a> · <a href="/">Back to decks</a></p>`);
      const access = trialEnabled(env) ? await trialAccess(env,me.id,me.sessionHash) : appBillingEnabled(env) ? await appAccess(env, me.id) : {grandfathered:false};
      return page('Subscription', `<h1>Your PRODJ3000 subscription</h1><p style="font-size:34px;font-weight:750;margin:16px 0">US$3 <span style="font-size:15px;color:#b9b3c7">/ month</span></p>${trialEnabled(env) && !access.full ? `<p>${access.mode === 'trial' ? 'CDJ + mixer trial ends: '+esc(date(access.trialEndsAt))+'.' : access.mode === 'free' ? 'Free plan: CDJs and mixer only, no recording. Each sign-in gives up to 30 minutes.' : 'Full platform membership active.'}</p><p>No card is needed for the trial. Recording and all other tools are disabled until you subscribe. After 3 days, choose full membership or repeatable 30-minute free sessions.</p>` : ''}<p>Status: <b>${esc(access.mode === 'trial' ? '3-day CDJ + mixer trial' : access.mode === 'free' ? 'Free sessions' : access.grandfathered ? 'Free existing-user access' : sub.status === 'none' ? 'No paid subscription' : sub.status.replaceAll('_', ' '))}</b></p>${sub.paid ? `<p style="font-size:26px;margin:22px 0"><b>${days}</b> day${days === 1 ? '' : 's'} ${sub.renewsAt ? 'until renewal' : 'of paid access remaining'}</p>` : ''}${dateAt ? `<p>${dateLabel}: <time datetime="${new Date(dateAt*1000).toISOString()}">${date(dateAt)}</time></p>` : ''}${sub.cancelAt ? '<p>Your subscription will not renew. Paid access continues until the date shown.</p>' : sub.status === 'past_due' ? '<p>Your renewal payment needs attention. Manage your subscription to update payment details.</p>' : ''}<p class="alt">Billed monthly. Any applicable tax is shown at checkout. No music storage upgrade is included.</p>${access.grandfathered ? '<p>You registered before subscriptions launched. Your app access stays free.</p>' : subscriptionReady(env) ? `<button type="button" data-billing-action="${sub.canManage && !['none','canceled','incomplete_expired'].includes(sub.status) ? 'portal' : 'checkout'}">${sub.canManage && !['none','canceled','incomplete_expired'].includes(sub.status) ? 'Manage subscription' : 'Subscribe — US$3 / month'}</button>` : '<p class="alt">Subscriptions are US$3 per month. Online checkout is being connected; no payment can be taken here yet.</p>'}${sub.canManage && (access.grandfathered || ['none','canceled','incomplete_expired'].includes(sub.status)) ? '<button type="button" data-billing-action="portal">Manage billing account</button>' : ''}<p id="subscription-message" role="status" aria-live="polite">${url.searchParams.get('payment') === 'processing' ? 'Your payment is being verified. Refresh to see the confirmed status.' : url.searchParams.get('payment') === 'cancelled' ? 'Checkout was cancelled. Your plan has not changed.' : ''}</p><p class="alt"><a href="/auth/subscription">Refresh status</a> · <a href="/auth/account">Account</a> · <a href="/">Back to decks</a></p><script type="module" src="/subscription.js"></script>`);
    }
    if (p === '/subscription.js') return env.ASSETS.fetch(req);
    if (p === '/auth/account') {
      const me = await currentUser(req, env);
      if (!me) return new Response(null, { status: 302, headers: { location: '/auth/login?next=%2Fauth%2Faccount', ...SEC } });
      if (req.method === 'GET') {
        if (me.crm_sync_pending || me.crm_consent_pending) ctx.waitUntil(syncConsent(env, me));
        // A signed-in visit can recover the bounded backlog while a new cron propagates.
        ctx.waitUntil((async () => {
          if (!(await limited(env, 'crm-reconcile', 1, 60))) await retryCrmSync(env);
        })());
        return accountPage(me, '', hasGoogle);
      }
      if (req.method !== 'POST' || !sameOrigin(req, url)) return new Response('Forbidden', { status: 403 });
      if (await limited(env, `account:${me.id}`, 20, 3600)) return page('Slow down', '<h1>Too many changes</h1><p>Please try again later.</p>', 429);
      const f = await req.formData();
      const want = f.get('marketing_opt_in') === '1';
      if (want !== !!me.marketing_opt_in) {
        const now = new Date().toISOString();
        if (want) { await env.DB.prepare('UPDATE users SET marketing_opt_in = 1, opt_in_at = ?, crm_consent_pending = 1, crm_sync_pending = 1, crm_sync_version = crm_sync_version + 1 WHERE id = ?').bind(now, me.id).run(); Object.assign(me, { marketing_opt_in: 1, opt_in_at: now }); }
        else { await env.DB.prepare('UPDATE users SET marketing_opt_in = 0, opt_out_at = ?, crm_consent_pending = 1, crm_sync_pending = 1, crm_sync_version = crm_sync_version + 1 WHERE id = ?').bind(now, me.id).run(); Object.assign(me, { marketing_opt_in: 0, opt_out_at: now }); }
        ctx.waitUntil(syncConsent(env, me));
        return accountPage(me, want ? 'You will get PRODJ3000 product updates. You can unsubscribe here anytime.' : 'You are unsubscribed from PRODJ3000 product updates.', hasGoogle);
      }
      return accountPage(me, 'Saved.', hasGoogle);
    }
    if (p === '/auth/me') {
      const me = await currentUser(req, env);
      if (!me) return new Response(JSON.stringify({ signedIn: false }), { status: 401, headers: { 'content-type': 'application/json', ...SEC } });
      return new Response(JSON.stringify({ signedIn: true, email: me.email, verified: isVerified(me), hasPhone: !!me.phone }), { headers: { 'content-type': 'application/json', ...SEC } });
    }
    if (p === '/api/app-billing/checkout' || p === '/api/app-billing/portal') {
      const me = await currentUser(req, env);
      if (!me) return new Response(null,{status:302,headers:{location:'/auth/login',...SEC}});
      if (verifyRequired(env) && !isVerified(me)) return new Response(null,{status:302,headers:{location:'/auth/check-email',...SEC}});
      if (!me.phone) return new Response(null,{status:302,headers:{location:'/auth/phone',...SEC}});
      const response = await appCheckout(req,env,me,url);
      if (response.status >= 400 && (req.headers.get('accept') || '').includes('text/html')) {
        const error=await response.json();
        return page('Checkout unavailable',`<h1>Checkout could not continue</h1><p>${esc(error.error)}</p><a href="/auth/subscription">Back to subscription</a>`,response.status);
      }
      return response;
    }
    if (p.startsWith('/auth/')) return new Response('Not found', { status: 404 });

    const user = await currentUser(req, env);
    const canSkipPhone = useGoogle || Boolean(googleSignup && user?.google_subject && !appBillingEnabled(env) && !trialEnabled(env));
    if (p.startsWith('/api/subscription') && user) {
      if (verifyRequired(env) && !isVerified(user)) return Response.json({error:'Verify your email before subscribing.'},{status:403});
      if (!useGoogle && !user.phone) return Response.json({error:'Complete your phone details before subscribing.'},{status:403});
    }
    const membershipResponse = await subscriptionRoutes(req, env, user, url);
    if (membershipResponse) return membershipResponse;
    let platformAccess = null;
    if (user && trialEnabled(env) && (!verifyRequired(env) || isVerified(user)) && user.phone) {
      try { platformAccess = await trialAccess(env,user.id,user.sessionHash); }
      catch { return new Response('Access status unavailable. Please retry.',{status:503,headers:SEC}); }
      if (!platformAccess.allowed) {
        await env.DB.prepare('DELETE FROM sessions WHERE id_hash=?').bind(user.sessionHash).run();
        const headers={...SEC,'set-cookie':`${COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0`};
        return p.startsWith('/api/') ? Response.json({error:'session_expired',location:'/auth/login?session=expired'},{status:401,headers}) : new Response(null,{status:302,headers:{...headers,location:'/auth/login?session=expired'}});
      }
      if (!platformAccess.full && ((p.startsWith('/api/') && !freeApiAllowed(p)) || p.endsWith('/ws') || paidToolAsset(p))) return Response.json({error:'full_membership_required',location:'/auth/subscription'},{status:403,headers:SEC});
    }
    if (user && !trialEnabled(env) && appBillingEnabled(env) && (!verifyRequired(env) || isVerified(user)) && user.phone) {
      try {
        if (!(await appAccess(env, user.id)).allowed) {
          if (req.method === 'GET' && !p.startsWith('/api/') && !p.endsWith('/ws') && (req.headers.get('accept') || '').includes('text/html')) return new Response(null,{status:302,headers:{location:'/auth/subscription',...SEC}});
          return new Response(JSON.stringify({error:'subscription_required',location:'/auth/subscription'}),{status:402,headers:{'content-type':'application/json',...SEC}});
        }
      } catch { return new Response('Subscription status unavailable. Please retry.',{status:503,headers:SEC}); }
    }
    // PRO DJ LINK relay (extra): signed-in, same-origin WebSocket upgrades only.
    if (p === '/link/ws') {
      if (!user) return new Response('Sign in required', { status: 401, headers: SEC });
      if (verifyRequired(env) && !isVerified(user)) return new Response(null, { status: 403, headers: SEC });
      if (!canSkipPhone && !user.phone) return new Response(null, { status: 403, headers: SEC });
      if (req.headers.get('origin') !== url.origin) return new Response('Bad origin', { status: 403, headers: SEC });
      const room = url.searchParams.get('room') || '';
      let name;
      if (room === 'me') name = `user:${user.id}`;
      else if (/^[A-HJ-NP-Z2-9]{6}$/.test(room)) name = `code:${room}`;
      else return new Response('Bad link code', { status: 400, headers: SEC });
      if (!env.LINK) return new Response('Link relay not enabled', { status: 503, headers: SEC });
      const limited = linkLimitDay === utcDay();
      // Plain GET = status probe the app makes after a refused connect (no Durable Object call).
      if ((req.headers.get('upgrade') || '').toLowerCase() !== 'websocket') return new Response(JSON.stringify({ limited, message: limited ? LINK_LIMIT_TEXT : null }), { status: limited ? 503 : 200, headers: { 'content-type': 'application/json', ...SEC } });
      if (limited) return new Response(LINK_LIMIT_TEXT, { status: 503, headers: SEC });
      const res = await env.LINK.get(env.LINK.idFromName(name)).fetch(req);
      if (res.status === 503 && res.headers.get('x-link-limit')) linkLimitDay = res.headers.get('x-link-limit');
      return res;
    }
    // Multiplayer (B2B) room (extra): signed-in, same-origin WebSocket upgrades only. The
    // Worker names the user to the room; a client cannot claim to be someone else.
    if (p === '/mp/ws') {
      if (!user) return new Response('Sign in required', { status: 401, headers: SEC });
      if (verifyRequired(env) && !isVerified(user)) return new Response(null, { status: 403, headers: SEC });
      if (!canSkipPhone && !user.phone) return new Response(null, { status: 403, headers: SEC });
      if (req.headers.get('origin') !== url.origin) return new Response('Bad origin', { status: 403, headers: SEC });
      const room = url.searchParams.get('room') || '';
      if (!/^[A-HJ-NP-Z2-9]{6}$/.test(room)) return new Response('Bad room code', { status: 400, headers: SEC });
      if (!env.MP) return new Response('Multiplayer not enabled', { status: 503, headers: SEC });
      if ((req.headers.get('upgrade') || '').toLowerCase() !== 'websocket') return new Response(JSON.stringify({ ok: true }), { headers: { 'content-type': 'application/json', ...SEC } });
      const headers = new Headers(req.headers); headers.delete('x-mp-uid'); headers.delete('x-mp-name');
      headers.set('x-mp-uid', String(user.id)); headers.set('x-mp-name', String(user.full_name || user.email.split('@')[0]));
      return env.MP.get(env.MP.idFromName(`mp:${room}`)).fetch(new Request(req.url, { headers, method: 'GET' }));
    }
    if (!canSkipPhone && user && !user.phone && !(verifyRequired(env) && !isVerified(user))) {
      if (req.method === 'GET' && (req.headers.get('accept') || '').includes('text/html')) return Response.redirect(`${url.origin}/auth/phone`, 302);
      return new Response(JSON.stringify({ error: 'phone_required', location: '/auth/phone' }), { status: 403, headers: { 'content-type': 'application/json', ...SEC } });
    }
    if (!user) {
      if (req.method === 'GET' && (req.headers.get('accept') || '').includes('text/html')) return Response.redirect(`${url.origin}/auth/login?next=${encodeURIComponent(p + url.search)}`, 302);
      return new Response(null, { status: 302, headers: { location: '/auth/login', ...SEC } });
    }
    if (verifyRequired(env) && !isVerified(user)) {
      if (req.method === 'GET' && (req.headers.get('accept') || '').includes('text/html')) return Response.redirect(`${url.origin}/auth/check-email`, 302);
      return new Response(null, { status: 403, headers: SEC });
    }

    if(p.startsWith('/api/music-billing/'))return (await billingRoutes(req,env,user,url))||new Response('Not found',{status:404});
    if(p==='/api/music'||p.startsWith('/api/music/'))return musicRoutes(req,env,user,url);

    // ---- Protect APIs (signed-in only) ----
    if (p === '/api/access' && req.method === 'GET') return Response.json(platformAccess || {mode:'legacy',full:true,allowed:true,serverNow:Math.floor(Date.now()/1000)},{headers:SEC});
    if (p === '/api/boot' && req.method === 'GET') {
      if (!hostOk(url.hostname)) return new Response('host', { status: 403, headers: SEC });
      const buildId = env.BUILD_ID || 'live';
      const boot = await mintBoot(env, user.id, buildId);
      return new Response(JSON.stringify({ ok: true, ...boot, email: user.email, access: platformAccess }), { headers: { 'content-type': 'application/json', ...SEC } });
    }
    if (p === '/api/flags' && req.method === 'GET') {
      return new Response(JSON.stringify(platformAccess && !platformAccess.full ? {multiplayer:false,prolink:false,cloudSettings:false,cloudMidiMaps:false,rekordboxMetaParse:false} : await featureFlags(env, user.id)), { headers: { 'content-type': 'application/json', ...SEC } });
    }
    if (p === '/api/cloud/settings' || p === '/api/cloud/midi-map') {
      const kind = p.endsWith('midi-map') ? 'midi-map' : 'my-settings';
      if (req.method === 'GET') {
        const row = await getCloudBlob(env, user.id, kind);
        return new Response(JSON.stringify(row || { payload: null }), { headers: { 'content-type': 'application/json', ...SEC } });
      }
      if (req.method === 'PUT' || req.method === 'POST') {
        if (req.headers.get('origin') !== url.origin) return new Response('Bad origin', { status: 403, headers: SEC });
        const body = await req.text();
        const out = await putCloudBlob(env, user.id, kind, body);
        return new Response(JSON.stringify(out), { status: out.error ? 400 : 200, headers: { 'content-type': 'application/json', ...SEC } });
      }
      return new Response('Method', { status: 405, headers: SEC });
    }
    if (p === '/api/rekordbox/meta' && req.method === 'POST') {
      if (req.headers.get('origin') !== url.origin) return new Response('Bad origin', { status: 403, headers: SEC });
      try {
        const text = await req.text();
        const meta = parseRekordboxXmlMeta(text);
        return new Response(JSON.stringify({ ok: true, ...meta }), { headers: { 'content-type': 'application/json', ...SEC } });
      } catch (e) {
        return new Response(JSON.stringify({ ok: false, error: String(e.message || e) }), { status: 400, headers: { 'content-type': 'application/json', ...SEC } });
      }
    }

    const res = await env.ASSETS.fetch(req);
    let out = new Response(res.body, res);
    if ((res.headers.get('content-type') || '').includes('text/html')) {
      const badge = `<span class="m3-user" style="margin-left:12px;font-size:11px;font-weight:400;letter-spacing:.02em;color:#b9b3c7;white-space:nowrap">${esc(user.email)} · <a href="/auth/account" style="color:#e8845a">Account</a> · <a href="/auth/logout" style="color:#e8845a">Sign out</a></span>`;
      if (platformAccess && !platformAccess.full) out = new HTMLRewriter().on('link[rel=modulepreload]',{element(el){el.remove();}}).on('script[src]', {element(el){if(el.getAttribute('src')?.endsWith('/src/ui/app.js') || el.getAttribute('src')==='./src/ui/app.js')el.setAttribute('src','/src/ui/free-app.js');else el.remove();}}).transform(out);
      out = new HTMLRewriter().on('h1.wordmark', { element(el) { el.append(badge, { html: true }); } }).transform(out);
    }
    out.headers.set('cache-control', 'private, no-cache');
    out.headers.set('content-security-policy', CSP);
    out.headers.set('x-frame-options', 'DENY');
    out.headers.set('x-content-type-options', 'nosniff');
    const co = corsHeaders(req.headers.get('origin'), url.origin);
    for (const [k, v] of Object.entries(co)) out.headers.set(k, v);
    return out;
  },
};
