// Portions (c) Dinkum, MIT, see THIRD-PARTY-NOTICES.md. Other parts Copyright (c) 2026 M3DS AI. All rights reserved. See LICENSE.
/**
 * LoopState — the loop section of the deck.
 *
 * CDJ-3000 rules modelled here (manual p.54–57):
 *  - AUTO BEAT LOOP (1/8 … 32) and the dedicated 4 BEAT / 8 BEAT buttons start a
 *    loop whose length is a whole number of beats from where the loop started.
 *  - LOOP IN / LOOP OUT carve a manual loop: IN sets the entry, OUT closes it and
 *    starts looping.
 *  - While looping, LOOP IN or LOOP OUT enter loop-adjust mode for that point: the
 *    jog or SEARCH trims it and the button blinks. Pressing the button again (or
 *    leaving the controls alone for ten seconds) resumes loop playback.
 *  - 4 BEAT LOOP (1/2X) halves a running loop, 8 BEAT LOOP (2X) doubles it, both
 *    from the loop-in point.
 *  - RELOOP/EXIT leaves the loop when one is active; when it is not, it re-enters
 *    the last loop from its start.
 *  - A running loop can be moved in whole beat jumps; the loop follows the playhead.
 */
export const AUTO_LOOP_BEATS = [0.125, 0.25, 0.5, 1, 2, 4, 8, 16, 32];

export class LoopState {
  constructor() {
    this.in = null;
    this.out = null;
    this.active = false;
    this.adjusting = null; // null, 'IN' or 'OUT'
    this.last = null;
  }

  get lengthSeconds() {
    if (this.in === null || this.out === null) return 0;
    return Math.max(0, this.out - this.in);
  }

  get beats() {
    return this.beatsLength;
  }

  setBeatsLength(beats, beatSeconds) {
    this.beatsLength = beats;
    if (this.in !== null) this.out = this.in + beats * beatSeconds;
  }

  /** 4 BEAT LOOP / 8 BEAT LOOP / auto beat loop roll. */
  autoLoop(beats, position, beatSeconds) {
    this.in = position;
    this.beatsLength = beats;
    this.out = position + beats * beatSeconds;
    this.active = true;
    this.adjusting = null;
    this.last = { in: this.in, out: this.out };
    return this.last;
  }

  loopIn(position) {
    this.in = position;
    this.out = null;
    this.active = false;
    this.adjusting = null;
    return this.in;
  }

  loopOut(position) {
    if (this.in === null || position <= this.in) return null;
    this.out = position;
    this.active = true;
    this.adjusting = null;
    this.last = { in: this.in, out: this.out };
    return this.last;
  }

  /** LOOP IN or LOOP OUT pressed while looping: trim that point with the jog. */
  beginAdjust(edge) {
    if (!this.active) return false;
    this.adjusting = edge === 'IN' ? 'IN' : 'OUT';
    return true;
  }

  endAdjust() {
    const edge = this.adjusting;
    this.adjusting = null;
    return edge;
  }

  /** Jog movement while trimming the out point. */
  adjustOut(seconds, minGap, beatSeconds) {
    if (this.adjusting !== 'OUT' || this.in === null) return this.out;
    this.out = Math.max(this.in + (minGap ?? beatSeconds / 2), this.out + seconds);
    this.beatsLength = beatSeconds ? (this.out - this.in) / beatSeconds : this.beatsLength;
    return this.out;
  }

  /** Jog movement while trimming the in point: the out point stays put. */
  adjustIn(seconds, minGap, beatSeconds) {
    if (this.adjusting !== 'IN' || this.out === null) return this.in;
    this.in = Math.min(this.out - (minGap ?? beatSeconds / 2), this.in + seconds);
    this.beatsLength = beatSeconds ? (this.out - this.in) / beatSeconds : this.beatsLength;
    return this.in;
  }

  /** 4 BEAT LOOP (1/2X) and 8 BEAT LOOP (2X) on a running loop. */
  scale(factor, beatSeconds) {
    if (!this.active || this.in === null || this.out === null) return null;
    const length = (this.out - this.in) * factor;
    if (!(length > 0)) return null;
    this.out = this.in + length;
    this.beatsLength = beatSeconds ? length / beatSeconds : this.beatsLength * factor;
    this.last = { in: this.in, out: this.out };
    return this.last;
  }

  halve(beatSeconds) {
    return this.scale(0.5, beatSeconds);
  }

  double(beatSeconds) {
    return this.scale(2, beatSeconds);
  }

  /** A loop Hot Cue recalled from a button: loop playback starts at its entry. */
  restore(loop, beatSeconds) {
    this.in = loop.in;
    this.out = loop.out;
    this.active = true;
    this.adjusting = null;
    this.last = { in: this.in, out: this.out };
    this.beatsLength = beatSeconds ? (this.out - this.in) / beatSeconds : this.beatsLength;
    return this.last;
  }

  /** RELOOP/EXIT: leave the loop, or re-enter the last one. */
  reloopOrExit(position) {
    if (this.active) {
      this.active = false;
      this.adjusting = null;
      return { exited: true, position: this.out ?? position };
    }
    if (!this.last) return { exited: false, position };
    this.in = this.last.in;
    this.out = this.last.out;
    this.active = true;
    this.adjusting = null;
    return { exited: false, position: this.in };
  }

  /** Loop move: beat jumps shift an active loop with the playhead. */
  move(seconds) {
    if (this.in === null || this.out === null) return;
    this.in += seconds;
    this.out += seconds;
    if (this.active) this.last = { in: this.in, out: this.out };
  }

  /** Keep the playhead inside an active loop. */
  wrap(position) {
    if (!this.active || this.in === null || this.out === null || this.out <= this.in) return { position, wrapped: false };
    let next = position;
    let wrapped = false;
    while (next >= this.out) {
      next -= this.out - this.in;
      wrapped = true;
    }
    while (next < this.in) {
      next += this.out - this.in;
      wrapped = true;
    }
    return { position: next, wrapped };
  }
}
