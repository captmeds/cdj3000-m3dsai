// Portions (c) Dinkum, MIT, see THIRD-PARTY-NOTICES.md. Other parts Copyright (c) 2026 M3DS AI. All rights reserved. See LICENSE.
/**
 * Blocks — the form a track's samples take on the audio thread, and which of them a
 * deck needs there.
 *
 * A track is cut into blocks of BLOCK_FRAMES frames (0.74 s at 44.1 kHz), each one
 * Int16Array of interleaved 16-bit samples at the file's own rate. The deck worklet
 * (`src/audio/worklet/deck-processor.js`) holds whichever blocks it has been sent and
 * plays silence, counted as an underrun, through any it has not.
 *
 * Which blocks it holds is decided here (`wantedBlocks`) and served by the track
 * worker. A track that fits WHOLE_TRACK_BYTES is held whole: every jump on it is
 * instant, as on the hardware, which reads a whole track into its own memory. A
 * longer one — a two-hour mix is 1.2 GB even at 16 bits — is held as a window: the
 * stretch around each deck's playhead, weighted the way it is playing, and a few
 * seconds after every point the deck can jump to without playing towards it (the cue
 * point, the Hot Cues, the memory cues, the loop, the slip playhead, a Touch Cue). A
 * needle drop anywhere else lands on silence for the few tens of milliseconds a
 * block takes to decode.
 */

/** Frames per block. The worklet has the same number; tests/blocks.test.js holds them equal. */
export const BLOCK_FRAMES = 32768;

/** A track this size or smaller, as 16-bit blocks, is held whole: six minutes of 44.1 kHz stereo. */
export const WHOLE_TRACK_BYTES = 64 * 1024 * 1024;

/** Seconds held ahead of a playhead, in the direction it plays, and behind it. */
export const AHEAD_SECONDS = 20;
export const BEHIND_SECONDS = 6;
/** Seconds held after each jump point, and before it: the deck's read spans a few frames
 *  either side of where it is, which at a point on a block's first frames is the block before. */
export const POINT_SECONDS = 3;
export const POINT_LEAD_SECONDS = 0.05;
/** Jump points held per deck, in the order the deck lists them. */
export const MAX_POINTS = 24;

export const blockCount = (frames) => Math.ceil(frames / BLOCK_FRAMES);
export const blockBytes = (channels) => BLOCK_FRAMES * channels * 2;
export const trackBytes = (frames, channels) => blockCount(frames) * blockBytes(channels);

/** Whether a track of this shape is held whole rather than as a window. */
export const heldWhole = (frames, channels) => trackBytes(frames, channels) <= WHOLE_TRACK_BYTES;

/**
 * The blocks a track should have on the audio thread, most urgent first.
 *
 * `track` is `{ frames, rate, channels }`; `views` has one entry per deck playing the
 * track, `{ position, reverse, points }` in seconds. Every deck's playhead comes first,
 * then every deck's jump points, then — for a track held whole — the rest in order, so
 * the track worker fills what is about to be heard before what might be.
 */
export function wantedBlocks(track, views) {
  const count = blockCount(track.frames);
  const perSecond = track.rate / BLOCK_FRAMES;
  const out = [];
  const seen = new Uint8Array(count);
  const add = (index) => {
    if (index >= 0 && index < count && !seen[index]) {
      seen[index] = 1;
      out.push(index);
    }
  };
  const blockAt = (seconds) => Math.floor(Math.max(0, seconds) * perSecond);
  for (const view of views) {
    const at = blockAt(view.position);
    const ahead = Math.ceil(AHEAD_SECONDS * perSecond);
    const behind = Math.ceil(BEHIND_SECONDS * perSecond);
    const step = view.reverse ? -1 : 1;
    add(at);
    for (let i = 1; i <= ahead; i += 1) add(at + i * step);
    for (let i = 1; i <= behind; i += 1) add(at - i * step);
  }
  for (const view of views) {
    for (const point of view.points.slice(0, MAX_POINTS)) {
      const last = blockAt(point + POINT_SECONDS);
      for (let at = blockAt(point - POINT_LEAD_SECONDS); at <= last; at += 1) add(at);
    }
  }
  if (heldWhole(track.frames, track.channels)) for (let i = 0; i < count; i += 1) add(i);
  return out;
}

/**
 * Float samples in, 16-bit blocks out. Frames are written in order from a block's
 * start (`seek`), and each block is handed to `emit(index, data)` as soon as it is
 * full; `end` hands over the last, part-filled one padded with silence. The writer
 * holds one block, so a track of any length passes through a few hundred kilobytes.
 */
export class BlockWriter {
  constructor(channels, frames, emit, keep = () => true) {
    this.channels = channels;
    this.frames = frames;
    this.emit = emit;
    // A block nobody wants is counted through, not converted.
    this.keep = keep;
    this.block = null;
    this.index = 0;
    this.filled = 0;
  }

  /** Start writing at block `index`. A block part-written is abandoned. */
  seek(index) {
    this.index = index;
    this.block = null;
    this.filled = 0;
  }

  /** The next frame this writer will write. */
  get next() {
    return this.index * BLOCK_FRAMES + this.filled;
  }

  /** Append `count` frames of `planes` (one Float32Array per channel; fewer repeat). */
  write(planes, count, from = 0) {
    let done = 0;
    while (done < count && this.next < this.frames) {
      const take = Math.min(count - done, BLOCK_FRAMES - this.filled, this.frames - this.next);
      if (this.filled === 0) this.block = this.keep(this.index) ? new Int16Array(BLOCK_FRAMES * this.channels) : null;
      const n = this.block ? this.channels : 0;
      for (let c = 0; c < n; c += 1) {
        const plane = planes[c < planes.length ? c : planes.length - 1];
        const block = this.block;
        let k = this.filled * n + c;
        for (let i = from + done, last = from + done + take; i < last; i += 1, k += n) block[k] = toInt16(plane[i]);
      }
      this.filled += take;
      done += take;
      if (this.filled === BLOCK_FRAMES || this.next >= this.frames) this.flush();
    }
    return done;
  }

  /** Hand over a part-filled block, padded with silence. */
  end() {
    if (this.filled > 0) this.flush();
  }

  flush() {
    if (this.block) this.emit(this.index, this.block);
    this.index += 1;
    this.block = null;
    this.filled = 0;
  }
}

/**
 * One sample to 16 bits: rounded, clipped at full scale, and a NaN — which a corrupt
 * frame can decode to — made silence rather than full-scale noise.
 */
export function toInt16(value) {
  const scaled = value * 32768;
  if (scaled >= 32767) return 32767;
  if (scaled <= -32768) return -32768;
  if (scaled !== scaled) return 0;
  return Math.round(scaled);
}

/** A whole track's planes as blocks, in order: for PCM that already exists whole. */
export function toBlocks(planes, frames = planes[0].length, channels = Math.min(2, planes.length)) {
  const list = [];
  const writer = new BlockWriter(channels, frames, (index, data) => { list[index] = data; });
  writer.write(planes, frames);
  writer.end();
  return list;
}
