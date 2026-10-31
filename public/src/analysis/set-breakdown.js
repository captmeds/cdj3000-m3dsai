// Copyright (c) 2026 M3DS AI. All rights reserved. See LICENSE.
// Set Breakdown: in-browser mix annotation.
// Real signal processing: radix-2 STFT, onset-envelope BPM (tempo-grid), skin-colour
// and frame-difference hand blobs. Event labels are heuristics on those measurements.
// Hand-to-control mapping assumes a frontal two-deck booth and is marked uncertain
// unless the spectrogram agrees. No network calls and no learned hand model.

import { estimateTempo } from '../core/tempo-grid.js';

export const AUDIO_LIMIT_SECONDS = 180;
export const VISION_LIMIT_SECONDS = 45;
export const TARGET_RATE = 11025;

/** Frontal booth zones in normalised video coordinates (origin top-left). */
export const CONTROL_ZONES = Object.freeze([
  { id: 'deckA.jog', label: 'DECK A · JOG', x: 0.02, y: 0.18, w: 0.22, h: 0.34 },
  { id: 'deckA.loop', label: 'DECK A · LOOP', x: 0.04, y: 0.54, w: 0.18, h: 0.16 },
  { id: 'ch1.eq.high', label: 'CH A · HI', x: 0.30, y: 0.05, w: 0.10, h: 0.12 },
  { id: 'ch1.eq.mid', label: 'CH A · MID', x: 0.30, y: 0.17, w: 0.10, h: 0.12 },
  { id: 'ch1.eq.low', label: 'CH A · LOW', x: 0.30, y: 0.30, w: 0.10, h: 0.13 },
  { id: 'ch1.color', label: 'CH A · FILTER', x: 0.40, y: 0.14, w: 0.10, h: 0.20 },
  { id: 'ch1.fader', label: 'CH A · LDR', x: 0.31, y: 0.46, w: 0.08, h: 0.32 },
  { id: 'beatfx.level', label: 'BEAT FX', x: 0.44, y: 0.02, w: 0.12, h: 0.11 },
  { id: 'ch2.color', label: 'CH B · FILTER', x: 0.52, y: 0.14, w: 0.10, h: 0.20 },
  { id: 'ch2.eq.high', label: 'CH B · HI', x: 0.62, y: 0.05, w: 0.10, h: 0.12 },
  { id: 'ch2.eq.mid', label: 'CH B · MID', x: 0.62, y: 0.17, w: 0.10, h: 0.12 },
  { id: 'ch2.eq.low', label: 'CH B · LOW', x: 0.62, y: 0.30, w: 0.10, h: 0.13 },
  { id: 'ch2.fader', label: 'CH B · LDR', x: 0.62, y: 0.46, w: 0.08, h: 0.32 },
  { id: 'deckB.jog', label: 'DECK B · JOG', x: 0.76, y: 0.18, w: 0.22, h: 0.34 },
  { id: 'deckB.loop', label: 'DECK B · LOOP', x: 0.78, y: 0.54, w: 0.18, h: 0.16 },
  { id: 'crossfader', label: 'X-FADER', x: 0.38, y: 0.82, w: 0.24, h: 0.14 },
]);

const ZONE_KIND = {
  'ch1.color': 'filter', 'ch2.color': 'filter',
  'ch1.eq.low': 'eq', 'ch1.eq.mid': 'eq', 'ch1.eq.high': 'eq',
  'ch2.eq.low': 'eq', 'ch2.eq.mid': 'eq', 'ch2.eq.high': 'eq',
  'ch1.fader': 'level', 'ch2.fader': 'level',
  crossfader: 'transition',
  'deckA.loop': 'loop', 'deckB.loop': 'loop',
  'beatfx.level': 'effect',
};

const db = (v) => 20 * Math.log10(Math.max(v, 1e-6));

/** Radix-2 real FFT magnitude, bins 0 .. n/2 - 1. `n` must be a power of two. */
export function fftMagnitudes(input) {
  const n = input.length;
  if (n < 2 || (n & (n - 1))) throw new Error('fft length must be a power of two');
  const re = new Float64Array(n);
  const im = new Float64Array(n);
  for (let i = 0; i < n; i++) re[i] = input[i];
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) { const t = re[i]; re[i] = re[j]; re[j] = t; }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = -2 * Math.PI / len;
    const wlenRe = Math.cos(ang), wlenIm = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let wr = 1, wi = 0;
      for (let j = 0; j < len / 2; j++) {
        const u = re[i + j], v = im[i + j];
        const k = i + j + len / 2;
        const tr = wr * re[k] - wi * im[k];
        const ti = wr * im[k] + wi * re[k];
        re[i + j] = u + tr; im[i + j] = v + ti;
        re[k] = u - tr; im[k] = v - ti;
        const nwr = wr * wlenRe - wi * wlenIm;
        wi = wr * wlenIm + wi * wlenRe;
        wr = nwr;
      }
    }
  }
  const mag = new Float32Array(n / 2);
  for (let i = 0; i < mag.length; i++) mag[i] = Math.hypot(re[i], im[i]);
  return mag;
}

