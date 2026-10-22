// Copyright (c) 2026 M3DS AI. All rights reserved. See LICENSE.
// Original local PCM capture; the output stays silent to avoid doubling the master.
class MixPcmProcessor extends AudioWorkletProcessor {
 constructor(){super();this.buffer=new Int16Array(Math.ceil(sampleRate)*2);this.used=0;this.recording=false;this.port.onmessage=({data})=>{if(data==='start')this.recording=true;if(data==='stop'){this.recording=false;this.flush();this.port.postMessage({stopped:true});}};}
 flush(){if(!this.used)return;const bytes=new ArrayBuffer(this.used*2),view=new DataView(bytes);for(let i=0;i<this.used;i++)view.setInt16(i*2,this.buffer[i],true);this.used=0;this.port.postMessage({bytes},[bytes]);}
 process(inputs,outputs){for(const output of outputs)for(const channel of output)channel.fill(0);if(!this.recording)return true;const input=inputs[0]||[],frames=outputs[0]?.[0]?.length||128;for(let i=0;i<frames;i++){for(let channel=0;channel<2;channel++){const value=Math.max(-1,Math.min(1,input[channel]?.[i]??input[0]?.[i]??0));this.buffer[this.used++]=Math.round(value*(value<0?32768:32767));}if(this.used===this.buffer.length)this.flush();}return true;}
}
registerProcessor('m3ds-mix-pcm',MixPcmProcessor);
