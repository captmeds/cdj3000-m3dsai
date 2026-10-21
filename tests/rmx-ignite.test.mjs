import {test} from 'node:test';import assert from 'node:assert/strict';
import {RmxIgnite} from '../public/src/core/rmx-ignite.js';
test('manual momentary levers, latched hold, effect deselection and release reset',()=>{
 const events=[];const u=new RmxIgnite({onEvent:e=>events.push(e)});u.setLever('LOW','ON');u.releaseLever('LOW');assert.equal(u.levers.LOW,'OFF');u.setLever('HI','HOLD');u.releaseLever('HI');assert.equal(u.levers.HI,'HOLD');
 u.chooseLever('REVERSE');u.chooseLever('REVERSE');assert.equal(u.leverFx,null);u.setIsolate('MID',0.5);u.release(true);assert.equal(u.releasing,true);u.release(false);assert.equal(u.isolate.MID,0.5);assert.equal(u.isolateFx,null);assert.equal(u.levers.HI,'HOLD');assert.equal(events.length,4);
});
test('sample modifier selection stays silent; holds rolls; overdub disables hold',()=>{
 const events=[];const u=new RmxIgnite({onEvent:e=>events.push(e)});u.holdPress();u.pad(2);u.holdRelease();assert.equal(events.length,0);assert.equal(u.selected,2);assert.equal(u.hold,false);
 u.holdPress();u.holdRelease();u.roll('1/4',true);u.roll('1/4',false);assert.equal(u.heldRolls.size,1);u.tick(0,0.4);assert.ok(events.filter(e=>e.type==='on').length>1);
 u.deletePress();u.deleteRelease();assert.equal(u.overdub,true);assert.equal(u.hold,false);u.holdPress();u.holdRelease();assert.equal(u.hold,false);
});
test('overdub loops across four beats and supports slot mute/delete',()=>{
 const events=[];const u=new RmxIgnite({now:()=>0,onEvent:e=>events.push(e)});u.deletePress();u.deleteRelease();u.pad(0,0);u.tick(0,2);assert.equal(events.length,1);u.tick(2,2.1);assert.equal(events.length,2);assert.equal(events[1].time,2);
 u.holdPress();u.pad(0);u.holdRelease();u.tick(4,4.1);assert.equal(events.length,2);u.deletePress();u.pad(0);u.deleteRelease();assert.equal(u.recorded.length,0);
});
test('tap, bank limits and settings roundtrip keep transient playback out of persistence',()=>{
 const u=new RmxIgnite();u.tap(0);u.tap(0.5);u.tap(1);assert.equal(u.bpm,120);assert.throws(()=>u.assign(0,{duration:16}));u.assign(0,{duration:3,name:'Local loop',mode:'loop'});u.pad(0);assert.equal(u.slots[0].playing,true);
 const v=new RmxIgnite();v.load(u.settings());assert.equal(v.slots[0].playing,false);assert.equal(v.slots[0].name,'Local loop');assert.deepEqual(v.settings(),u.settings());
});
import {IgniteDsp} from '../public/src/audio/ignite-dsp.js';
test('DSP neutral and bypass preserve stereo input; routing switches exclude effects',()=>{
 const dsp=new IgniteDsp(8000),input=[Float32Array.from({length:128},(_,i)=>Math.sin(i*0.2)*0.3),Float32Array.from({length:128},(_,i)=>Math.cos(i*0.1)*0.2)],out=[new Float32Array(128),new Float32Array(128)];
 dsp.process(input,[],out);for(let c=0;c<2;c++)for(let i=0;i<128;i++)assert.ok(Math.abs(out[c][i]-input[c][i])<1e-6);
 const excluded=new IgniteDsp(8000);excluded.setState({inputFx:false,isolateFx:'DRIVE',isolate:{LOW:1,MID:1,HI:1}});excluded.process(input,[],out,128);assert.deepEqual(out,input);
 dsp.setState({bypass:true});dsp.process(input,[],out);assert.deepEqual(out,input);
});
test('all original effects remain finite over sustained input and release MUTE removes dry input',()=>{
 const dsp=new IgniteDsp(8000),input=[new Float32Array(128).fill(0.2)],out=[new Float32Array(128),new Float32Array(128)];
 for(const leverFx of ['ECHO','REVERB','JUGGLE','REVERSE','SOLO','STRETCH'])for(const isolateFx of ['TAPE ECHO','REVERB','DRIVE','FILTER','DUCKER','RHYTHM']){
  dsp.setState({leverFx,isolateFx,levers:{LOW:'HOLD',MID:'ON',HI:'HOLD'},isolate:{LOW:0.8,MID:-0.5,HI:0.3}});for(let k=0;k<8;k++)dsp.process(input,[],out,k*128);assert.ok(out.every(c=>c.every(Number.isFinite)));
 }
 const fresh=new IgniteDsp(8000);fresh.setState({releasing:true,releaseMode:'MUTE'});fresh.process(input,[],out);assert.ok(out.every(c=>c.every(x=>x===0)));
});
test('recorded rolls retain their duration and release follows the originally pressed slot',()=>{
 const events=[];const u=new RmxIgnite({onEvent:e=>events.push(e)});u.deletePress();u.deleteRelease();u.roll('1/4',true,0);u.selected=1;u.roll('1/4',false,0.5);assert.equal(u.rolls.size,0);events.length=0;u.tick(2,2.5);assert.equal(events.length,4);assert.ok(events.every(e=>e.slot==='ignite-0'));assert.deepEqual(events.map(e=>e.time),[2,2.125,2.25,2.375]);
});
test('SYNC follows master phase across beat wraps without resetting live roll counters',()=>{
 const u=new RmxIgnite();u.bpmMode='SYNC';u.feed(120,0.9,0);const a=u.clock.beatAt(0);u.feed(120,0.1,0.1);const b=u.clock.beatAt(0.1);assert.ok(b>a);assert.ok(Math.abs((b%1+1)%1-0.1)<1e-8);u.feed(120,undefined,0.2);assert.equal(u.syncWaiting,true);
});
