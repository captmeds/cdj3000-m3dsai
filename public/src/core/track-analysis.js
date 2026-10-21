// Copyright (c) 2026 M3DS AI. All rights reserved. See LICENSE.
// Original analysis. Confidence is a review aid, not a probability of correctness.
const clamp = x => Math.max(0, Math.min(1, x));
const mod = (x, n) => ((x % n) + n) % n;
const median = a => { const b = [...a].sort((x,y)=>x-y); return b.length ? b[b.length>>1] : 0; };
export function detectTempo(samples, rate, start = 0) {
 const hop = Math.max(1, Math.round(rate * .005)), step = hop / rate, energy = [];
 let previous = 0, low = 0;
 const alpha = 1 - Math.exp(-2*Math.PI*180/rate);
 for(let i=0;i<samples.length;i+=hop){let e=0;for(let j=i;j<Math.min(samples.length,i+hop);j++){low+=alpha*(samples[j]-low);e+=low*low;}energy.push(Math.sqrt(e/hop));}
 const novelty=energy.map(e=>{const d=Math.max(0,e-previous);previous=e;return d;});
 const maximum=Math.max(0,...novelty), peaks=[];
 for(let i=2;i<novelty.length-2;i++)if(novelty[i]>maximum*.09 && novelty[i]>=novelty[i-1] && novelty[i]>novelty[i+1]){
  // Refine the leading edge against a local amplitude threshold.
  const lo=Math.max(0,(i-2)*hop),hi=Math.min(samples.length,(i+2)*hop);let peak=0;
  for(let j=lo;j<hi;j++)peak=Math.max(peak,Math.abs(samples[j]));
  let at=lo;while(at<hi&&Math.abs(samples[at])<peak*.12)at++;
  const time=start+at/rate, weight=novelty[i]/(maximum||1);
  if(!peaks.length||time-peaks.at(-1).time>.08)peaks.push({time,weight});
  else if(weight>peaks.at(-1).weight)peaks[peaks.length-1]={time,weight};
 }
 if(peaks.length<6 || maximum<1e-6)return {bpm:null,offset:0,confidence:0,candidates:[],peaks};
 // Interval votes nominate tempos, while phase and occupied beats reject aliases.
 const votes=new Map();
 for(let i=0;i<peaks.length;i++)for(let j=i+1;j<Math.min(peaks.length,i+13);j++){
  const dt=peaks[j].time-peaks[i].time;
  for(let beats=1;beats<=8;beats++){const bpm=60*beats/dt;if(bpm<65||bpm>190)continue;const bin=Math.round(bpm*2)/2;votes.set(bin,(votes.get(bin)||0)+Math.sqrt(peaks[i].weight*peaks[j].weight)/Math.sqrt(beats));}
 }
 const nominated=[...votes].sort((a,b)=>b[1]-a[1]).slice(0,18).map(v=>v[0]);
 const score=bpm=>{const period=60/bpm,bins=new Float64Array(80);for(const p of peaks){const phase=mod(p.time,period)/period;bins[Math.floor(phase*80)%80]+=p.weight;}
  let best=0;for(let i=1;i<80;i++)if(bins[i]>bins[best])best=i;
  let sx=0,sy=0,total=0;for(const p of peaks){const a=mod(p.time,period)/period*2*Math.PI;if(Math.abs(mod(p.time-(best+.5)/80*period+period/2,period)-period/2)<.045){sx+=Math.cos(a)*p.weight;sy+=Math.sin(a)*p.weight;}total+=p.weight;}
  const offset=mod(Math.atan2(sy,sx)/(2*Math.PI)*period,period),occupied=new Set();let aligned=0;
  for(const p of peaks){const n=Math.round((p.time-offset)/period),error=Math.abs(p.time-offset-n*period),w=Math.exp(-.5*(error/.022)**2);aligned+=p.weight*w;if(error<.045)occupied.add(n);}
  const expected=Math.max(1,(peaks.at(-1).time-peaks[0].time)/period+1),coverage=Math.min(1,occupied.size/expected);
  return {bpm,offset,score:aligned/total*(.45+.55*coverage),confidence:0};
 };
 let ranked=nominated.map(score).sort((a,b)=>b.score-a.score);
 if(!ranked.length)return {bpm:null,offset:0,confidence:0,candidates:[],peaks};
 let best=ranked[0];
 for(let b=best.bpm-.6;b<=best.bpm+.6;b+=.02){const c=score(b);if(c.score>best.score)best=c;}
 // Least squares on aligned attacks improves long-track drift beyond scan resolution.
 for(let pass=0;pass<2;pass++){const period=60/best.bpm,points=peaks.map(p=>({...p,n:Math.round((p.time-best.offset)/period)})).filter(p=>Math.abs(p.time-best.offset-p.n*period)<.035);
  if(points.length<5)break;let sw=0,sn=0,st=0,snn=0,snt=0;for(const p of points){sw+=p.weight;sn+=p.weight*p.n;st+=p.weight*p.time;snn+=p.weight*p.n*p.n;snt+=p.weight*p.n*p.time;}
  const slope=(sw*snt-sn*st)/(sw*snn-sn*sn);if(slope>0&&Math.abs(60/slope-best.bpm)<1)best=score(60/slope);
 }
 const confidence=clamp((best.score-.35)/.6)*Math.min(1,peaks.length/16);
 return {bpm:confidence>.2?Number(best.bpm.toFixed(3)):null,offset:best.offset,confidence,candidates:[best,...ranked.filter(c=>Math.abs(c.bpm-best.bpm)>2)].slice(0,3).map(c=>({bpm:Number(c.bpm.toFixed(2)),score:c.score})),peaks};
}
function fft(re,im){const n=re.length;for(let i=1,j=0;i<n;i++){let bit=n>>1;for(;j&bit;bit>>=1)j^=bit;j^=bit;if(i<j){[re[i],re[j]]=[re[j],re[i]];[im[i],im[j]]=[im[j],im[i]];}}
 for(let size=2;size<=n;size*=2){const a=-2*Math.PI/size,wr=Math.cos(a),wi=Math.sin(a);for(let base=0;base<n;base+=size){let xr=1,xi=0;for(let k=0;k<size/2;k++){const p=base+k,q=p+size/2,tr=xr*re[q]-xi*im[q],ti=xr*im[q]+xi*re[q];re[q]=re[p]-tr;im[q]=im[p]-ti;re[p]+=tr;im[p]+=ti;const next=xr*wr-xi*wi;xi=xr*wi+xi*wr;xr=next;}}}}
