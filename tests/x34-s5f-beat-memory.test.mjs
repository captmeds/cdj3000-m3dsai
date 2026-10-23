import assert from 'node:assert/strict';
import {BeatMemoryDsp} from '../public/src/audio/beat-memory.js';
for(const rate of [8000,16000,44100,48000])for(const seconds of [.001,.125,.333]) {
 const d=new BeatMemoryDsp(rate);d.configure({type:'DELAY',seconds,active:true});
 const start=19,count=rate*seconds,output=[];for(let i=0;i<Math.ceil(count)+start+5;i++)output.push(d.process(i===start?.5:0,0)[0]);
 let total=0,moment=0;for(let i=0;i<output.length;i++){total+=output[i];moment+=output[i]*i;}
 assert.ok(Math.abs(total-.5)<1e-6);assert.ok(Math.abs(moment/total-(start+count))<1e-5);
}
for(const type of ['ROLL','TRIPLET ROLL','HELIX']) {
 const rate=8000,period=400,d=new BeatMemoryDsp(rate);d.configure({type,seconds:.05,depth:1,active:true});
 const output=[];for(let i=0;i<2400;i++)output.push(d.process(i<period?Math.sin(i*.1):.1,-.2)[0]);
 for(let i=period*2;i<output.length;i++)assert.equal(output[i],output[i-period]);
 const original=Array.from(d.line[0]);d.configure({seconds:.1});let a=[];for(let i=0;i<1600;i++)a.push(d.process(4,4)[0]);
 for(let i=800;i<a.length;i++)assert.equal(a[i],a[i-800]);assert.deepEqual(Array.from(d.line[0]),original,'captured audio stays immutable while resampling');
 d.configure({active:false});for(let i=0;i<800;i++)d.process(.7,.2);d.configure({active:true});assert.ok(Math.abs(d.process(0,0)[0]-.7)<1e-6,'off/on captures fresh input');
}
{
 const d=new BeatMemoryDsp(8000);d.configure({type:'ECHO',seconds:.01,active:true});const output=[];
 for(let i=0;i<400;i++)output.push(d.process(i===0?.5:0,0)[0]);
 for(let repeat=1;repeat<5;repeat++)assert.ok(Math.abs(output[80*repeat]-.5*.6**(repeat-1))<1e-7);
}
console.log('Sample-accurate fractional delay, echo decay, immutable capture, rate change and fresh capture pass');
