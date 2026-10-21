// Copyright (c) 2026 M3DS AI. All rights reserved. See LICENSE.
// PRO DJ LINK relay (browser extra, owner-approved): one SQLite-backed Durable Object per
// link room fans WebSocket messages out to the other sockets in the room, using the
// WebSocket Hibernation API so an idle room costs no duration. Rooms write nothing to
// storage (no personal data); a single LinkBudget object keeps only a daily usage counter.
//
// Daily budget (owner: at most ~10% of the account's monthly Durable Object allowance,
// which other workers share). Paid-plan allowance: 1,000,000 requests + 400,000 GB-s / month.
//   requests: 10% = 100,000 / month ≈ 3,333 / day -> cap 3,000 billed requests / day
//   duration: 10% = 40,000 GB-s / month ≈ 1,333 GB-s / day; a DO is billed at 128 MB
//             (0.125 GB), so ≤ 10,666 s/day. We count every second a room has a socket
//             open as if it were billed (hibernation makes the real figure far lower)
//             -> cap 10,000 room-seconds / day (= 1,250 GB-s worst case).
// Billed units counted: each WebSocket connection (1), each relayed inbound message
// (1/20, Cloudflare's WebSocket ratio), each call to the budget counter (1).
import { DurableObject } from 'cloudflare:workers';

export const LINK_MAX_SOCKETS = 6;
export const LINK_MAX_BYTES = 2048;
export const LINK_RATE = { perSecond: 25, burst: 50 };
// OFF (owner 2026-10-21 03:49 WIB: unlimited for now, small overage accepted). Switch on by
// setting LINK_BUDGET_ENABLED = true; the cap numbers below are the budgeted values.
export const LINK_BUDGET_ENABLED = false;
export const LINK_DAILY_CAP = { units: 3000, roomSeconds: 10000 };
export const LINK_ROOM_MAX_MS = 2 * 60 * 60 * 1000;   // a room lives at most 2 h
export const LINK_IDLE_MS = 15 * 60 * 1000;           // closed after 15 min with no deck playing
export const LINK_REPORT = { everyMs: 120000, everyMessages: 800 };
export const LINK_LIMIT_CODE = 4000;
export const LINK_LIMIT_TEXT = 'daily link limit reached, resets 00:00 UTC';
export const utcDay = (t = Date.now()) => new Date(t).toISOString().slice(0, 10);

/** One per account: today's counted usage. `cap` overridable for tests only. */
export class LinkBudget extends DurableObject {
  async add(units, roomSeconds, cap = LINK_DAILY_CAP) {
    const day = utcDay();
    let s = (await this.ctx.storage.get('usage')) || { day, units: 0, roomSeconds: 0 };
    if (s.day !== day) s = { day, units: 0, roomSeconds: 0 };
    s.units += units + 1;            // +1: this counter call is itself a billed request
    s.roomSeconds += roomSeconds;
    await this.ctx.storage.put('usage', s);
    return { day, ok: s.units < cap.units && s.roomSeconds < cap.roomSeconds, units: s.units, roomSeconds: s.roomSeconds };
  }
}

export class LinkRoom extends DurableObject {
  budget() { return this.env.LINK_BUDGET.get(this.env.LINK_BUDGET.idFromName('daily')); }
  cap() { return this.env.LINK_TEST_CAP ? JSON.parse(this.env.LINK_TEST_CAP) : LINK_DAILY_CAP; }

  // Room-wide bookkeeping lives in the socket attachments so it survives hibernation.
  roomInfo() {
    let born = Infinity, reported = 0, played = 0;
    for (const ws of this.ctx.getWebSockets()) { const a = ws.deserializeAttachment() || {}; born = Math.min(born, a.born || Infinity); reported = Math.max(reported, a.reported || 0); played = Math.max(played, a.played || 0); }
    return { born, reported, played };
  }

