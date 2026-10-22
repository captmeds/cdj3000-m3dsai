// Copyright (c) 2026 M3DS AI. All rights reserved. See LICENSE.
// Original tempo and beat-grid estimation (S4g). Written from the public call contract
// (names, arguments and result fields used by audio/library.js); the previous implementation
// was not read. Method: onset-envelope autocorrelation with a harmonic comb and a
// half-period penalty for the coarse tempo, then a phase-coherent Fourier comb over the fine
// envelope for fractional BPM and first-beat phase, then onset-peak residual alignment.
import { OnsetStream, onsetPeaks, onsetDifference, onsetSettings } from './onset-envelope.js';

export const TEMPO_MIN = 70, TEMPO_MAX = 180;
const WARM = 4;
const TAU = Math.PI * 2;
export const fineHopFor = (hop) => Math.max(64, Math.floor(hop / 4));

/** Detrended, non-negative copy of an onset envelope (removes slow loudness drift). */
function whiten(env, radius) {
  const n = env.length, out = new Float32Array(n);
  let sum = 0, lo = 0, hi = -1;
  for (let i = 0; i < n; i++) {
    while (hi < Math.min(n - 1, i + radius)) sum += env[++hi];
    while (lo < i - radius) sum -= env[lo++];
    out[i] = Math.max(0, env[i] - sum / (hi - lo + 1));
  }
  return out;
}

/** Normalised autocorrelation sampled at fractional lags (linear interpolation). */
function correlator(x) {
  let energy = 0; for (const v of x) energy += v * v;
  const cache = new Map();
  const at = (lag) => {
    if (!(energy > 0) || lag < 1 || lag >= x.length - 1) return 0;
    if (cache.has(lag)) return cache.get(lag);
    let s = 0; for (let i = 0; i + lag < x.length; i++) s += x[i] * x[i + lag];
    const v = s / energy; cache.set(lag, v); return v;
  };
  return (lag) => { const a = Math.floor(lag), f = lag - a; return at(a) * (1 - f) + at(a + 1) * f; };
}

/** Coarse tempo from an onset envelope sampled every `hopSeconds`. */
export function tempoFromEnvelope(envelope, hopSeconds) {
  const x = whiten(envelope, Math.max(2, Math.round(0.5 / hopSeconds)));
  const A = correlator(x), correlations = new Map();
  let best = { bpm: 120, score: -Infinity, lag: 60 / (120 * hopSeconds) };
  for (let bpm = TEMPO_MIN; bpm < TEMPO_MAX; bpm += 0.25) {
    const lag = 60 / (bpm * hopSeconds);
    const score = A(lag) + 0.5 * A(2 * lag) + 0.25 * A(4 * lag) - 0.5 * A(lag / 2);
    correlations.set(+lag.toFixed(3), score);
    if (score > best.score) best = { bpm, score, lag };
  }
  const confidence = Math.max(0, Math.min(1, A(best.lag)));
  return { bpm: best.bpm, confidence, hopSeconds, lag: best.lag, correlations };
}

/** Whole-buffer coarse tempo (kept for API compatibility). */
export function estimateTempo(mono, sampleRate, options = {}) {
  options = { ...onsetSettings(sampleRate), ...options };
  const hop = options.hop || Math.round(512 * sampleRate / 44100);
  const stream = new OnsetStream({ hop, frame: options.frame || hop * 2, alpha: options.alpha ?? 0.12 });
  stream.push(mono); const envelope = stream.finish(), hopSeconds = hop / sampleRate;
  return { ...tempoFromEnvelope(envelope, hopSeconds), envelope };
}

/** Attack times: for each onset peak, the interpolated 10% crossing on its rising edge. */
export function onsetRises(fine, hopSeconds) {
  const out = [];
  for (const t of onsetPeaks(fine, hopSeconds)) {
    let i = Math.round(t / hopSeconds); const half = fine[i] * RISE_FRACTION;
    while (i > 0 && fine[i - 1] > half) i--;
    const a = i > 0 ? fine[i - 1] : 0, b = fine[i];
    out.push((i - (b > a ? (b - half) / (b - a) : 0)) * hopSeconds);
  }
  return out;
}

function comb(fine, hopSeconds, period) {
  let re = 0, im = 0, w = TAU * hopSeconds / period;
  for (let n = 0; n < fine.length; n++) { const v = fine[n]; if (v) { re += v * Math.cos(w * n); im -= v * Math.sin(w * n); } }
  return { mag: Math.hypot(re, im), phase: Math.atan2(-im, re) };
}

/** Fractional BPM near `bpm` that maximises phase-coherent onset energy. */
export function combRefine(fine, hopSeconds, bpm) {
  const score = (b) => comb(fine, hopSeconds, 60 / b).mag;
  let best = bpm, top = score(bpm);
  for (const [span, step] of [[1.5, 0.02], [0.03, 0.002], [0.003, 0.0002]]) {
    const centre = best;
    for (let b = centre - span; b <= centre + span + 1e-9; b += step) { const s = score(b); if (s > top) { top = s; best = b; } }
  }
  return Math.min(TEMPO_MAX, Math.max(TEMPO_MIN, best));
}

