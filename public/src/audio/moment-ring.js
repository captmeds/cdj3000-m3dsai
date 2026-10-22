// Copyright (c) 2026 M3DS AI. All rights reserved. See LICENSE.
export const MOMENT_SECONDS = 30;
export class MomentRing {
  constructor(rate, seconds = MOMENT_SECONDS) {
    if (!Number.isFinite(rate) || rate < 8000 || rate > 96000) throw Error('Mix Moments supports audio rates from 8 to 96 kHz.');
    this.rate = rate; this.capacity = Math.ceil(rate * Math.min(MOMENT_SECONDS, Math.max(1, seconds)));
    this.planes = [new Float32Array(this.capacity), new Float32Array(this.capacity)]; this.cursor = 0; this.frames = 0;
  }
  push(left, right, length = left?.length || 128) {
    for (let i = 0; i < length; i++) {
      this.planes[0][this.cursor] = left?.[i] || 0; this.planes[1][this.cursor] = right?.[i] ?? left?.[i] ?? 0;
      this.cursor = (this.cursor + 1) % this.capacity;
    }
    this.frames = Math.min(this.capacity, this.frames + length);
  }
  snapshot() {
    const from = (this.cursor - this.frames + this.capacity) % this.capacity;
    return this.planes.map(plane => {
      const out = new Float32Array(this.frames), first = Math.min(this.frames, this.capacity - from);
      out.set(plane.subarray(from, from + first)); if (first < this.frames) out.set(plane.subarray(0, this.frames - first), first); return out;
    });
  }
}
export function trimFrames(clip, start, end) {
  const duration = clip.planes[0].length / clip.rate;
  const a = Math.max(0, Math.min(duration, Number(start) || 0));
  const b = Math.max(a, Math.min(duration, Number.isFinite(Number(end)) ? Number(end) : duration));
  if (b - a < .25) throw Error('Choose at least 0.25 seconds for this moment.');
  return { from: Math.floor(a * clip.rate), to: Math.min(clip.planes[0].length, Math.ceil(b * clip.rate)), start: a, end: b, duration: b - a };
}
