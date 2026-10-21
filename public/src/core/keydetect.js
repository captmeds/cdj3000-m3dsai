// Copyright (c) 2026 M3DS AI. All rights reserved. See LICENSE.
/**
 * Musical key from audio, for files rekordbox has not analysed (browser extra; the
 * CDJ-3000 shows rekordbox's key on the KEY readout, p.23, and uses it for KEY SYNC,
 * p.69). A chromagram (12 pitch-class energies) is summed over the track and matched
 * against the Krumhansl-Kessler major/minor key profiles. The chroma of separate
 * segments adds up, so the track worker's parallel parts merge by summing.
 *
 * Output keys are written the way rekordbox writes them, on the Camelot wheel ("8A"),
 * so keySemitone()/keysRelated() and KEY SYNC work on them unchanged, plus the
 * classical name ("Am").
 */

const FFT_SIZE = 4096;
const TARGET_RATE = 11025;
const MIN_HZ = 65;   // C2
const MAX_HZ = 2100; // ~C7
const NOTE_NAMES = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];
const MAJOR = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
const MINOR = [6.33, 2.68, 3.52, 5.38, 2.6, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];

function fftMagnitudes(re) {
  const n = re.length;
  const im = new Float64Array(n);
  for (let i = 1, j = 0; i < n; i += 1) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) { const t = re[i]; re[i] = re[j]; re[j] = t; }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len;
    const wr = Math.cos(ang); const wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let cr = 1; let ci = 0;
      for (let k = 0; k < len / 2; k += 1) {
        const a = i + k; const b = a + len / 2;
        const tr = re[b] * cr - im[b] * ci; const ti = re[b] * ci + im[b] * cr;
        re[b] = re[a] - tr; im[b] = im[a] - ti; re[a] += tr; im[a] += ti;
        const nr = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = nr;
      }
    }
  }
  const mags = new Float64Array(n / 2);
  for (let i = 0; i < n / 2; i += 1) mags[i] = Math.hypot(re[i], im[i]);
  return mags;
}

/** Streaming chromagram over the frames in [from, to). */
export class ChromaStream {
  constructor(sampleRate, { from = 0, to = Infinity } = {}) {
    this.factor = Math.max(1, Math.round(sampleRate / TARGET_RATE));
    this.rate = sampleRate / this.factor;
    this.from = from; this.to = to;
    this.frame = new Float64Array(FFT_SIZE);
    this.fill = 0; this.acc = 0; this.accCount = 0;
    this.chroma = new Float64Array(12);
    this.window = new Float64Array(FFT_SIZE);
    for (let i = 0; i < FFT_SIZE; i += 1) this.window[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (FFT_SIZE - 1));
    // Each FFT bin's pitch class (or -1 outside the range).
    this.binClass = new Int8Array(FFT_SIZE / 2).fill(-1);
    for (let k = 1; k < FFT_SIZE / 2; k += 1) {
      const hz = (k * this.rate) / FFT_SIZE;
      if (hz < MIN_HZ || hz > MAX_HZ) continue;
      const midi = 69 + 12 * Math.log2(hz / 440);
      this.binClass[k] = ((Math.round(midi) % 12) + 12) % 12;
    }
  }

  /** `mono` channel data (or the mean of channels), `count` frames starting at track frame `at`. */
  push(mono, count, at = 0) {
    const start = Math.max(0, this.from - at);
    const end = Math.min(count, this.to - at);
    for (let i = start; i < end; i += 1) {
      this.acc += mono[i]; this.accCount += 1;
      if (this.accCount < this.factor) continue;
      this.frame[this.fill++] = this.acc / this.accCount;
      this.acc = 0; this.accCount = 0;
      if (this.fill === FFT_SIZE) this.flush();
    }
  }

  flush() {
    const re = new Float64Array(FFT_SIZE);
    for (let i = 0; i < FFT_SIZE; i += 1) re[i] = this.frame[i] * this.window[i];
    const mags = fftMagnitudes(re);
    const frameChroma = new Float64Array(12);
    for (let k = 0; k < mags.length; k += 1) { const c = this.binClass[k]; if (c >= 0) frameChroma[c] += mags[k]; }
    let max = 0; for (const v of frameChroma) max = Math.max(max, v);
    if (max > 1e-6) for (let c = 0; c < 12; c += 1) this.chroma[c] += frameChroma[c] / max;
    this.fill = 0;
  }

  part() { return Array.from(this.chroma); }
}

export function mergeChroma(parts) {
  const sum = new Array(12).fill(0);
  for (const part of parts) if (Array.isArray(part)) part.forEach((v, i) => { sum[i] += v || 0; });
  return sum;
}

function correlate(a, b) {
  const ma = a.reduce((s, v) => s + v, 0) / 12; const mb = b.reduce((s, v) => s + v, 0) / 12;
  let num = 0; let da = 0; let db = 0;
  for (let i = 0; i < 12; i += 1) { num += (a[i] - ma) * (b[i] - mb); da += (a[i] - ma) ** 2; db += (b[i] - mb) ** 2; }
  return da > 0 && db > 0 ? num / Math.sqrt(da * db) : 0;
}

/** Camelot position for a tonic pitch class (C = 0); the inverse of media.keySemitone. */
export function camelotFor(semitone, minor) {
  for (let wheel = 1; wheel <= 12; wheel += 1) if ((7 * wheel + (minor ? 1 : 4)) % 12 === semitone) return `${wheel}${minor ? 'A' : 'B'}`;
  return '--';
}

/** Best key for a 12-bin chroma: { key: '8A', name: 'Am', semitone, minor, confidence } or null. */
export function detectKey(chroma) {
  if (!Array.isArray(chroma) || chroma.length !== 12 || chroma.reduce((s, v) => s + v, 0) <= 0) return null;
  let best = null; let second = -Infinity;
  for (let tonic = 0; tonic < 12; tonic += 1) {
    for (const minor of [false, true]) {
      const profile = minor ? MINOR : MAJOR;
      const rotated = chroma.map((_, i) => chroma[(i + tonic) % 12]);
      const r = correlate(rotated, profile);
      if (!best || r > best.r) { if (best) second = Math.max(second, best.r); best = { r, tonic, minor }; } else second = Math.max(second, r);
    }
  }
  if (!best || best.r < 0.3) return null;
  return {
    key: camelotFor(best.tonic, best.minor),
    name: `${NOTE_NAMES[best.tonic]}${best.minor ? 'm' : ''}`,
    semitone: best.tonic,
    minor: best.minor,
    confidence: Math.max(0, Math.min(1, best.r - second + 0.5)),
  };
}
