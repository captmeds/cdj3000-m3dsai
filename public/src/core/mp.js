// Copyright (c) 2026 M3DS AI. All rights reserved. See LICENSE.
/**
 * Multiplayer (B2B) mode (browser extra): two signed-in DJs share one DJM-A9. Each
 * claims a deck; the mixer state is shared live through a room on the server; the
 * host renders the final mix. This module is the model: the room client, the mixer
 * snapshot/patch and the deck-event codec. No DOM, no audio (see ui/mp-panel.js).
 */
import { makeLinkCode, normaliseLinkCode } from './prolink.js';
import { BEAT_FX_TYPES } from './fx.js';

export const MP_PING_MS = 5000;
export const makeRoomCode = makeLinkCode;
export const normaliseRoomCode = (v) => { const c = normaliseLinkCode(v); return c && c !== 'me' ? c : null; };
export const roomLink = (origin, code) => `${origin}/?mp=${code}`;

const r3 = (v) => Math.round(Number(v) * 1000) / 1000;

/** The shared mixer state as flat keys (faders, EQ, trim, crossfader, CH SELECT, Beat FX, Color FX, cue). */
export function mixerSnapshot(mixer) {
  const s = {};
  mixer.channels.forEach((c, i) => {
    s[`c${i}.fader`] = r3(c.fader); s[`c${i}.trim`] = r3(c.trimDb);
    for (const b of ['high', 'mid', 'low']) s[`c${i}.${b}`] = r3(c.eq[b]);
    s[`c${i}.color`] = r3(c.colorFx); s[`c${i}.cueA`] = Boolean(c.cueA); s[`c${i}.cueB`] = Boolean(c.cueB);
    s[`c${i}.xf`] = c.crossfaderAssign;
  });
  s.crossfader = r3(mixer.crossfader); s.master = r3(mixer.masterLevel);
  s.colorType = mixer.colorFxType; s.colorOn = Boolean(mixer.colorFxEnabled); s.colorParam = r3(mixer.colorFxParameter);
  const fx = mixer.beatFx;
  if (fx) { s.fxType = fx.type; s.fxOn = Boolean(fx.active); s.fxCh = fx.channel; s.fxLevel = r3(fx.level); }
  return s;
}

export function diffSnapshot(prev, next) {
  const out = {}; let n = 0;
  for (const [k, v] of Object.entries(next)) if (!prev || prev[k] !== v) { out[k] = v; n += 1; }
  return n ? out : null;
}

/** Apply a patch through the mixer's own setters (each validates its value). */
export function applyMixerPatch(mixer, patch) {
  for (const [k, v] of Object.entries(patch || {})) {
    const m = /^c(\d)\.(\w+)$/.exec(k);
    if (m) {
      const c = mixer.channels[Number(m[1])]; if (!c) continue;
      const f = m[2];
      if (f === 'fader') c.setFader(Number(v)); else if (f === 'trim') c.setTrimDb(Number(v));
      else if (['high', 'mid', 'low'].includes(f)) c.setEq(f, Number(v));
      else if (f === 'color') c.setColorFx(Number(v));
      else if (f === 'cueA' || f === 'cueB') c.setCueFor(f.slice(3), Boolean(v));
      else if (f === 'xf') c.setCrossfaderAssign(String(v));
      continue;
    }
    if (k === 'crossfader') mixer.setCrossfader(Number(v));
    else if (k === 'master') mixer.setMasterLevel(Number(v));
    else if (k === 'colorType' && typeof v === 'string') { if (mixer.colorFxType !== v || !mixer.colorFxEnabled) mixer.setColorFxType(v); }
    else if (k === 'colorOn') { if (!v) mixer.colorFxEnabled = false; }
    else if (k === 'colorParam') mixer.setColorFxParameter(Number(v));
    else if (mixer.beatFx) {
      const fx = mixer.beatFx;
      if (k === 'fxType' && BEAT_FX_TYPES.includes(v)) fx.type = v;
      else if (k === 'fxOn' && Boolean(v) !== Boolean(fx.active)) fx.toggle();
      else if (k === 'fxCh') fx.setChannel(v);
      else if (k === 'fxLevel') fx.setLevel(Number(v));
    }
  }
}

/** Deck control events a guest sends to the host (used when the host plays that deck). */
export const DECK_ACTIONS = ['play', 'pause', 'cue', 'cueUp', 'tempo', 'sync', 'load', 'seek'];
export function applyDeckEvent(deck, ev) {
  if (!deck || !ev || !DECK_ACTIONS.includes(ev.action)) return false;
  switch (ev.action) {
    case 'play': if (!deck.playing) deck.togglePlay(); return true;
    case 'pause': if (deck.playing) deck.togglePlay(); return true;
    case 'cue': deck.cueDown(); return true;
    case 'cueUp': deck.cueUp(); return true;
    case 'tempo': deck.tempo.setSlider(Math.max(-1, Math.min(1, Number(ev.value) || 0))); return true;
    case 'sync': if (Boolean(deck.sync) !== Boolean(ev.value) && deck.toggleSync) deck.toggleSync(); return true;
    case 'seek': if (Number.isFinite(Number(ev.value))) deck.seek(Number(ev.value)); return true;
    default: return false;
  }
}

