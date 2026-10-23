// Public buffer generator observations; no function-source reflection.
import {createHash} from 'node:crypto';
export function script(M) {
 const rows=[],original=Math.random;
 try {
  for(const rate of [10,8000,44100]) for(const method of ['createImpulseResponse','createNoiseBuffer']) for(const value of [undefined,.1,.333,1]) {
   let seed=8721;Math.random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/2**32);
   const channels=[];let metadata;
   const ctx={sampleRate:rate,createBuffer(count,length,sampleRate){metadata={count,length,sampleRate};for(let i=0;i<count;i++)channels.push(new Float32Array(length));return {getChannelData:i=>channels[i]};}};
   const args=value===undefined?[]:method==='createNoiseBuffer'?[value]:[{seconds:value,decay:1.7}];
   M[method](ctx,...args);
   const hash=createHash('sha256');for(const data of channels)hash.update(new Uint8Array(data.buffer));
   rows.push({rate,method,args,metadata,sha256:hash.digest('hex')});
  }
 } finally {Math.random=original;}
 return rows;
}
