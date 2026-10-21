// Copyright (c) 2026 M3DS AI. All rights reserved. See LICENSE.
/**
 * PRO DJ LINK between browser tabs (browser extra; CDJ-3000 p.66-67 BEAT SYNC and
 * the sync master, p.13-14 PRO DJ LINK). Each tab of this page on the same computer
 * and browser profile joins one link over a BroadcastChannel: no server, no network,
 * nothing leaves the machine. Each tab is a pair of players with their own player
 * numbers (tab slot s -> players 2s+1 and 2s+2, so up to 3 tabs = players 1-6), one
 * player on the whole link is the tempo master, and a synced deck follows that
 * master's tempo and beat phase wherever it is.
 *
 * Separate computers join the same link through the cdj3000 Worker's relay (LinkRelay
 * below: a WebSocket to a Durable Object room, signed-in users only). Tabs and relay
 * carry the same messages, so one link mixes local tabs and remote devices. Peers are
 * timed by when their message arrived here (not the sender's clock), and a relayed
 * peer's beat is pushed forward by half the measured round trip.
 */
export const PROLINK_CHANNEL = 'cdj3000-prolink';
const STATE_HZ = 10;
const STALE_MS = 1500;
const RELAY_STATE_MS = 400;      // relayed state at 2.5 Hz (keeps the relay inside its daily budget)
const RELAY_PING_MS = 5000;
const RELAY_PHASE_TOLERANCE = 0.05; // beats; network jitter makes the tab tolerance (0.02) too tight
export const LINK_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export function makeLinkCode(random = Math.random) {
  let code = ''; for (let i = 0; i < 6; i += 1) code += LINK_CODE_ALPHABET[Math.floor(random() * LINK_CODE_ALPHABET.length)];
  return code;
}
export function normaliseLinkCode(text) {
  const t = String(text || '').trim().toUpperCase();
  if (t === 'ME') return 'me';
  return new RegExp(`^[${LINK_CODE_ALPHABET}]{6}$`).test(t) ? t : null;
}

/** WebSocket transport to the Worker relay; the same postMessage/onmessage shape as a BroadcastChannel. */
export class LinkRelay {
  constructor(room, { url = null, WebSocketImpl = typeof WebSocket === 'function' ? WebSocket : null, now = () => Date.now() } = {}) {
    this.room = room; this.now = now; this.WS = WebSocketImpl; this.onmessage = null; this.onstatus = null; this.onopen = null;
    this.url = url || (typeof location === 'object' ? `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/link/ws?room=${encodeURIComponent(room)}` : null);
    this.ws = null; this.state = 'idle'; this.message = null; this.opened = false; this.rttMs = null; this.closed = false; this.retry = 0; this.lastState = 0; this.pinger = null;
  }
  open() {
    if (!this.WS || !this.url || this.closed) return;
    this.state = 'connecting'; this.emit();
    const ws = new this.WS(this.url); this.ws = ws;
    ws.onopen = () => { this.opened = true; this.message = null; this.state = 'open'; this.retry = 0; this.emit(); this.ping(); if (this.onopen) this.onopen(); };
    ws.onmessage = (event) => {
      let msg; try { msg = JSON.parse(event.data); } catch { return; }
      if (msg && msg.t === 'pong') { const rtt = this.now() - msg.sent; if (rtt >= 0 && rtt < 5000) this.rttMs = this.rttMs == null ? rtt : this.rttMs * 0.7 + rtt * 0.3; return; }
      if (this.onmessage) this.onmessage({ data: msg, via: 'relay' });
    };
    ws.onclose = (event) => {
      this.ws = null; if (this.closed) return;
      const code = event ? event.code : 0;
      // Daily budget spent (4000), room lifetime (4001) or idle (4002): stop, tabs stay linked.
      if (code >= 4000 && code <= 4002) { this.state = code === 4000 ? 'limit' : 'ended'; this.message = event.reason || null; this.stop(); return; }
      if (!this.opened) { this.probe(); }
      // 1008 (rate) / 4xx-like refusals: stop rather than hammer the relay.
      this.state = code === 1008 ? 'refused' : 'retrying'; this.emit();
      if (this.state === 'refused' || this.retry >= 6) { this.state = 'offline'; this.emit(); return; }
      this.retry += 1; setTimeout(() => this.open(), Math.min(15000, 1000 * 2 ** this.retry));
    };
    ws.onerror = () => {};
    if (!this.pinger && typeof setInterval === 'function') this.pinger = setInterval(() => this.ping(), RELAY_PING_MS);
  }
  stop() { this.closed = true; if (this.pinger) clearInterval(this.pinger); this.pinger = null; this.emit(); }
  /** After a refused connect: ask the Worker (no Durable Object call) whether the daily limit is the reason. */
  probe() {
    if (typeof fetch !== 'function' || !this.url) return;
    fetch(this.url.replace(/^ws/, 'http'), { credentials: 'same-origin' }).then((r) => r.json()).then((j) => {
      if (j && j.limited) { this.state = 'limit'; this.message = j.message; this.stop(); }
    }).catch(() => {});
  }
  ping() { this.raw({ t: 'ping', sent: this.now() }); }
  raw(msg) { if (this.ws && this.ws.readyState === 1) { const text = JSON.stringify(msg); if (text.length <= 2048) this.ws.send(text); } }
  postMessage(msg) {
    if (msg && msg.t === 'state') { const t = this.now(); if (t - this.lastState < RELAY_STATE_MS) return; this.lastState = t; }
    this.raw(msg);
  }
  close() { this.closed = true; if (this.pinger) clearInterval(this.pinger); this.pinger = null; if (this.ws) try { this.ws.close(1000, 'bye'); } catch { /* closed */ } this.ws = null; this.state = 'idle'; this.emit(); }
  emit() { if (this.onstatus) this.onstatus(this.state); }
}

