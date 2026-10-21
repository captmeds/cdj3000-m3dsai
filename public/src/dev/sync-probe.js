// Copyright (c) 2026 M3DS AI. All rights reserved. See LICENSE.
/**
 * BEAT SYNC precision probe (test tool, not part of the player UI). Renders the real
 * rig — Rig model, AudioEngine graph, deck worklets, mixer — through an
 * OfflineAudioContext, driving it the way the page does: a frame every ~1/60 s of
 * audio clock (jittered), rig.advance(dt) then engine.update(dt). Deck A plays a click
 * track of 1 kHz bursts on its beats, deck B one of 5 kHz bursts; the master render is
 * split by band and each burst's arrival time measured to a fraction of a sample, so
 * the phase error between the two decks is read from the master itself.
 */
import { Rig } from '../core/rig.js';
import { AudioEngine } from '../audio/engine.js';
import { TrackIngest } from '../audio/library.js';

const BURST = 0.004;
function clickTrack({ sampleRate, bpm, seconds, first = 0.1, freq }) {
  const n = Math.ceil(seconds * sampleRate); const ch = new Float32Array(n); const beat = 60 / bpm;
  for (let k = 0; ; k += 1) {
    const t0 = first + k * beat; if (t0 + BURST >= seconds) break;
    const i0 = Math.ceil(t0 * sampleRate); const i1 = Math.floor((t0 + BURST) * sampleRate);
    for (let i = i0; i <= i1; i += 1) { const t = i / sampleRate - t0; const w = Math.sin(Math.PI * t / BURST) ** 2; ch[i] += 0.6 * w * Math.sin(2 * Math.PI * freq * t); }
  }
  return { channels: [ch, ch.slice()], sampleRate };
}

/** Arrival times (s) of bursts at `freq` in `x`: band energy, peaks, energy centroid. */
export function onsets(x, sampleRate, freq, { minGap = 0.1 } = {}) {
  // Quadrature demodulation at `freq` + a 2 ms moving average: zero-phase-free envelope
  // whose delay is the same (1 ms) whatever the frequency.
  const n = x.length; const w = Math.round(0.002 * sampleRate); const env = new Float32Array(n);
  const c = Math.cos(2 * Math.PI * freq / sampleRate); const s = Math.sin(2 * Math.PI * freq / sampleRate);
  let cr = 1; let ci = 0; let ar = 0; let ai = 0; const br = new Float32Array(w); const bi = new Float32Array(w);
  for (let i = 0; i < n; i += 1) {
    const vr = x[i] * cr; const vi = -x[i] * ci;
    ar += vr - br[i % w]; ai += vi - bi[i % w]; br[i % w] = vr; bi[i % w] = vi;
    env[i] = ar * ar + ai * ai;
    const nr = cr * c - ci * s; ci = cr * s + ci * c; cr = nr;
    if ((i & 1023) === 0) { const m = Math.hypot(cr, ci); cr /= m; ci /= m; }
  }
  let peak = 0; for (let i = 0; i < n; i += 1) if (env[i] > peak) peak = env[i];
  const th = peak * 0.2; const out = []; const gap = Math.round(minGap * sampleRate);
  for (let i = 1; i < n - 1; i += 1) {
    if (env[i] < th || env[i] < env[i - 1] || env[i] < env[i + 1]) continue;
    if (out.length && i - out[out.length - 1].i < gap) { if (env[i] > out[out.length - 1].e) out[out.length - 1] = { i, e: env[i] }; continue; }
    out.push({ i, e: env[i] });
  }
  const half = Math.round(0.004 * sampleRate);
  return out.map(({ i }) => { let sw = 0; let st = 0; for (let j = Math.max(0, i - half); j < Math.min(n, i + half); j += 1) { sw += env[j]; st += env[j] * j; } return st / sw / sampleRate; });
}

function lcg(seed) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }

/**
 * Run one scenario. `events` are [{ at, run(rig, engine) }] applied in the frame at
 * audio time `at`. Returns per-beat errors and their summary.
 */
