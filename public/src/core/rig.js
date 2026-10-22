// Copyright (c) 2026 M3DS AI. All rights reserved. See LICENSE.
/**
 * DJPRO3000 player rig: the decks, the mixer they are patched into, MASTER hand-over, BEAT SYNC
 * tempo/phase following, fader start and the BPM the mixer's BEAT FX follows.
 * Clean-room M3DS AI module (S4h): written from the CDJ-3000 / DJM-A9 operating descriptions and
 * from black-box observation of the previous module's public behaviour (tests/fixtures/s4/rig-golden.json).
 */
import { Deck } from './deck.js';
import { Mixer } from './mixer.js';
import { clamp } from './units.js';

/** BEAT FX has nothing sounding to measure: the BPM readout blinks. */
export const UNMEASURED = Symbol('UNMEASURED');
/** Tempo ratios a synced deck may lock at, relative to the master: same, double, half. */
export const SYNC_FACTORS = [1, 2, 0.5];
/** Largest playback-rate correction used to pull a synced deck back into phase. */
export const PHASE_TRIM_MAX = 0.01;
/** Phase error (s) that would produce the largest correction. */
export const PHASE_TRIM_SECONDS = 0.25;
/** Phase error (s) above which a synced deck jumps into phase instead of drifting. */
export const PHASE_SNAP_SECONDS = 0.015;
const OUTPUT_LATENCY_LIMIT = 0.03;
const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';

/** Tempo the deck needs to follow `master`: `{ factor, percent }` or null when out of range. */
export function syncTarget(deck, master, prefer) {
  const range = deck.tempo.rangePercent, masterBpm = master.bpm, own = deck.grid?.bpm;
  if (!(own > 0)) return null;
  const at = factor => ({ factor, percent: (masterBpm * factor / own - 1) * 100 });
  const fits = t => Number.isFinite(t.percent) && Math.abs(t.percent) <= range;
  if (prefer != null) { const t = at(prefer); if (fits(t)) return t; }
  let best = null;
  for (const factor of SYNC_FACTORS) {
    const t = at(factor);
    if (fits(t) && (!best || Math.abs(t.percent) < Math.abs(best.percent))) best = t;
  }
  return best;
}

/** Phase difference folded into [-0.5, 0.5] beats (both inputs are phases in [0, 1)). */
const foldBeat = x => (x > 0.5 ? x - 1 : x < -0.5 ? x + 1 : x);
const frac = x => x - Math.floor(x);
const audioLead = d => clamp(Number.isFinite(d.audioOffset) ? d.audioOffset : 0, -OUTPUT_LATENCY_LIMIT, OUTPUT_LATENCY_LIMIT);

export class Rig {
  #lastMaster = { id: null, track: null, playing: false };
  #lastOpen = [];  // channel fader / crossfader levels at the previous fader-start check

  constructor({ deckCount = 2, channels, tempoRange, vinylSpeedAdjust } = {}) {
    this.decks = Array.from({ length: deckCount }, (_, i) => {
      const deck = new Deck({ id: LETTERS[i], tempoRange, vinylSpeedAdjust });
      deck.mixerChannel = i;
      return deck;
    });
    this.mixer = new Mixer(channels);
    // The two front players start on CH1/CH2, assigned to the crossfader's A and B sides.
    for (const [i, side] of [[0, 'A'], [1, 'B']]) {
      const ch = this.mixer.channels[i], deck = this.decks[i];
      if (ch && deck) { ch.crossfaderAssign = side; ch.source = 'DECK ' + deck.id; }
    }
    // Player A starts as master; auto hand-over only begins once the rig has seen it.
    this.decks[0].setMaster(true);
    this.masterDeckId = this.decks[0].id;
    this.mixer.setBpm(this.masterDeck.bpm);
  }

  /** Routes a deck to a mixer channel; the deck already on that channel takes the old one. */
  patchDeck(deckId, channelIndex) {
    const deck = this.deck(deckId);
    if (!deck || !Number.isInteger(channelIndex) || channelIndex < 0 || channelIndex >= this.mixer.channels.length) return null;
    const other = this.decks.find(d => d !== deck && d.mixerChannel === channelIndex);
    if (other) other.mixerChannel = deck.mixerChannel;
    deck.mixerChannel = channelIndex;
    this.mixer.channels.forEach((ch, i) => {
      const on = this.decks.find(d => d.mixerChannel === i);
      ch.source = on ? 'DECK ' + on.id : 'CH' + (i + 1);
    });
    return this.decks.map(d => [d.id, d.mixerChannel]);
  }

  get deckA() { return this.decks[0]; }
  get deckB() { return this.decks[1]; }
  get masterDeck() { return this.deck(this.masterDeckId); }
  deck(id) { return this.decks.find(d => d.id === id) ?? null; }

  setMaster(id) {
    const deck = this.deck(id);
    if (!deck) return null;
    for (const d of this.decks) if (d !== deck) d.setMaster(false);
    deck.setMaster(true);
    this.masterDeckId = deck.id;
    this.#lastMaster = { id: deck.id, track: deck.track, playing: deck.playing };
    return deck;
  }

