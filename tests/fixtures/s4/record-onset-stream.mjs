// Black-box baseline recorded before replacing onset preprocessing. Never prints implementation text.
import {writeFileSync} from 'node:fs';
const plain=x=>ArrayBuffer.isView(x)?Array.from(x):Array.isArray(x)?x.map(plain):x&&typeof x==='object'?Object.fromEntries(Object.entries(x).map(([k,v])=>[k,plain(v)])):typeof x==='number'&&!Number.isFinite(x)?String(x):x;
export function script(M){const out=[];
 for(const rate of [8000,11025,16000,22050,32000,44100,48000,88200,96000,192000])out.push({rate,settings:M.onsetSettings(rate)});
 const configs=[{}, {hop:2,frame:4,lowpass:false},{hop:3,frame:7,lowpass:false},{hop:4,frame:8,alpha:.5},{hop:8,frame:32,alpha:.17},{...M.onsetSettings(8000)},{...M.onsetSettings(48000)}];
 for(let k=0;k<configs.length;k++){const opts=configs[k],hop=opts.hop||512,frame=opts.frame||1024;
  for(const shape of ['silent','ramp','impulse','alternating','tone','noise'])for(const length of [0,hop-1,hop,frame-1,frame,frame+hop+1,frame*4+3]){
   let seed=42;const input=Float32Array.from({length},(_,i)=>{seed=(1664525*seed+1013904223)>>>0;return shape==='silent'?0:shape==='ramp'?i*.013:shape==='impulse'?(i===hop?1:0):shape==='alternating'?(i%2?-.8:.8):shape==='tone'?Math.sin(i*.113)*.7:(seed/4294967296-.5)*.6;});
   const stream=new M.OnsetStream(opts),states=[];let at=0;for(let size=1;at<length;size=size%47+1){const end=Math.min(length,at+size);stream.push(input.subarray(at,end));at=end;states.push([at,stream.count,stream.windowStart,stream.pendingLength,stream.lp]);}
   const result=stream.finish();out.push({k,shape,length,envelope:M.onsetEnvelope(input,opts),difference:M.onsetDifference(input),stream:result,states,energies:stream.energiesTo(stream.count),finishAgain:stream.finish()});
  }
 }
 for(const env of [[0,1,0],[0,1,1,0],[0,1,2,0],[0,1,2,1,0],[0,0,1,0,0],[1,0,0],[0,1,0,1,0],[0,.09,0,1,0],[0,.1,0,1,0],[0,.2,0,1,0],[0,.3,0,1,0],[],[0],Array(64).fill(1)])for(const step of [.01,.1])out.push({env,step,peaks:M.onsetPeaks(Float32Array.from(env),step)});
 return plain(out);
}
if(process.argv[2])try{writeFileSync(new URL('./onset-stream-golden.json',import.meta.url),JSON.stringify(script(await import(process.argv[2]))));}catch(e){process.stderr.write(e.message+'\n');process.exitCode=1;}
