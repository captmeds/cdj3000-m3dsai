// Copyright (c) 2026 M3DS AI. All rights reserved. See LICENSE.
// Original local stereo capture; no network interface or audio return path.
class Capture extends AudioWorkletProcessor {
 constructor(){super();this.active=false;this.parts=[new Float32Array(4096),new Float32Array(4096)];this.cursor=0;this.frames=0;this.limit=sampleRate*32;this.gain=1;this.port.onmessage=({data})=>{if(data.type==='start'){this.cursor=0;this.frames=0;this.limit=Math.max(1,Math.min(sampleRate*32,Math.round(data.frames||sampleRate*32)));this.gain=Math.max(0,Math.min(4,data.gain??1));this.active=true;}else if(data.type==='stop')this.finish();};}
 flush(){if(!this.cursor)return;const planes=this.parts.map(p=>p.slice(0,this.cursor));this.port.postMessage({type:'chunk',planes},planes.map(p=>p.buffer));this.cursor=0;}
 finish(){if(!this.active)return;this.active=false;this.flush();this.port.postMessage({type:'done',frames:this.frames,rate:sampleRate});}
 process(inputs,outputs){for(const p of outputs[0]||[])p.fill(0);if(!this.active)return true;const channels=inputs[0]||[],length=outputs[0]?.[0]?.length||128;for(let i=0;i<length&&this.active;i++){this.parts[0][this.cursor]=(channels[0]?.[i]||0)*this.gain;this.parts[1][this.cursor]=(channels[1]?.[i]??channels[0]?.[i]??0)*this.gain;this.cursor++;this.frames++;if(this.cursor===4096)this.flush();if(this.frames>=this.limit)this.finish();}return true;}
}
registerProcessor('m3ds-sampler-capture',Capture);
