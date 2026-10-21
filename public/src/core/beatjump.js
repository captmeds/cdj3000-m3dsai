// Copyright (c) 2026 M3DS AI. All rights reserved. See LICENSE.
/**
 * DJPRO3000 BEAT JUMP state. (c) 2026 M3DS AI. Clean-room M3DS AI module (S1), written
 * from the CDJ-3000 manual (BEAT JUMP: 1/2 to 64 beats, default 16) and our tests.
 */
import { clamp } from './units.js';

export const BEAT_JUMP_SIZES = [0.5, 1, 2, 4, 8, 16, 32, 64];
export const BEAT_JUMP_DEFAULT_BEATS = 16;

export class BeatJumpState {
  constructor() {
    this.sizeIndex = BEAT_JUMP_SIZES.indexOf(BEAT_JUMP_DEFAULT_BEATS);
  }

  /** The jump length in beats. */
  get beats() { return BEAT_JUMP_SIZES[this.sizeIndex]; }

  /** Choose a size from the list; anything not on the list leaves the size as it is. */
  setSize(beats) {
    const i = BEAT_JUMP_SIZES.indexOf(beats);
    if (i >= 0) this.sizeIndex = i;
    return this.beats;
  }

  /** Move along the size list by `direction` places, stopping at either end. */
  stepSize(direction) {
    this.sizeIndex = clamp(this.sizeIndex + Math.trunc(direction || 0), 0, BEAT_JUMP_SIZES.length - 1);
    return this.beats;
  }

  /**
   * Where a jump lands: `direction` (+1 forward, -1 back) times the size in beats,
   * never before the start of the track nor past its end when the length is known.
   */
  jump(position, beatSeconds, direction, trackSeconds) {
    if (!(beatSeconds > 0) || !direction) return position;
    const target = position + Math.sign(direction) * this.beats * beatSeconds;
    const end = Number.isFinite(trackSeconds) ? trackSeconds : Infinity;
    return Math.min(end, Math.max(0, target));
  }
}