function hann(n) {
  const w = new Float32Array(n);
  for (let i = 0; i < n; i++) w[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (n - 1));
  return w;
}

function smooth(arr, radius) {
  const out = new Float32Array(arr.length);
  for (let i = 0; i < arr.length; i++) {
    let s = 0, c = 0;
    const a = Math.max(0, i - radius), b = Math.min(arr.length - 1, i + radius);
    for (let j = a; j <= b; j++) { s += arr[j]; c++; }
    out[i] = s / c;
  }
  return out;
}

function indexAt(time, t) {
  let lo = 0, hi = time.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (time[mid] < t) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/** STFT band energies plus a compact colour spectrogram (high frequencies at the top). */
export function analyseSpectrum(mono, sampleRate, { fftSize = 1024, hop = 512, columns = 360, rows = 64 } = {}) {
  const window = hann(fftSize);
  const frames = Math.max(0, Math.floor((mono.length - fftSize) / hop));
  const low = new Float32Array(frames), mid = new Float32Array(frames), high = new Float32Array(frames), time = new Float32Array(frames);
  const hz = sampleRate / fftSize;
  const range = (hz0, hz1) => [Math.max(1, Math.floor(hz0 / hz)), Math.min(fftSize / 2 - 1, Math.ceil(hz1 / hz))];
  const bands = { low: range(40, 160), mid: range(250, 1800), high: range(2200, Math.min(5200, sampleRate / 2 - 80)) };
  const spec = new Float32Array(columns * rows);
  const frame = new Float32Array(fftSize);
  let peak = 1e-8;
  for (let f = 0; f < frames; f++) {
    const off = f * hop;
    for (let i = 0; i < fftSize; i++) frame[i] = mono[off + i] * window[i];
    const mag = fftMagnitudes(frame);
    for (const name of ['low', 'mid', 'high']) {
      let s = 0;
      const [a, b] = bands[name];
      for (let i = a; i <= b; i++) s += mag[i] * mag[i];
      const value = Math.sqrt(s / (b - a + 1));
      if (name === 'low') low[f] = value;
      else if (name === 'mid') mid[f] = value;
      else high[f] = value;
    }
    time[f] = (off + fftSize / 2) / sampleRate;
    const col = Math.min(columns - 1, Math.floor((f / Math.max(1, frames - 1)) * (columns - 1)));
    for (let row = 0; row < rows; row++) {
      const frac = row / (rows - 1);
      const bin = Math.min(mag.length - 1, Math.max(1, Math.round(Math.pow(mag.length - 1, 1 - frac))));
      const cell = col * rows + row;
      if (mag[bin] > spec[cell]) spec[cell] = mag[bin];
      if (spec[cell] > peak) peak = spec[cell];
    }
  }
  const rgba = new Uint8ClampedArray(columns * rows * 4);
  for (let i = 0; i < spec.length; i++) {
    const t = Math.max(0, Math.min(1, Math.log10(1 + spec[i] * 9 / peak) / Math.log10(10)));
    const [r, g, b] = specColor(t);
    const o = i * 4;
    rgba[o] = r; rgba[o + 1] = g; rgba[o + 2] = b; rgba[o + 3] = 255;
  }
  return { low, mid, high, time, frames, sampleRate, spectrogram: { columns, rows, rgba } };
}

function specColor(t) {
  const stops = [[6, 4, 18], [70, 16, 140], [20, 70, 190], [10, 170, 120], [220, 210, 40], [255, 248, 230]];
  const x = t * (stops.length - 1);
  const i = Math.min(stops.length - 2, Math.floor(x));
  const f = x - i;
  return stops[i].map((v, k) => Math.round(v + (stops[i + 1][k] - v) * f));
}

function mergeEvents(events, gap = 0.45) {
  const sorted = [...events].sort((a, b) => a.t - b.t);
  const out = [];
  for (const event of sorted) {
    const prev = out.at(-1);
    const same = prev && prev.kind === event.kind && prev.band === event.band && prev.direction === event.direction;
    if (same && event.t <= prev.t + prev.duration + gap) {
      prev.duration = Math.max(prev.duration, event.t + (event.duration || 0) - prev.t);
      prev.confidence = Math.max(prev.confidence, event.confidence);
    } else out.push({ ...event });
  }
  return out;
}

function changeOver(series, time, t0, seconds) {
  const i = indexAt(time, t0);
  const j = indexAt(time, t0 + seconds);
  if (j <= i || j >= series.length) return null;
  const early = indexAt(time, t0 + seconds * 0.18);
  const total = db(series[j]) - db(series[i]);
  const head = db(series[early]) - db(series[i]);
  return { i, j, early, total, ratio: Math.abs(total) > 1 ? head / total : 0, start: series[i], end: series[j] };
}

function audioLabel(event) {
  if (event.kind === 'filter') return `FILTER · ${event.band === 'high' ? 'HI' : 'LOW'} ${event.direction === 'down' ? '↓' : '↑'}`;
  if (event.kind === 'eq') return `EQ · ${event.band.toUpperCase()} ${event.direction === 'cut' ? 'CUT' : 'BOOST'}`;
  if (event.kind === 'transition') return 'TRANSITION';
  if (event.kind === 'loop') return 'LOOP';
  if (event.kind === 'effect') return event.name === 'echo' ? 'ECHO' : 'EFFECT';
  return event.kind.toUpperCase();
}

function controlForAudio(event) {
  if (event.kind === 'filter') return 'ch1.color';
  if (event.kind === 'eq' && event.band === 'low') return 'ch1.eq.low';
  if (event.kind === 'eq' && event.band === 'mid') return 'ch1.eq.mid';
  if (event.kind === 'eq' && event.band === 'high') return 'ch1.eq.high';
  if (event.kind === 'transition') return 'crossfader';
  if (event.kind === 'loop') return 'deckA.loop';
  if (event.kind === 'effect') return 'beatfx.level';
  return null;
}

/**
 * Heuristic events from band energies.
 * A sweep spreads its change across the window. A cut happens up front and holds.
 * A transition is a short dip in every band, with a different spectrum afterwards.
 */
export function detectAudioEvents(energy, bpm = 120) {
  const { low, mid, high, time } = energy;
  const ls = smooth(low, 2), ms = smooth(mid, 2), hs = smooth(high, 2);
  const events = [];
  if (!time.length) return events;
  const step = Math.max(time[1] - time[0] || 0.05, 0.02);
  for (let t = time[0]; t < time.at(-1) - 0.7; t += step * 2) {
    const H = changeOver(hs, time, t, 0.7);
    const L = changeOver(ls, time, t, 0.7);
    if (!H || !L) continue;
    const M = changeOver(ms, time, t, 0.7);
    const quietOther = (band) => Math.abs(band.total) < 4.5;
    // A sweep moves through the window. A change piled at the very end is the next event, not this one.
    const sweeping = (band) => band.ratio > 0.12 && band.ratio < 0.72;
    if (H.total <= -8 && H.start > 0.015 && quietOther(L) && sweeping(H)) {
      events.push({ kind: 'filter', band: 'high', direction: 'down', t, duration: 0.7, confidence: Math.min(1, -H.total / 16) });
    } else if (H.total >= 8 && H.end > 0.015 && quietOther(L) && sweeping(H)) {
      events.push({ kind: 'filter', band: 'high', direction: 'up', t, duration: 0.7, confidence: Math.min(1, H.total / 16) });
    } else if (L.total <= -8 && L.start > 0.015 && quietOther(H) && sweeping(L)) {
      events.push({ kind: 'filter', band: 'low', direction: 'down', t, duration: 0.7, confidence: Math.min(1, -L.total / 16) });
    }
    const hold = changeOver(ls, time, t + 0.1, 0.45);
    if (L.total <= -8 && L.start > 0.02 && L.ratio >= 0.6 && hold && hold.total > -3.5 && Math.abs(H.total) < 5) {
      events.push({ kind: 'eq', band: 'low', direction: 'cut', t, duration: 0.5, confidence: Math.min(1, -L.total / 18) });
    }
    const holdH = changeOver(hs, time, t + 0.1, 0.45);
    if (H.total <= -8 && H.start > 0.02 && H.ratio >= 0.6 && holdH && holdH.total > -3.5 && Math.abs(L.total) < 5) {
      events.push({ kind: 'eq', band: 'high', direction: 'cut', t, duration: 0.5, confidence: Math.min(1, -H.total / 18) });
    }
    if (M && L.total <= -7 && M.total <= -7 && H.total <= -6 && L.start > 0.015 && M.start > 0.01) {
      const back = changeOver(ms, time, t + 0.25, 1.2);
      if (back && back.total > 5) {
        events.push({ kind: 'transition', t, duration: 0.8, confidence: Math.min(1, (-L.total + back.total) / 24) });
      }
    }
  }
  const loops = detectLoops(energy.mono, energy.sampleRate, bpm);
  const echo = detectEcho(energy.mono, energy.sampleRate);
  const merged = [
    ...mergeEvents(events.filter((e) => e.kind === 'filter'), 0.35),
    ...mergeEvents(events.filter((e) => e.kind === 'eq'), 0.4),
    ...mergeEvents(events.filter((e) => e.kind === 'transition'), 0.8),
    ...loops,
    ...echo,
  ];
  const kept = merged.filter((event) => event.kind !== 'filter' || !merged.some((eq) => eq.kind === 'eq' && eq.band === event.band && Math.abs(eq.t - event.t) < 1.1));
  const transitions = kept.filter((e) => e.kind === 'transition');
  const overlaps = (e) => transitions.some((tr) => e.t < tr.t + tr.duration && e.t + (e.duration || 0) > tr.t - 0.15);
  return kept.filter((e) => e.kind === 'transition' || e.kind === 'loop' || e.kind === 'effect' || !overlaps(e)).map((e) => ({
    ...e,
    label: audioLabel(e),
    controlId: controlForAudio(e),
    source: 'audio',
  }));
}

/** A copied musical slice that starts and stops inside the file. A tone that never changes is not a loop. */
function loopLength(mono, sampleRate, period) {
  const base = Math.round(period * sampleRate);
  const span = Math.max(1, Math.round(sampleRate * 0.012));
  let best = base, bestMad = Infinity;
  for (let len = base - span; len <= base + span; len++) {
    if (len < 256 || len * 2 >= mono.length) continue;
    let mad = 0, count = 0;
    for (let i = 0; i < len; i += 16) {
      mad += Math.abs(mono[i] - mono[len + i]);
      count++;
    }
    mad /= count || 1;
    if (mad < bestMad) { bestMad = mad; best = len; }
  }
  return best;
}

export function detectLoops(mono, sampleRate, bpm) {
  if (!mono || mono.length < sampleRate || !(bpm > 0)) return [];
  const beat = 60 / Math.round(bpm);
  const events = [];
  for (const beats of [2, 4, 1]) {
    const period = beats * beat;
    const len = loopLength(mono, sampleRate, period);
    if (len < 256 || len * 2 >= mono.length) continue;
    let runStart = null, runEnd = 0;
    const flush = () => {
      if (runStart === null) return;
      const duration = (runEnd - runStart) / sampleRate;
      const fraction = (runEnd - runStart) / mono.length;
      const reachesEnd = runEnd > mono.length - len;
      if (duration >= period * 1.45 && !(fraction > 0.72 && reachesEnd)) {
        events.push({ kind: 'loop', t: runStart / sampleRate, duration, period, confidence: 0.72, beats });
      }
      runStart = null;
    };
    for (let at = 0; at + len * 2 < mono.length; at += Math.floor(len / 2)) {
      let mad = 0, energy = 0;
      for (let i = 0; i < len; i++) {
        const a = mono[at + i], b = mono[at + len + i];
        mad += Math.abs(a - b);
        energy += a * a;
      }
      mad /= len;
      const level = Math.sqrt(energy / len);
      if (level > 0.02 && mad < level * 0.08) {
        if (runStart === null) runStart = at;
        runEnd = at + len * 2;
      } else flush();
    }
    flush();
    if (events.length) break;
  }
  return mergeEvents(events, 0.2);
}

/** Decaying repeats closer than a beat, read from a differentiated short-time level. */
export function detectEcho(mono, sampleRate) {
  if (!mono || !(sampleRate > 0) || mono.length < sampleRate / 2) return [];
  const hop = Math.max(32, Math.round(sampleRate * 0.01));
  const n = Math.floor(mono.length / hop);
  const env = new Float32Array(n);
  let prev = mono[0] || 0;
  for (let i = 0; i < n; i++) {
    let s = 0;
    const off = i * hop;
    for (let j = 0; j < hop; j++) {
      const x = mono[off + j] || 0;
      const d = x - prev;
      prev = x;
      s += d * d;
    }
    env[i] = Math.sqrt(s / hop);
  }
  const peaks = [];
  let max = 0;
  for (const v of env) if (v > max) max = v;
  if (!(max > 0)) return [];
  for (let i = 2; i + 2 < n; i++) {
    const v = env[i];
    if (v < max * 0.16 || !(v >= env[i - 1] && v > env[i + 1])) continue;
    const floor = (env[i - 2] + env[i + 2]) * 0.5;
    if (v < floor * 1.45) continue;
    peaks.push({ t: (i + 0.5) * hop / sampleRate, v });
  }
  const events = [];
  for (let i = 0; i < peaks.length; i++) {
    for (const gap of [0.125, 0.14, 0.16, 0.18, 0.25]) {
      const hits = [peaks[i]];
      let cursor = peaks[i].t;
      for (let n = 0; n < 4; n++) {
        cursor += gap;
        const hit = peaks.find((p) => Math.abs(p.t - cursor) <= gap * 0.18 && p.t > hits.at(-1).t);
        if (!hit || hit.v > hits.at(-1).v * 1.05) break;
        hits.push(hit);
      }
      const duration = hits.at(-1).t - hits[0].t;
      if (hits.length >= 4 && hits.at(-1).v < hits[0].v * 0.5 && duration < 0.85) {
        events.push({ kind: 'effect', name: 'echo', t: hits[0].t, duration, confidence: 0.66 });
        break;
      }
    }
  }
  return mergeEvents(events, 0.12);
}

export function analyseAudio(mono, sampleRate) {
  const duration = mono.length / sampleRate;
  const tempo = estimateTempo(mono, sampleRate);
  const spectrum = analyseSpectrum(mono, sampleRate);
  spectrum.mono = mono;
  spectrum.sampleRate = sampleRate;
  spectrum.envelope = tempo.envelope;
  spectrum.hopSeconds = tempo.hopSeconds;
  const events = detectAudioEvents(spectrum, tempo.bpm);
  return {
    bpm: tempo.bpm,
    bpmConfidence: tempo.confidence,
    duration,
    spectrogram: spectrum.spectrogram,
    events,
  };
}

export function controlAt(x, y) {
  let best = null, area = Infinity;
  for (const zone of CONTROL_ZONES) {
    if (x < zone.x || y < zone.y || x > zone.x + zone.w || y > zone.y + zone.h) continue;
    const size = zone.w * zone.h;
    if (size < area) { area = size; best = zone; }
  }
  return best;
}

export function controlLabel(id, direction) {
  const zone = CONTROL_ZONES.find((z) => z.id === id);
  let label = zone ? zone.label : (id || 'CONTROL');
  if (direction === 'up') label += ' ↑';
  else if (direction === 'down') label += ' ↓';
  else if (direction === 'left') label += ' ←';
  else if (direction === 'right') label += ' →';
  return label;
}

function directionOf(points, controlId) {
  if (points.length < 2) return null;
  const dx = points.at(-1).x - points[0].x;
  const dy = points.at(-1).y - points[0].y;
  if (controlId === 'ch1.fader' || controlId === 'ch2.fader') return Math.abs(dy) < 0.06 ? null : (dy < 0 ? 'up' : 'down');
  if (controlId === 'crossfader') return Math.abs(dx) < 0.06 ? null : (dx > 0 ? 'right' : 'left');
  if (Math.hypot(dx, dy) < 0.06) return null;
  return Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : (dy < 0 ? 'up' : 'down');
}

/** Group hand samples that stay on one booth zone. Points outside every zone are dropped, not snapped. */
export function gesturesFromHands(frames) {
  const points = [];
  for (const frame of frames || []) {
    for (const hand of frame.hands || []) {
      const zone = controlAt(hand.x, hand.y);
      if (zone) points.push({ t: frame.t, id: zone.id, x: hand.x, y: hand.y });
    }
  }
  points.sort((a, b) => a.t - b.t);
  const groups = [];
  for (const point of points) {
    const prev = groups.at(-1);
    if (prev && prev.id === point.id && point.t - prev.points.at(-1).t <= 0.45) prev.points.push(point);
    else groups.push({ id: point.id, points: [point] });
  }
  return groups.filter((g) => g.points.length >= 2 && g.points.at(-1).t - g.points[0].t >= 0.22).map((g) => {
    const direction = directionOf(g.points, g.id);
    return {
      t: g.points[0].t,
      duration: g.points.at(-1).t - g.points[0].t,
      controlId: g.id,
      direction,
      label: controlLabel(g.id, direction),
      confidence: 0.58,
      source: 'vision',
    };
  });
}

function compatible(gesture, audio) {
  if (!audio || gesture.controlId !== audio.controlId) return false;
  const kind = ZONE_KIND[gesture.controlId];
  return !kind || kind === audio.kind;
}

/**
 * Hands are the moves. Audio confirms them.
 * `confirmed` → AUDIO AGREES. `unconfirmed` → ?. `audio` → no picture to disagree with.
 */
export function combineTimeline(audioEvents, gestures, { hasVideo = false } = {}) {
  const used = new Set();
  const events = [];
  for (const gesture of gestures) {
    let match = null;
    for (let index = 0; index < audioEvents.length; index++) {
      if (used.has(index)) continue;
      const audio = audioEvents[index];
      if (!compatible(gesture, audio)) continue;
      const overlaps = audio.t >= gesture.t - 0.25 && audio.t <= gesture.t + gesture.duration + 0.25;
      if (Math.abs(audio.t - gesture.t) > 0.9 && !overlaps) continue;
      match = index;
      break;
    }
    if (match !== null) {
      used.add(match);
      for (let index = 0; index < audioEvents.length; index++) {
        const other = audioEvents[index];
        if (other.controlId === gesture.controlId && other.t >= gesture.t - 0.25 && other.t <= gesture.t + gesture.duration + 0.35) used.add(index);
      }
    }
    const audio = match === null ? null : audioEvents[match];
    events.push({
      t: gesture.t,
      duration: gesture.duration,
      kind: audio?.kind || ZONE_KIND[gesture.controlId] || 'gesture',
      label: gesture.label,
      controlId: gesture.controlId,
      direction: gesture.direction || null,
      agreement: audio ? 'confirmed' : 'unconfirmed',
      confidence: audio ? Math.min(1, (gesture.confidence + audio.confidence) / 2 + 0.15) : gesture.confidence,
      source: audio ? 'both' : 'vision',
      detail: audio
        ? 'Hand zone and spectrogram describe the same move.'
        : 'Hand entered a booth zone. The spectrogram does not confirm that move.',
    });
  }
  audioEvents.forEach((audio, index) => {
    if (used.has(index)) return;
    events.push({
      t: audio.t,
      duration: audio.duration || 0.4,
      kind: audio.kind,
      label: audio.label,
      controlId: audio.controlId,
      direction: audio.direction || null,
      agreement: hasVideo ? 'unconfirmed' : 'audio',
      confidence: audio.confidence,
      source: 'audio',
      detail: hasVideo
        ? 'Heard in the mix. No hand was tracked on the matching control, so the channel is only a guess.'
        : 'Heard in the mix. This file has no picture, so nothing was checked against a hand.',
    });
  });
  return events.sort((a, b) => a.t - b.t || a.label.localeCompare(b.label)).map((event, index) => ({ ...event, id: 'sb' + index }));
}

export function analyseSet(mono, sampleRate, { frames = null } = {}) {
  const audio = analyseAudio(mono, sampleRate);
  const gestures = frames ? gesturesFromHands(frames) : [];
  const events = combineTimeline(audio.events, gestures, { hasVideo: !!frames });
  return { ...audio, gestures, events };
}

export function agreementText(agreement) {
  if (agreement === 'confirmed') return 'AUDIO AGREES';
  if (agreement === 'audio') return 'AUDIO';
  return '?';
}

const skinOf = (r, g, b) => {
  const y = 0.299 * r + 0.587 * g + 0.114 * b;
  const cb = 128 - 0.168736 * r - 0.331264 * g + 0.5 * b;
  const cr = 128 + 0.5 * r - 0.418688 * g - 0.081312 * b;
  return y > 40 && cb > 77 && cb < 127 && cr > 133 && cr < 173;
};

/**
 * Up to two hand blobs. A pixel counts when it is skin-coloured and either moved
 * since the previous frame or sits next to a hand already being followed.
 * Returns centroids in 0..1. This is not a landmark model.
 */
export function handBlobs(curr, prev, width, height, previousHands = []) {
  const step = width >= 140 ? 2 : 1;
  const cols = Math.ceil(width / step), rows = Math.ceil(height / step);
  const mask = new Uint8Array(cols * rows);
  for (let gy = 0, y = 0; gy < rows; gy++, y += step) {
    if (y >= height) break;
    for (let gx = 0, x = 0; gx < cols; gx++, x += step) {
      if (x >= width) break;
      const i = (y * width + x) * 4;
      const r = curr[i], g = curr[i + 1], b = curr[i + 2];
      if (!skinOf(r, g, b)) continue;
      let moving = !prev;
      if (prev) {
        const dr = r - prev[i], dg = g - prev[i + 1], db = b - prev[i + 2];
        moving = dr * dr + dg * dg + db * db >= 28 * 28;
      }
      const nx = x / width, ny = y / height;
      const held = previousHands.some((h) => (h.x - nx) ** 2 + (h.y - ny) ** 2 < 0.08 ** 2);
      if (moving || held) mask[gy * cols + gx] = 1;
    }
  }
  const seen = new Uint8Array(mask.length);
  const blobs = [];
  const stack = [];
  for (let start = 0; start < mask.length; start++) {
    if (!mask[start] || seen[start]) continue;
    stack.length = 0;
    stack.push(start);
    seen[start] = 1;
    let count = 0, sx = 0, sy = 0;
    while (stack.length) {
      const p = stack.pop();
      const gx = p % cols;
      const gy = (p - gx) / cols;
      count++; sx += gx; sy += gy;
      if (gx > 0 && mask[p - 1] && !seen[p - 1]) { seen[p - 1] = 1; stack.push(p - 1); }
      if (gx + 1 < cols && mask[p + 1] && !seen[p + 1]) { seen[p + 1] = 1; stack.push(p + 1); }
      if (gy > 0 && mask[p - cols] && !seen[p - cols]) { seen[p - cols] = 1; stack.push(p - cols); }
      if (gy + 1 < rows && mask[p + cols] && !seen[p + cols]) { seen[p + cols] = 1; stack.push(p + cols); }
    }
    if (count < 4) continue;
    blobs.push({ x: ((sx / count) + 0.5) * step / width, y: ((sy / count) + 0.5) * step / height, area: count });
  }
  blobs.sort((a, b) => b.area - a.area);
  return blobs.slice(0, 2);
}

/** Scripted hand for the built-in clip. Times line up with synthesizeDemo(). */
export function demoHandAt(t) {
  if (t >= 0.25 && t < 0.72) return { x: 0.12, y: 0.34 };
  if (t >= 2.0 && t < 3.35) return { x: 0.45, y: 0.24 };
  if (t >= 4.0 && t < 5.55) return { x: 0.35, y: 0.36 };
  if (t >= 5.75 && t < 6.75) return { x: 0.42 + (t - 5.75) * 0.14, y: 0.89 };
  return null;
}

export function paintDemoFrame(width, height, hand, radius) {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < data.length; i += 4) { data[i] = 8; data[i + 1] = 10; data[i + 2] = 16; data[i + 3] = 255; }
  if (!hand) return data;
  const cx = hand.x * width, cy = hand.y * height, r2 = radius * radius;
  const x0 = Math.max(0, Math.floor(cx - radius)), x1 = Math.min(width - 1, Math.ceil(cx + radius));
  const y0 = Math.max(0, Math.floor(cy - radius)), y1 = Math.min(height - 1, Math.ceil(cy + radius));
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      if ((x - cx) ** 2 + (y - cy) ** 2 > r2) continue;
      const i = (y * width + x) * 4;
      data[i] = 214; data[i + 1] = 150; data[i + 2] = 114; data[i + 3] = 255;
    }
  }
  return data;
}

