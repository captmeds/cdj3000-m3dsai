// Copyright (c) 2026 M3DS AI. All rights reserved. See LICENSE.
import '../core/browser-compat.js';
import {openSource} from './sources.js';
import {estimatePlanningEnergy} from '../core/planning-analysis.js';
import {analyseWindows} from '../core/track-analysis.js';
self.onmessage=async({data:{file}})=>{let source;try{
 source=await openSource(file,{wasm:true});const duration=source.frames/source.rate;if(!Number.isFinite(duration)||duration<3)throw new Error('Choose a track at least 3 seconds long.');
 const rate=11025,length=Math.min(24,duration),starts=duration<=24?[0]:[0,Math.max(0,(duration-length)/2),Math.max(0,duration-length)];const windows=[];
 for(let index=0;index<starts.length;index++){const start=starts[index],samples=new Float32Array(Math.floor(length*rate));let next=0;
  for await(const chunk of source.chunks(Math.floor(start*source.rate))){while(next<samples.length){const frame=Math.round((start+next/rate)*source.rate),local=frame-chunk.start;if(local<0){next++;continue;}if(local>=chunk.count)break;let v=0;for(const plane of chunk.planes)v+=plane[local]||0;samples[next++]=v/chunk.planes.length;}if(next>=samples.length)break;}
  windows.push({start,samples:samples.subarray(0,next)});self.postMessage({progress:(index+1)/(starts.length+1)});
 }
 self.postMessage({result:{...analyseWindows(windows,rate,duration),...estimatePlanningEnergy(windows,rate)}});
 }catch(error){self.postMessage({error:error.message||'Analysis failed.'});}finally{source?.close();}};
