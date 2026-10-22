// Copyright (c) 2026 M3DS AI. All rights reserved. See LICENSE.
// Original onset preprocessing from pre-recorded public behavior, not the previous source.
export const ONSET_REFERENCE_RATE = 44100;
export const ONSET_WARM_WINDOWS = 4;
export const FINE_ONSET_LEAD = 0.0072;

/** Preserve the reference window duration and first-order filter time constant. */
export function onsetSettings(sampleRate) {
  const hop = Math.round(512 * sampleRate / ONSET_REFERENCE_RATE);
  return {hop, frame: hop * 2, alpha: 1 - Math.pow(0.88, ONSET_REFERENCE_RATE / sampleRate)};
}

/** Positive frame-energy changes; the first frame has no predecessor. */
export function onsetDifference(energy) {
  const novelty = new Float32Array(energy.length);
  for (let i = 1; i < energy.length; i++) novelty[i] = Math.max(0, energy[i] - energy[i - 1]);
  return novelty;
}

/** Quarter-maximum local peaks with a three-point parabolic time estimate. */
export function onsetPeaks(envelope, hopSeconds, {threshold = .25} = {}) {
  let maximum = 0;
  for (const value of envelope) if (value > maximum) maximum = value;
  const times = [];
  if (!(maximum > 0)) return times;
  for (let i = 1; i + 1 < envelope.length; i++) {
    const a = envelope[i - 1], b = envelope[i], c = envelope[i + 1];
    if (b < maximum * threshold || !(b > a && b >= c)) continue;
    const curve = a - 2 * b + c;
    const delta = curve ? .5 * (a - c) / curve : 0;
    times.push((i + delta) * hopSeconds);
  }
  return times;
}

/**
 * Bounded chunk assembly with overlapping mean-square windows. Compatibility includes
 * applying filter state across overlapping windows, and shortening final windows rather
 * than zero-padding them. These choices were observed in the baseline recordings.
 */
export class OnsetStream {
  constructor({hop = 512, frame = 1024, lowpass = true, alpha = .12, firstWindow = 0} = {}) {
    if (!Number.isInteger(hop) || hop < 1 || !Number.isInteger(frame) || frame < hop)
      throw new RangeError('Onset windows require an integer frame >= hop > 0');
    this.hop = hop; this.frame = frame; this.lowpass = lowpass; this.alpha = alpha;
    this.lp = 0; this.pending = new Float32Array(Math.max(4096, frame));
    this.pendingLength = 0; this.first = firstWindow; this.windowStart = firstWindow * hop; this.cursor = 0;
    this.energies = new Float32Array(1024); this.count = 0;
  }
  window(length) {
    let power = 0;
    for (let j = 0; j < length; j++) {
      const sample = this.pending[this.cursor + j];
      this.lp = this.lowpass ? this.lp + this.alpha * (sample - this.lp) : sample;
      power += this.lp * this.lp;
    }
    if (this.count === this.energies.length) {
      const expanded = new Float32Array(this.energies.length * 2);
      expanded.set(this.energies); this.energies = expanded;
    }
    this.energies[this.count++] = length > 0 ? power / length : 0;
  }
  push(samples, count = samples.length, startFrame = this.windowStart + this.pendingLength) {
    const skipped = Math.max(0, this.windowStart + this.pendingLength - startFrame);
    if (skipped >= count) return;
    samples = samples.subarray ? samples.subarray(skipped, count) : samples.slice(skipped, count);
    const accepted = count - skipped;
    const length = this.pendingLength + accepted;
    if (length > this.pending.length) {
      let size = this.pending.length; while (size < length) size *= 2;
      const expanded = new Float32Array(size);
      expanded.set(this.pending.subarray(this.cursor, this.cursor + this.pendingLength));
      this.pending = expanded; this.cursor = 0;
    } else if (this.cursor) {
      this.pending.copyWithin(0, this.cursor, this.cursor + this.pendingLength); this.cursor = 0;
    }
    this.pending.fill(0, this.pendingLength, length);
    this.pending.set(samples, this.pendingLength); this.pendingLength = length;
    while (this.pendingLength >= this.frame) {
      this.window(this.frame); this.cursor += this.hop;
      this.windowStart += this.hop; this.pendingLength -= this.hop;
    }
    this.pending.copyWithin(0, this.cursor, this.cursor + this.pendingLength); this.cursor = 0;
  }
  energiesTo(lastWindow, endFrame) {
    endFrame = endFrame ?? 0;
    const length = Math.max(0, lastWindow - this.first);
    while (this.count < length) {
      const start = (this.first + this.count) * this.hop;
      if (start > this.windowStart) {
        const distance = start - this.windowStart;
        this.cursor += Math.min(distance, this.pendingLength);
        this.pendingLength = Math.max(0, this.pendingLength - distance); this.windowStart = start;
      }
      this.window(Math.max(0, Math.min(this.frame, this.pendingLength, endFrame - this.windowStart)));
    }
    this.pending.copyWithin(0, this.cursor, this.cursor + this.pendingLength); this.cursor = 0;
    const result = new Float32Array(length);
    result.set(this.energies.subarray(0, Math.min(length, this.count)));
    return result;
  }
  finish() {
    const end = this.windowStart + this.pendingLength;
    return onsetDifference(this.energiesTo(Math.floor(end / this.hop), end));
  }
}
export function onsetEnvelope(samples, options = {}) {
  const stream = new OnsetStream(options); stream.push(samples); return stream.finish();
}