export class ProLink {
  constructor(rig, { channel = null, now = () => Date.now(), id = Math.random().toString(36).slice(2, 10) } = {}) {
    this.rig = rig; this.now = now; this.id = id;
    this.channel = channel; this.enabled = false; this.slot = null;
    this.peers = new Map();  // tab id -> { slot, decks, at }
    this.master = null;      // { tab, player, claimedAt }
    this.lastSent = 0; this.lastMasterDeck = null;
    this.relay = null;
  }

  /** Join a relay room (link code or 'me') so other devices share this link. */
  connectRelay(room, options = {}) {
    this.disconnectRelay();
    const relay = new LinkRelay(room, options);
    relay.onmessage = (event) => this.receive(event.data, 'relay');
    // On (re)connect: say hello and re-announce a master held here, keeping its claim time.
    relay.onopen = () => { if (this.enabled) { this.send({ t: 'hello' }); this.announceMaster(); this.broadcastState(true); } };
    this.relay = relay; relay.open();
    return relay;
  }
  disconnectRelay() { if (this.relay) { if (this.enabled) this.relay.postMessage({ t: 'bye', tab: this.id, at: this.now() }); this.relay.close(); } this.relay = null; }

  /** Player number of a local deck (1-6), or null while not linked. */
  playerNumber(deck) {
    if (this.slot === null) return null;
    // UTILITY > PRO DJ LINK > PLAYER No. (CDJ-3000 p.76): a fixed number 1-6 is what the
    // player answers to on the link; AUTO takes the next free one.
    const fixed = deck && /^[1-6]$/.test(String(deck.playerNumber)) ? Number(deck.playerNumber) : null;
    if (fixed) return fixed;
    return this.slot * 2 + this.rig.decks.indexOf(deck) + 1;
  }

  /** Player numbers used by more than one linked player (the unit shows a conflict). */
  conflicts() {
    const all = [...this.rig.decks.map((d) => this.playerNumber(d)), ...[...this.peers.values()].flatMap((p) => p.decks.map((d) => d.player))].filter((n) => n != null);
    return [...new Set(all.filter((n, i) => all.indexOf(n) !== i))];
  }

  /**
   * DUPLICATION over the link (CDJ-3000 p.76): the daggered settings go to the linked
   * players `to` names ('ALL' or a number). A receiving player that is playing refuses,
   * as the unit does. `onDuplicate(deck, snapshot)` applies it on the receiving side.
   */
  duplicate(fromDeck, to, snapshot) {
    if (!this.enabled) return 0;
    const targets = [...this.peers.values()].flatMap((p) => p.decks.map((d) => d.player)).filter((n) => to === 'ALL' || String(n) === String(to));
    if (targets.length) this.send({ t: 'dup', from: this.playerNumber(fromDeck), to: String(to), snapshot });
    return targets.length;
  }