/** First-beat time in [0, period) for a fixed BPM from comb phase plus onset-peak residuals. */
export function estimateGridOffset(fine, hopSeconds, bpm) {
  const p = 60 / bpm, { phase } = comb(fine, hopSeconds, p);
  let offset = ((phase / TAU) * p % p + p) % p;
  // Earliest attack per beat: decaying tones can leave several smaller envelope peaks after
  // the attack, so only the first rise near each grid line is used.
  const first = earliestPerBeat(onsetRises(fine, hopSeconds), offset, p, Math.min(0.06, p / 4));
  if (first.size) { const r = [...first.values()].sort((a, b) => a - b); offset += r[r.length >> 1]; }
  // A beat a hair before the track start is reported as a tiny negative offset, not ~one period.
  const folded = ((offset + shiftFor(hopSeconds)) % p + p) % p;
  return folded > p - 0.005 ? folded - p : folded;
}
function earliestPerBeat(times, offset, p, tol) {
  const first = new Map();
  for (const t of times) { const k = Math.round((t - offset) / p), d = t - offset - k * p; if (Math.abs(d) < tol && !(first.get(k) <= d)) first.set(k, d); }
  return first;
}
// Envelope samples are stamped at their window start; a window (two fine hops) registers an
// attack before it is centred on it. Shift = window length minus a measured attack-ramp
// allowance, calibrated between soft and sharp synthetic kicks (docs/rewrite-s4g.md).
export const ATTACK_ALLOWANCE = 0.0008;
export const RISE_FRACTION = 0.1;
const shiftFor = (hopSeconds) => 2 * hopSeconds - ATTACK_ALLOWANCE;

const tidy = (bpm) => { const r = Math.round(bpm); return Math.abs(bpm - r) < 0.015 ? r : Math.round(bpm * 100) / 100; };

/** Grid statistics for a BPM/offset: onset count, beats explained and mean deviation. */
export function refineGrid(fine, hopSeconds, grid) {
  const p = 60 / grid.bpm, rises = onsetRises(fine, hopSeconds), tol = Math.min(0.05, p / 8);
  const first = earliestPerBeat(rises, grid.offset - shiftFor(hopSeconds), p, tol);
  let dev = 0; for (const d of first.values()) dev += Math.abs(d);
  return { ...grid, onsetCount: rises.length, gridDeviation: first.size ? dev / first.size : 0, beats: first.size };
}

/** Full grid from coarse + fine onset envelopes. */
export function gridFromEnvelopes(coarse, fine, sampleRate, options = {}) {
  const hop = options.hop || Math.round(512 * sampleRate / 44100), hc = hop / sampleRate, hf = fineHopFor(hop) / sampleRate;
  let total = 0; for (const v of fine) total += v;
  if (!(total > 0) || coarse.length < 8) return { bpm: 120, offset: 0, confidence: 0, onsetCount: 0, gridDeviation: 0, beats: 0 };
  const coarseTempo = tempoFromEnvelope(coarse, hc);
  const bpm = tidy(combRefine(fine, hf, coarseTempo.bpm));
  const offset = estimateGridOffset(fine, hf, bpm);
  return refineGrid(fine, hf, { bpm, offset, confidence: coarseTempo.confidence });
}

/** Streaming grid analysis of [from, to); `start` includes warm-up windows before `from`. */
export class GridStream {
  constructor(options = {}, { from = 0, to = Infinity } = {}) {
    const hop = options.hop || 512, alpha = options.alpha ?? 0.12;
    this.options = { ...options, hop }; this.fineHop = fineHopFor(hop); this.from = from; this.to = to;
    const make = (h) => { const first = Math.max(0, Math.floor(from / h) - WARM); return { h, first, keep: Math.floor(from / h), s: new OnsetStream({ hop: h, frame: h * 2, alpha, firstWindow: first }) }; };
    this.coarse = make(hop); this.fine = make(this.fineHop);
    this.start = Math.min(this.coarse.first * hop, this.fine.first * this.fineHop);
  }
  need(frames) { return Math.min(frames, this.to + this.options.hop); }
  push(samples, count = samples.length, at = this.start) { for (const b of [this.coarse, this.fine]) b.s.push(samples, count, at); }
  part(frames) {
    const end = Math.min(this.to, frames), env = (b) => {
      const last = Math.floor(end / b.h); const e = onsetDifference(b.s.energiesTo(last, Math.min(frames, end + b.h)));
      return e.slice(b.keep - b.first);
    };
    return { coarse: env(this.coarse), fine: env(this.fine) };
  }
  finish(sampleRate, frames) { const p = this.part(frames); return gridFromEnvelopes(p.coarse, p.fine, sampleRate, this.options); }
}

/** Merge segment parts (track order) and estimate the grid. */
export function gridFromParts(parts, fineHop, sampleRate, options = {}) {
  const join = (k) => { const n = parts.reduce((s, p) => s + p[k].length, 0), out = new Float32Array(n); let o = 0; for (const p of parts) { out.set(p[k], o); o += p[k].length; } return out; };
  return gridFromEnvelopes(join('coarse'), join('fine'), sampleRate, options);
}

/** Whole-buffer grid. */
export function detectGrid(mono, sampleRate, options = {}) {
  options = { ...onsetSettings(sampleRate), ...options };
  const s = new GridStream(options, { from: 0, to: mono.length }); s.push(mono, mono.length, 0); return s.finish(sampleRate, mono.length);
}
