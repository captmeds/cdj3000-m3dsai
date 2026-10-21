// Portions (c) Dinkum, MIT, see THIRD-PARTY-NOTICES.md. Other parts Copyright (c) 2026 M3DS AI. All rights reserved. See LICENSE.
import { clamp } from './units.js';

/**
 * TempoControl — the TEMPO slider side of the deck.
 *
 * CDJ-3000 rules modelled here (manual p.47, p.66, p.69, p.70):
 *  - TEMPO RANGE cycles 6 / 10 / 16 / WIDE (±100%), with a fader resolution of
 *    0.02% on ±6, 0.05% on ±10 and ±16 and 0.5% on WIDE. The slider is a physical
 *    fader: -1 is the bottom (slowest), +1 the top (fastest), 0 the centre detent.
 *  - Changing the range keeps the *playing speed*: the fader is re-mapped onto the
 *    new scale, and if the current speed falls outside the new range the deck keeps
 *    running at the old speed until the fader is moved again (the display blinks).
 *  - TEMPO RESET is a latch with an indicator: while it is on the deck plays at its
 *    original speed no matter where the fader stands.
 *  - While BEAT SYNC is on, the fader has no authority; once sync is released the
 *    synced tempo is kept until the fader is moved onto the playback tempo.
 *  - MASTER TEMPO (key lock) keeps the pitch constant across the tempo range;
 *    KEY SHIFT transposes by whole semitones on top of it.
 */
export const TEMPO_RANGES = [6, 10, 16, 'WIDE'];

/** Fader resolution per range, in percent per step (manual p.47). */
export const TEMPO_RANGE_STEPS = { 6: 0.02, 10: 0.05, 16: 0.05, WIDE: 0.5 };

/** One press of the on-screen [−]/[+] shifts the key by a semitone (manual p.70). */
export const KEY_SHIFT_STEP = 1;

/**
 * The instruction manual gives the key shift step but never states the range, so
 * this is the model's own bound, kept where it was: ±12 semitones.
 */
export const KEY_SHIFT_LIMIT = 12;

/**
 * KEY SYNC lands on the key with the least change among the sync master's related
 * keys, in the order the manual lists them (p.69): same key, dominant,
 * subdominant, relative, relative of the dominant, relative of the subdominant.
 *
 * The deck carries one key number per track and no major/minor flag, so the six
 * related keys are held as the semitone intervals the manual's list works out to.
 * Six of the twelve keys means the chosen transposition is never more than one
 * semitone, which is the whole point of the list.
 */
export const KEY_SYNC_INTERVALS = [0, 7, 5, 3, 10, 8];

/** Distance between two keys around the circle of fifths' twelve semitones. */
function keyDistance(a, b) {
  const delta = Math.abs((((a - b) % 12) + 12) % 12);
  return Math.min(delta, 12 - delta);
}

/** Shortest signed transposition from one key to another, -6..6. */
function signedShift(from, to) {
  let shift = (((to - from) % 12) + 12) % 12;
  if (shift > 6) shift -= 12;
  return shift;
}

/**
 * The transposition that moves `fromSemitone` onto the closest of the master's
 * six related keys, preferring the manual's order when two are equally close.
 */
export function keySyncShift(fromSemitone, toSemitone) {
  let shift = 0;
  let distance = Infinity;
  for (const interval of KEY_SYNC_INTERVALS) {
    const candidate = (((toSemitone + interval) % 12) + 12) % 12;
    const candidateDistance = keyDistance(fromSemitone, candidate);
    if (candidateDistance < distance - 1e-9) {
      distance = candidateDistance;
      shift = signedShift(fromSemitone, candidate);
    }
  }
  return shift;
}

/** The key display lights up green when this deck's key matches the master's (p.23). */
export function isRelatedKey(semitone, masterSemitone) {
  const interval = (((semitone - masterSemitone) % 12) + 12) % 12;
  return KEY_SYNC_INTERVALS.includes(interval);
}

export class TempoControl {
  constructor({ range = 10, slider = 0 } = {}) {
    this.range = TEMPO_RANGES.includes(range) ? range : 10;
    this.slider = 0;
    this.faderRate = 1; // the speed the fader alone asks for
    this.rate = 1;      // the speed the deck runs at
    this.outOfRange = false;
    this.masterTempo = false;
    this.keyShift = 0;
    this.tempoResetOn = false;
    this.syncLock = false;
    this.catching = false;
    this.setSlider(slider);
  }

  /** Half-width of the selected range, in percent of nominal speed. */
  get rangePercent() {
    return this.range === 'WIDE' ? 100 : this.range;
  }

  /** The range's fader resolution, in percent. */
  get stepPercent() {
    return TEMPO_RANGE_STEPS[this.range];
  }

  /** Current tempo deviation from nominal speed, in percent. */
  get tempoPercent() {
    return (this.rate - 1) * 100;
  }

  /** Programmatic setter: the rig's sync engine and range changes move the fader here. */
  setSlider(value) {
    this.slider = clamp(value, -1, 1);
    this.outOfRange = false;
    this.faderRate = 1 + (this.slider * this.rangePercent) / 100;
    this.rate = this.tempoResetOn ? 1 : this.faderRate;
    return this.rate;
  }

  /** Fader position that produces `rate` on the current range. */
  faderPositionFor(rate) {
    return ((rate - 1) * 100) / this.rangePercent;
  }

  /** True when the fader stands where the deck is running, within one step. */
  faderMatchesRate() {
    const tolerance = this.stepPercent / this.rangePercent / 2;
    return Math.abs(this.slider - this.faderPositionFor(this.rate)) <= tolerance;
  }

  /**
   * The hand on the fader. While BEAT SYNC is on the fader cannot control the
   * tempo at all; after sync is released the synced tempo holds until the fader
   * is moved onto it.
   */
  moveFader(value) {
    if (this.syncLock) {
      this.slider = clamp(value, -1, 1);
      return this.rate;
    }
    if (this.catching) {
      this.slider = clamp(value, -1, 1);
      if (!this.faderMatchesRate()) return this.rate;
      this.catching = false;
    }
    return this.setSlider(value);
  }

  setSyncLock(on) {
    this.syncLock = Boolean(on);
    this.catching = !this.syncLock && !this.faderMatchesRate();
    return this.syncLock;
  }

  setRange(range) {
    if (!TEMPO_RANGES.includes(range)) return this.rate;
    const speed = this.rate;
    this.range = range;
    const remapped = ((speed - 1) * 100) / this.rangePercent;
    this.outOfRange = Math.abs(remapped) > 1;
    // The fader is re-scaled; the deck speed is untouched (out of range keeps playing
    // at the old speed until the fader is moved, matching the hardware).
    this.slider = clamp(remapped, -1, 1);
    this.faderRate = 1 + (this.slider * this.rangePercent) / 100;
    if (!this.outOfRange) this.rate = this.tempoResetOn ? 1 : speed;
    return this.rate;
  }

  nextRange(direction = 1) {
    const index = TEMPO_RANGES.indexOf(this.range);
    return this.setRange(TEMPO_RANGES[(index + direction + TEMPO_RANGES.length) % TEMPO_RANGES.length]);
  }

  /** TEMPO RESET: latched, with an indicator, and the fader is left where it is. */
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
    this.keyShift = clamp(Math.round(semitones / KEY_SHIFT_STEP) * KEY_SHIFT_STEP, -KEY_SHIFT_LIMIT, KEY_SHIFT_LIMIT);
    return this.keyShift;
  }
}
