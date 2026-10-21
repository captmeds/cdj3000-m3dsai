// Copyright (c) 2026 M3DS AI. All rights reserved. See LICENSE.
// TEMPO section of one player (CDJ-3000 manual p.29–31): the tempo slider and its range
// (±6/±10/±16/WIDE), TEMPO RESET, MASTER TEMPO, KEY SHIFT, and the slider pickup after
// BEAT SYNC lets go — the slider takes over again only once it is brought back to the
// tempo the deck is playing at. KEY SYNC (p.32) picks the smallest shift that makes two
// keys related.
// Written from the manual and black-box recordings of the previous build (tests/fixtures/s4).

export const TEMPO_RANGES = [6, 10, 16, 'WIDE'];
/** Display step of the tempo readout per range, in percent. */
export const TEMPO_RANGE_STEPS = { 6: 0.02, 10: 0.05, 16: 0.05, WIDE: 0.5 };
export const KEY_SHIFT_LIMIT = 12;
export const KEY_SHIFT_STEP = 1;
/** Semitone distances (this key minus the other, mod 12) that count as related. */
export const KEY_SYNC_INTERVALS = [0, 7, 5, 3, 10, 8];

const DEFAULT_RANGE = 10;
const WIDE_PERCENT = 100;
const percentOf = (range) => (range === 'WIDE' ? WIDE_PERCENT : range);
const limit = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const mod12 = (v) => ((v % 12) + 12) % 12;

export function isRelatedKey(a, b) {
  const x = Number(a);
  const y = Number(b);
  if (!Number.isInteger(x) || !Number.isInteger(y)) return false;
  return KEY_SYNC_INTERVALS.includes(mod12(x - y));
}

/** Semitones to move key `a` by so it sits in a related interval to `b` (smallest move). */
export function keySyncShift(a, b) {
  const x = Number(a);
  const y = Number(b);
  if (!Number.isFinite(x) || !Number.isFinite(y)) return 0;
  let best = null;
  for (const interval of KEY_SYNC_INTERVALS) {
    let move = mod12(interval - (x - y));
    if (move > 6) move -= 12;
    if (best === null || Math.abs(move) < Math.abs(best)) best = move;
  }
  return best;
}

export class TempoControl {
  constructor({ range } = {}) {
    this.range = TEMPO_RANGES.includes(range) ? range : DEFAULT_RANGE;
    this.slider = 0; // -1 … 1, where the slider physically sits
    this.faderRate = 1; // the rate the slider last set
    this.rate = 1; // the rate the deck plays at
    this.outOfRange = false; // playing faster/slower than this range can show
    this.masterTempo = false;
    this.keyShift = 0;
    this.tempoResetOn = false;
    this.syncLock = false;
    this.catching = false; // slider waits to be brought back to the playing tempo
  }

  get rangePercent() { return percentOf(this.range); }
  get stepPercent() { return TEMPO_RANGE_STEPS[this.range]; }
  get tempoPercent() { return (this.rate - 1) * 100; }

  /** Slider position (unclamped) that plays at `rate` in the current range. */
  faderPositionFor(rate) { return ((rate - 1) * 100) / this.rangePercent; }

  /** The slider sits at the playing tempo, within half a display step. */
  faderMatchesRate() {
    return Math.abs(this.slider * this.rangePercent - this.tempoPercent) <= this.stepPercent / 2;
  }

  /** Put the slider somewhere and play at it (SYNC, settings, MIDI, restore). */
  setSlider(value) {
    this.applySlider(limit(Number(value), -1, 1));
    return this.rate;
  }

  applySlider(position) {
    this.slider = position;
    this.faderRate = 1 + (position * this.rangePercent) / 100;
    this.rate = this.tempoResetOn ? 1 : this.faderRate;
    this.outOfRange = false;
  }

  /** The player's hand on the slider. Locked by SYNC it only moves; after SYNC it must
   *  come back to the playing tempo before it changes it again. */
  moveFader(value) {
    const position = limit(Number(value), -1, 1);
    if (this.syncLock) {
      this.slider = position;
      return this.rate;
    }
    if (this.catching) {
      this.slider = position;
      if (!this.faderMatchesRate()) return this.rate;
      this.catching = false;
    }
    this.applySlider(position);
    return this.rate;
  }

  setSyncLock(on) {
    const lock = Boolean(on);
    // Released (or told it is free): the slider has to come back to the playing tempo.
    this.catching = lock ? false : !this.faderMatchesRate();
    this.syncLock = lock;
    return lock;
  }

  /** A new range keeps the tempo and moves the slider to it; past the end the slider
   *  stops there and the deck keeps its tempo (out of range). */
  setRange(range) {
    if (!TEMPO_RANGES.includes(range)) return this.rate;
    this.range = range;
    const position = this.faderPositionFor(this.rate);
    if (Math.abs(position) > 1) {
      this.slider = Math.sign(position);
      this.faderRate = 1 + (this.slider * this.rangePercent) / 100;
      this.outOfRange = true;
    } else {
      this.slider = position;
      this.faderRate = this.rate;
      this.outOfRange = false;
    }
    return this.rate;
  }

  nextRange(direction = 1) {
    const step = Number(direction);
    if (!Number.isFinite(step)) return this.rate;
    const n = TEMPO_RANGES.length;
    const at = TEMPO_RANGES.indexOf(this.range);
    return this.setRange(TEMPO_RANGES[(((at + Math.round(step)) % n) + n) % n]);
  }

  /** TEMPO RESET: play at the track's own tempo whatever the slider says. */
  setTempoReset(on) {
    this.tempoResetOn = Boolean(on);
    this.rate = this.tempoResetOn ? 1 : this.faderRate;
    return this.tempoResetOn;
  }

  setMasterTempo(on) {
    this.masterTempo = Boolean(on);
    return this.masterTempo;
  }

  setKeyShift(semitones) {
    this.keyShift = Math.round(limit(Number(semitones), -KEY_SHIFT_LIMIT, KEY_SHIFT_LIMIT));
    return this.keyShift;
  }
}
