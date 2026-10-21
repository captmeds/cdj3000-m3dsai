// Portions (c) Dinkum, MIT, see THIRD-PARTY-NOTICES.md. Other parts Copyright (c) 2026 M3DS AI. All rights reserved. See LICENSE.
import { clamp } from './units.js';

/**
 * Beat grid: tempo estimation and the mapping between audio seconds and musical
 * beats. The deck's whole quantised behaviour (loops, beat jump, sync, hot cue
 * placement) is expressed against this grid.
 */

/** The rate the onset analysis is tuned at: its hop, frame and low pass are these at 44.1 kHz. */
export const ONSET_REFERENCE_RATE = 44100;

/**
 * The onset analysis's settings for a track at `sampleRate`: the 44.1 kHz ones held to
 * the same durations. Measured in samples, a 512-sample hop is 11.6 ms at 44.1 kHz and
 * 5.3 ms at 96 kHz, and the one-pole low pass lets a band twice as wide through, so
 * the same music read a different envelope — and at 48 kHz already a 174 BPM track
 * read as 87 — depending only on the rate it was recorded at. In durations, a track
 * gets the same grid whatever its rate.
 */
export function onsetSettings(sampleRate) {
  const scale = sampleRate / ONSET_REFERENCE_RATE;
  if (scale === 1) return { hop: 512, frame: 1024, alpha: 0.12 };
  const hop = Math.max(16, Math.round(512 * scale));
  return { hop, frame: 2 * hop, alpha: 1 - (1 - 0.12) ** (1 / scale) };
}

/**
 * Onset envelope: half-wave rectified energy difference of the low-passed mono
 * mix, one value per hop. Kick-driven material gives a clean pulse train here,
 * which is all a tempo estimate needs.
 */
export function onsetEnvelope(mono, { hop = 512, frame = 1024, lowpass = true, alpha = 0.12 } = {}) {
  const stream = new OnsetStream({ hop, frame, lowpass, alpha });
  stream.push(mono);
  return stream.finish(mono.length);
}

/**
 * The onset envelope, fed a track a chunk at a time — the way a long file is
 * decoded — and holding only one analysis window of samples, never the track.
 *
 * Each value is the mean energy of `frame` samples starting every `hop`, so the
 * windows overlap, and the one-pole low pass runs on through every window in
 * order: a sample in two windows is filtered twice, from the state the previous
 * window left. That is what the envelope has always been, so the stream keeps the
 * `frame` samples a window needs and replays them the same way, which makes its
 * envelope identical to the whole-array one to the bit.
 */
export class OnsetStream {
  /**
   * `firstWindow` starts the stream part-way into a track, at that window: a segment
   * of a track analysed on its own (`GridStream`). Its low pass starts from rest there,
   * so the windows it measures first are a warm-up, not the track's.
   */
  constructor({ hop = 512, frame = 1024, lowpass = true, alpha = 0.12, firstWindow = 0 } = {}) {
    this.hop = hop;
    this.frame = frame;
    this.lowpass = lowpass;
    this.alpha = alpha; // the one-pole low pass's coefficient; 0.12 at 44.1 kHz keeps the kick band
    this.lp = 0;
    this.pending = new Float32Array(Math.max(frame, hop) * 4);
    this.pendingLength = 0;
    this.first = firstWindow; // the window energies[0] is
    this.windowStart = firstWindow * hop; // the absolute sample the pending buffer starts at
    this.energies = new Float32Array(1024);
    this.count = 0;
  }

  /**
   * Feed the next `count` samples of the track. `at` is the track sample `samples[0]`
   * is, for a caller whose chunks start before this stream does; what comes before
   * the stream's position is skipped.
   */
  push(samples, count = samples.length, at = this.windowStart + this.pendingLength) {
    let read = Math.min(count, Math.max(0, this.windowStart + this.pendingLength - at));
    while (read < count) {
      const room = this.pending.length - this.pendingLength;
      const take = Math.min(room, count - read);
      this.pending.set(samples.subarray(read, read + take), this.pendingLength);
      this.pendingLength += take;
      read += take;
      while (this.pendingLength >= this.frame) {
        this.window(this.frame);
        this.pending.copyWithin(0, this.hop, this.pendingLength);
        this.pendingLength -= this.hop;
        this.windowStart += this.hop;
      }
    }
  }

