// Public input/output capture. Execute against the old module before replacement.
import {writeFileSync} from 'node:fs';
const plain=x=>ArrayBuffer.isView(x)?Array.from(x):Array.isArray(x)?x.map(plain):x&&typeof x==='object'?Object.fromEntries(Object.entries(x).map(([k,v])=>[k,plain(v)])):x;
export function script(W){
 const out=[{colors:W.BAND_COLORS,warm:W.WAVEFORM_WARM_FRAMES}];
 let seed=18483;const random=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296*2-1;};
 const fixtures=[new Float32Array(0),new Float32Array([0]),new Float32Array([1,0,-1,0]),Float32Array.from({length:37},()=>random()),Float32Array.from({length:10003},(_,i)=>Math.sin(i*.071)*.3+(i%677===0?.5:0))];
 for(const rate of [8000,44100,48000])for(const mono of fixtures){
  const channels=[mono,Float32Array.from(mono,x=>x*.35)];
  out.push({mix:W.monoMix(channels),one:W.monoMix([mono])});
  if(mono.length<50)out.push({bands:W.splitBands(mono,rate)});
  for(const n of [0,1,3,8,41])out.push({peaks:W.peaks(mono,n)});
  for(const options of [{overview:3,detail:17},{overview:8,detail:41}]){
   out.push({analyse:W.analyseWaveform(channels,rate,options)});
   for(const chunks of [[mono.length],[1,2,7,61,131]]){
    const stream=new W.WaveformStream(mono.length,rate,options);let i=stream.start,k=0;
    while(i<mono.length){const n=Math.min(mono.length-i,chunks[k++%chunks.length]||1);stream.push(channels.map(c=>c.subarray(i,i+n)),n);i+=n;}
    out.push({part:plain(stream.part()),finish:stream.finish()});
   }
   if(mono.length>3){
    const boundary=Math.floor(mono.length*.43),parts=[];
    for(const[from,to]of [[0,boundary],[boundary,mono.length]]){const stream=new W.WaveformStream(mono.length,rate,{...options,from,to});stream.push(channels.map(c=>c.subarray(stream.start,to)),to-stream.start);parts.push(plain(stream.part()));}
    const typed=parts.map(p=>Object.fromEntries(Object.entries(p).map(([v,b])=>[v,Object.fromEntries(Object.entries(b).map(([k,a])=>[k,Float32Array.from(a)]))])));
    out.push({merge:W.mergeWaveform(typed,mono.length,rate)});
   }
  }
 }
 const long=Float32Array.from({length:24000},(_,i)=>Math.sin(i*.037));
 for(const from of [8191,8192,8193,16000]){const s=new W.WaveformStream(long.length,44100,{overview:11,detail:29,from,to:21000});const start=s.start;s.push([long.subarray(start,21000)],21000-start);out.push({start,index:s.index,part:s.part()});}
 return plain(out);
}
if(process.argv[2]){try{writeFileSync(new URL('./waveform-golden.json',import.meta.url),JSON.stringify(script(await import(process.argv[2]))));}catch(e){process.stderr.write(e.message+'\n');process.exitCode=1;}}