  enable(channel = this.channel || (typeof BroadcastChannel === 'function' ? new BroadcastChannel(PROLINK_CHANNEL) : null)) {
    if (!channel) return false;
    this.channel = channel; this.enabled = true;
    channel.onmessage = (event) => this.receive(event.data, 'tab');
    this.rig.onLinkMasterPress = (id) => {
      if (!this.master || this.master.tab === this.id) return false;
      this.rig.setMaster(id); this.claimMaster(this.rig.deck(id)); return true;
    };
    this.rig.linkFollow = (deck) => { const r = this.remoteMaster(); return r ? this.follow(deck, r) : false; };
    this.slot = this.freeSlot();
    this.claimMaster(this.rig.masterDeck);
    this.send({ t: 'hello' }); this.broadcastState(true);
    return true;
  }

  disable() {
    if (this.channel || this.relay) { this.send({ t: 'bye' }); if (this.channel) this.channel.onmessage = null; }
    if (this.relay) { this.relay.close(); this.relay = null; }
    this.enabled = false; this.slot = null; this.peers.clear(); this.master = null; this.rig.linkMaster = null; this.rig.linkFollow = null; this.rig.onLinkMasterPress = null;
    return false;
  }

  freeSlot() {
    const used = new Set([...this.peers.values()].map((p) => p.slot));
    for (let s = 0; s < 3; s += 1) if (!used.has(s)) return s;
    return 0;
  }

  send(message) {
    const msg = { ...message, tab: this.id, at: this.now() };
    if (this.channel) this.channel.postMessage(msg);
    if (this.relay) this.relay.postMessage(msg);
  }

  claimMaster(deck) {
    const player = this.playerNumber(deck);
    this.master = { tab: this.id, player, claimedAt: this.now() };
    this.lastMasterDeck = deck ? deck.id : null;
    this.rig.linkMaster = null;
    this.send({ t: 'master', player, claimedAt: this.master.claimedAt });
  }

  announceMaster() {
    if (this.master && this.master.tab === this.id) this.send({ t: 'master', player: this.master.player, claimedAt: this.master.claimedAt });
  }

  receive(msg, via = 'tab') {
    if (!msg || typeof msg !== 'object' || msg.tab === this.id || !this.enabled) return;
    // A tab on this computer also in the relay room arrives twice: the tab copy wins.
    const known = this.peers.get(msg.tab);
    if (via === 'relay' && known && known.via === 'tab' && this.now() - known.at < STALE_MS) return;
    if (msg.t === 'bye') { this.peers.delete(msg.tab); if (this.master && this.master.tab === msg.tab) this.claimMaster(this.rig.masterDeck); return; }
    if (msg.t === 'dup') {
      if (!msg.snapshot || typeof msg.snapshot !== 'object') return;
      for (const deck of this.rig.decks) {
        if (msg.to !== 'ALL' && String(this.playerNumber(deck)) !== msg.to) continue;
        if (deck.playing || typeof deck.applySettings !== 'function') { this.lastDuplication = { from: msg.from, refused: true }; continue; }
        deck.applySettings(msg.snapshot); this.lastDuplication = { from: msg.from, player: this.playerNumber(deck) };
        if (this.onDuplicated) this.onDuplicated(deck, msg.from);
      }
      return;
    }
    if (msg.t === 'hello') { this.announceMaster(); this.broadcastState(true); return; }
    if (msg.t === 'master') {
      if (!this.master || msg.claimedAt > this.master.claimedAt || (msg.claimedAt === this.master.claimedAt && msg.tab > this.master.tab)) this.master = { tab: msg.tab, player: msg.player, claimedAt: msg.claimedAt };
      return;
    }
    if (msg.t === 'state') {
      if (!Array.isArray(msg.decks)) return;
      const lag = via === 'relay' && this.relay && this.relay.rttMs != null ? this.relay.rttMs / 2 : 0;
      this.peers.set(msg.tab, { slot: msg.slot, decks: msg.decks.slice(0, 4), at: this.now() - lag, via });
      // Two tabs that picked the same slot: the lower tab id keeps it.
      if (msg.slot === this.slot && msg.tab < this.id) {
        this.slot = this.freeSlot();
        // Player numbers moved: a master held here is re-announced under its new number.
        if (this.master && this.master.tab === this.id) { this.master.player = this.playerNumber(this.rig.masterDeck); this.announceMaster(); }
        this.broadcastState(true);
      }
    }
  }

