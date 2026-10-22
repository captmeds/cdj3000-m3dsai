import test from 'node:test';
import assert from 'node:assert/strict';
import {exportMoment,momentBrand} from '../public/src/audio/moment-video.js';

test('bounded video recording flushes one native recording and cleans its silent graph',async()=>{
 const keys=['AudioContext','AudioBuffer','MediaRecorder','MediaStream','HTMLCanvasElement','document'],saved=new Map(keys.map(k=>[k,globalThis[k]]));
 let starts,stops=0,closed=0,disconnected=0,tracksStopped=0,source;
 const track=()=>({stop(){tracksStopped++;}}),video=track(),audio=track();
 const drawing=new Proxy({createLinearGradient:()=>({addColorStop(){}}),measureText:()=>({width:10})},{get:(o,k)=>o[k]||(()=>{}),set:(o,k,v)=>(o[k]=v,true)});
 const canvas={width:0,height:0,getContext:()=>drawing,captureStream:()=>({getVideoTracks:()=>[video],getTracks:()=>[video]})};
 globalThis.document={createElement:()=>canvas,addEventListener(){},removeEventListener(){}};
 globalThis.HTMLCanvasElement={prototype:{captureStream(){}}};
 globalThis.AudioBuffer=class{copyToChannel(){}};
 globalThis.AudioContext=class{constructor(){this.currentTime=0;this.state='running';}async resume(){}async close(){closed++;}createMediaStreamDestination(){return{stream:{getAudioTracks:()=>[audio]}};}createBufferSource(){source={connect(){},disconnect(){disconnected++;},stop(){},start(){queueMicrotask(()=>source.onended());}};return source;}};
 globalThis.MediaStream=class{constructor(tracks){this.tracks=tracks;}getTracks(){return this.tracks;}};
 globalThis.MediaRecorder=class{static isTypeSupported(){return true;}constructor(){this.state='inactive';this.mimeType='video/mp4';}start(...args){starts=args;this.state='recording';}stop(){stops++;this.state='inactive';queueMicrotask(()=>{this.ondataavailable({data:new Blob(['complete clip'])});this.onstop();});}};
 try{const blob=await exportMoment({clip:{rate:8000,planes:[new Float32Array(16000),new Float32Array(16000)],duration:2},start:0,end:2,brand:momentBrand()});assert.deepEqual(starts,[],'no native timeslice can drop the final MP4 tail');assert.equal(await blob.text(),'complete clip');assert.equal(stops,1);assert.equal(closed,1);assert.equal(disconnected,1);assert.equal(tracksStopped,2);assert.equal(canvas.width,1);}finally{for(const[k,v]of saved)if(v===undefined)delete globalThis[k];else globalThis[k]=v;}
});
