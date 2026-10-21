import assert from 'node:assert/strict';
import {detectTempo,detectTonality,analyseWindows,keyLabel} from '../public/src/core/track-analysis.js';
const rate=11025;
function clicks(bpm,offset=.173,duration=24){const a=new Float32Array(rate*duration);for(let t=offset;t<duration;t+=60/bpm)for(let j=0;j<rate*.12;j++){const i=Math.round(t*rate)+j;if(i<a.length)a[i]+=.7*Math.sin(j/rate*2*Math.PI*63)*Math.exp(-j/rate*45);}return a;}
for(const bpm of [72,90,120,126.43,137,174]){const r=detectTempo(clicks(bpm),rate);console.log(bpm,r.bpm,r.offset,r.confidence);assert.ok(Math.abs(r.bpm-bpm)<.08);const p=60/bpm;assert.ok(Math.abs(((r.offset-.173+p*1.5)%p)-p/2)<.012);}
function progression(pc,minor,detune=0){const a=new Float32Array(rate*16);const roots=[0,5,7,0];for(let bar=0;bar<4;bar++){const root=pc+roots[bar];const third=bar===2?4:(minor?3:4);for(const degree of [0,third,7]){const f=440*2**((48+root+degree-69+detune)/12);for(let j=0;j<rate*4;j++){const i=bar*rate*4+j;const t=j/rate;a[i]+=.15*Math.sin(2*Math.PI*f*t)*(1-.15*t);}}}return a;}
let correct=0;for(let pc=0;pc<12;pc++)for(const minor of [false,true]){const r=detectTonality(progression(pc,minor,.2),rate);const expected=keyLabel(pc,minor).key;if(r.key===expected)correct++;else console.log('key mismatch',expected,r.key,r.candidates?.map(c=>[c.key,c.score]));}assert.equal(correct,24);
assert.equal(detectTempo(new Float32Array(rate*10),rate).bpm,null);assert.equal(detectTonality(new Float32Array(rate*10),rate).key,null);
const mixed=analyseWindows([{samples:clicks(120),start:0},{samples:clicks(135),start:30}],rate,60);assert.equal(mixed.variableTempo,true);assert.equal(mixed.needsReview,true);
console.log('track preparation: fractional tempos, phase, all 24 keys, tuning, silence and variable tempo passed');
let seed=42;const noise=Float32Array.from({length:rate*16},()=>{seed=(1664525*seed+1013904223)>>>0;return (seed/4294967296-.5)*.3;});assert.equal(detectTempo(noise,rate).bpm,null);assert.equal(detectTonality(noise,rate).key,null);
const soft=clicks(126.43);for(let i=0;i<soft.length;i++)soft[i]*=.01;assert.ok(Math.abs(detectTempo(soft,rate).bpm-126.43)<.08);
const tone=Float32Array.from({length:rate*8},(_,i)=>.2*Math.sin(2*Math.PI*440*i/rate));assert.equal(detectTonality(tone,rate).key,null);
