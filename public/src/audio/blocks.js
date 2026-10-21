// Copyright (c) 2026 M3DS AI. All rights reserved. See LICENSE.
// Track sample blocks for the deck worklet: fixed-size Int16 interleaved blocks at the
// file's own rate. Short tracks are held whole; long ones as a window around each
// deck's playhead plus a few seconds after every jump target (cues, hot cues, loop…).

export const BLOCK_FRAMES = 32768; // must equal the worklet's constant
export const WHOLE_TRACK_BYTES = 64 * 1024 * 1024; // ≈6 min of 44.1 kHz stereo
export const AHEAD_SECONDS = 20;
export const BEHIND_SECONDS = 6;
export const POINT_SECONDS = 3;
export const POINT_LEAD_SECONDS = 0.05;
export const MAX_POINTS = 24;

export const blockCount = (frames) => Math.ceil(frames / BLOCK_FRAMES);
export const blockBytes = (channels) => 2 * channels * BLOCK_FRAMES;
export const trackBytes = (frames, channels) => blockBytes(channels) * blockCount(frames);
export const heldWhole = (frames, channels) => trackBytes(frames, channels) <= WHOLE_TRACK_BYTES;

/** Block indices wanted for `track` ({frames, rate, channels}) given deck `views`, most urgent first. */
export function wantedBlocks(track, views) {
  const total = blockCount(track.frames);
  const bps = track.rate / BLOCK_FRAMES;
  const order = [];
  const taken = new Set();
  const want = (i) => { if (i >= 0 && i < total && !taken.has(i)) { taken.add(i); order.push(i); } };
  const indexAt = (sec) => Math.floor(bps * (sec > 0 ? sec : 0));
  const fwd = Math.ceil(bps * AHEAD_SECONDS);
  const back = Math.ceil(bps * BEHIND_SECONDS);
  views.forEach(({ position, reverse }) => {
    const here = indexAt(position);
    const dir = reverse ? -1 : 1;
    want(here);
    for (let k = 1; k <= fwd; k++) want(here + dir * k);
    for (let k = 1; k <= back; k++) want(here - dir * k);
  });
  views.forEach(({ points }) => {
    points.slice(0, MAX_POINTS).forEach((pt) => {
      for (let i = indexAt(pt - POINT_LEAD_SECONDS), stop = indexAt(pt + POINT_SECONDS); i <= stop; i++) want(i);
    });
  });
  if (heldWhole(track.frames, track.channels)) for (let i = 0; i < total; i++) want(i);
  return order;
}

/** Float sample → int16 with rounding, clipping, NaN → 0. */
export function toInt16(x) {
  const s = x * 32768;
  if (Number.isNaN(s)) return 0;
  return s >= 32767 ? 32767 : s <= -32768 ? -32768 : Math.round(s);
}

/** Streams float planes into blocks, emitting each block when full. */
export class BlockWriter {
  constructor(channels, frames, emit, keep = () => true) {
    Object.assign(this, { channels, frames, emit, keep });
    this.block = null;
    this.index = 0;
    this.filled = 0;
  }

  seek(index) { this.index = index; this.filled = 0; this.block = null; }

  get next() { return this.filled + this.index * BLOCK_FRAMES; }

  write(planes, count, from = 0) {
    const chans = this.channels;
    let written = 0;
    while (written < count && this.next < this.frames) {
      const n = Math.min(count - written, BLOCK_FRAMES - this.filled, this.frames - this.next);
      if (!this.filled) this.block = this.keep(this.index) ? new Int16Array(chans * BLOCK_FRAMES) : null;
      if (this.block) {
        const dst = this.block;
        for (let c = 0; c < chans; c++) {
          const src = planes[Math.min(c, planes.length - 1)];
          const base = from + written;
          for (let f = 0; f < n; f++) dst[(this.filled + f) * chans + c] = toInt16(src[base + f]);
        }
      }
      this.filled += n;
      written += n;
      if (this.filled === BLOCK_FRAMES || this.next >= this.frames) this.flush();
    }
    return written;
  }

  end() { if (this.filled) this.flush(); }

  flush() {
    if (this.block) this.emit(this.index, this.block);
    this.block = null;
    this.filled = 0;
    this.index++;
  }
}

/** Whole planes → array of blocks. */
export function toBlocks(planes, frames = planes[0].length, channels = Math.min(2, planes.length)) {
  const blocks = [];
  const w = new BlockWriter(channels, frames, (i, d) => { blocks[i] = d; });
  w.write(planes, frames);
  w.end();
  return blocks;
}
