// Copyright (c) 2026 M3DS AI. All rights reserved. See LICENSE.
// Original Web Audio fallback when no compressed MediaRecorder codec is available.
export function wavHeader(bytes,sampleRate,channels=2){const out=new ArrayBuffer(44),v=new DataView(out),text=(at,s)=>{for(let i=0;i<s.length;i++)v.setUint8(at+i,s.charCodeAt(i));};text(0,'RIFF');v.setUint32(4,36+bytes,true);text(8,'WAVEfmt ');v.setUint32(16,16,true);v.setUint16(20,1,true);v.setUint16(22,channels,true);v.setUint32(24,sampleRate,true);v.setUint32(28,sampleRate*channels*2,true);v.setUint16(32,channels*2,true);v.setUint16(34,16,true);text(36,'data');v.setUint32(40,bytes,true);return out;}
export class PcmMixRecorder {
 static async create(ctx,stream){await ctx.audioWorklet.addModule(new URL('./mix-pcm-worklet.js',import.meta.url));return new PcmMixRecorder(ctx,stream);}
 constructor(ctx,stream){this.state='inactive';this.source=ctx.createMediaStreamSource(stream);this.node=new AudioWorkletNode(ctx,'m3ds-mix-pcm',{numberOfInputs:1,numberOfOutputs:1,outputChannelCount:[2]});this.source.connect(this.node).connect(ctx.destination);this.node.port.onmessage=({data})=>{if(data.bytes)this.ondataavailable?.({data:new Blob([data.bytes],{type:'audio/wav'})});if(data.stopped)this.finish();};this.node.onprocessorerror=()=>{this.onerror?.({error:new Error('PCM recording processor failed')});this.finish();};}
 finish(){if(this.finished)return;this.finished=true;this.state='inactive';this.source.disconnect();this.node.disconnect();this.node.port.close();this.onstop?.();}
 start(){this.state='recording';this.node.port.postMessage('start');}
 stop(){if(this.state==='inactive')return;this.state='inactive';this.node.port.postMessage('stop');}
}
