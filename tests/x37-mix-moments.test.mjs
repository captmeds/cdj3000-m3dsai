// Copyright (c) 2026 M3DS AI. All rights reserved. See LICENSE.
import test from 'node:test';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { MomentRing, trimFrames } from '../public/src/audio/moment-ring.js';
import { momentBrand, videoMime } from '../public/src/audio/moment-video.js';
import { MomentCapture } from '../public/src/audio/moment-capture.js';
import { SetSession } from '../public/src/ui/set-session.js';
test('rolling stereo PCM preserves exact latest 30 seconds through wrap and snapshot copies',()=>{
 const r=new MomentRing(8000);for(let block=0;block<400;block++){const a=new Float32Array(1000).fill(block);r.push(a,new Float32Array(1000).fill(-block));}
 assert.equal(r.capacity,240000);assert.equal(r.frames,240000);const [a,b]=r.snapshot();assert.equal(a[0],160);assert.equal(a.at(-1),399);assert.equal(b[0],-160);a[0]=-1;assert.equal(r.snapshot()[0][0],160);
});
test('partial/mono/silent buffers and memory/rate bounds are predictable',()=>{
 const r=new MomentRing(8000);r.push(new Float32Array([.5,-.25]));r.push(null,null,2);assert.deepEqual([...r.snapshot()[0]],[.5,-.25,0,0]);assert.deepEqual([...r.snapshot()[1]],[.5,-.25,0,0]);
 assert.equal(new MomentRing(48000,1000).capacity,1440000);for(const rate of [0,NaN,192000])assert.throws(()=>new MomentRing(rate));
});
test('trim bounds retain the selected PCM and reject an empty/short selection',()=>{
 const clip={rate:8000,planes:[new Float32Array(80000),new Float32Array(80000)]};assert.deepEqual(trimFrames(clip,2,4),{from:16000,to:32000,start:2,end:4,duration:2});assert.equal(trimFrames(clip,-10,99).duration,10);assert.throws(()=>trimFrames(clip,5,4));
});
test('session recalls bounded branding without retaining captured audio or playback',()=>{
 const storage={getItem(){return this.value},setItem(k,v){this.value=v}};const s=new SetSession(storage);s.update({momentBrand:{dj:'DJ <Neo>',title:'Transition',color:'Blue',planes:'not saved',playing:true}});
 assert.ok(!storage.value.includes('not saved'));const next=new SetSession(storage);assert.deepEqual(next.settings.momentBrand,{dj:'DJ <Neo>',title:'Transition',color:'Blue'});
 assert.equal(momentBrand({dj:'x'.repeat(100),color:'bad'}).dj.length,32);assert.equal(momentBrand({color:'bad'}).color,'Mint');
});
test('video capability selection prefers real supported types; unsupported is explicit',()=>{
 assert.equal(videoMime({isTypeSupported:t=>t==='video/mp4'}),'video/mp4');assert.equal(videoMime({isTypeSupported:t=>t.includes('vp8')}),'video/webm;codecs=vp8,opus');assert.equal(videoMime({isTypeSupported:()=>false}),null);
});
test('cold capture never creates or resumes a rig audio context; pending saves cancel',async()=>{
 const capture=new MomentCapture({engine:{ctx:null},samplerRack:{patch:{poweredOff:true}}});capture.tick();assert.equal(capture.node,undefined);await assert.rejects(capture.snapshot(),/buffer/);
 let rejected=false;capture.pending={reject(){rejected=true},timer:setTimeout(()=>{},10000)};capture.clear();assert.equal(rejected,true);assert.equal(capture.pending,null);
});

test('worklet bounds pending PCM blocks and marks discontinuities rather than exporting stale audio',()=>{
 let Processor;const messages=[];const scope=vm.createContext({sampleRate:48000,currentFrame:0,Float32Array,AudioWorkletProcessor:class{constructor(){this.port={postMessage:data=>messages.push(data)}}},registerProcessor:(name,value)=>{Processor=value}});
 vm.runInContext(readFileSync(new URL('../public/src/audio/worklet/moment-capture.js',import.meta.url),'utf8'),scope);
 const processor=new Processor({processorOptions:{epoch:4}}), block=new Float32Array(128).fill(.25);
 for(let i=0;i<320;i++){scope.currentFrame=i*128;processor.process([[block,block]],[[new Float32Array(128),new Float32Array(128)]]);}
 assert.equal(messages.filter(m=>m.type==='chunk').length,8);assert.equal(processor.pendingBlocks,8);assert.equal(processor.gap,true);
 processor.port.onmessage({data:{type:'snapshot',epoch:4,id:1}});assert.equal(messages.at(-1).gap,true);
 for(let i=0;i<8;i++)processor.port.onmessage({data:{type:'ack'}});
 for(let i=0;i<32;i++)processor.process([[block,block]],[[new Float32Array(128),new Float32Array(128)]]);
 assert.equal(messages.at(-1).type,'chunk');assert.equal(messages.at(-1).gap,true);assert.equal(processor.pendingBlocks,1);
 processor.port.onmessage({data:{type:'clear',epoch:5}});processor.port.onmessage({data:{type:'snapshot',epoch:4,id:2}});assert.equal(messages.at(-1).type,'chunk');
 processor.port.onmessage({data:{type:'snapshot',epoch:5,id:3}});assert.equal(messages.at(-1).epoch,5);assert.equal(messages.at(-1).gap,false);
});