  /** MASTER button: a deck that is master passes it on; any other deck takes it. */
  pressMaster(id) {
    const deck = this.deck(id);
    if (!deck) return null;
    if (deck.id === this.masterDeckId) return this.handOverMaster() ?? deck;
    return this.setMaster(id);
  }

  /** Deck that would take MASTER next: the first other deck that is playing, else (unless
   * `playingOnly`) the first other deck with a track loaded. */
  masterSuccessor({ playingOnly = false } = {}) {
    const others = this.decks.filter(d => d.id !== this.masterDeckId && d.loaded);
    return others.find(d => d.playing) ?? (playingOnly ? null : others[0] ?? null);
  }

  handOverMaster(options) {
    const next = this.masterSuccessor(options);
    return next ? this.setMaster(next.id) : null;
  }

  /** The master passes on automatically when its track stops or is replaced. */
  updateMaster() {
    const m = this.masterDeck;
    if (!m) return false;
    const was = this.#lastMaster;
    const now = { id: m.id, track: m.track, playing: m.playing };
    this.#lastMaster = now;
    if (was.id !== m.id) return false;
    const stopped = was.playing && !now.playing;
    const newTrack = now.track !== was.track;
    if (!stopped && !newTrack) return false;
    return !!this.handOverMaster({ playingOnly: true });
  }

  /** Why SYNC cannot engage on this deck, or null. */
  syncBlocker(id) {
    const deck = this.deck(id);
    if (!deck) return null;
    if (deck.master) return 'SYNC: THIS DECK IS MASTER - PRESS MASTER ON THE OTHER DECK FIRST';
    if (!deck.loaded) return 'SYNC: LOAD A TRACK FIRST';
    const master = this.masterDeck;
    if (!master?.loaded) return 'SYNC: NO MASTER TRACK LOADED';
    const own = deck.grid?.bpm, range = deck.tempo.rangePercent;
    if (own > 0 && master.bpm > 0 && !syncTarget(deck, master)) {
      const away = Math.abs(master.bpm / own - 1) * 100;
      return `SYNC: MASTER BPM ${away.toFixed(1)}% AWAY - OUT OF ±${range}%. SET TEMPO ${away <= 16 ? '±16 OR ' : ''}WIDE`;
    }
    return null;
  }

  pressSync(id) {
    const deck = this.deck(id);
    if (!deck) return { on: null, message: 'SYNC: CANNOT SYNC THIS TRACK' };
    if (deck.sync) { deck.setSync(false); return { on: false, message: null }; }
    const message = this.syncBlocker(id);
    if (message) return { on: false, message };
    deck.setSync(true);
    if (!this.applySync(deck)) { deck.setSync(false); return { on: null, message: 'SYNC: CANNOT SYNC THIS TRACK' }; }
    return { on: true, message: null };
  }

  toggleSync(id) {
    const deck = this.deck(id);
    if (!deck || deck.master) return null;
    if (deck.sync) { deck.setSync(false); return false; }
    deck.setSync(true);
    if (this.applySync(deck)) return true;
    deck.setSync(false);
    return false;
  }

  /** Matches the deck's tempo to the master and snaps it into phase. */
  applySync(deck) {
    const master = this.masterDeck;
    if (!master || deck === master || !deck.loaded || !master.loaded) return false;
    const target = syncTarget(deck, master);
    if (!target) return false;
    deck.syncFactor = target.factor;
    deck.tempo.setSlider(target.percent / deck.tempo.rangePercent);
    this.alignPhase(deck, master);
    return true;
  }

  /** Jumps the deck onto the master's beat phase; returns the correction in beats. */
  alignPhase(deck, master = this.masterDeck, factor = deck.syncFactor ?? 1) {
    if (!master || deck === master || !deck.loaded || !master.loaded) return 0;
    const beat = deck.grid.beatSeconds;
    let error = foldBeat(frac(master.grid.positionToBeat(master.position) * factor) - deck.grid.phase(deck.position));
    // Land on the neighbouring beat rather than past either end of the track.
    if (deck.position + error * beat > deck.trackSeconds) error -= 1;
    else if (deck.position + error * beat < 0) error += 1;
    deck.seek(clamp(deck.position + error * beat, 0, deck.trackSeconds));
    return error;
  }

  /** Every synced deck follows the master's tempo and is trimmed into phase. */
  updateSync() {
    const master = this.masterDeck;
    for (const deck of this.decks) {
      if (!deck.sync) { deck.playhead.syncTrim = 1; continue; }
      if (!master || deck === master || !deck.loaded || !master.loaded) continue;
      const target = syncTarget(deck, master, deck.syncFactor);
      // A master tempo the deck cannot reach in its range releases SYNC.
      if (!target) { deck.setSync(false); deck.playhead.syncTrim = 1; continue; }
      deck.syncFactor = target.factor;
      deck.tempo.setSlider(target.percent / deck.tempo.rangePercent);
      this.lockPhase(deck, master, deck.syncFactor ?? 1);
    }
  }

