// Copyright (c) 2026 M3DS AI. All rights reserved. See LICENSE.
/** Cloud sync for MY SETTINGS and MIDI maps (metadata only; never uploads audio). */
async function req(path, { method = 'GET', body } = {}) {
  const r = await fetch(path, {
    method, credentials: 'same-origin', cache: 'no-store',
    headers: body ? { 'content-type': 'application/json' } : undefined,
    body: body == null ? undefined : (typeof body === 'string' ? body : JSON.stringify(body)),
  });
  if (!r.ok) throw new Error('cloud_' + r.status);
  return r.json();
}
export const cloudFlags = () => req('/api/flags');
export const loadCloudSettings = () => req('/api/cloud/settings');
export const saveCloudSettings = (payload) => req('/api/cloud/settings', { method: 'PUT', body: payload });
export const loadCloudMidiMap = () => req('/api/cloud/midi-map');
export const saveCloudMidiMap = (payload) => req('/api/cloud/midi-map', { method: 'PUT', body: payload });
export async function parseRekordboxMetaOnServer(text) {
  if (/^(localhost|127\.0\.0\.1)$/.test(location.hostname) || globalThis.__DJ_SKIP_BOOT === 1) return null;
  try { return await req('/api/rekordbox/meta', { method: 'POST', body: text }); } catch { return null; }
}