export function demoFrames({ fps = 6, width = 96, height = 54, duration = 8 } = {}) {
  const frames = [];
  let prev = null, hands = [];
  const radius = Math.max(6, Math.round(Math.min(width, height) * 0.12));
  for (let t = 0; t < duration - 1e-6; t += 1 / fps) {
    const data = paintDemoFrame(width, height, demoHandAt(t), radius);
    hands = handBlobs(data, prev, width, height, hands);
    prev = data;
    frames.push({ t, hands: hands.map((h) => ({ x: h.x, y: h.y })) });
  }
  return frames;
}

function noiseAt(i) {
  const x = (Math.imul(i, 1103515245) + 12345) >>> 0;
  return ((x & 65535) / 65535) * 2 - 1;
}

function addBurst(mono, sampleRate, t, amp, freq, decay) {
  const i0 = Math.floor(t * sampleRate);
  const len = Math.floor(sampleRate * 0.05);
  for (let i = 0; i < len && i0 + i < mono.length; i++) {
    const e = Math.exp(-i / (sampleRate * decay));
    mono[i0 + i] += amp * e * Math.sin(2 * Math.PI * freq * (i / sampleRate));
  }
}

/** Eight-second clip: an exact 1-second loop, a high sweep, a low cut, a broadband transition, then an echo. */
export function synthesizeDemo(sampleRate = TARGET_RATE) {
  const duration = 8;
  const n = Math.floor(duration * sampleRate);
  const mono = new Float32Array(n);
  const lowAmp = (t) => (t < 4 ? 0.22 : t < 5.5 ? 0.012 : t < 6.05 ? 0.2 : t < 6.95 ? 0 : 0.12);
  const highAmp = (t) => (t < 2 ? 0.2 : t < 3.25 ? 0.2 * (1 - (t - 2) / 1.25) : 0);
  for (let i = 0; i < n; i++) {
    const t = i / sampleRate;
    mono[i] += Math.sin(2 * Math.PI * 90 * t) * lowAmp(t);
    mono[i] += Math.sin(2 * Math.PI * 3500 * t) * highAmp(t);
    if (t >= 5.5 && t < 6.05) {
      mono[i] += Math.sin(2 * Math.PI * 800 * t) * 0.16;
      mono[i] += Math.sin(2 * Math.PI * 3400 * t) * 0.09;
    }
    if (t >= 6.95) mono[i] += Math.sin(2 * Math.PI * 440 * t) * 0.22;
    mono[i] += noiseAt(i) * 0.006;
  }
  for (let t = 0; t < duration; t += 0.5) {
    const amp = t >= 4 && t < 5.5 ? 0.04 : t >= 6.05 && t < 6.95 ? 0 : t >= 6.95 ? 0.4 : 0.8;
    addBurst(mono, sampleRate, t, amp, 72, 0.012);
  }
  addBurst(mono, sampleRate, 0.25, 0.55, 1800, 0.004);
  mono.copyWithin(sampleRate, 0, sampleRate);
  mono.fill(0, Math.floor(6.05 * sampleRate), Math.floor(6.95 * sampleRate));
  for (let k = 0; k < 4; k++) addBurst(mono, sampleRate, 7.2 + k * 0.14, 0.95 * (0.55 ** k), 2400, 0.003);
  return { mono, sampleRate, duration };
}

