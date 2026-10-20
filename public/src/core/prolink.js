/**
 * PRO DJ LINK between browser tabs (browser extra; CDJ-3000 p.66-67 BEAT SYNC and
 * the sync master, p.13-14 PRO DJ LINK). Each tab of this page on the same computer
 * and browser profile joins one link over a BroadcastChannel: no server, no network,
 * nothing leaves the machine. Each tab is a pair of players with their own player
 * numbers (tab slot s -> players 2s+1 and 2s+2, so up to 3 tabs = players 1-6), one
 * player on the whole link is the tempo master, and a synced deck follows that
 * master's tempo and beat phase wherever it is.
 *
 * Linking separate computers needs a relay (WebSocket/Durable Object or WebRTC
 * signalling) and is deliberately not built here — see the gap notes.
 */
export const PROLINK_CHANNEL = 'cdj3000-prolink';
const STATE_HZ = 10;
const STALE_MS = 1500;

export class ProLink {
  constructor(rig, { channel = null, now = () => Date.now(), id = Math.random().toString(36).slice(2, 10) } = {}) {
    this.rig = rig; this.now = now; this.id = id;
    this.channel = channel; this.enabled = false; this.slot = null;
    this.peers = new Map();  // tab id -> { slot, decks, at }
    this.master = null;      // { tab, player, claimedAt }
    this.lastSent = 0; this.lastMasterDeck = null;
  }

  /** Player number of a local deck (1-6), or null while not linked. */
  playerNumber(deck) {
    if (this.slot === null) return null;
    return this.slot * 2 + this.rig.decks.indexOf(deck) + 1;
  }

  enable(channel = this.channel || (typeof BroadcastChannel === 'function' ? new BroadcastChannel(PROLINK_CHANNEL) : null)) {
    if (!channel) return false;
    this.channel = channel; this.enabled = true;
    channel.onmessage = (event) => this.receive(event.data);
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
    if (this.channel) { this.send({ t: 'bye' }); this.channel.onmessage = null; }
    this.enabled = false; this.slot = null; this.peers.clear(); this.master = null; this.rig.linkMaster = null; this.rig.linkFollow = null; this.rig.onLinkMasterPress = null;
    return false;
  }

  freeSlot() {
    const used = new Set([...this.peers.values()].map((p) => p.slot));
    for (let s = 0; s < 3; s += 1) if (!used.has(s)) return s;
    return 0;
  }

  send(message) { if (this.channel) this.channel.postMessage({ ...message, tab: this.id, at: this.now() }); }

  claimMaster(deck) {
    const player = this.playerNumber(deck);
    this.master = { tab: this.id, player, claimedAt: this.now() };
    this.lastMasterDeck = deck ? deck.id : null;
    this.rig.linkMaster = null;
    this.send({ t: 'master', player, claimedAt: this.master.claimedAt });
  }

  receive(msg) {
    if (!msg || msg.tab === this.id || !this.enabled) return;
    if (msg.t === 'bye') { this.peers.delete(msg.tab); if (this.master && this.master.tab === msg.tab) this.claimMaster(this.rig.masterDeck); return; }
    if (msg.t === 'hello') { this.broadcastState(true); return; }
    if (msg.t === 'master') {
      if (!this.master || msg.claimedAt > this.master.claimedAt || (msg.claimedAt === this.master.claimedAt && msg.tab > this.master.tab)) this.master = { tab: msg.tab, player: msg.player, claimedAt: msg.claimedAt };
      return;
    }
    if (msg.t === 'state') {
      this.peers.set(msg.tab, { slot: msg.slot, decks: msg.decks, at: msg.at });
      // Two tabs that picked the same slot: the lower tab id keeps it.
      if (msg.slot === this.slot && msg.tab < this.id) this.slot = this.freeSlot();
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
    return { player: d.player, bpm: d.bpm, beat: d.beat + (d.playing ? (elapsed * d.bpm) / 60 : 0), playing: d.playing };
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
    if (Math.abs(delta) > 0.02) deck.seek(deck.position + delta * deck.grid.beatSeconds);
    return true;
  }

  status() {
    if (!this.enabled) return 'PRO DJ LINK (tabs) OFF';
    const players = [...this.rig.decks.map((d) => this.playerNumber(d)), ...[...this.peers.values()].flatMap((p) => p.decks.map((d) => d.player))].sort();
    const m = this.master ? `MASTER = PLAYER ${this.master.player}${this.master.tab === this.id ? ' (this tab)' : ''}` : 'no master';
    return `LINKED: players ${players.join(', ')} · ${m}`;
  }
}
