const PUBLIC = new Set(['/favicon.svg', '/favicon-32.png', '/apple-touch-icon.png', '/robots.txt', '/LICENSE', '/og-image.png']);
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
const SEC = { 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'x-frame-options': 'DENY', 'referrer-policy': 'same-origin' };

function page(title, body, status = 200, extra = {}) {
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)} · m3DS ai DJ</title><link rel="icon" href="/favicon.svg" type="image/svg+xml"><meta name="theme-color" content="#14121c"><meta name="robots" content="noindex">
<style>*{box-sizing:border-box}body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:radial-gradient(120% 90% at 50% 0%,#211c2b 0%,#14121c 60%);color:#eaf2ff;font:15px/1.5 system-ui,-apple-system,Segoe UI,sans-serif;padding:24px}
.card{width:100%;max-width:400px;background:#1c1926;border:1px solid #2e2939;border-radius:14px;padding:28px}
.brand{display:flex;align-items:center;gap:10px;font-weight:700;font-size:20px;margin-bottom:6px}.brand b{color:#e8845a}
h1{font-size:18px;margin:14px 0 16px}label{display:block;font-size:13px;color:#b9b3c7;margin:12px 0 4px}
input{width:100%;padding:10px 12px;border-radius:8px;border:1px solid #3a3448;background:#14121c;color:#fff;font-size:15px}input:focus{outline:2px solid #e8845a;border-color:transparent}
button{margin-top:18px;width:100%;padding:11px;border:0;border-radius:8px;background:#e8845a;color:#14121c;font-weight:700;font-size:15px;cursor:pointer}button:hover{background:#c96442}
.err{background:#3b1d22;border:1px solid #7a2e3a;color:#ffb4bf;padding:9px 12px;border-radius:8px;font-size:14px;margin-bottom:6px}
.alt{margin-top:16px;font-size:14px;color:#b9b3c7}a{color:#e8845a}.foot{margin-top:22px;padding-top:14px;border-top:1px solid #2e2939;font-size:12px;color:#8f889e}</style></head>
<body><main class="card"><div class="brand"><img src="/favicon.svg" width="32" height="32" alt="">m3DS <b>ai</b>&nbsp;DJ</div>${body}
<div class="foot">Need help? Contact <a href="mailto:meds@m3dsai.com">meds@m3dsai.com</a><br>Based on <a href="https://cdj.floatdown.stream/" rel="noopener">CDJ-3000 In Browser</a> by Dinkum (<a href="/LICENSE">MIT</a>)</div></main></body></html>`;
  return new Response(html, { status, headers: { 'content-type': 'text/html; charset=utf-8', ...SEC, ...extra } });
}
const nextParam = (n) => (typeof n === 'string' && n.startsWith('/') && !n.startsWith('//') && !n.startsWith('/auth/') ? n : '/');
function loginForm(err = '', email = '', next = '/') {
  return page('Sign in', `<h1>Sign in</h1>${err ? `<div class="err">${esc(err)}</div>` : ''}<form method="post" action="/auth/login"><input type="hidden" name="next" value="${esc(next)}">
<label for="email">Email</label><input id="email" name="email" type="email" autocomplete="email" required maxlength="254" value="${esc(email)}">
<label for="password">Password</label><input id="password" name="password" type="password" autocomplete="current-password" required maxlength="200">
<button type="submit">Sign in</button></form><div class="alt">New here? <a href="/auth/register">Create an account</a></div>`, err ? 400 : 200);
}
function registerForm(err = '', v = {}) {
  return page('Create account', `<h1>Create your account</h1>${err ? `<div class="err">${esc(err)}</div>` : ''}<form method="post" action="/auth/register">
<label for="full_name">Full name *</label><input id="full_name" name="full_name" required maxlength="120" autocomplete="name" value="${esc(v.full_name)}">
<label for="email">Email *</label><input id="email" name="email" type="email" required maxlength="254" autocomplete="email" value="${esc(v.email)}">
<label for="phone">Phone (optional)</label><input id="phone" name="phone" type="tel" maxlength="32" autocomplete="tel" value="${esc(v.phone)}">
<label for="password">Password * (min 10 characters)</label><input id="password" name="password" type="password" required minlength="10" maxlength="200" autocomplete="new-password">
<button type="submit">Create account</button></form><div class="alt">Already registered? <a href="/auth/login">Sign in</a></div>`, err ? 400 : 200);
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
async function currentUser(req, env) {
  const tok = cookieOf(req); if (!tok) return null;
  const row = await env.DB.prepare('SELECT u.id, u.email, u.full_name, s.expires_at FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.id_hash = ?').bind(await sha(tok)).first();
  if (!row || row.expires_at < Math.floor(Date.now() / 1000)) return null;
  return row;
}
async function startSession(env, userId, location) {
  const tok = b64(rand(32)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  await env.DB.prepare('INSERT INTO sessions (id_hash, user_id, expires_at) VALUES (?, ?, ?)').bind(await sha(tok), userId, Math.floor(Date.now() / 1000) + SESSION_TTL).run();
  return new Response(null, { status: 303, headers: { location, ...SEC, 'set-cookie': `${COOKIE}=${tok}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${SESSION_TTL}` } });
}
const sameOrigin = (req, url) => { const o = req.headers.get('origin'); return !o || o === url.origin; };

async function pushToCrm(env, user) {
  const log = (status, detail) => env.DB.prepare('INSERT INTO crm_push_log (user_id, status, detail) VALUES (?, ?, ?)').bind(user.id, status, String(detail).slice(0, 500)).run();
  try {
    if (!env.CRM_API_KEY || !env.CRM_BUSINESS_ID) { console.log('crm_push skipped: CRM_API_KEY/CRM_BUSINESS_ID not configured'); return log('skipped', 'not configured'); }
    const res = await fetch(`${env.CRM_BASE}/platform/api/businesses/${encodeURIComponent(env.CRM_BUSINESS_ID)}/contacts`, {
      method: 'POST',
      headers: { authorization: `Bearer ${env.CRM_API_KEY}`, 'content-type': 'application/json' },
      body: JSON.stringify({ displayName: user.full_name, email: user.email, phone: user.phone || undefined, source: 'cdj3000', acquisitionSource: 'Website', tags: ['cdj3000'], metadata: { tags: ['cdj3000'], signup: 'cdj3000.m3dsai.com' } }),
    });
    const text = await res.text();
    if (!res.ok) { console.error('crm_push failed', res.status, text.slice(0, 200)); return log('failed', `${res.status} ${text.slice(0, 200)}`); }
    let id = null; try { const j = JSON.parse(text); id = j?.data?.id || j?.id || j?.contact?.id || null; } catch {}
    if (id) await env.DB.prepare('UPDATE users SET crm_contact_id = ? WHERE id = ?').bind(id, user.id).run();
    return log('ok', id || 'created');
  } catch (e) { console.error('crm_push error', e?.message); return log('error', e?.message || e); }
}

export default {
  async fetch(req, env, ctx) {
    const url = new URL(req.url);
    const p = url.pathname;
    const ip = req.headers.get('cf-connecting-ip') || 'unknown';
    if (PUBLIC.has(p)) return env.ASSETS.fetch(req);

    if (p === '/auth/login') {
      if (req.method === 'GET') return loginForm('', '', nextParam(url.searchParams.get('next')));
      if (req.method !== 'POST' || !sameOrigin(req, url)) return new Response('Forbidden', { status: 403 });
      if (await limited(env, `login:${ip}`, 10, 900)) return page('Slow down', '<h1>Too many attempts</h1><p>Please wait 15 minutes and try again.</p>', 429);
      const f = await req.formData();
      const email = String(f.get('email') || '').trim().toLowerCase().slice(0, 254);
      const pw = String(f.get('password') || '').slice(0, 200);
      const next = nextParam(String(f.get('next') || '/'));
      const u = await env.DB.prepare('SELECT id, pw_hash, pw_salt, pw_iter FROM users WHERE email = ?').bind(email).first();
      const ok = u ? safeEq(await pbkdf2(pw, u.pw_salt, u.pw_iter), u.pw_hash) : (await pbkdf2(pw, 'AAAAAAAAAAAAAAAAAAAAAA==', ITER), false);
      if (!ok) return loginForm('Email or password is incorrect.', email, next);
      return startSession(env, u.id, next);
    }
    if (p === '/auth/register') {
      if (req.method === 'GET') return registerForm();
      if (req.method !== 'POST' || !sameOrigin(req, url)) return new Response('Forbidden', { status: 403 });
      if (await limited(env, `register:${ip}`, 5, 3600)) return page('Slow down', '<h1>Too many sign-ups</h1><p>Please try again later.</p>', 429);
      const f = await req.formData();
      const v = { full_name: String(f.get('full_name') || '').trim().replace(/\s+/g, ' '), email: String(f.get('email') || '').trim().toLowerCase(), phone: String(f.get('phone') || '').trim() };
      const pw = String(f.get('password') || '');
      if (v.full_name.length < 2 || v.full_name.length > 120 || /[<>]/.test(v.full_name)) return registerForm('Please enter your full name (2–120 characters).', v);
      if (v.email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v.email)) return registerForm('Please enter a valid email address.', v);
      if (v.phone && !/^\+?[0-9 ()\-.]{6,32}$/.test(v.phone)) return registerForm('Phone can only contain digits, spaces and + ( ) - .', v);
      if (pw.length < 10 || pw.length > 200) return registerForm('Password must be 10–200 characters.', v);
      if (await env.DB.prepare('SELECT 1 FROM users WHERE email = ?').bind(v.email).first()) return registerForm('That email is already registered. Please sign in.', v);
      const salt = b64(rand(16));
      const user = { id: `usr_${crypto.randomUUID()}`, ...v };
      await env.DB.prepare('INSERT INTO users (id, email, full_name, phone, pw_hash, pw_salt, pw_iter) VALUES (?, ?, ?, ?, ?, ?, ?)').bind(user.id, v.email, v.full_name, v.phone || null, await pbkdf2(pw, salt, ITER), salt, ITER).run();
      ctx.waitUntil(pushToCrm(env, user));
      return startSession(env, user.id, '/');
    }
    if (p === '/auth/logout') {
      const tok = cookieOf(req);
      if (tok) await env.DB.prepare('DELETE FROM sessions WHERE id_hash = ?').bind(await sha(tok)).run();
      return new Response(null, { status: 303, headers: { location: '/auth/login', ...SEC, 'set-cookie': `${COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0` } });
    }
    if (p.startsWith('/auth/')) return new Response('Not found', { status: 404 });

    const user = await currentUser(req, env);
    if (!user) {
      if (req.method === 'GET' && (req.headers.get('accept') || '').includes('text/html')) return Response.redirect(`${url.origin}/auth/login?next=${encodeURIComponent(p + url.search)}`, 302);
      return new Response(null, { status: 302, headers: { location: '/auth/login', ...SEC } });
    }
    const res = await env.ASSETS.fetch(req);
    const out = new Response(res.body, res);
    out.headers.set('cache-control', 'private, no-cache');
    return out;
  },
};
