// S1 clean-room modules: behaviour recorded from the previous build (tests/fixtures/units-golden.json)
// for finite inputs, plus spec tests for beat jump, redraw gating, mic and params.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const U = await import('../public/src/core/units.js');
const G = JSON.parse(readFileSync(new URL('./fixtures/units-golden.json', import.meta.url), 'utf8'));
// 36000.1 s: the old build showed .0 (float error in the tenths cut); the new one shows .1, which is the true value.
const fin = (x) => typeof x === 'number' && x !== 36000.1;
for (const k of ['formatPosition', 'formatRemaining', 'formatClock', 'formatTempoPercent', 'formatBpm', 'formatSeconds'])
  for (const [n, s] of G[k]) if (fin(n)) assert.equal(U[k](n), s, `${k}(${n})`);
for (const [n, s] of G.fsec2) if (fin(n)) assert.equal(U.formatSeconds(n, 1), s);
for (const [n, s] of G.fsec0) if (fin(n)) assert.equal(U.formatSeconds(n, 0), s);
for (const [n, r, e] of G.ftime) if (fin(n)) { assert.equal(U.formatTime(n), r); assert.equal(U.formatTime(n, 'ELAPSED'), e); }
for (const [n, s] of G.tp) assert.equal(U.formatTempoPercent(n), s);
for (const [n, s] of G.bpm) assert.equal(U.formatBpm(n), s);
for (const [a, v] of G.clamp) if (a.every(fin)) assert.equal(U.clamp(...a), v);
for (const [d, g] of G.db) if (fin(d)) assert.ok(Math.abs(U.dbToGain(d) - g) < 1e-12);
assert.equal(U.dbToGain(-Infinity), 0);
for (const [g, d] of G.g) if (fin(g)) assert.ok(Math.abs(U.gainToDb(g) - d) < 1e-9);
for (const [s, r] of G.semi) if (fin(s)) assert.ok(Math.abs(U.semitonesToRatio(s) - r) < 1e-12);
for (const [a, v] of G.snap) assert.ok(Math.abs(U.snapToStep(...a) - v) < 1e-9, `snap ${a}`);
for (const [[b, bpm], s, beats] of G.b2s) if (bpm > 0) { assert.equal(U.beatsToSeconds(b, bpm), s); assert.ok(Math.abs(U.secondsToBeats(b, bpm) - beats) < 1e-12); }
assert.equal(U.bpmToBeatSeconds(120), 0.5); assert.deepEqual(U.TIME_MODES, ['REMAIN', 'ELAPSED']);
assert.equal(U.formatPosition(NaN), '0:00.0'); assert.equal(U.formatRemaining(Infinity), '-0:00');

const { BeatJumpState, BEAT_JUMP_SIZES } = await import('../public/src/core/beatjump.js');
const s = new BeatJumpState(); assert.equal(s.beats, 16);
assert.equal(s.setSize(3), 16); assert.equal(s.setSize(0.5), 0.5); assert.equal(s.stepSize(-1), 0.5); assert.equal(s.stepSize(1), 1);
s.setSize(64); assert.equal(s.stepSize(1), 64); assert.deepEqual(BEAT_JUMP_SIZES, [0.5, 1, 2, 4, 8, 16, 32, 64]);
const j = new BeatJumpState();
assert.equal(j.jump(10, 0.5, 1, 100), 18); assert.equal(j.jump(10, 0.5, -1, 100), 2); assert.equal(j.jump(2, 0.5, -1, 100), 0);
assert.equal(j.jump(95, 0.5, 1, 100), 100); assert.equal(j.jump(10, 0, 1, 100), 10); assert.equal(j.jump(10, 0.5, 1), 18); assert.equal(j.jump(10, 0.5, 0, 100), 10);

const R = await import('../public/src/ui/redraw.js');
const g = new R.RedrawGate('t'); const on = { visible: true };
const seq = [['a', 0, on, true], ['a', 5, on, false], ['b', 5, on, false], ['b', 25, on, true], ['c', 31, { visible: false }, false], ['c', 40, on, true], ['c', 1039, on, false], ['c', 1040, on, true], ['c', 1041, { visible: true, resized: true }, true], ['c', 1100, {}, false]];
for (const [k, t, o, want] of seq) assert.equal(g.shouldDraw(k, t, o), want, `${k}@${t}`);
R.invalidate(); assert.equal(g.shouldDraw('c', 1200, on), true); assert.equal(g.shouldDraw('c', 1300, on), false);
assert.ok(R.gates.includes(g)); assert.equal(g.drawn, 6);
globalThis.innerWidth = 100; globalThis.innerHeight = 100;
const box = (t, b, l, r) => ({ top: t, bottom: b, left: l, right: r, width: r - l, height: b - t });
assert.deepEqual([box(0, 10, 0, 10), box(-10, 0, 0, 10), box(99, 110, 0, 10), box(0, 10, 100, 110), null].map(R.onScreen), [true, false, true, false, false]);

const P = await import('../public/src/audio/params.js'); const calls = [];
const prm = { value: 0, setTargetAtTime: (...a) => calls.push(a) }; P.glide(prm, 0.8, 2, 0.01); P.hold(prm, 0.3);
assert.deepEqual(calls, [[0.8, 2, 0.01]]); assert.equal(prm.value, 0.3);

const M = await import('../public/src/audio/mic.js'); let stopped = 0;
const stream = { getTracks: () => [{ stop: () => stopped++ }] }; const ctx = { createMediaStreamSource: (st) => ({ st }) };
const nav = (gum) => Object.defineProperty(globalThis, 'navigator', { value: { mediaDevices: gum && { getUserMedia: gum } }, configurable: true });
nav(null); assert.equal((await M.acquireMic(ctx)).state, 'unavailable');
nav(async (c) => { assert.deepEqual(c, { audio: M.MIC_CONSTRAINTS }); return stream; }); const cap = await M.acquireMic(ctx);
assert.equal(cap.state, 'live'); assert.equal(M.releaseMic(cap), null); assert.equal(stopped, 1);
for (const [name, state] of [['NotAllowedError', 'denied'], ['SecurityError', 'denied'], ['NotFoundError', 'unavailable'], ['Weird', 'unavailable']]) {
  nav(async () => { const e = new Error('x'); e.name = name; throw e; }); const r = await M.acquireMic(ctx); assert.equal(r.state, state); assert.ok(r.reason);
}
const O = await import('../public/src/ui/orient.js');
assert.equal(O.isSideways(), false);
assert.deepEqual(O.pointerFraction({ clientX: 110, clientY: 70 }, { getBoundingClientRect: () => ({ left: 10, top: 20, width: 200, height: 100 }) }), { nx: 0.5, ny: 0.5 });
assert.equal(O.dragUp({ clientY: 40 }, { clientY: 100 }), 60);
assert.equal(U.formatPosition(36000.1), '600:00.1');
console.log('x14 S1 clean-room ok');