  broadcastState(force = false) {
    const t = this.now();
    if (!force && t - this.lastSent < 1000 / STATE_HZ) return;
    this.lastSent = t;
    this.send({ t: 'state', slot: this.slot, decks: this.rig.decks.map((deck) => ({
      player: this.playerNumber(deck), bpm: deck.bpm, playing: deck.playing, loaded: deck.loaded,
      beat: deck.loaded ? deck.grid.positionToBeat(deck.position) : 0, rate: deck.loaded ? deck.bpm / deck.grid.bpm : 1,
      master: Boolean(this.master && this.master.tab === this.id && this.master.player === this.playerNumber(deck)),
    })) });
  }

  /** The remote master player's state, extrapolated to now, or null when the master is local. */
  remoteMaster() {
    if (!this.master || this.master.tab === this.id) return null;
    const peer = this.peers.get(this.master.tab);
    if (!peer || this.now() - peer.at > STALE_MS) return null;
    const d = peer.decks.find((x) => x.player === this.master.player);
    if (!d || !d.loaded) return null;
    const elapsed = (this.now() - peer.at) / 1000;
    return { player: d.player, bpm: d.bpm, beat: d.beat + (d.playing ? (elapsed * d.bpm) / 60 : 0), playing: d.playing, via: peer.via };
  }

  /** Every frame: drop stale peers, notice a local MASTER press, follow a remote master. */
  tick() {
    if (!this.enabled) return null;
    const t = this.now();
    for (const [tab, peer] of this.peers) if (t - peer.at > STALE_MS * 2) this.peers.delete(tab);
    if (this.rig.masterDeckId !== this.lastMasterDeck) this.claimMaster(this.rig.masterDeck);
    if (this.master && this.master.tab !== this.id && !this.peers.has(this.master.tab)) this.claimMaster(this.rig.masterDeck);
    const remote = this.remoteMaster();
    this.rig.linkMaster = remote;
    if (remote) for (const deck of this.rig.decks) if (deck.sync && deck.loaded) this.follow(deck, remote);
    this.broadcastState();
    return remote;
  }

  /** BEAT SYNC to the link master: tempo (x1, x2, x1/2 like the rig's own sync) and beat phase. */
  follow(deck, remote) {
    const half = deck.tempo.rangePercent;
    let best = null;
    for (const factor of [1, 2, 0.5]) {
      const percent = ((remote.bpm * factor) / deck.grid.bpm - 1) * 100;
      if (Math.abs(percent) <= half + 1e-9 && (!best || Math.abs(percent) < Math.abs(best.percent))) best = { factor, percent };
    }
    if (!best) return false;
    deck.tempo.setSlider(best.percent / half);
    if (!deck.playing) return true;
    const want = remote.beat * best.factor;
    const have = deck.grid.positionToBeat(deck.position);
    let delta = (want - have) % 1; if (delta > 0.5) delta -= 1; if (delta < -0.5) delta += 1;
    if (Math.abs(delta) > (remote.via === 'relay' ? RELAY_PHASE_TOLERANCE : 0.02)) deck.seek(deck.position + delta * deck.grid.beatSeconds);
    return true;
  }

  status() {
    if (!this.enabled) return 'PRO DJ LINK OFF';
    const players = [...this.rig.decks.map((d) => this.playerNumber(d)), ...[...this.peers.values()].flatMap((p) => p.decks.map((d) => d.player))].sort();
    const m = this.master ? `MASTER = PLAYER ${this.master.player}${this.master.tab === this.id ? ' (this tab)' : ''}` : 'no master';
    const r = this.relay ? ` · RELAY ${this.relay.room === 'me' ? 'MY DEVICES' : this.relay.room} ${this.relay.state.toUpperCase()}${this.relay.state === 'open' && this.relay.rttMs != null ? ` ${Math.round(this.relay.rttMs)}ms` : ''}${this.relay.message ? ` (${this.relay.message}; tabs on this computer stay linked)` : ''}` : '';
    const c = this.conflicts();
    return `LINKED: players ${players.join(', ')}${c.length ? ` · PLAYER No. CONFLICT ${c.join(', ')} (set PLAYER No. to AUTO or another number)` : ''} · ${m}${r}`;
  }
}
