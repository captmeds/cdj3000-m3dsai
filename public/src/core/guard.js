// Copyright (c) 2026 M3DS AI. All rights reserved. See LICENSE.
import { WM_MARK, wmProbe } from './watermark.js';
/** Host allow-list and short-lived boot token check. A copied static bundle refuses to start. */
const ALLOWED = new Set([
  'prodj3000.m3dsai.com',
  'cdj3000.m3dsai.com',
  'localhost',
  '127.0.0.1',
  '[::1]',
]);
// Future domains: add here (and to Worker CORS / CSP) before going live.
const EXTRA = (typeof globalThis.__DJ_EXTRA_HOSTS === 'object' && globalThis.__DJ_EXTRA_HOSTS) || [];
for (const h of EXTRA) if (typeof h === 'string' && h) ALLOWED.add(h.toLowerCase());

const hasLoc = () => typeof globalThis.location === 'object' && globalThis.location && typeof globalThis.location.hostname === 'string';

export function hostAllowed(hostname) {
  // Node unit tests have no location; allow so models can be constructed off-host in CI.
  if (hostname == null && !hasLoc()) return true;
  const h = String(hostname ?? globalThis.location.hostname ?? '').toLowerCase();
  if (ALLOWED.has(h)) return true;
  if (/^cdj3000-m3dsai\.[a-z0-9-]+\.workers\.dev$/.test(h)) return true;
  return false;
}

export async function requireBootToken() {
  if (!hostAllowed()) {
    document.documentElement.innerHTML = '<body style="background:#14121c;color:#eaf2ff;font:16px system-ui;padding:40px;text-align:center"><h1>PRODJ3000</h1><p>This copy only runs on the official M3DS AI host.</p></body>';
    throw new Error('host_locked');
  }
  // Local static e2e servers have no Worker; tests set window.__DJ_SKIP_BOOT = 1.
  if (globalThis.__DJ_SKIP_BOOT === 1 || (hasLoc() && /^(localhost|127\.0\.0\.1)$/.test(location.hostname))) {
    return { ok: true, local: true, buildId: globalThis.__DJ_BUILD_ID || 'dev', userHash: 'local' };
  }
  if (!hasLoc()) return { ok: true, local: true, buildId: 'node', userHash: 'node' };
  const r = await fetch('/api/boot', { credentials: 'same-origin', cache: 'no-store' });
  if (!r.ok) {
    document.documentElement.innerHTML = '<body style="background:#14121c;color:#eaf2ff;font:16px system-ui;padding:40px;text-align:center"><h1>PRODJ3000</h1><p>Sign in required.</p><p><a href="/auth/login" style="color:#e8845a">Sign in</a></p></body>';
    throw new Error('boot_denied');
  }
  const j = await r.json();
  if (!j || !j.ok || !j.token) throw new Error('boot_bad');
  globalThis.__DJ_BUILD_ID = j.buildId || globalThis.__DJ_BUILD_ID;
  globalThis.__DJ_USER_HASH = j.userHash;
  globalThis.__DJ_BOOT = j.token;
  return j;
}

export function assertLive(tag) {
  if (!hasLoc()) return true; // Node unit tests
  if (!hostAllowed()) throw new Error('host_locked:' + tag);
  if (globalThis.__DJ_SKIP_BOOT === 1) return true;
  if (/^(localhost|127\.0\.0\.1)$/.test(location.hostname)) return true;
  if (!globalThis.__DJ_BOOT) throw new Error('boot_missing:' + tag);
  return true;
}

export { WM_MARK, wmProbe };