  window(length) {
    const alpha = this.alpha;
    const pending = this.pending;
    let lp = this.lp;
    let sum = 0;
    for (let n = 0; n < length; n += 1) {
      const sample = pending[n];
      lp = this.lowpass ? lp + alpha * (sample - lp) : sample;
      sum += lp * lp;
    }
    this.lp = lp;
    if (this.count === this.energies.length) {
      const grown = new Float32Array(this.energies.length * 2);
      grown.set(this.energies);
      this.energies = grown;
    }
    this.energies[this.count] = length > 0 ? sum / length : 0;
    this.count += 1;
  }

  /** The envelope of a track `length` samples long: the windows at its end, which
   *  run past it, are cut short where it ends. */
  finish(length = this.windowStart + this.pendingLength) {
    return onsetDifference(this.energiesTo(Math.max(0, Math.floor(length / this.hop)), length));
  }

  /**
   * The energies of the windows from this stream's first up to window `to`
   * (exclusive), measuring any still due. A window due here is one the samples ran
   * out on: the windows at the end of a track `length` samples long, which run past
   * it, are cut short where it ends.
   */
  energiesTo(to, length) {
    while (this.first + this.count < to) {
      const start = (this.first + this.count) * this.hop;
      const available = Math.max(0, Math.min(length, start + this.frame) - start);
      // Past the samples the stream was given (a length longer than the audio) the
      // window is empty, as a read past the end of an array would be.
      const within = Math.min(available, Math.max(0, this.windowStart + this.pendingLength - start));
      const offset = start - this.windowStart;
      if (offset > 0) {
        this.pending.copyWithin(0, Math.min(offset, this.pendingLength), this.pendingLength);
        this.pendingLength = Math.max(0, this.pendingLength - offset);
        this.windowStart = start;
      }
      this.window(within);
    }
    return this.energies.subarray(0, Math.max(0, to - this.first));
  }
}

/** The onset envelope from window energies: each window's rise over the one before. */
export function onsetDifference(energies) {
  const envelope = new Float32Array(energies.length);
  for (let i = 1; i < energies.length; i += 1) envelope[i] = Math.max(0, energies[i] - energies[i - 1]);
  return envelope;
}

/**
 * Autocorrelation tempo estimate.
 *
 * Each candidate period is scored as the mean correlation of the onset envelope
 * with its first four harmonics (a comb). Scoring a whole comb, rather than a
 * single lag, is what makes the estimator prefer the musical beat over the
 * eighth-note pulse train sitting an octave above it: at the beat, every harmonic
 * of the comb lands on real onsets, while at the eighth note the odd harmonics
 * land between kicks. Ties (a perfectly periodic loop) resolve to the fastest
 * reading, which is the musical beat; a genuine half-time feel has no onset on the
 * intervening beat, so its two-beat period wins on its own.
 */
export function estimateTempo(mono, sampleRate, options = {}) {
  const { hop = 512, frame = 1024, alpha = 0.12 } = options;
  return tempoFromEnvelope(onsetEnvelope(mono, { hop, frame, alpha }), sampleRate, options);
}