export async function syncProbe({ seconds = 300, sampleRate = 44100, bpmA = 128, bpmB = 125, range = 10, fps = 60, jitterMs = 4,
  gridB = 'rekordbox', events = [], quantize = true, seed = 1, startOffsetB = 0.37, latencyMs = 8, trace = false } = {}) {
  const traceRows = [];
  const rig = new Rig({ tempoRange: range });
  const engine = new AudioEngine(rig);
  const length = Math.ceil(seconds * sampleRate);
  const offline = new OfflineAudioContext(2, length, sampleRate);
  engine.context = () => offline;
  await engine.init();
  // Real time: the page reads currentTime and its messages reach the audio thread up to
  // a device callback later. Emulated by showing the page a clock that lags the render
  // by 0..latencyMs, drawn afresh each frame.
  let lag = 0;
  engine.ctx = new Proxy(offline, { get(target, prop) { if (prop === 'currentTime') return Math.max(0, target.currentTime - lag); const v = Reflect.get(target, prop, target); return typeof v === 'function' ? v.bind(target) : v; } });
  const span = seconds * 2.2 + 10;
  const install = (deckId, bpm, freq, own) => {
    const rendered = clickTrack({ sampleRate, bpm, seconds: span, freq });
    const frames = rendered.channels[0].length; const blocks = [];
    const ingest = new TrackIngest({ frames, sampleRate, channels: 2, emit: (index, data) => { blocks[index] = data; } });
    ingest.push(rendered.channels, frames);
    const analysis = ingest.finish();
    const about = { channels: rendered.channels, sampleRate, name: `CLICK ${bpm}`, artist: 'PROBE', bpm: own ? undefined : bpm };
    if (!own) about.cached = { bpm, gridOffset: 0.1, gridDetected: false };
    const id = engine.nextPcmId++;
    const track = engine.installTrack(deckId, about, analysis, engine.wholeEntry(id, { meta: { frames, rate: sampleRate, channels: 2 }, analysis, blocks }));
    return track;
  };
  const tA = install('A', bpmA, 1000, false);
  const tB = install('B', bpmB, 5000, gridB === 'own');
  const [A, B] = rig.decks;
  for (const d of rig.decks) { d.setQuantize?.(quantize); }
  rig.masterDeckId = 'A';
  A.seek(0); B.seek(startOffsetB);
  A.play(); B.play();
  let syncResult = null;
  const rand = lcg(seed); const quantum = 128 / sampleRate;
  let last = 0; let pending = [...events].sort((a, b) => a.at - b.at);
  const firstSync = { at: 0.5, run: () => { syncResult = rig.pressSync('B'); } };
  pending.unshift(firstSync);
  const frame = () => {
    lag = Math.round((rand() * latencyMs / 1000) / quantum) * quantum;
    const now = engine.ctx.currentTime; const dt = Math.max(0, now - last); last = now;
    while (pending.length && pending[0].at <= now) pending.shift().run(rig, engine, now);
    rig.advance(dt); engine.update(dt);
    if (trace && Math.floor(now) !== Math.floor(now - dt)) {
      const row = { t: +now.toFixed(2), phaseMs: +(rig.phaseError(B, A) * 1000).toFixed(3), trim: +((B.playhead.syncTrim || 1) - 1).toFixed(5) };
      for (const d of rig.decks) { const rep = engine.reports.get(d.id); if (rep) row['dsp' + d.id + 'Ms'] = +((engine.predictedPosition(rep, now) - d.position) * 1000).toFixed(2); }
      traceRows.push(row);
    }
    const next = offline.currentTime + 1 / fps + (rand() * 2 - 1) * jitterMs / 1000;
    const at = Math.max(offline.currentTime + quantum, Math.round(next / quantum) * quantum);
    if (at < seconds - 0.01) offline.suspend(at).then(() => { frame(); offline.resume(); });
  };
  offline.suspend(quantum * 4).then(() => { frame(); offline.resume(); });
  const t0 = performance.now();
  const buffer = await offline.startRendering();
  const renderMs = performance.now() - t0;
  const mix = buffer.getChannelData(0);
  const a = onsets(mix, sampleRate, 1000 * A.rate); const b = onsets(mix, sampleRate, 5000 * B.rate, { minGap: 0.05 });
  // Error per beat of the sparser deck (a ×2/×½ sync has two of one per beat of the
  // other): the nearest onset of the other deck, in ms, B minus A.
  const errors = []; const ref = b.length < a.length * 0.75 ? b : a; const other = ref === a ? b : a; let j = 0;
  for (const t of ref) {
    while (j + 1 < other.length && Math.abs(other[j + 1] - t) <= Math.abs(other[j] - t)) j += 1;
    if (other[j] !== undefined) errors.push({ t, ms: (ref === a ? other[j] - t : t - other[j]) * 1000 });
  }
  return { errors, traceRows, renderMs, syncResult, bpmA: tA.bpm, bpmB: tB.bpm, bpmBDetected: tB.detectedBpm, gridOffsetB: tB.gridOffset, finalRateB: B.rate, syncB: B.sync, counts: [a.length, b.length] };
}

/** Phase error summary over windows that start `settle` s after each event. */
export function summarise(errors, { from = 1, quiet = [] } = {}) {
  const use = errors.filter((e) => e.t >= from && !quiet.some(([s, t]) => e.t >= s && e.t < t));
  if (!use.length) return null;
  const abs = use.map((e) => Math.abs(e.ms));
  const mean = use.reduce((s, e) => s + e.ms, 0) / use.length;
  const n = use.length; const mt = use.reduce((s, e) => s + e.t, 0) / n;
  let sxy = 0; let sxx = 0; for (const e of use) { sxy += (e.t - mt) * (e.ms - mean); sxx += (e.t - mt) ** 2; }
  const slope = sxx > 0 ? sxy / sxx : 0;
  const span = use[n - 1].t - use[0].t;
  return { beats: n, meanMs: +mean.toFixed(3), maxAbsMs: +Math.max(...abs).toFixed(3), p95AbsMs: +abs.sort((x, y) => x - y)[Math.floor(n * 0.95)].toFixed(3), driftMsPer5min: +(slope * 300).toFixed(3), driftOverRunMs: +(slope * span).toFixed(3) };
}
