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
import { Djs1000 } from '../public/src/core/djs1000.js';
test('sampler schedules pattern hits and queued scene changes without losing track parameters', () => {
  const events=[];const d=new Djs1000({onEvent:e=>events.push(e)});d.setStep(0,0,{velocity:0.5});d.setStep(1,4,true);d.setTrack(0,{pitch:7,choke:2});
  d.play(0);d.tick(0,1);assert.deepEqual(events.map(e=>[e.slot,e.time,e.velocity]),[[0,0,0.5],[1,0.5,1]]);assert.equal(events[0].pitch,7);
  d.selectPattern(1,2);assert.equal(d.scene,0);d.tick(1,2.1);assert.equal(d.scene,1);assert.equal(d.pattern,2);assert.equal(d.pendingPattern,null);
});
test('project import validates structure before mutation; pad modes, undo and local roundtrip work',()=>{
  const events=[];const d=new Djs1000({onEvent:e=>events.push(e)});d.setStep(2,12,true);const state=d.settings();
  assert.throws(()=>d.load({...state,patterns:{bad:{}}}));assert.deepEqual(d.settings(),state);
  d.clearTrack(2);assert.equal(d.current().steps[2][12],null);d.undo();assert.ok(d.current().steps[2][12]);
  const other=new Djs1000();other.load(state);assert.deepEqual(other.settings().patterns,state.patterns);
  d.setMode('MUTE');d.pad(0);assert.equal(d.tracks[0].mute,true);d.setMode('SLICE');d.selected=1;d.pad(8,1,0);assert.equal(events.at(-1).start,0.5);assert.equal(events.at(-1).slot,1);
});
test('clearing a stopped lane removes future hits without dropping other sampler slots',()=>{
 const e=new PadEngine(1000);e.setSample(0,[new Float32Array(100).fill(1)],1000);e.schedule({frame:20,slot:0,sample:0});e.schedule({frame:40,slot:1,sample:0});e.clearQueue(0,0);const out=[new Float32Array(120),new Float32Array(120)];e.render(out);assert.ok(out[0].slice(0,40).every(x=>x===0));assert.equal(out[0][40],1);
});
import {packProject,unpackProject} from '../public/src/core/sampler-project.js';
test('portable local project preserves PCM and rejects missing or non-finite samples',()=>{
 const d=new Djs1000();d.setTrack(0,{sample:'local:one'});const samples=new Map([['local:one',{id:'local:one',rate:48000,planes:[new Float32Array([0,0.5,-0.5,0])]}]]);
 const packed=packProject(d.settings(),samples),restored=unpackProject(JSON.parse(JSON.stringify(packed)));assert.deepEqual(restored.samples[0].planes,samples.get('local:one').planes);assert.throws(()=>unpackProject({...packed,samples:[]}));assert.throws(()=>unpackProject({...packed,samples:[{...packed.samples[0],rate:0}]}));
});
test('duration color extends a sample beyond its source length while pitch remains independent',()=>{
 const e=new PadEngine(8000);e.setSample(0,[Float32Array.from({length:800},(_,i)=>Math.sin(i*2*Math.PI*200/8000))],8000);e.setPerformance({durationFactor:2});e.trigger({slot:0});const out=[new Float32Array(1800),new Float32Array(1800)];e.render(out);assert.ok(out[0].slice(900,1400).some(x=>Math.abs(x)>0.2));assert.ok(out[0].slice(1650).every(x=>x===0));assert.ok(out[0].every(Number.isFinite));
});
test('manual repeat strip uses 1 to 1/8 beat only while a performance pad is held',()=>{
 const events=[],d=new Djs1000({onEvent:e=>events.push(e)});d.stripMode='REPEAT';d.strip=1;d.stripActive=true;d.pad(0,1,0);events.length=0;d.tick(0,0.25);assert.equal(events.length,3);assert.deepEqual(events.map(e=>e.time),[0.0625,0.125,0.1875]);assert.ok(events.every(e=>e.tag==='repeat'));d.releasePad(0,0.25);events.length=0;d.tick(0.25,0.5);assert.equal(events.length,0);
});
test('beat sync quantizes start and follows a wrapped master phase without duplicating polls',()=>{
 const events=[],d=new Djs1000({onEvent:e=>events.push(e)});d.syncOn=true;d.followClock(120,0.25,0);d.setStep(0,0,true);events.length=0;d.play(0);d.tick(0,0.5);assert.equal(events.filter(e=>e.type==='on')[0].time,0.375);d.followClock(120,0.05,0.4);assert.ok(Math.abs(((d.clock.beatAt(0.4)%1)+1)%1-0.05)<1e-8);
});

test('lifting repeat strip cancels only its lookahead events',()=>{
 const events=[],d=new Djs1000({onEvent:e=>events.push(e)});d.stripMode='REPEAT';d.strip=1;d.stripActive=true;d.pad(0,1,0);d.tick(0,0.1);d.stripActive=false;events.length=0;d.tick(0.04,0.14);assert.deepEqual(events,[{type:'clear',tag:'repeat',time:0.04}]);
});