/** The tempo estimate from an onset envelope already measured (`OnsetStream`). */
export function tempoFromEnvelope(envelope, sampleRate, { minBpm = 70, maxBpm = 190, hop = 512, harmonics = 16, lagStep = 0.25 } = {}) {
  const hopSeconds = hop / sampleRate;
  const minLag = Math.max(1, Math.floor(60 / maxBpm / hopSeconds));
  const maxLag = Math.min(envelope.length - 1, Math.ceil(60 / minBpm / hopSeconds));
  // Lags are searched in fractions of a hop: a real 174 BPM track has its beat
  // 29.66 hops long, and a whole-hop search can only answer 172 or 176.
  const at = (position) => {
    const index = Math.floor(position);
    const fraction = position - index;
    const next = Math.min(envelope.length - 1, index + 1);
    return envelope[index] * (1 - fraction) + envelope[next] * fraction;
  };
  const correlations = new Map();
  const correlation = (lag) => {
    const cached = correlations.get(lag);
    if (cached !== undefined) return cached;
    let sum = 0;
    let energyA = 0;
    let energyB = 0;
    for (let i = 0; i + lag < envelope.length; i += 1) {
      const a = envelope[i];
      const b = at(i + lag);
      sum += a * b;
      energyA += a * a;
      energyB += b * b;
    }
    // Normalised cross-correlation: a perfectly periodic loop scores the same at
    // one beat and at two, so the tie-break below can pick the musical beat.
    const denominator = Math.sqrt(energyA * energyB);
    const value = denominator > 0 ? sum / denominator : 0;
    correlations.set(lag, value);
    return value;
  };
  // Two scores. The broad one (a short comb, bounded by the search range) has wide
  // peaks and is what decides the tempo *family* — beat, half or double — because
  // the smallest lag wins its ties. The wide one (many harmonics, allowed past the
  // search range) is very sharp and only refines the period inside that family.
  const broadScore = (lag) => {
    let sum = 0;
    let count = 0;
    for (let k = 1; k <= 4; k += 1) {
      const harmonicLag = lag * k;
      if (harmonicLag > maxLag) break;
      sum += correlation(harmonicLag);
      count += 1;
    }
    return count > 0 ? sum / count : 0;
  };
  const sharpScore = (lag) => {
    let sum = 0;
    let count = 0;
    for (let k = 1; k <= harmonics; k += 1) {
      const harmonicLag = lag * k;
      if (harmonicLag >= envelope.length - 1) break;
      sum += correlation(harmonicLag);
      count += 1;
    }
    return count > 0 ? sum / count : 0;
  };
  let bestLag = minLag;
  let bestScore = -Infinity;
  const margin = 1.001;
  for (let lag = minLag; lag <= maxLag; lag += lagStep) {
    const score = broadScore(lag);
    if (score > bestScore * margin) {
      bestScore = score;
      bestLag = lag;
    }
  }
  // Second pass: the coarse step is too wide to place the period precisely enough
  // for a beat grid, so sharpen it inside the chosen family.
  const fineStep = lagStep / 10;
  let refinedLag = bestLag;
  let refinedScore = sharpScore(bestLag);
  for (let lag = Math.max(minLag, bestLag - lagStep * 2); lag <= bestLag + lagStep * 2; lag += fineStep) {
    const score = sharpScore(lag);
    if (score > refinedScore) {
      refinedScore = score;
      refinedLag = lag;
    }
  }
  bestLag = Math.round(refinedLag * 1000) / 1000;
  const bpm = 60 / (bestLag * hopSeconds);
  return { bpm, confidence: clamp(refinedScore, 0, 1), envelope, hopSeconds, lag: bestLag, correlations };
}

/**
 * Grid phase: slide the grid across one beat and keep the offset whose beats sit
 * on the onsets.
 */
export function estimateGridOffset(envelope, hopSeconds, bpm, { steps = 64 } = {}) {
  const beatSeconds = 60 / bpm;
  let bestOffset = 0;
  let bestScore = -Infinity;
  for (let step = 0; step < steps; step += 1) {
    const offset = (step / steps) * beatSeconds;
    let score = 0;
    let count = 0;
    for (let beat = 0; ; beat += 1) {
      const index = Math.round((offset + beat * beatSeconds) / hopSeconds);
      if (index >= envelope.length) break;
      score += envelope[index];
      count += 1;
    }
    if (count > 0) score /= count;
    if (score > bestScore) {
      bestScore = score;
      bestOffset = offset;
    }
  }
  return { offset: bestOffset, score: bestScore };
}

/**
 * Local maxima of the onset envelope, with parabolic interpolation so a peak is
 * timed to a fraction of a hop instead of being rounded to the frame grid.
 */
export function onsetPeaks(envelope, hopSeconds, { threshold = 0.25 } = {}) {
  // A loop, not Math.max(...envelope): a spread passes every frame as an argument,
  // and a six-minute track's fine envelope is ~135k frames — past V8's stack on a
  // worker and past JavaScriptCore's 65,536-argument limit, so Safari refused any
  // track longer than about three minutes.
  let max = 0;
  for (let i = 0; i < envelope.length; i += 1) if (envelope[i] > max) max = envelope[i];
  if (!(max > 0)) return [];
  const cut = max * threshold;
  const peaks = [];
  for (let i = 1; i < envelope.length - 1; i += 1) {
    const value = envelope[i];
    if (value < cut || value <= envelope[i - 1] || value < envelope[i + 1]) continue;
    const before = envelope[i - 1];
    const after = envelope[i + 1];
    const denominator = before - 2 * value + after;
    const shift = denominator !== 0 ? (0.5 * (before - after)) / denominator : 0;
    peaks.push((i + clamp(shift, -0.5, 0.5)) * hopSeconds);
  }
  return peaks;
}