/** The room connection: roster, claims, ping, mixer sync. */
export class MpClient {
  constructor(code, { url, WebSocketImpl = globalThis.WebSocket, now = () => Date.now(), mixer = null } = {}) {
    this.code = code; this.url = url; this.WS = WebSocketImpl; this.now = now; this.mixer = mixer;
    this.people = []; this.me = null; this.host = false; this.state = 'idle'; this.rttMs = null; this.error = '';
    this.last = null; this.applying = false; this.handlers = {};
  }
  on(type, fn) { (this.handlers[type] ||= []).push(fn); return this; }
  emit(type, msg) { for (const fn of this.handlers[type] || []) fn(msg); }
  open() {
    if(this.ws&&[0,1].includes(this.ws.readyState))return this.ws;
    clearInterval(this.pinger);this.last=null;this.lastSentAt=undefined;this.error='';
    if (!this.WS) { this.state = 'unsupported'; return null; }
    this.state = 'connecting';
    const ws = new this.WS(this.url); this.ws = ws;
    ws.onopen = () => { if(this.ws!==ws)return;this.receivedAt=this.now();this.awaitingPing=false;this.state = 'open'; this.send({ t: 'hello' }); this.ping(); this.pinger = setInterval(() => this.ping(), MP_PING_MS); this.emit('status'); };
    ws.onmessage = (e) => {if(this.ws!==ws)return;this.receivedAt=this.now();this.awaitingPing=false;this.receive(e.data);};
    ws.onclose = (e) => {if(this.ws!==ws)return;const wasHost=this.host;clearInterval(this.pinger);this.ws=null;this.awaitingPing=false;this.people=[];this.me=null;this.host=false;this.rttMs=null;this.last=null;this.lastSentAt=undefined;this.state = 'closed'; this.error = e && e.reason ? e.reason : this.error;this.emit('disconnect',{wasHost});this.emit('roster',{people:[]}); this.emit('status'); };
    ws.onerror = () => {if(this.ws!==ws)return;this.error = 'could not reach the room (sign in, or check the connection)';this.emit('status'); };
    return ws;
  }
  close() { clearInterval(this.pinger);const ws=this.ws;this.ws=null;if(ws)try{ws.close(1000,'leave');}catch{}this.people=[];this.me=null;this.host=false;this.last=null;this.lastSentAt=undefined;this.state = 'closed'; this.emit('status'); }
  send(msg) { if (this.ws && this.ws.readyState === 1) { this.ws.send(JSON.stringify(msg)); return true; } return false; }
  ping() {const now=this.now();if(this.state==='open'&&this.awaitingPing&&now-this.pingSentAt>20000){this.ws?.close(4000,'connection timed out');return;}if(this.send({t:'ping',sent:now})&&!this.awaitingPing){this.awaitingPing=true;this.pingSentAt=now;}}
  claim(deck) { return this.send({ t: 'claim', deck }); }
  release() { return this.send({ t: 'release' }); }
  kick(uid) { return this.send({ t: 'kick', uid }); }
  myDeck() { const p = this.people.find((x) => x.uid === this.me); return p ? p.deck : null; }
  hostUid() { const p = this.people.find((x) => x.host); return p ? p.uid : null; }
  receive(raw) {
    let msg; try { msg = JSON.parse(raw); } catch { return; }
    if (msg.t === 'pong') { this.rttMs = this.now() - msg.sent; this.emit('status'); return; }
    if (msg.t === 'welcome') { this.me = msg.uid; this.host = msg.host; this.emit('status'); return; }
    if (msg.t === 'roster') { this.people = msg.people || []; const me = this.people.find((p) => p.uid === this.me); this.host = Boolean(me && me.host); this.emit('roster', msg); this.emit('status'); return; }
    if (msg.t === 'error') { this.error = msg.code; this.emit('error', msg); this.emit('status'); return; }
    if (msg.t === 'mixer' && this.mixer) { this.applying = true; applyMixerPatch(this.mixer, msg.patch); this.last = { ...(this.last || {}), ...msg.patch }; this.applying = false; this.emit('mixer', msg); return; }
    this.emit(msg.t, msg);
  }
  /** The host sends the whole mixer when someone joins, so everyone starts from the same state. */
  sendFull() { if (!this.mixer) return false; this.last = mixerSnapshot(this.mixer); return this.send({ t: 'mixer', patch: this.last, full: true }); }

  /** Call ~10x a second: sends what changed on this side of the shared mixer. */
  syncMixer() {
    if (!this.mixer || this.state !== 'open') return null;
    const now = mixerSnapshot(this.mixer); const patch = diffSnapshot(this.last, now);
    this.last = now;
    if (patch && this.lastSentAt !== undefined) this.send({ t: 'mixer', patch });
    this.lastSentAt = this.now();
    return patch;
  }
}
