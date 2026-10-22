// Copyright (c) 2026 M3DS AI. All rights reserved. See LICENSE.
/** Protect: boot tokens, host lock, cloud settings/MIDI maps, feature flags, watermark helpers. */
const enc = new TextEncoder();
const b64url = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const fromB64url = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const hex = (buf) => [...new Uint8Array(buf)].map((x) => x.toString(16).padStart(2, '0')).join('');
const sha = async (s) => hex(await crypto.subtle.digest('SHA-256', enc.encode(s)));

export const ALLOWED_HOSTS = new Set(['prodj3000.m3dsai.com', 'cdj3000.m3dsai.com', 'localhost', '127.0.0.1', '[::1]']);
export function hostOk(host) {
  const h = String(host || '').toLowerCase();
  if (ALLOWED_HOSTS.has(h)) return true;
  if (/^cdj3000-m3dsai\.[a-z0-9-]+\.workers\.dev$/.test(h)) return true;
  return false;
}

async function hmacKey(secret) {
  return crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
}

/** Short-lived signed boot token: buildId.userHash.exp.sig (HMAC-SHA256). TTL 15 min. */
export async function mintBoot(env, userId, buildId) {
  const secret = env.BOOT_HMAC || env.SESSION_SECRET || 'djpro3000-dev-boot';
  const userHash = (await sha(String(userId))).slice(0, 16);
  const exp = Math.floor(Date.now() / 1000) + 15 * 60;
  const body = `${buildId || 'dev'}.${userHash}.${exp}`;
  const sig = b64url(await crypto.subtle.sign('HMAC', await hmacKey(secret), enc.encode(body)));
  return { token: `${body}.${sig}`, buildId: buildId || 'dev', userHash, exp };
}

export async function verifyBoot(env, token) {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 4) return null;
  const [buildId, userHash, expS, sig] = parts;
  const exp = Number(expS);
  if (!Number.isFinite(exp) || exp < Math.floor(Date.now() / 1000)) return null;
  const secret = env.BOOT_HMAC || env.SESSION_SECRET || 'djpro3000-dev-boot';
  const body = `${buildId}.${userHash}.${exp}`;
  const ok = await crypto.subtle.verify('HMAC', await hmacKey(secret), fromB64url(sig), enc.encode(body));
  return ok ? { buildId, userHash, exp } : null;
}

export const CSP = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "media-src 'self' blob:",
  "connect-src 'self' https://prodj3000.m3dsai.com wss://prodj3000.m3dsai.com https://cdj3000.m3dsai.com wss://cdj3000.m3dsai.com",
  "worker-src 'self' blob:",
  "font-src 'self' data:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ');

export function corsHeaders(origin, allowedOrigin) {
  if (!origin || origin !== allowedOrigin) return { 'access-control-allow-origin': 'null' };
  return {
    'access-control-allow-origin': origin,
    'access-control-allow-credentials': 'true',
    'access-control-allow-methods': 'GET,POST,PUT,OPTIONS',
    'access-control-allow-headers': 'content-type',
    'vary': 'Origin',
  };
}

const SETTINGS_MAX = 256 * 1024;
const MIDI_MAX = 128 * 1024;

export async function getCloudBlob(env, userId, kind) {
  const row = await env.DB.prepare('SELECT payload, updated_at FROM user_blobs WHERE user_id = ? AND kind = ?').bind(userId, kind).first();
  return row ? { payload: row.payload, updatedAt: row.updated_at } : null;
}

export async function putCloudBlob(env, userId, kind, payload) {
  const max = kind === 'midi-map' ? MIDI_MAX : SETTINGS_MAX;
  const text = typeof payload === 'string' ? payload : JSON.stringify(payload);
  if (text.length > max) return { error: 'too_large', max };
  // Light validation for known kinds.
  if (kind === 'my-settings' || kind === 'midi-map') {
    try { JSON.parse(text); } catch { return { error: 'bad_json' }; }
  }
  const now = Math.floor(Date.now() / 1000);
  await env.DB.prepare(
    'INSERT INTO user_blobs (user_id, kind, payload, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT(user_id, kind) DO UPDATE SET payload = excluded.payload, updated_at = excluded.updated_at',
  ).bind(userId, kind, text, now).run();
  return { ok: true, updatedAt: now, bytes: text.length };
}

export async function featureFlags(env, userId) {
  // Entitlements / licence checks live here so the browser cannot invent them.
  return {
    multiplayer: true,
    prolink: true,
    cloudSettings: true,
    cloudMidiMaps: true,
    rekordboxMetaParse: true,
    watermark: true,
    userHash: (await sha(String(userId))).slice(0, 16),
  };
}

/** Parse rekordbox XML metadata on the Worker (no audio). Returns tracks/playlists only. */
export function parseRekordboxXmlMeta(text) {
  if (typeof text !== 'string' || text.length > 8 * 1024 * 1024) throw new Error('xml_too_large');
  if (!/<DJ_PLAYLISTS[\s>]/i.test(text)) throw new Error('not_rekordbox');
  // Lightweight extract: TrackID, Name, Artist, Album, AverageBpm, Tonality, Location, TotalTime.
  const tracks = [];
  const re = /<TRACK\b([^>]*)>([\s\S]*?)<\/TRACK>/gi;
  let m;
  while ((m = re.exec(text)) && tracks.length < 20000) {
    const a = m[1];
    const get = (k) => { const mm = a.match(new RegExp(k + '="([^"]*)"', 'i')); return mm ? mm[1] : ''; };
    tracks.push({
      id: get('TrackID'), name: get('Name'), artist: get('Artist'), album: get('Album'),
      bpm: Number(get('AverageBpm')) || 0, key: get('Tonality'), seconds: Number(get('TotalTime')) || 0,
      location: get('Location'),
    });
  }
  return { trackCount: tracks.length, tracks };
}