/**
 * Least-squares grid fit.
 *
 * The coarse autocorrelation gets the period to within a fraction of a hop, which
 * is not good enough: a 0.1% tempo error walks the grid 25 ms off the kick over a
 * minute. This fits `peak = offset + n × period` over every detected onset with
 * outlier rejection, which pins both the tempo and the downbeat to the audio.
 */
export function refineGrid(peaks, initialPeriod, initialOffset, { iterations = 4, tolerance = 0.15 } = {}) {
  let period = initialPeriod;
  let offset = initialOffset;
  if (peaks.length < 4) return { bpm: 60 / period, offset, period, beats: peaks.length, deviation: 0 };
  for (let pass = 0; pass < iterations; pass += 1) {
    let count = 0;
    let sumX = 0;
    let sumY = 0;
    let sumXX = 0;
    let sumXY = 0;
    for (const peak of peaks) {
      const index = Math.round((peak - offset) / period);
      const residual = peak - (offset + index * period);
      if (pass > 0 && Math.abs(residual) > tolerance * period) continue; // outlier
      count += 1;
      sumX += index;
      sumY += peak;
      sumXX += index * index;
      sumXY += index * peak;
    }
    const denominator = count * sumXX - sumX * sumX;
    if (count < 4 || Math.abs(denominator) < 1e-12) break;
    const nextPeriod = (count * sumXY - sumX * sumY) / denominator;
    const nextOffset = (sumY - nextPeriod * sumX) / count;
    if (!Number.isFinite(nextPeriod) || nextPeriod <= 0) break;
    const settled = Math.abs(nextPeriod - period) < 1e-7;
    period = nextPeriod;
    offset = nextOffset;
    if (settled) break;
  }
  let sum = 0;
  let count = 0;
  for (const peak of peaks) {
    const index = Math.round((peak - offset) / period);
    const residual = peak - (offset + index * period);
    if (Math.abs(residual) > tolerance * period) continue;
    sum += residual * residual;
    count += 1;
  }
  return {
    bpm: 60 / period,
    offset: ((offset % period) + period) % period,
    period,
    beats: count,
    deviation: count > 0 ? Math.sqrt(sum / count) : 0,
  };
}

export function detectGrid(mono, sampleRate, options = {}) {
  const stream = new GridStream(options);
  stream.push(mono);
  return stream.finish(sampleRate, mono.length);
}

/**
 * Windows an onset stream starting part-way into a track measures before the ones it
 * owns, to bring its low pass to the state a stream from the start would have there.
 * Four windows of a coefficient near 0.12 leave the difference far below a double's
 * precision, so the owned windows come out identical to the bit.
 */
export const ONSET_WARM_WINDOWS = 4;

/**
 * The beat grid of a track fed a chunk at a time: the two onset envelopes the grid
 * is fitted from — the coarse one the tempo is read off, and the fine one the
 * onsets are timed on — are measured as the samples go past, and the fit runs on
 * them at the end. A two-hour mix keeps its envelopes (about 13 MB) rather than its
 * samples (over a gigabyte).
 *
 * `from` and `to` make it one segment of a track, analysed on its own — how the
 * track worker splits a long decode across threads. The segment owns the windows
 * that start inside it; its streams start ONSET_WARM_WINDOWS earlier to warm up, and
 * it needs the samples up to where its last window ends (`need`). The windows' energies
 * are its `part`, and `gridFromParts` fits the grid from every segment's parts in order,
 * the same grid a single stream over the whole track fits.
 */
export class GridStream {
  constructor(options = {}, { from = 0, to = Infinity } = {}) {
    this.options = options;
    const hop = options.hop ?? 512;
    const frame = options.frame ?? 1024;
    const alpha = options.alpha ?? 0.12;
    this.fineHop = Math.max(64, Math.floor(hop / 4));
    this.from = from;
    this.to = to;
    const warm = (step) => Math.max(0, Math.ceil(from / step) - ONSET_WARM_WINDOWS);
    this.coarse = new OnsetStream({ hop, frame, alpha, firstWindow: warm(hop) });
    this.fine = new OnsetStream({ hop: this.fineHop, frame: Math.min(frame, this.fineHop * 4), alpha, firstWindow: warm(this.fineHop) });
  }