  /** Report unreported usage (messages/20 + room-seconds since last report); close all if over. */
  async report(extraUnits = 0) {
    if (!LINK_BUDGET_ENABLED && !this.env.LINK_TEST_CAP) return { ok: true, day: utcDay() };
    const now = Date.now(); const info = this.roomInfo();
    let messages = 0;
    for (const ws of this.ctx.getWebSockets()) { const a = ws.deserializeAttachment() || {}; messages += a.unreported || 0; a.unreported = 0; a.reported = now; ws.serializeAttachment(a); }
    const since = info.reported || info.born || now;
    const seconds = this.ctx.getWebSockets().length ? Math.max(0, (now - since) / 1000) : 0;
    const r = await this.budget().add(extraUnits + messages / 20, seconds, this.cap());
    if (!r.ok) this.closeAll(LINK_LIMIT_CODE, LINK_LIMIT_TEXT);
    return r;
  }

  closeAll(code, reason) { for (const ws of this.ctx.getWebSockets()) { try { ws.close(code, reason); } catch { /* closed */ } } }

  async fetch(req) {
    if ((req.headers.get('upgrade') || '').toLowerCase() !== 'websocket') return new Response('Expected WebSocket', { status: 426 });
    if (this.ctx.getWebSockets().length >= LINK_MAX_SOCKETS) return new Response('Link room full', { status: 429 });
    // +1 for this connection request; also settles the room's pending usage.
    const r = await this.report(1);
    if (!r.ok) return new Response(LINK_LIMIT_TEXT, { status: 503, headers: { 'x-link-limit': r.day } });
    const { 0: client, 1: server } = new WebSocketPair();
    this.ctx.acceptWebSocket(server);
    const now = Date.now(); const info = this.roomInfo();
    server.serializeAttachment({ tokens: LINK_RATE.burst, at: now, born: Math.min(info.born, now), reported: now, played: info.played || now, unreported: 0 });
    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws, data) {
    const size = typeof data === 'string' ? data.length : data.byteLength;
    if (typeof data !== 'string' || size > LINK_MAX_BYTES) { ws.close(1009, 'message too large'); return; }
    const a = ws.deserializeAttachment() || { tokens: LINK_RATE.burst, at: Date.now(), unreported: 0 };
    const now = Date.now();
    a.unreported = (a.unreported || 0) + 1;
    a.tokens = Math.min(LINK_RATE.burst, a.tokens + ((now - a.at) / 1000) * LINK_RATE.perSecond); a.at = now;
    if (a.tokens < 1) { a.tokens -= 1; ws.serializeAttachment(a); if (a.tokens < -LINK_RATE.burst) ws.close(1008, 'rate limit'); return; }
    a.tokens -= 1;
    if (data.includes('"playing":true')) a.played = now;
    ws.serializeAttachment(a);
    const info = this.roomInfo();
    if (now - info.born > LINK_ROOM_MAX_MS) { await this.report(); this.closeAll(4001, 'link room reached its 2 h limit; join again'); return; }
    if (now - info.played > LINK_IDLE_MS) { await this.report(); this.closeAll(4002, 'link idle (no deck playing for 15 min)'); return; }
    let pending = 0; for (const s of this.ctx.getWebSockets()) pending += (s.deserializeAttachment() || {}).unreported || 0;
    if (pending >= LINK_REPORT.everyMessages || now - info.reported >= LINK_REPORT.everyMs) { const r = await this.report(); if (!r.ok) return; }
    // Latency probe: answered to the sender only, never relayed.
    if (data.startsWith('{"t":"ping"')) { ws.send(data.replace('"ping"', '"pong"')); return; }
    for (const peer of this.ctx.getWebSockets()) if (peer !== ws) { try { peer.send(data); } catch { /* closing */ } }
  }

  async webSocketClose(ws, code) {
    try { ws.close(code === 1005 ? 1000 : code, 'bye'); } catch { /* closed */ }
    // Last socket out: settle the room's usage so nothing goes uncounted.
    if (this.ctx.getWebSockets().filter((s) => s !== ws).length === 0) await this.report().catch(() => {});
  }
  async webSocketError(ws) { try { ws.close(1011, 'error'); } catch { /* closed */ } }
}
