import assert from 'node:assert/strict';
import { estimateHeadphoneLatency, BT_TYPICAL_MS } from '../public/src/ui/audio-panel.js';
import { Rig, PHASE_SNAP_SECONDS } from '../public/src/core/rig.js';
import { combRefine } from '../public/src/core/beatgrid.js';
import { analysePcm } from '../public/src/audio/library.js';
// HEADPHONE LATENCY estimate
assert.equal(estimateHeadphoneLatency({ phonesSeparate: false, phonesLabel: 'AirPods Max' }), 0);
assert.equal(estimateHeadphoneLatency({ phonesSeparate: true, phonesLabel: 'AirPods Max', outputMs: 12 }), BT_TYPICAL_MS + 20 - 12);
assert.equal(estimateHeadphoneLatency({ phonesSeparate: true, phonesLabel: 'USB Audio', outputMs: 12, baseMs: 6 }), 14);
assert.equal(estimateHeadphoneLatency({ phonesSeparate: true, phonesLabel: 'USB', masterLabel: 'AirPods', outputMs: null, baseMs: 5 }), 0);
// Phase lock: a synced deck knocked 40 ms off snaps back; 8 ms off is trimmed back.
const mk = (bpm) => ({ duration: 300, bpm, gridOffset: 0, title: 't', keySemitone: 0 });
const r = new Rig({}); const [A, B] = r.decks; A.loadTrack(mk(128)); B.loadTrack(mk(125));
A.play(); B.play(); for (let i = 0; i < 120; i += 1) r.advance(1 / 60);
assert.ok(r.pressSync('B').on);
for (let i = 0; i < 60; i += 1) r.advance(1 / 60);
assert.ok(Math.abs(r.phaseError(B, A)) < 1e-4, 'locked');
B.seek(B.position + 0.04); r.advance(1 / 60);
assert.ok(Math.abs(r.phaseError(B, A)) < 2e-3, `snap ${r.phaseError(B, A)}`);
B.seek(B.position + 0.008); assert.ok(0.008 < PHASE_SNAP_SECONDS);
for (let i = 0; i < 180; i += 1) r.advance(1 / 60);
assert.ok(Math.abs(r.phaseError(B, A)) < 2e-4, `trim ${r.phaseError(B, A)}`);
assert.ok(Math.abs(B.bpm - 128) < 1e-9, 'BPM shown is the synced tempo, untrimmed');
// Own-file grid: fractional BPM and first beat from a kick track.
const sr = 44100; const bpm = 126.43; const first = 0.3171; const n = sr * 60; const ch = new Float32Array(n);
for (let k = 0; ; k += 1) { const t0 = first + k * 60 / bpm; if (t0 + 0.01 > 60) break; const i0 = Math.ceil(t0 * sr); for (let i = i0; i < i0 + 400; i += 1) { const t = i / sr - t0; ch[i] += 0.6 * Math.exp(-t * 300) * Math.sin(2 * Math.PI * 60 * t); } }
const g = analysePcm([ch, ch], sr).grid; const beat = 60 / bpm;
const off = (((g.offset - first) % beat) + beat * 1.5) % beat - beat / 2;
assert.ok(Math.abs(g.bpm - bpm) < 0.002, `bpm ${g.bpm}`);
assert.ok(Math.abs(off) < 0.001, `first beat ${off * 1000} ms`);
assert.equal(typeof combRefine, 'function');
console.log('x10 sync + latency ok');