  /** The first sample the segment reads: where its earliest warm-up window starts. */
  get start() {
    return Math.min(this.coarse.windowStart, this.fine.windowStart);
  }

  /** The sample after the last one the segment reads, in a track `length` samples long. */
  need(length) {
    const end = (stream) => (this.owned(stream, length)[1] - 1) * stream.hop + stream.frame;
    return Math.min(length, Math.max(end(this.coarse), end(this.fine)));
  }

  /** The windows of `stream` this segment owns: the ones that start inside it. */
  owned(stream, length) {
    const total = Math.max(0, Math.floor(length / stream.hop));
    return [Math.min(total, Math.ceil(this.from / stream.hop)), Math.min(total, Math.ceil(this.to / stream.hop))];
  }

  push(samples, count = samples.length, at = undefined) {
    this.coarse.push(samples, count, at);
    this.fine.push(samples, count, at);
  }

  /** The energies of the windows this segment owns, in a track `length` samples long. */
  part(length) {
    const energies = (stream) => {
      const [first, last] = this.owned(stream, length);
      return stream.energiesTo(last, length).slice(first - stream.first, last - stream.first);
    };
    return { coarse: energies(this.coarse), fine: energies(this.fine) };
  }

  finish(sampleRate, length) {
    return gridFromParts([this.part(length)], this.fineHop, sampleRate, this.options);
  }
}

/** The grid from every segment's window energies, in track order (`GridStream.part`). */
export function gridFromParts(parts, fineHop, sampleRate, options = {}) {
  const join = (key) => {
    const out = new Float32Array(parts.reduce((sum, part) => sum + part[key].length, 0));
    let at = 0;
    for (const part of parts) {
      out.set(part[key], at);
      at += part[key].length;
    }
    return out;
  };
  return gridFromEnvelopes(onsetDifference(join('coarse')), onsetDifference(join('fine')), fineHop, sampleRate, options);
}

/**
 * BEAT SYNC precision pass (21 Oct 2026): the least-squares fit weighs every onset it
 * keeps alike — hats, bass notes and the kick — and lands a few hundred ppm off (tens
 * of ms over five minutes) with the downbeat a few ms out. This finishes it the way a
 * grid is judged by ear: the period and offset, searched around the fit, that put the
 * most onset strength on the grid lines (a comb over the fine onset envelope), from
 * ±1000 ppm / ±12 ms down to 2 ppm / 0.1 ms. FINE_ONSET_LEAD is the envelope's timing
 * against a transient's start, measured on synthetic kicks and clicks.
 */
export const FINE_ONSET_LEAD = 0.0072;
export function combRefine(envelope, hopSeconds, fit) {
  const n = envelope.length;
  if (!(fit.period > 0) || n < 16) return fit;
  const duration = n * hopSeconds;
  const at = (t) => {
    const x = t / hopSeconds; const i = Math.floor(x);
    if (i < 0 || i + 1 >= n) return 0;
    const a = Math.max(0, envelope[i]); const b = Math.max(0, envelope[i + 1]);
    return a + (b - a) * (x - i);
  };
  const score = (period, offset) => {
    let sum = 0;
    for (let t = ((offset % period) + period) % period; t < duration; t += period) sum += at(t);
    return sum;
  };
  let best = { period: fit.period, offset: fit.offset, score: score(fit.period, fit.offset) };
  for (const [ppm, ppmStep, ms, msStep] of [[1000, 50, 12, 1], [60, 5, 1.5, 0.25], [6, 1, 0.3, 0.05]]) {
    const centre = best;
    for (let p = -ppm; p <= ppm; p += ppmStep) {
      const period = centre.period * (1 + p * 1e-6);
      for (let m = -ms; m <= ms; m += msStep) {
        const offset = centre.offset + m / 1000;
        const value = score(period, offset);
        if (value > best.score) best = { period, offset, score: value };
      }
    }
  }
  // Produced music is almost always on a 0.01 BPM value (rekordbox's own resolution): a
  // fit within 0.004 BPM of one is put on it, and the downbeat searched again there.
  const snapped = Math.round((60 / best.period) * 100) / 100;
  if (Math.abs(snapped - 60 / best.period) <= 0.004) {
    const period = 60 / snapped; const centre = best.offset; best = { period, offset: centre, score: -Infinity };
    for (let m = -1; m <= 1; m += 0.02) { const value = score(period, centre + m / 1000); if (value > best.score) best = { period, offset: centre + m / 1000, score: value }; }
  }
  const offset = best.offset + FINE_ONSET_LEAD;
  return { ...fit, bpm: 60 / best.period, period: best.period, offset: ((offset % best.period) + best.period) % best.period };
}

