// Copyright (c) 2026 M3DS AI. All rights reserved. See LICENSE.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Rig } from '../public/src/core/rig.js';
import { Djs1000 } from '../public/src/core/djs1000.js';
import { SamplerMaster } from '../public/src/core/sampler-master.js';
import { NudgeHold, phaseReading, cuePadState } from '../public/src/ui/performance-tools.js';
function pair() {
  const rig = new Rig({});
  for (const d of rig.decks) { d.loadTrack({ bpm: 120, gridOffset: 0, gridDetected: true, duration: 120 }); d.play(); }
  rig.setMaster('A'); return { rig, a: rig.deckA, b: rig.deckB };
}
test('phase reads signed nearest-beat error against the actual master without mutating transport', () => {
  const { rig, a, b } = pair(); a.seek(1.25); b.seek(1.125);
  const before = rig.decks.map(d => [d.position, d.tempo.slider, d.sync]);
  let r = phaseReading(rig, b); assert.equal(r.state, 'behind'); assert.equal(r.beats, .25); assert.equal(r.ms, 125);
  b.seek(1.375); r = phaseReading(rig, b); assert.equal(r.state, 'ahead'); assert.equal(r.beats, -.25);
  b.seek(1.125); assert.deepEqual(rig.decks.map(d => [d.position, d.tempo.slider, d.sync]), before);
  rig.setMaster('B'); assert.equal(phaseReading(rig, b).state, 'reference'); assert.equal(phaseReading(rig, a).reference, 'B');
});
test('phase marks missing/paused/estimated grids and folds wraparound', () => {
  const { rig, a, b } = pair(); a.seek(.025); b.seek(.475);
  assert.ok(Math.abs(phaseReading(rig, b).beats - .1) < 1e-8);
  b.pause(); assert.equal(phaseReading(rig, b).state, 'paused'); b.track.gridDetected = false; assert.equal(phaseReading(rig, b).estimated, true);
  b.grid.bpm = 0; assert.equal(phaseReading(rig, b).state, 'unavailable');
});
test('phase uses the rig sync factor and latency compensation rather than a second phase algorithm', () => {
  const { rig, a, b } = pair(); b.setGridBpm(60); b.sync = true; b.syncFactor = .5; a.seek(.5); b.seek(.5);
  assert.equal(phaseReading(rig, b).state, 'aligned');
  b.audioOffset = .01; assert.ok(Math.abs(phaseReading(rig, b).ms - rig.phaseError(b, a, .5) / b.rate * 1000) < 1e-9);
});
test('sampler takeover labels both decks against its public clock with the correct error sign', () => {
  const { rig, a, b } = pair(), unit = new Djs1000({ now: () => 0 }); unit.setBpm(120); unit.play();
  const sampler = new SamplerMaster({ rig, engine: { ctx: { currentTime: 0 }, gridState: () => ({ available: false }) } }, unit); sampler.set(true);
  assert.equal(phaseReading(rig, a, sampler).reference, 'DJS'); assert.equal(phaseReading(rig, b, sampler).state, 'aligned');
  a.seek(a.position + .125); assert.equal(phaseReading(rig, a, sampler).state, 'ahead');
  assert.ok(Math.abs(phaseReading(rig, a, sampler).ms + sampler.error(a) * 1000) < 1e-8);
});
test('held nudge remains a gentle fixed bend on every model frame and releases to the unchanged fader rate', () => {
  const { rig, a } = pair(), nudge = new NudgeHold(a, () => true); const slider = a.tempo.slider;
  nudge.begin(1);
  for (let i = 0; i < 120; i++) { nudge.tick(); rig.advance(1 / 60); assert.equal(a.playhead.bend, .25); }
  assert.equal(a.tempo.slider, slider); nudge.end(1); assert.equal(a.playhead.bend, 0); assert.equal(nudge.track, null);
  nudge.begin(-1); assert.equal(a.playhead.bend, -.25); nudge.stop(); assert.equal(a.playhead.bend, 0);
});
test('opposite simultaneous nudges neutralize, resume the remaining direction and release Beat Sync', () => {
  const { rig, b } = pair(); rig.pressSync('B'); assert.equal(b.sync, true);
  const nudge = new NudgeHold(b, () => true); nudge.begin(1); assert.equal(b.sync, false);
  nudge.begin(-1); assert.equal(b.playhead.bend, 0); nudge.end(1); assert.equal(b.playhead.bend, -.25); nudge.end(-1); assert.equal(b.playhead.bend, 0);
});
test('pause, power/visibility guard and track replacement cancel a held nudge without rearming it', () => {
  for (const reason of ['pause', 'disabled', 'replace']) {
    const { a } = pair(); let enabled = true; const nudge = new NudgeHold(a, () => enabled); nudge.begin(1);
    if (reason === 'pause') a.pause(); else if (reason === 'disabled') enabled = false; else a.loadTrack({ bpm: 120, duration: 30 });
    nudge.tick(); assert.equal(a.playhead.bend, 0); assert.equal(nudge.held.size, 0);
    enabled = true; a.play(); nudge.tick(); assert.equal(a.playhead.bend, 0);
  }
});
test('paused and touched platters cannot start nudge; an external jog touch keeps its own release', () => {
  const { a } = pair(), nudge = new NudgeHold(a, () => true); a.pause(); nudge.begin(1); assert.equal(nudge.direction, 0);
  a.play(); a.touchJog({ outer: true }); nudge.begin(1); assert.equal(nudge.direction, 0); assert.equal(a.jogTouching, true); a.releaseJog();
  nudge.begin(1); a.touchJog({ outer: true }); nudge.tick(); assert.equal(nudge.direction, 0); assert.equal(a.jogTouching, true); a.releaseJog();
});
test('named pads retain time-zero cues, distinguish matching active loops, and reject unsafe color values', () => {
  const { a } = pair(); a.cues.set(0, 0); a.cues.names = ['Intro <text>']; a.cues.colors = ['bad; color:red'];
  const cue = cuePadState(a, 0); assert.equal(cue.name, 'Intro <text>'); assert.equal(cue.set, true); assert.equal(cue.at, 0); assert.equal(cue.color, '#78cfff');
  a.cues.setLoop(1, { in: 4, out: 8 }); a.hotCueDown(1); a.hotCueUp();
  assert.equal(cuePadState(a, 1).active, true); a.loops.out = 9; assert.equal(cuePadState(a, 1).active, false); assert.equal(cuePadState(a, 2).set, false);
});
