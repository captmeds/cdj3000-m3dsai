import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SeqClock } from '../public/src/core/seq-clock.js';
import { PadEngine, makePadSound } from '../public/src/core/pad-engine.js';
test('sequencer windows are sample-time anchored and never repeat overlapping steps', () => {
  const c = new SeqClock({ bpm: 120 }); c.start(10);
  assert.deepEqual(c.events(10, 10.5).map(e => e.time), [10, 10.125, 10.25, 10.375]);
  assert.deepEqual(c.events(10.25, 10.75).map(e => e.time), [10.5, 10.625]);
  const before = c.beatAt(11); c.setBpm(90, 11); assert.equal(c.beatAt(11), before); assert.equal(c.beatAt(13), before + 3);
  c.stop(); assert.deepEqual(c.events(13, 14), []);
});
test('sample events start on exact frames, resample, gate-release and choke', () => {
  const e = new PadEngine(1000); e.setSample(0, [Float32Array.from({length:1000}, () => 1)], 1000);
  e.schedule({ frame: 10, slot: 0, velocity: 0.5, mode: 'gate', release: 0.02, choke: 1 });
  const out = [new Float32Array(40), new Float32Array(40)]; e.render(out, 0);
  assert.ok(out[0].slice(0,10).every(x => x===0)); assert.equal(out[0][10],0.5);
  e.schedule({ type:'off', frame:40, slot:0 }); e.render(out,40); assert.equal(out[0][0],0.5); assert.equal(out[0][30],0); assert.equal(e.voices.length,0);
  e.trigger({slot:0,choke:2}); e.trigger({slot:0,choke:2}); assert.equal(e.voices.length,1);
});
test('loop crops stay finite at wrap boundaries and voice limits bound realtime work', () => {
  const e = new PadEngine(48000, 4); e.setSample('x', [new Float32Array([0,1,0,-1])]);
  for(let i=0;i<10;i++)e.trigger({slot:0,sample:'x',mode:'loop',start:0.5,end:1,pitch:12});
  const out=[new Float32Array(128),new Float32Array(128)];e.render(out);assert.equal(e.voices.length,4);assert.ok(out[0].every(Number.isFinite));
  e.clearQueue();e.stop();e.render([new Float32Array(1024),new Float32Array(1024)]);assert.equal(e.voices.length,0);
});
test('generated kits are deterministic local audio and not silent', () => {
  for(const kind of ['kick','snare','hat','clap','bass']) {
    const a=makePadSound(kind)[0];assert.deepEqual(a,makePadSound(kind)[0]);assert.ok(a.some(x=>Math.abs(x)>0.1));assert.ok(a.every(Number.isFinite));
  }
});
