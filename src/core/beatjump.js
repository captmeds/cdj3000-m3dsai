import { clamp } from './units.js';

/**
 * BEAT JUMP — the two arrow buttons under the loop section.
 *
 * Quantised jumps of 1/2, 1, 2, 4, 8, 16, 32 or 64 beats from the playhead, the
 * list the [BEAT JUMP BEAT VALUE] utility setting offers (manual p.74), factory
 * set to 16. The size is chosen with CALL/DELETE + an arrow button or on the
 * waveform screen (p.62). The jump itself is not a quantised edit: QUANTIZE
 * covers cue, loop and Hot Cue points only (p.61), so the playhead moves exactly
 * the set number of beats from wherever it stands. During loop playback the same
 * buttons move the loop (p.62).
 */
export const BEAT_JUMP_SIZES = [0.5, 1, 2, 4, 8, 16, 32, 64];
export const BEAT_JUMP_DEFAULT_BEATS = 16;

export class BeatJumpState {
  constructor(size = BEAT_JUMP_DEFAULT_BEATS) {
    this.sizeIndex = Math.max(0, BEAT_JUMP_SIZES.indexOf(size));
  }

  get beats() {
    return BEAT_JUMP_SIZES[this.sizeIndex];
  }

  setSize(beats) {
    const index = BEAT_JUMP_SIZES.indexOf(beats);
    if (index >= 0) this.sizeIndex = index;
    return this.beats;
  }

  /** CALL/DELETE + arrow: walk the size list. */
  stepSize(direction = 1) {
    this.sizeIndex = clamp(this.sizeIndex + direction, 0, BEAT_JUMP_SIZES.length - 1);
    return this.beats;
  }

  jump(position, beatSeconds, direction, limit = Infinity) {
    return clamp(position + direction * this.beats * beatSeconds, 0, limit);
  }
}
