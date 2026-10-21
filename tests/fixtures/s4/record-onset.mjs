// Public behavior recording for the next strict analysis rewrite, before replacement.
import {writeFileSync} from 'node:fs';
const plain=x=>ArrayBuffer.isView(x)?Array.from(x):x instanceof Map?{map:[...x].map(plain)}:Array.isArray(x)?x.map(plain):x&&typeof x==='object'?Object.fromEntries(Object.entries(x).map(([k,v])=>[k,plain(v)])):x;
export function script(G){const out=[{rate:G.ONSET_REFERENCE_RATE,warm:G.ONSET_WARM_WINDOWS,lead:G.FINE_ONSET_LEAD}];
 for(const rate of [8000,16000,22050,44100,48000,96000])out.push({settings:rate,value:G.onsetSettings(rate)});
 for(const values of [[0,1,1,0,2,1],[0,.01,0,.02,0,1,0],[0,1,1,0,0,1,0],Array(32).fill(1)]){const env=Float32Array.from(values);out.push({difference:G.onsetDifference(env),peaks:G.onsetPeaks(env,.01)});}
 for(const rate of [8000,44100,48000])for(const bpm of [90,120,137])for(const offset of [0,.173]){
  const mono=Float32Array.from({length:rate*12},(_,i)=>{const t=i/rate-offset;if(t<0)return 0;const beat=((t%(60/bpm))+(60/bpm))%(60/bpm);return .7*Math.exp(-beat*40)*Math.sin(2*Math.PI*65*beat)+.03*Math.sin(2*Math.PI*193*t);});
  out.push({case:{rate,bpm,offset},estimate:G.estimateTempo(mono,rate),grid:G.detectGrid(mono,rate)});
 }
 return plain(out);
}
if(process.argv[2])try{writeFileSync(new URL('./onset-golden.json',import.meta.url),JSON.stringify(script(await import(process.argv[2]))));}catch(e){process.stderr.write(e.message+'\n');process.exitCode=1;}
