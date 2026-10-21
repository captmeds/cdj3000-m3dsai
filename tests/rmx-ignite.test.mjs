import {test} from 'node:test';import assert from 'node:assert/strict';
import {RmxIgnite} from '../public/src/core/rmx-ignite.js';
test('manual momentary levers, latched hold, effect deselection and release reset',()=>{
 const events=[];const u=new RmxIgnite({onEvent:e=>events.push(e)});u.setLever('LOW','ON');u.releaseLever('LOW');assert.equal(u.levers.LOW,'OFF');u.setLever('HI','HOLD');u.releaseLever('HI');assert.equal(u.levers.HI,'HOLD');
 u.chooseLever('REVERSE');u.chooseLever('REVERSE');assert.equal(u.leverFx,null);u.setIsolate('MID',0.5);u.release(true);assert.equal(u.releasing,true);u.release(false);assert.equal(u.isolate.MID,0);assert.ok(Object.values(u.levers).every(x=>x==='OFF'));assert.equal(events.length,4);
});
test('sample modifier selection stays silent; holds rolls; overdub disables hold',()=>{
 const events=[];const u=new RmxIgnite({onEvent:e=>events.push(e)});u.holdPress();u.pad(2);u.holdRelease();assert.equal(events[0].type,'preview');assert.equal(u.selected,2);assert.equal(u.hold,false);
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
