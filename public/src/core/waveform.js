// Copyright (c) 2026 M3DS AI. All rights reserved. See LICENSE.
// Original S4 waveform analysis from public PCM/streaming behavior.
export const BAND_COLORS={low:'#2b7fff',mid:'#ff9b21',high:'#f4f6ff'};
export const WAVEFORM_WARM_FRAMES=8192;
const bands=['low','mid','high','all'];
const alpha=(hz,rate)=>1/(1+rate/(2*Math.PI*hz));
const allocate=n=>Object.fromEntries(bands.map(k=>[k,new Float32Array(n)]));
function normalize(view){for(const values of Object.values(view)){let peak=0;for(const x of values)peak=Math.max(peak,x);if(peak>0)for(let i=0;i<values.length;i++)values[i]/=peak;}return view;}
const result=(length,rate,overview,detail)=>({sampleRate:rate,duration:length/rate,overviewColumns:overview.all.length,detailColumns:detail.all.length,overview,detail});
export function monoMix(channels){if(channels.length===1)return channels[0];const out=new Float32Array(channels[0].length);for(let i=0;i<out.length;i++){let sum=0;for(const plane of channels)sum+=plane[i];out[i]=sum/channels.length;}return out;}
export function peaks(signal,columns){const out=new Float32Array(columns);for(let col=0;col<columns;col++){const start=Math.floor(col*signal.length/columns),end=Math.min(signal.length,Math.max(start+1,Math.floor((col+1)*signal.length/columns)));let value=0;for(let i=start;i<end;i++)value=Math.max(value,Math.abs(signal[i]));out[col]=value;}normalize({out});return out;}
export function splitBands(signal,rate){const low=new Float32Array(signal.length),mid=new Float32Array(signal.length),high=new Float32Array(signal.length),a=alpha(250,rate),b=alpha(2500,rate);let l=0,m=0;for(let i=0;i<signal.length;i++){l+=a*(signal[i]-l);const rest=signal[i]-l;m+=b*(rest-m);low[i]=l;mid[i]=m;high[i]=rest-m;}return{low,mid,high};}
export function analyseWaveform(channels,rate,{overview=2048,detail=4096}={}){const mono=monoMix(channels),split=splitBands(mono,rate);split.all=mono;const view=n=>normalize(Object.fromEntries(bands.map(k=>[k,peaks(split[k],n)])));return result(mono.length,rate,view(overview),view(detail));}
export class WaveformStream{
 constructor(length,rate,{overview=2048,detail=4096,from=0,to=length}={}){this.length=length;this.sampleRate=rate;this.overview=overview;this.detail=detail;this.from=from;this.to=to;this.start=Math.max(0,from-WAVEFORM_WARM_FRAMES);this.index=this.start;this.lowState=0;this.highState=0;this.lowAlpha=alpha(250,rate);this.highAlpha=alpha(2500,rate);this.outputs=[allocate(overview),allocate(detail)];this.cursors=[0,0];}
 push(channels,count){const end=Math.min(count,channels[0]?.length??0,this.to-this.index);for(let j=0;j<end;j++,this.index++){let sample=0;for(const c of channels)sample+=c[j];sample=Math.fround(sample/channels.length);this.lowState+=this.lowAlpha*(sample-this.lowState);const rest=sample-this.lowState;this.highState+=this.highAlpha*(rest-this.highState);if(this.index<this.from)continue;const values=[Math.abs(this.lowState),Math.abs(this.highState),Math.abs(rest-this.highState),Math.abs(sample)];for(let v=0;v<2;v++){const output=this.outputs[v],n=output.all.length;let k=this.cursors[v];while(k<n&&this.index>=Math.max(Math.floor(k*this.length/n)+1,Math.floor((k+1)*this.length/n)))k++;this.cursors[v]=k;if(k<n)for(let b=0;b<4;b++)output[bands[b]][k]=Math.max(output[bands[b]][k],values[b]);}}}
 part(){return{overview:this.outputs[0],detail:this.outputs[1]};}
 finish(){return result(this.length,this.sampleRate,normalize(this.outputs[0]),normalize(this.outputs[1]));}
}
export function mergeWaveform(parts,length,rate){const first=parts[0];for(const key of ['overview','detail']){const out=first[key];for(const part of parts.slice(1))for(const band of bands)for(let i=0;i<out[band].length;i++)out[band][i]=Math.max(out[band][i],part[key][band][i]);normalize(out);}return result(length,rate,first.overview,first.detail);}
