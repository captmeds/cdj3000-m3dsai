// Additional frozen-reference captures for segmented input and configurable peak thresholds.
import {writeFileSync} from 'node:fs';
const plain=x=>ArrayBuffer.isView(x)?Array.from(x):Array.isArray(x)?x.map(plain):x&&typeof x==='object'?Object.fromEntries(Object.entries(x).map(([k,v])=>[k,plain(v)])):x;
export function script(M){const out=[];
 for(const firstWindow of [0,3,380])for(const lowpass of [true,false])for(const hop of [2,64])for(const shift of [-7,0,7]){
  const opts={hop,frame:hop*2,lowpass,alpha:.25,firstWindow};
  const input=Float32Array.from({length:hop*6+11},(_,i)=>Math.sin(i*.37)+i*.003),stream=new M.OnsetStream(opts);
  let at=0;while(at<input.length){const count=Math.min(hop+3,input.length-at);stream.push(input.subarray(at),count,firstWindow*hop+shift+at);at+=count;}
  const result=stream.finish();out.push({opts,shift,result,first:stream.first,count:stream.count,windowStart:stream.windowStart,pendingLength:stream.pendingLength,energies:stream.energiesTo(firstWindow+stream.count)});
 }
 for(const firstWindow of [0,3])for(const n of [0,2,4,8])for(const end of [undefined,0,8,20]){const s=new M.OnsetStream({hop:2,frame:4,lowpass:false,firstWindow});s.push(Float32Array.from([1,2,3,4,5,6,7,8]));out.push({firstWindow,n,end:end??null,result:s.energiesTo(n,end),count:s.count,windowStart:s.windowStart,pendingLength:s.pendingLength});}
 for(const env of [[0,.2,0,1,0],[0,1,1,1,0],[1,1.1,1,2,1],[0,.1,0,.25,0,1,0]])for(const threshold of [.05,.1,.25,.8])out.push({env,threshold,peaks:M.onsetPeaks(Float32Array.from(env),.013,{threshold})});
 return plain(out);
}
if(process.argv[2])try{const module=await import(process.argv[2]);writeFileSync(new URL('./onset-stream-extra-golden.json',import.meta.url),JSON.stringify(script(module.reference||module)));}catch(e){process.stderr.write(e.message+'\n');process.exitCode=1;}