export function keyLabel(pc,minor){if(pc==null)return {key:null,keyName:null,keySemitone:null};const names=['C','C#','D','Eb','E','F','F#','G','Ab','A','Bb','B'],major=[8,3,10,5,12,7,2,9,4,11,6,1],min=[5,12,7,2,9,4,11,6,1,8,3,10];return {key:`${(minor?min:major)[pc]}${minor?'A':'B'}`,keyName:names[pc]+(minor?'m':''),keySemitone:pc,minor};}
export function detectTonality(samples,rate){const n=8192,chroma=new Float64Array(12);let frames=0,tuneX=0,tuneY=0;const spectral=[];
 for(let at=0;at+n<=samples.length;at+=4096){const re=new Float64Array(n),im=new Float64Array(n);let energy=0;for(let j=0;j<n;j++){const s=samples[at+j];energy+=s*s;re[j]=s*(.5-.5*Math.cos(2*Math.PI*j/(n-1)));}if(energy/n<1e-7)continue;fft(re,im);const mag=Array.from(re.slice(0,n/2),(r,k)=>Math.hypot(r,im[k]));const peaks=[];
  for(let k=Math.ceil(90*n/rate);k<Math.min(n/2-1,2400*n/rate);k++){if(mag[k]<=mag[k-1]||mag[k]<=mag[k+1])continue;const a=Math.log(mag[k-1]+1e-12),b=Math.log(mag[k]+1e-12),c=Math.log(mag[k+1]+1e-12),delta=.5*(a-c)/(a-2*b+c||1);const midi=69+12*Math.log2((k+Math.max(-.5,Math.min(.5,delta)))*rate/n/440),weight=Math.sqrt(mag[k]);if(weight<.1)continue;peaks.push({midi,weight});}
  peaks.sort((a,b)=>b.weight-a.weight);const selected=peaks.slice(0,12).filter(p=>p.weight>peaks[0].weight*.15);for(const p of selected){const a=2*Math.PI*(p.midi-Math.round(p.midi));tuneX+=Math.cos(a)*p.weight;tuneY+=Math.sin(a)*p.weight;}spectral.push(selected);frames++;
 }
 const tuning=Math.atan2(tuneY,tuneX)/(2*Math.PI);
 for(const frame of spectral){const local=new Float64Array(12);for(const p of frame)local[mod(Math.round(p.midi-tuning),12)]+=p.weight;const sum=local.reduce((a,b)=>a+b,0)||1;for(let i=0;i<12;i++)chroma[i]+=local[i]/sum;}
 const norm=Math.hypot(...chroma),active=[...chroma].filter(v=>v>frames*.04).length;
 if(frames<3||norm===0||active<3)return {...keyLabel(null),confidence:0,chroma:[...chroma],tuningCents:tuning*100};
 const major=[5,0,2,0,3.5,2,0,4,0,2,0,1.5],minor=[5,0,2,3.5,0,2,0,4,1.5,0,2,0],scores=[];
 for(let pc=0;pc<12;pc++)for(const [mode,profile] of [[false,major],[true,minor]]){let dot=0;for(let i=0;i<12;i++)dot+=chroma[(i+pc)%12]*profile[i];scores.push({...keyLabel(pc,mode),score:dot/(norm*Math.hypot(...profile))});}
 scores.sort((a,b)=>b.score-a.score);const confidence=clamp((scores[0].score-.55)/.35)*clamp((scores[0].score-scores[1].score)/.12);
 return {...(confidence>.12?keyLabel(scores[0].keySemitone,scores[0].minor):keyLabel(null)),confidence,chroma:[...chroma],tuningCents:tuning*100,candidates:scores.slice(0,3)};
}
export function analyseWindows(windows,rate,duration){const tempos=windows.map(w=>detectTempo(w.samples,rate,w.start)),valid=tempos.filter(t=>t.bpm!=null),bpm=median(valid.map(t=>t.bpm));const chosen=valid.sort((a,b)=>Math.abs(a.bpm-bpm)-Math.abs(b.bpm-bpm))[0];const variable=valid.some(t=>Math.abs(t.bpm-bpm)>Math.max(1,bpm*.015));const joined=new Float32Array(windows.reduce((n,w)=>n+w.samples.length,0));let at=0;for(const w of windows){joined.set(w.samples,at);at+=w.samples.length;}const key=detectTonality(joined,rate);
 const preview=windows[0]?.samples||[],stride=Math.max(1,Math.ceil(preview.length/1000)),wave=[];for(let i=0;i<preview.length;i+=stride){let m=0;for(let j=i;j<Math.min(preview.length,i+stride);j++)m=Math.max(m,Math.abs(preview[j]));wave.push(m);}
 return {bpm:chosen?bpm:null,offset:chosen?mod(chosen.offset,60/bpm):0,tempoConfidence:chosen?chosen.confidence*(variable?.4:1):0,variableTempo:variable,tempoCandidates:chosen?.candidates||[],...key,keyCandidates:key.candidates||[],keyConfidence:key.confidence,duration,wave,previewStart:windows[0]?.start||0,previewDuration:preview.length/rate,needsReview:!chosen||variable||chosen.confidence<.65||!key.key||key.confidence<.35,analysisVersion:1};}
