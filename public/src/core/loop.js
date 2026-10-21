// Copyright (c) 2026 M3DS AI. All rights reserved. See LICENSE.
// Loop state of one player (CDJ-3000 manual p.46–49): manual LOOP IN / LOOP OUT, beat
// loops (1/8 … 32 beats), loop point adjustment, halving/doubling (CUE/LOOP CALL),
// RELOOP/EXIT, and moving a loop with beat jump. Positions are in seconds; the deck
// supplies the beat length from its grid.
// Written from the manual and black-box recordings of the previous build (tests/fixtures/s4).

export const AUTO_LOOP_BEATS = [0.125, 0.25, 0.5, 1, 2, 4, 8, 16, 32];

const span = (a, b) => ({ in: a, out: b });

export class LoopState {
  constructor() {
    this.in = null;
    this.out = null;
    this.active = false;
    this.adjusting = null; // 'IN' | 'OUT' while a loop point is being moved
    this.last = null; // the loop RELOOP brings back
  }

  get lengthSeconds() {
    if (this.in === null || this.out === null) return 0;
    return Math.max(0, this.out - this.in);
  }

  get beats() { return this.beatsLength; }

  remember() {
    this.last = span(this.in, this.out);
    return span(this.in, this.out);
  }

  /** Beat loop length change: the loop's end follows its start. */
  setBeatsLength(beats, beatSeconds) {
    this.beatsLength = beats;
    if (this.in !== null) this.out = this.in + beats * beatSeconds;
  }

  autoLoop(beats, start, beatSeconds) {
    this.in = start;
    this.out = start + beats * beatSeconds;
    this.active = true;
    this.adjusting = null;
    this.beatsLength = beats;
    return this.remember();
  }

  /** LOOP IN: a new start point; the loop is not playing until LOOP OUT. */
  loopIn(at) {
    this.in = at;
    this.out = null;
    this.active = false;
    this.adjusting = null;
    return at;
  }

  loopOut(at) {
    if (this.in === null || at === null || at === undefined || !(at > this.in)) return null;
    this.out = at;
    this.active = true;
    this.adjusting = null;
    return this.remember();
  }

  beginAdjust(edge) {
    if (!this.active) return false;
    this.adjusting = edge === 'IN' ? 'IN' : 'OUT';
    return true;
  }

  endAdjust() {
    const was = this.adjusting;
    this.adjusting = null;
    return was;
  }

  /** Move the end point; the loop never gets shorter than `minSeconds`. */
  adjustOut(delta, minSeconds, beatSeconds) {
    if (!this.active || this.adjusting !== 'OUT') return this.out;
    this.out = Math.max(this.in + minSeconds, this.out + delta);
    this.beatsLength = (this.out - this.in) / beatSeconds;
    return this.out;
  }

  adjustIn(delta, minSeconds, beatSeconds) {
    if (!this.active || this.adjusting !== 'IN') return this.in;
    this.in = Math.min(this.out - minSeconds, this.in + delta);
    this.beatsLength = (this.out - this.in) / beatSeconds;
    return this.in;
  }

  /** Length × factor, keeping the start (halve 0.5, double 2). */
  scale(factor, beatSeconds) {
    if (!this.active || !Number.isFinite(factor) || !(this.lengthSeconds > 0)) return null;
    this.out = this.in + (this.out - this.in) * factor;
    this.beatsLength = (this.out - this.in) / beatSeconds;
    return this.remember();
  }

  halve(beatSeconds) { return this.scale(0.5, beatSeconds); }
  double(beatSeconds) { return this.scale(2, beatSeconds); }

  /** A saved loop (memory / hot cue / restore) becomes the playing loop. */
  restore(value, beatSeconds) {
    this.in = value.in;
    this.out = value.out;
    this.active = true;
    this.adjusting = null;
    this.beatsLength = (this.out - this.in) / beatSeconds;
    return this.remember();
  }

  /** RELOOP/EXIT: leave a playing loop (play on from its end), or bring the last one back. */
  reloopOrExit(position) {
    if (this.active) {
      this.active = false;
      this.adjusting = null;
      return { exited: true, position: this.out };
    }
    if (this.last) {
      this.in = this.last.in;
      this.out = this.last.out;
      this.active = true;
      return { exited: false, position: this.in };
    }
    return { exited: false, position };
  }

  /** Beat jump inside a loop moves the whole loop. */
  move(delta) {
    if (this.in === null || this.out === null) return;
    this.in += delta;
    this.out += delta;
    if (this.active) this.remember();
  }

  /** A playhead outside a playing loop is folded back into it. */
  wrap(position) {
    const length = this.lengthSeconds;
    if (!this.active || !(length > 0) || (position >= this.in && position < this.out)) return { position, wrapped: false };
    const into = (((position - this.in) % length) + length) % length;
    return { position: this.in + into, wrapped: true };
  }
}