  /** Phase difference (s) the deck must move to land on the master's beat. */
  phaseError(deck, master, factor = deck.syncFactor ?? 1) {
    const masterBeat = master.grid.positionToBeat(master.position + audioLead(master));
    const ownPhase = deck.grid.phase(deck.position + audioLead(deck));
    return foldBeat(frac(masterBeat * factor) - ownPhase) * deck.grid.beatSeconds;
  }

  lockPhase(deck, master, factor) {
    if (!deck.playing || !master.playing) { deck.playhead.syncTrim = 1; return; }
    const error = this.phaseError(deck, master, factor);
    if (Math.abs(error) > PHASE_SNAP_SECONDS) { deck.seek(clamp(deck.position + error, 0, deck.trackSeconds)); deck.playhead.syncTrim = 1; return; }
    deck.playhead.syncTrim = 1 + clamp(error / PHASE_TRIM_SECONDS, -PHASE_TRIM_MAX, PHASE_TRIM_MAX);
  }

  startAll() { for (const d of this.decks) d.play(); }
  stopAll() { for (const d of this.decks) d.pause(); }

  advance(dt) {
    for (const d of this.decks) d.advance(dt);
    this.updateMaster();
    this.updateSync();
    this.updateFaderStart();
    const bpm = this.beatFxBpm();
    if (bpm === UNMEASURED) this.mixer.beatFx.setUnmeasured();
    else if (bpm != null) this.mixer.setBpm(bpm);
    return dt;
  }

  #channelLevels() {
    return this.mixer.channels.map((ch, i) => ({ fader: ch.fader, cross: this.mixer.gainForChannel(i) }));
  }

  /** FADER START / CROSS FADER START: opening the channel plays from the cue point, closing it
   * returns to the cue point. With both enabled the channel is open only when both are. */
  updateFaderStart() {
    const now = this.#channelLevels(), was = this.#lastOpen;
    this.#lastOpen = now;
    const { faderStart, crossfaderStart } = this.mixer;
    if (!faderStart && !crossfaderStart) return;
    const isOpen = v => (!faderStart || v.fader > 0) && (!crossfaderStart || v.cross > 0);
    now.forEach((level, i) => {
      if (!was[i]) return;
      const open = isOpen(level);
      if (open === isOpen(was[i])) return;
      const deck = this.decks.find(d => d.mixerChannel === i);
      if (!deck?.loaded || deck.locked) return;
      if (open && !deck.playing) { deck.seek(deck.cuePoint); deck.play(); }
      else if (!open && deck.playing) { deck.seek(deck.cuePoint); deck.pause(); }
    });
  }

  #playing(deck) { return !!deck && deck.loaded && deck.playing; }
  #onChannel(name) {
    const m = /^CH(\d+)$/.exec(name ?? '');
    if (!m) return undefined;
    return this.decks.find(d => d.mixerChannel === +m[1] - 1) ?? null;
  }
  #loudest(evenSilent = false) {
    let best = null, bestLevel = -Infinity;
    for (let i = 0; i < this.mixer.channels.length; i++) {
      const d = this.decks.find(x => x.mixerChannel === i);
      if (!d || !d.loaded || !d.playing) continue;
      const level = this.mixer.channelLevel(d.mixerChannel);
      if (!evenSilent && !(level > 0)) continue;
      if (level > bestLevel) { best = d; bestLevel = level; }
    }
    return best;
  }

  /** First playing deck on a channel assigned to crossfader side `side` (pre-fader tap). */
  #onSide(side) {
    for (let i = 0; i < this.mixer.channels.length; i++) {
      if (this.mixer.channels[i].crossfaderAssign !== side) continue;
      const d = this.decks.find(x => x.mixerChannel === i);
      if (this.#playing(d)) return d;
    }
    return null;
  }

  /** Deck a BEAT FX / send selector names: CHn, CF.A / CF.B or MASTER (the loudest in the mix).
   * Returns undefined for selectors that are not a deck source (MIC). */
  #selected(name, evenSilent = false) {
    const deck = this.#onChannel(name);
    if (deck !== undefined) return this.#playing(deck) ? deck : null;
    if (name === 'CF.A' || name === 'CF.B') return this.#onSide(name.slice(3));
    if (name === 'MASTER') return this.#loudest(evenSilent);
    return undefined;
  }

  /** BPM the BEAT FX follows in AUTO, UNMEASURED when its source is silent, null for MIC. */
  beatFxBpm() {
    const deck = this.#selected(this.mixer.beatFx.channel);
    if (deck === undefined) return null;
    return deck ? deck.bpm : UNMEASURED;
  }

  /** Deck feeding the MULTI I/O insert send, when one is playing. MASTER names the loudest
   * playing deck even when every channel is closed (the send still carries its tempo). */
  multiIoDeck() { return this.#selected(this.mixer.insert.sendChannel, true) ?? null; }

  state() { return { master: this.masterDeckId, decks: this.decks.map(d => d.state()), mixer: this.mixer.toJSON() }; }
}
