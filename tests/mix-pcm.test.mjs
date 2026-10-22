import {test} from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import fs from 'node:fs';
import {PcmMixRecorder,wavHeader} from '../public/src/audio/mix-pcm-recorder.js';
import {MixRecorder} from '../public/src/audio/mix-recorder.js';
test('PCM worklet captures stereo little-endian samples, silence and final partial chunk without audible output',()=>{
 let Processor;const messages=[];
 vm.runInNewContext(fs.readFileSync(new URL('../public/src/audio/mix-pcm-worklet.js',import.meta.url),'utf8'),{sampleRate:4,AudioWorkletProcessor:class{constructor(){this.port={postMessage:x=>messages.push(x)};}},registerProcessor:(name,p)=>Processor=p});
 const p=new Processor(),out=[[new Float32Array(3).fill(1),new Float32Array(3).fill(1)]];p.port.onmessage({data:'start'});
 p.process([[new Float32Array([1,-1,.5]),new Float32Array([-.5,0,2])]],out);assert.ok(out[0].every(c=>c.every(x=>x===0)));
 p.process([],[[new Float32Array(2),new Float32Array(2)]]);p.port.onmessage({data:'stop'});
 assert.equal(messages.length,3);assert.equal(messages[0].bytes.byteLength,16);assert.equal(messages[1].bytes.byteLength,4);assert.equal(messages[2].stopped,true);
 const samples=messages.filter(x=>x.bytes).flatMap(x=>Array.from({length:x.bytes.byteLength/2},(_,i)=>new DataView(x.bytes).getInt16(i*2,true)));
 assert.deepEqual(samples,[32767,-16384,-32768,0,16384,32767,0,0,0,0]);
 p.process([],[[new Float32Array(2)]]);assert.equal(messages.length,3);
});
test('WAV recovery prepends one valid header to ordered persisted PCM chunks',async()=>{
 const bytes=new Uint8Array([1,2,3,4,5,6,7,8]),take={id:'pcm',mime:'audio/wav',extension:'wav',sampleRate:48000,channels:2,chunks:2,bytes:8,seconds:2/48000,status:'recording',started:'2026-10-23T00:00:00Z'};
 const rows=new Map([['mix:current',{take}],['mix:pcm:0',{bytes:bytes.slice(0,4)}],['mix:pcm:1',{bytes:bytes.slice(4)}]]),store={get:async k=>rows.get(k),put:async v=>rows.set(v.id,v),delete:async k=>rows.delete(k)},r=new MixRecorder({}, {audio:{store}});
 await r.restore();assert.equal(r.take.status,'recovered');const blob=await r.blob(),data=await blob.arrayBuffer(),view=new DataView(data);assert.equal(blob.type,'audio/wav');assert.equal(data.byteLength,52);assert.equal(view.getUint32(4,true),44);assert.equal(view.getUint32(24,true),48000);assert.equal(view.getUint16(22,true),2);assert.equal(view.getUint32(40,true),8);assert.deepEqual(new Uint8Array(data,44),bytes);
 rows.set('mix:current',{take:{...take,sampleRate:0}});await assert.rejects(r.restore(),/metadata/);
});
test('PCM adapter flush acknowledgement precedes completion and processor errors release the graph',()=>{
 const before=globalThis.AudioWorkletNode,events=[];globalThis.AudioWorkletNode=class{constructor(){this.port={postMessage:t=>events.push(t),close:()=>events.push('port closed')};}connect(){return this;}disconnect(){events.push('node disconnected');}};
 try{const source={connect:n=>n,disconnect:()=>events.push('source disconnected')},r=new PcmMixRecorder({createMediaStreamSource:()=>source,destination:{}},{});r.ondataavailable=()=>events.push('data');r.onstop=()=>events.push('done');r.start();r.stop();assert.equal(events.includes('done'),false);r.node.port.onmessage({data:{bytes:new ArrayBuffer(4)}});r.node.port.onmessage({data:{stopped:true}});assert.ok(events.indexOf('data')<events.indexOf('done'));r.node.onprocessorerror();assert.equal(events.filter(e=>e==='done').length,1);}finally{globalThis.AudioWorkletNode=before;}
});
test('WAV header describes the exact PCM size and sample format',()=>{const v=new DataView(wavHeader(192000,48000));assert.equal(v.getUint32(28,true),192000);assert.equal(v.getUint16(32,true),4);assert.equal(v.getUint16(34,true),16);assert.equal(v.getUint32(40,true),192000);});
test('codec-free mix recording persists PCM, flushes before stop, restores and deletes a WAV take',async()=>{
 const previous=globalThis.MediaRecorder,create=PcmMixRecorder.create,rows=new Map(),store={get:async k=>rows.get(k),put:async v=>rows.set(v.id,structuredClone(v)),delete:async k=>rows.delete(k)};let encoder;
 globalThis.MediaRecorder=undefined;PcmMixRecorder.create=async()=>encoder={state:'inactive',start(){this.state='recording';},stop(){this.state='inactive';queueMicrotask(()=>{this.ondataavailable({data:new Blob([new Uint8Array([1,2,3,4])])});this.onstop();});}};
 try{const bus={connect(){},disconnect(){}},app={engine:{ctx:{state:'running',sampleRate:48000,createMediaStreamDestination:()=>({stream:{getTracks:()=>[]}})},masterFormat:bus}},rack={audio:{store,ensure:async()=>{}},patch:{poweredOff:false}},r=new MixRecorder(app,rack);await r.start();assert.equal(r.take.extension,'wav');encoder.ondataavailable({data:new Blob([new Uint8Array([5,6,7,8])])});await r.stop();assert.equal(r.take.status,'complete');assert.equal(r.take.bytes,8);assert.equal(r.take.chunks,2);const restored=new MixRecorder(app,rack);await restored.restore();assert.deepEqual(new Uint8Array(await(await restored.blob()).arrayBuffer()).slice(44),new Uint8Array([5,6,7,8,1,2,3,4]));await restored.remove();assert.equal(rows.get('mix:current').take,null);assert.equal([...rows.keys()].filter(k=>k!=='mix:current').length,0);}finally{globalThis.MediaRecorder=previous;PcmMixRecorder.create=create;}
});