export function analyseDemo() {
  const clip = synthesizeDemo();
  const frames = demoFrames({ duration: clip.duration });
  return { clip, frames, ...analyseSet(clip.mono, clip.sampleRate, { frames }) };
}

/** Downmix and average-resample to the analysis rate. `buffer` is an AudioBuffer. */
export function monoFromAudioBuffer(buffer, { maxSeconds = AUDIO_LIMIT_SECONDS, targetRate = TARGET_RATE } = {}) {
  const rate = buffer.sampleRate;
  const frames = Math.min(buffer.length, Math.floor(maxSeconds * rate));
  const channels = [];
  for (let c = 0; c < buffer.numberOfChannels; c++) channels.push(buffer.getChannelData(c));
  const outLen = Math.max(1, Math.floor(frames * targetRate / rate));
  const mono = new Float32Array(outLen);
  for (let i = 0; i < outLen; i++) {
    const start = Math.floor(i * rate / targetRate);
    const end = Math.max(start + 1, Math.min(frames, Math.floor((i + 1) * rate / targetRate)));
    let s = 0;
    for (let j = start; j < end; j++) {
      let v = 0;
      for (let c = 0; c < channels.length; c++) v += channels[c][j];
      s += v / channels.length;
    }
    mono[i] = s / (end - start);
  }
  return { mono, sampleRate: targetRate, duration: outLen / targetRate, truncated: buffer.duration > maxSeconds + 0.05 };
}

/** Stream a decoded source (see audio/sources.js) straight into the analysis rate. */
export async function monoFromSource(source, { maxSeconds = AUDIO_LIMIT_SECONDS, targetRate = TARGET_RATE } = {}) {
  const ratio = source.rate / targetRate;
  const cap = Math.floor(maxSeconds * targetRate);
  const out = new Float32Array(cap);
  let next = 0, seen = 0, acc = 0, accN = 0, truncated = false;
  try {
    for await (const chunk of source.chunks(0)) {
      const planes = chunk.planes;
      const nch = planes.length || 1;
      for (let i = 0; i < chunk.count; i++) {
        let v = 0;
        for (let c = 0; c < nch; c++) v += planes[c][i] || 0;
        acc += v / nch; accN++; seen++;
        if (seen >= Math.floor((next + 1) * ratio)) {
          if (next >= cap) { truncated = true; break; }
          out[next++] = acc / accN;
          acc = 0; accN = 0;
        }
      }
      if (truncated || next >= cap) { truncated = true; break; }
    }
  } finally {
    source.close?.();
  }
  const mono = new Float32Array(out.subarray(0, next));
  return { mono, sampleRate: targetRate, duration: mono.length / targetRate, truncated };
}
