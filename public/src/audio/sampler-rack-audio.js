// Copyright (c) 2026 M3DS AI. All rights reserved. See LICENSE.
// Original integration through observed engine buses; audio stays on this device.
import {SamplerChannel} from './sampler-channel.js';
import {SamplerMidi} from '../core/sampler-midi.js';
import {LocalSamples} from './local-samples.js';
import {makePadSound} from '../core/pad-engine.js';
const modules=new WeakMap();
async function moduleFor(ctx,url){if(!modules.has(ctx))modules.set(ctx,new Map());const map=modules.get(ctx);if(!map.has(url))map.set(url,ctx.audioWorklet.addModule(url).catch(e=>{map.delete(url);throw e;}));return map.get(url);}
export class SamplerRackAudio {
 constructor(app,djs,ignite,status=()=>{}){this.app=app;this.djs=djs;this.ignite=ignite;this.status=status;this.store=new LocalSamples();this.samples=new Map();this.queue=[];this.connected=true;this.ready=false;this.promise=null;this.lastState='';this.lastFx=null;this.midi=new SamplerMidi(djs,{audioNow:()=>app.engine.ctx?.currentTime||0,wake:()=>this.ensure().then(()=>app.engine.ctx.resume()).catch(e=>status(e.message))});this.midiTimer=setInterval(()=>{if(this.ready)this.midi.tick();},8);djs.onEvent=e=>this.event('djs',e);ignite.onEvent=e=>this.event('ignite',e);}
 event(unit,event){if(this.app.samplerRack?.patch.poweredOff&&!['stop','clear'].includes(event.type))return;const item={unit,event,wall:performance.now()/1000};if(!this.ready){if(['stop','clear'].includes(event.type)){this.queue=[];return;}this.queue.push(item);this.ensure().catch(e=>{this.queue=[];this.status(e.message);});return;}this.send(item);}
 send({unit,event},time){const ctx=this.app.engine.ctx;if(event.type==='midi'){if(!this.midi.enqueue(event))this.status('Choose a Web MIDI output in sampler settings.');return;}
  if(unit==='djs'&&event.type==='stop')this.midi.stop();
  if(event.type==='scene'){for(const track of this.djs.tracks)this.midi.program(track);return;}
  const node=['preview','metronome'].includes(event.type)?this.preview:unit==='djs'?this.djsNode:this.ignitePad;
  const e={...event,type:['preview','metronome'].includes(event.type)?'on':event.type,time:time??Math.max(ctx.currentTime+0.004,event.time||0)};if(unit==='ignite')e.volume=1;
  node.port.postMessage(e);
 }
 async ensure(){if(this.promise)return this.promise;this.promise=this.build().catch(e=>{this.promise=null;throw e;});return this.promise;}
 async build(){
  this.app.powerOn();const e=this.app.engine;for(let n=0;n<250&&!e.ready;n++)await new Promise(r=>setTimeout(r,20));if(!e.ready||!e.ctx)throw new Error('Audio could not start; press POWER and try again.');const ctx=e.ctx;await ctx.resume();
  await moduleFor(ctx,'/src/audio/worklet/pad-processor.js');await moduleFor(ctx,'/src/audio/worklet/ignite-processor.js');
  const node=(inputs=0)=>new AudioWorkletNode(ctx,'m3ds-pad-processor',{numberOfInputs:inputs,numberOfOutputs:1,outputChannelCount:[2]});this.djsNode=node(1);this.inputGain=ctx.createGain();this.inputGain.connect(this.djsNode);this.monitorGain=ctx.createGain();this.monitorGain.gain.value=0;this.inputGain.connect(this.monitorGain);this.monitorGain.connect(e.cueSumA);this.ignitePad=node();this.preview=node();for(const n of [this.djsNode,this.ignitePad,this.preview])n.port.onmessage=({data})=>{if(data?.type==='error')this.status('Sampler audio: '+data.message);};this.preview.connect(e.cueSumA);
  this.channel=new SamplerChannel(e,this.djsNode,2);this.igniteNode=new AudioWorkletNode(ctx,'m3ds-ignite-processor',{numberOfInputs:2,numberOfOutputs:1,outputChannelCount:[2]});this.sampleGain=ctx.createGain();this.ignitePad.connect(this.sampleGain);this.sampleGain.connect(this.igniteNode,0,1);this.igniteNode.connect(e.efxReturnBus);
  const kinds=['kick','snare','hat','clap','bass'];for(let i=0;i<16;i++)this.install(i,makePadSound(kinds[i%5],ctx.sampleRate),ctx.sampleRate,'djs');for(let i=0;i<4;i++)this.install(`ignite-${i}`,makePadSound(['kick','snare','clap','hat'][i],ctx.sampleRate),ctx.sampleRate,'ignite');
  const wanted=new Set([...this.djs.tracks.map(t=>t.sample),...Object.values(this.djs.sceneTracks).flatMap(tracks=>tracks.map(t=>t.sample)),...this.ignite.slots.map(s=>s.sample)].filter(id=>typeof id==='string'&&id.startsWith('local:')));
  for(const id of wanted){const sample=await this.store.get(id).catch(()=>null);if(sample)this.install(id,sample.planes,sample.rate,this.djs.tracks.some(t=>t.sample===id)?'djs':'ignite');else this.status('A saved sample is missing on this device. Load its local file again.');}
  this.install('click',makePadSound('hat',ctx.sampleRate,.035),ctx.sampleRate,'djs');this.ready=true;if(!this.connected){this.connected=true;this.setConnected(false);}this.update();this.ignite.phaseReset(ctx.currentTime);const pending=this.queue.splice(0);if(pending.length){const wall=pending[0].wall,at=ctx.currentTime+0.02;for(const item of pending)this.send(item,at+item.wall-wall);}this.update();return this;
 }
 install(id,planes,rate,unit){this.samples.set(id,{id,planes,rate});const message={type:'sample',id,planes,rate};for(const node of [this.djsNode,this.ignitePad,this.preview])node.port.postMessage(message);}
 async load(file,unit,index){await this.ensure();const buffer=await this.app.engine.ctx.decodeAudioData(await file.arrayBuffer());const id='local:'+crypto.randomUUID();const planes=Array.from({length:Math.min(buffer.numberOfChannels,2)},(_,i)=>buffer.getChannelData(i).slice());
  if(unit==='ignite'&&this.ignite.slots.reduce((n,s,i)=>n+(i===index?buffer.duration:s.duration),0)>16)throw new Error('IGNITE sample bank is limited to 16 seconds total.');
  await this.store.put({id,planes,rate:buffer.sampleRate});if(unit==='ignite')this.ignite.assign(index,{sample:id,name:file.name,duration:buffer.duration});else this.djs.setTrack(index,{sample:id,name:file.name});this.install(id,planes,buffer.sampleRate,unit);this.status(`Loaded ${file.name} locally.`);return id;
 }
 setConnected(connected){this.connected=!!connected;if(!this.ready)return;if(this.connected){try{this.lastFx?.disconnect(this.igniteNode);}catch{}try{this.djsNode.disconnect(this.channel.input);}catch{}try{this.igniteNode.disconnect(this.app.engine.efxReturnBus);}catch{}this.djsNode.connect(this.channel.input);this.igniteNode.connect(this.app.engine.efxReturnBus);this.lastFx=null;this.update();}else{try{this.djsNode.disconnect(this.channel.input);}catch{}try{this.lastFx?.disconnect(this.igniteNode);}catch{}try{this.igniteNode.disconnect(this.app.engine.efxReturnBus);}catch{}this.lastFx=null;const e=this.app.engine,last=(e.fxLoop==='RMX>EFX'||e.fxLoop==='EFX'?e.efx?.node:e.rmx?.node)||e.efx?.node;try{last?.disconnect(e.efxReturnBus);}catch{}}}
 async enableMic(){await this.ensure();if(!this.micSource){const stream=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:false,noiseSuppression:false,autoGainControl:false}});this.micStream=stream;this.micSource=this.app.engine.ctx.createMediaStreamSource(stream);}this.update();}
 async capture(){
  await this.ensure();if(this.captureSession)throw new Error('A live sample is already recording.');if(this.djs.inputSource==='MIC')await this.enableMic();
  const ctx=this.app.engine.ctx;await ctx.resume();await moduleFor(ctx,'/src/audio/worklet/sampler-capture.js');
  if(!this.captureNode){this.captureNode=new AudioWorkletNode(ctx,'m3ds-sampler-capture',{numberOfInputs:1,numberOfOutputs:1,outputChannelCount:[2]});this.inputGain.connect(this.captureNode);this.captureNode.connect(ctx.destination);this.captureNode.port.onmessage=({data})=>{const s=this.captureSession;if(!s)return;if(data.type==='chunk')s.chunks.push(data.planes);else if(data.type==='done'){this.captureSession=null;this.finishCapture(s,data).then(s.resolve,s.reject);}};}
  const frames=this.djs.recordLength==='MANUAL'?ctx.sampleRate*32:Math.min(ctx.sampleRate*32,Math.round(this.djs.recordLength*60/Math.max(.01,this.djs.bpm)*ctx.sampleRate));
  const promise=new Promise((resolve,reject)=>this.captureSession={resolve,reject,chunks:[],track:this.djs.selected,loop:this.djs.loopAfterRecord});this.captureNode.port.postMessage({type:'start',frames,gain:1});this.status('Recording '+this.djs.inputSource+' locally into track '+(this.djs.selected+1)+'.');return promise;
 }
 stopCapture(){this.captureNode?.port.postMessage({type:'stop'});}
 async finishCapture(session,{frames,rate}){if(!frames)throw new Error('No audio frames captured.');const planes=[new Float32Array(frames),new Float32Array(frames)];let offset=0;for(const chunk of session.chunks){for(let c=0;c<2;c++)planes[c].set(chunk[c],offset);offset+=chunk[0].length;}const id='local:'+crypto.randomUUID();await this.store.put({id,planes,rate});this.install(id,planes,rate,'djs');this.djs.setTrack(session.track,{sample:id,name:'Live sample',type:'SAMPLE',start:0,end:1,loopStart:0,playback:session.loop?'loop':'oneshot',sampleBpm:this.djs.bpm||120});this.status('Live sample saved locally: '+(frames/rate).toFixed(2)+' seconds.');return{id,planes,rate};}
 update(){if(!this.ready)return;const e=this.app.engine,ctx=e.ctx;this.channel.update();
  const inputs=[...(this.app.efxLink?.access?.inputs?.values()||[])],outputs=[...(this.app.efxLink?.access?.outputs?.values()||[])];const output=outputs.find(p=>p.name===this.djs.midiPort)||null;if(output!==this.midi.port){this.midi.setPort(output);for(const track of this.djs.tracks)this.midi.program(track);}this.midi.setInput(inputs.find(p=>p.name===this.djs.midiInput)||null);this.midi.tick();
  const trackState=JSON.stringify({tracks:this.djs.audioTracks(),performance:this.djs.performanceSettings()});if(trackState!==this.lastTracks){this.djsNode.port.postMessage({type:'tracks',...JSON.parse(trackState)});this.lastTracks=trackState;}
  const input=this.djs.inputSource==='MIC'?this.micSource:e.chains.get(this.djs.inputSource==='DECK B'?'B':'A')?.fader;
  if(input!==this.lastInput){try{this.lastInput?.disconnect(this.inputGain);}catch{}input?.connect(this.inputGain);this.lastInput=input;}
  this.inputGain.gain.setTargetAtTime(this.djs.inputLevel,ctx.currentTime,.01);this.monitorGain.gain.setTargetAtTime(this.djs.monitorInput?.7:0,ctx.currentTime,.01);

  const loop=e.fxLoop||'EFX',last=(loop==='RMX>EFX'||loop==='EFX'?e.efx?.node:e.rmx?.node)||e.efx?.node;if(this.connected&&last&&(last!==this.lastFx||loop!==this.lastLoop)){try{this.lastFx?.disconnect(this.igniteNode);}catch{}try{last.disconnect(e.efxReturnBus);}catch{}last.connect(this.igniteNode,0,0);this.lastFx=last;this.lastLoop=loop;}
  this.sampleGain.gain.setTargetAtTime(this.ignite.volume,ctx.currentTime,0.01);
  const state={...this.ignite.settings(),levers:{...this.ignite.levers},releasing:this.ignite.releasing,phaseOffset:+(this.ignite.clock.beatAt(ctx.currentTime)-ctx.currentTime*this.ignite.bpm/60).toFixed(8)};
  const performance={djs:{type:'performance',pitch:this.djs.stripMode==='PITCH'?this.djs.strip*12:0},ignite:{type:'performance',pitch:this.ignite.colorFx==='PITCH'?this.ignite.color*12:0,durationFactor:this.ignite.colorFx==='DECAY'?2**(this.ignite.color*2):1}};const performanceKey=JSON.stringify(performance);if(performanceKey!==this.lastPerformance){this.djsNode.port.postMessage(performance.djs);this.ignitePad.port.postMessage(performance.ignite);this.lastPerformance=performanceKey;}
  const key=JSON.stringify(state);if(key!==this.lastState){this.igniteNode.port.postMessage(state);this.lastState=key;}
 }
}
