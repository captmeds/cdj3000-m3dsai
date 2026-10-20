import assert from 'node:assert/strict';
import { Rig, syncTarget } from '../public/src/core/rig.js';
let n = 0; const t = (name, fn) => { fn(); n += 1; console.log('ok', name); };
const mk = (bpm, gridOffset = 0) => ({ duration: 300, bpm, gridOffset, name: `t${bpm}`, artist: 'x', keySemitone: 0 });
const pair = (masterBpm, deckBpm) => {
  const rig = new Rig({}); const [A, B] = rig.decks;
  A.loadTrack(mk(masterBpm)); B.loadTrack(mk(deckBpm));
  return { rig, A, B };
};
t('70 BPM deck syncs to 140 master at x0.5 (plays 70)', () => {
  const { rig, B } = pair(140, 70);
  const r = rig.pressSync('B'); assert.equal(r.on, true); assert.equal(B.syncFactor, 0.5);
  assert.ok(Math.abs(B.bpm - 70) < 0.01);
});
t('140 BPM deck syncs to 70 master at x2', () => {
  const { rig, B } = pair(70, 140);
  assert.equal(rig.pressSync('B').on, true); assert.equal(B.syncFactor, 2); assert.ok(Math.abs(B.bpm - 140) < 0.01);
});
t('near tempos still sync at x1', () => {
  const { rig, B } = pair(128, 125);
  assert.equal(rig.pressSync('B').on, true); assert.equal(B.syncFactor, 1); assert.ok(Math.abs(B.bpm - 128) < 0.01);
});
t('half/double within range: 66 vs 128 (x2 = 132 within ±10%)', () => {
  const { rig, B } = pair(132, 64);
  assert.equal(rig.pressSync('B').on, true); assert.equal(B.syncFactor, 0.5); assert.ok(Math.abs(B.bpm - 66) < 0.01);
});
t('still refuses when no factor fits, with the M1 message', () => {
  const { rig } = pair(128, 100);
  const r = rig.pressSync('B'); assert.equal(r.on, false); assert.match(r.message, /OUT OF ±10%/);
});
t('the synced deck follows master tempo changes at its factor', () => {
  const { rig, A, B } = pair(140, 70);
  rig.pressSync('B'); A.tempo.setSlider(0.2); rig.advance(0);
  assert.ok(Math.abs(B.bpm - A.bpm / 2) < 0.01); assert.equal(B.sync, true);
});
t('phase: at x2 the deck beat lands on master beats and half-beats', () => {
  const { rig, A, B } = pair(70, 140);
  A.seek(60 / 70 * 3.25); B.seek(1.234);
  rig.pressSync('B');
  const masterBeat = A.grid.positionToBeat(A.position) * 2;
  const deckPhase = B.grid.phase(B.position);
  assert.ok(Math.abs(deckPhase - (masterBeat - Math.floor(masterBeat))) < 1e-6);
});
t('phase: at x0.5 the deck beat spans a pair of master beats', () => {
  const { rig, A, B } = pair(140, 70);
  A.seek(60 / 140 * 5.5); B.seek(2.0);
  rig.pressSync('B');
  const scaled = A.grid.positionToBeat(A.position) * 0.5;
  assert.ok(Math.abs(B.grid.phase(B.position) - (scaled - Math.floor(scaled))) < 1e-6);
});
t('syncTarget prefers the engaged factor', () => {
  const { A, B } = pair(100, 100);
  B.tempo.range = 'WIDE';
  assert.equal(syncTarget(B, A).factor, 1);
  assert.equal(syncTarget(B, A, 2).factor, 2);
});
console.log(`PASS ${n} tests`);
