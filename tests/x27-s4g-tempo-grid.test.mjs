// S4g original tempo/grid estimator: ground-truth accuracy on synthetic kick patterns.
import assert from 'node:assert/strict';
import * as G from '../public/src/core/beatgrid.js';
import { analysePcm, mergeAnalysis, TrackAnalyser } from '../public/src/audio/library.js';
const kick = (rate, bpm, off, len, { hats = false, sharp = false } = {}) => { let s = 7; const ch = new Float32Array(rate * len), p = 60 / bpm;
  for (let k = 0; ; k++) { const t0 = off + k * p; if (t0 + 0.02 > len) break; const i0 = Math.ceil(t0 * rate), dur = sharp ? 400 : Math.round(rate * 0.08);
    for (let i = i0; i < Math.min(ch.length, i0 + dur); i++) { const t = i / rate - t0; ch[i] += 0.6 * Math.exp(-t * (sharp ? 300 : 60)) * Math.sin(2 * Math.PI * 60 * t); }
    if (hats) { const h0 = Math.ceil((t0 + p / 2) * rate); for (let i = h0; i < Math.min(ch.length, h0 + 400); i++) { s = (s * 1103515245 + 12345) % 2147483648; ch[i] += 0.15 * (s / 2147483648 - 0.5) * Math.exp(-(i - h0) / 80); } } }
  return ch; };
const phase = (g, off, bpm) => { const p = 60 / bpm; return ((((g.offset - off) % p) + 1.5 * p) % p) - p / 2; };
let n = 0;
for (const rate of [22050, 44100, 48000]) for (const bpm of [72, 90, 118.5, 126.43, 140, 150, 170, 178]) for (const off of [0.0731, 0.3171]) for (const sharp of [false, true]) {
  const g = G.detectGrid(kick(rate, bpm, off, 24, { hats: bpm > 100, sharp }), rate);
  assert.ok(Math.abs(g.bpm - bpm) < 0.011, `bpm ${rate}/${bpm}: ${g.bpm}`); assert.ok(Math.abs(phase(g, off, bpm)) < 0.001, `first beat ${rate}/${bpm}/${off}: ${phase(g, off, bpm) * 1000} ms`);
  assert.ok(g.confidence >= 0.4 && g.beats >= 4); n++; }
{ const rate = 44100, ch = kick(rate, 124, 0.2, 30, { hats: true }), frames = ch.length, whole = analysePcm([ch], rate).grid, cut = 6 * 32768, parts = [];
  for (const [from, to] of [[0, cut], [cut, frames]]) { const a = new TrackAnalyser({ frames, sampleRate: rate, from, to }); for (let at = a.start; at < a.end; at += 9000) a.push([ch.subarray(at, at + 9000)], Math.min(9000, frames - at), at); parts.push(a.part()); }
  const merged = mergeAnalysis(parts, { frames, sampleRate: rate }).grid;
  assert.equal(merged.bpm, whole.bpm); assert.ok(Math.abs(merged.offset - whole.offset) < 1e-6, 'segmented merge equals whole'); }
{ const z = G.detectGrid(new Float32Array(44100 * 5), 44100); assert.equal(z.confidence, 0); assert.equal(z.beats, 0); }
console.log('x27 S4g tempo/grid', n, 'ground-truth cases ok');
