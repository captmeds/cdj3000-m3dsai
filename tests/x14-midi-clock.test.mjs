import assert from 'node:assert/strict';
import { MidiClock, ClockFollower, CLOCK, START, STOP } from '../public/src/core/midi-clock.js';
let n = 0; const t = (name, fn) => { fn(); n += 1; console.log('ok', name); };
t('24 ppqn at the master BPM, timestamped', () => {
  let now = 0; const sent = []; const c = new MidiClock({ getBpm: () => 125, now: () => now }); c.setPort({ send: (d, ts) => sent.push([d[0], ts]) }); c.setEnabled(true);
  for (now = 0; now <= 1000; now += 10) c.tick();
  const clocks = sent.filter((x) => x[0] === CLOCK); const gap = clocks[1][1] - clocks[0][1];
  assert.ok(Math.abs(gap - 60000 / (125 * 24)) < 1e-9); assert.ok(Math.abs(clocks.length - (1040 / gap)) <= 1.5, `${clocks.length}`);
});
t('nothing sent while disabled or without a port; START/STOP bytes', () => {
  const sent = []; const c = new MidiClock({ getBpm: () => 120 }); assert.equal(c.tick(), 0); assert.equal(c.start(), false);
  c.setPort({ send: (d) => sent.push(d[0]) }); assert.equal(c.tick(), 0); c.start(); c.stop(); assert.deepEqual(sent, [START, STOP]);
});
t('follower reads the BPM of an external clock and START/STOP', () => {
  const f = new ClockFollower(); f.handle([START], 0); let bpm = null;
  for (let i = 0; i < 60; i += 1) { const r = f.handle([CLOCK], i * (60000 / (128 * 24))); if (r) bpm = r; }
  assert.equal(bpm, 128); assert.equal(f.running, true); f.handle([STOP], 0); assert.equal(f.running, false);
});
console.log(`${n} passed`);