/** The grid from the two onset envelopes (`GridStream`). */
export function gridFromEnvelopes(envelope, fineEnvelope, fineHop, sampleRate, options = {}) {
  const tempo = tempoFromEnvelope(envelope, sampleRate, options);
  const peaks = onsetPeaks(fineEnvelope, fineHop / sampleRate, options);
  const coarse = estimateGridOffset(tempo.envelope, tempo.hopSeconds, tempo.bpm, options);
  const fitted = refineGrid(peaks, 60 / tempo.bpm, coarse.offset, options);
  const refined = options.comb === false ? fitted : combRefine(fineEnvelope, fineHop / sampleRate, fitted);
  return {
    bpm: refined.bpm,
    offset: refined.offset,
    confidence: tempo.confidence,
    onsetCount: peaks.length,
    gridDeviation: refined.deviation,
    beats: refined.beats,
  };
}

/**
 * The live grid used by a loaded deck. `offset` is the audio position of beat 1.
 */
export class BeatGrid {
  constructor(bpm = 120, offset = 0) {
    this.bpm = bpm;
    this.offset = offset;
  }

  get beatSeconds() {
    return 60 / this.bpm;
  }

  /** Beat index (fractional) at an audio position. Beat 1 is index 0. */
  positionToBeat(position) {
    return (position - this.offset) / this.beatSeconds;
  }

  beatToPosition(beat) {
    return this.offset + beat * this.beatSeconds;
  }

  nearestBeat(position) {
    return this.beatToPosition(Math.round(this.positionToBeat(position)));
  }

  snap(position) {
    return Math.max(0, this.nearestBeat(position));
  }

  /** Musical position inside the bar, 1-based: beat 3 of bar 7 → { beat: 3, bar: 7 }. */
  barPosition(position) {
    const beat = this.positionToBeat(position);
    const index = Math.floor(beat + 1e-9);
    return {
      beat: ((index % 4) + 4) % 4 + 1,
      bar: Math.floor(index / 4) + 1,
      beatIndex: index,
    };
  }

  /** 0..1 position inside the current beat — used for the phase meter. */
  phase(position) {
    const beat = this.positionToBeat(position);
    return beat - Math.floor(beat);
  }

  half() {
    return new BeatGrid(this.bpm / 2, this.offset);
  }

  double() {
    return new BeatGrid(this.bpm * 2, this.offset);
  }

  shiftBars(bars) {
    return new BeatGrid(this.bpm, this.offset + bars * 4 * this.beatSeconds);
  }

  toJSON() {
    return { bpm: this.bpm, offset: this.offset };
  }
}

/** TAP tempo: median of the recent tap intervals. */
export class TapTempo {
  constructor({ window: windowSize = 8, minBpm = 60, maxBpm = 200 } = {}) {
    this.taps = [];
    this.windowSize = windowSize;
    this.minBpm = minBpm;
    this.maxBpm = maxBpm;
  }

  tap(timeSeconds) {
    const last = this.taps[this.taps.length - 1];
    if (last !== undefined && timeSeconds - last > 60 / this.minBpm * 2) this.taps = [];
    this.taps.push(timeSeconds);
    if (this.taps.length > this.windowSize + 1) this.taps.shift();
    if (this.taps.length < 2) return null;
    const intervals = [];
    for (let i = 1; i < this.taps.length; i += 1) intervals.push(this.taps[i] - this.taps[i - 1]);
    intervals.sort((a, b) => a - b);
    const median = intervals[Math.floor(intervals.length / 2)];
    if (!median) return null;
    const bpm = 60 / median;
    if (bpm < this.minBpm || bpm > this.maxBpm) return null;
    return bpm;
  }

  reset() {
    this.taps = [];
  }
}
