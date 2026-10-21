// Copyright (c) 2026 M3DS AI. All rights reserved. See LICENSE.
// Multiplayer (B2B) room (browser extra, owner-approved 21 Oct 2026): one SQLite-backed
// Durable Object per room code. WebSocket Hibernation API (an idle room costs no
// duration). It holds who is in the room, which deck each person has claimed and who
// hosts; it relays the shared DJM-A9 mixer state, deck control events (only from the
// person who holds that deck: the server refuses the other deck) and WebRTC signalling
// (addressed to one person). No music passes through it, and it stores only the host's
// user id while the room is open. LINK_BUDGET exists but is off, as for the LINK relay.
import { DurableObject } from 'cloudflare:workers';

export const MP_MAX_SOCKETS = 6;
export const MP_MAX_BYTES = 16384;            // SDP offers are a few KB
export const MP_RATE = { perSecond: 40, burst: 80 };
export const MP_TIMEOUT_MS = 45000;            // no message (pings every 10 s) -> released
import { mpDecide } from './mp-rules.js';
export { mpDecide };

export class MpRoom extends DurableObject {
  people() { return this.ctx.getWebSockets().map((ws) => ({ ws, a: ws.deserializeAttachment() || {} })); }
  roster() { return this.people().map(({ a }) => ({ uid: a.uid, name: a.name, deck: a.deck || null, host: Boolean(a.host) })); }
  broadcastRoster() { const msg = JSON.stringify({ t: 'roster', people: this.roster() }); for (const ws of this.ctx.getWebSockets()) { try { ws.send(msg); } catch {} } }

  async fetch(req) {
    if ((req.headers.get('upgrade') || '').toLowerCase() !== 'websocket') return new Response('Expected WebSocket', { status: 426 });
    const uid = req.headers.get('x-mp-uid'); const name = (req.headers.get('x-mp-name') || '').slice(0, 80);
    if (!uid) return new Response('no user', { status: 400 });
    // Same user again (new tab / reconnect): the old socket goes, the claim is released.
    for (const { ws, a } of this.people()) if (a.uid === uid) { try { ws.close(4004, 'joined from another tab'); } catch {} }
    const live = this.people().filter(({ a }) => a.uid !== uid);
    if (live.length >= MP_MAX_SOCKETS) return new Response('Room full', { status: 429 });
    let host = await this.ctx.storage.get('host');
    if (!host || !live.some(({ a }) => a.uid === host)) { host = uid; await this.ctx.storage.put('host', host); }
    const { 0: client, 1: server } = new WebSocketPair();
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({ uid, name, deck: null, host: host === uid, tokens: MP_RATE.burst, at: Date.now(), seen: Date.now() });
    // Re-mark host flags (a reconnecting host keeps the role).
    for (const { ws, a } of this.people()) { a.host = a.uid === host; ws.serializeAttachment(a); }
    await this.ctx.storage.setAlarm(Date.now() + MP_TIMEOUT_MS);
    queueMicrotask(() => this.broadcastRoster());
    return new Response(null, { status: 101, webSocket: client });
  }

  async alarm() {
    const now = Date.now(); let changed = false;
    for (const { ws, a } of this.people()) if (now - (a.seen || 0) > MP_TIMEOUT_MS) { try { ws.close(4005, 'timed out'); } catch {} changed = true; }
    if (changed) this.broadcastRoster();
    if (this.ctx.getWebSockets().length) await this.ctx.storage.setAlarm(now + MP_TIMEOUT_MS);
    else await this.ctx.storage.deleteAll();
  }

  async webSocketMessage(ws, data) {
    if (typeof data !== 'string' || data.length > MP_MAX_BYTES) { ws.close(1009, 'message too large'); return; }
    const a = ws.deserializeAttachment() || {}; const now = Date.now();
    a.tokens = Math.min(MP_RATE.burst, (a.tokens ?? MP_RATE.burst) + ((now - (a.at || now)) / 1000) * MP_RATE.perSecond); a.at = now; a.seen = now;
    if (a.tokens < 1) { ws.serializeAttachment(a); return; }
    a.tokens -= 1; ws.serializeAttachment(a);
    let msg; try { msg = JSON.parse(data); } catch { ws.send(JSON.stringify({ t: 'error', code: 'bad_json' })); return; }
    const others = this.people().filter((p) => p.ws !== ws).map(({ a: o }) => ({ uid: o.uid, deck: o.deck }));
    const d = mpDecide(msg, a, others);
    if (d.reject) { ws.send(JSON.stringify({ t: 'error', code: d.reject, ref: msg && msg.t })); return; }
    if (d.roster) { ws.send(JSON.stringify({ t: 'welcome', uid: a.uid, host: Boolean(a.host) })); this.broadcastRoster(); return; }
    if (d.pong) { ws.send(JSON.stringify({ t: 'pong', sent: msg.sent })); return; }
    if ('claim' in d) { a.deck = d.claim; ws.serializeAttachment(a); this.broadcastRoster(); return; }
    if (d.kick) { for (const p of this.people()) if (p.a.uid === d.kick) { try { p.ws.close(4003, 'removed by the host'); } catch {} } this.broadcastRoster(); return; }
    const out = JSON.stringify({ ...msg, from: a.uid });
    for (const p of this.people()) {
      if (p.ws === ws) continue;
      if (d.relay !== 'all' && p.a.uid !== d.relay) continue;
      try { p.ws.send(out); } catch {}
    }
  }

  async webSocketClose(ws, code) {
    try { ws.close(code === 1005 ? 1000 : code, 'bye'); } catch {}
    const rest = this.people().filter((p) => p.ws !== ws);
    const host = await this.ctx.storage.get('host');
    if (rest.length && !rest.some(({ a }) => a.uid === host)) {
      const next = rest[0]; await this.ctx.storage.put('host', next.a.uid);
      for (const { ws: s, a } of rest) { a.host = a.uid === next.a.uid; s.serializeAttachment(a); }
    }
    const msg = JSON.stringify({ t: 'roster', people: rest.map(({ a }) => ({ uid: a.uid, name: a.name, deck: a.deck || null, host: Boolean(a.host) })) });
    for (const { ws: s } of rest) { try { s.send(msg); } catch {} }
  }
  async webSocketError(ws) { try { ws.close(1011, 'error'); } catch {} }
}
