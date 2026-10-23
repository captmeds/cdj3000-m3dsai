// Copyright (c) 2026 M3DS AI. All rights reserved. See LICENSE.
// Independent Web Audio orchestration; see docs/rewrite-engine.md.
import {resumeContext} from './native-context.js';
import {assertLive} from '../core/guard.js';
import {describeTrack,TrackIngest} from './library.js';
import {TrackLoader} from './track-loader.js';
import {toBlocks,trackBytes,wantedBlocks} from './blocks.js';
import {renderToneTrack,renderBeatProbe} from './probe-signal.js';
import {BeatFxRack,MicChannel,SoundColorFx} from './effects.js';
import {acquireMic,releaseMic} from './mic.js';
import {createNoiseBuffer} from './dsp-buffers.js';
export const SPARE_PCM_BYTES=64*1024*1024;
export const SPARE_FILES=32;
export const WHOLE_DECODE_BYTES=448*1024*1024;
const clamp=(x,min,max)=>Math.max(min,Math.min(max,Number(x)||0));
const db=value=>20*Math.log10(Math.max(1e-5,value));
const disconnected=node=>{try{node?.disconnect();}catch{}};
const stereo=node=>{node.channelCount=2;node.channelCountMode='explicit';return node;};
export class AudioEngine {
  constructor(rig) {
    assertLive('engine');this.rig=rig;this.ctx=null;this.ready=false;this.chains=new Map();this.reports=new Map();this.outputGates=new Map();this.topologyGates=new Map();this.captureRequests=new Map();this.micGeneration=0;this.inputsPaused=false;this.audioRequested=false;this.inputIntent={return:null,bluetooth:null,mic:false};this.lastPositions=new Map();this.tracks=new Map();
    this.meterData=new Float32Array(2048);this.settings=null;this.nextPcmId=1;this.useCount=0;this.spareBudget=SPARE_PCM_BYTES;this.spareFiles=SPARE_FILES;this.reportedBytes=0;this.relayed=[];this.residencyAt=-Infinity;
    this.testToneSource=null;this.testToneSourceKind=null;this.testNoiseBuffer=null;this.remoteDecks={};this.phonesDevice=null;this.masterDevice=null;
    this.loader=new TrackLoader({connect:()=>this.connectFeed(),relay:message=>this.relayToWorklet(message),onRestart:()=>this.loaderRestarted()});
  }
  // Request a real user suspension even for policy-suspended contexts: a later
  // unrelated gesture must not auto-start audio. Only await an already-running
  // context; WebKit can defer the other suspension promise until explicit ON.
  context() {if(!this.ctx){const Context=globalThis.AudioContext||globalThis.webkitAudioContext;this.ctx=new Context({latencyHint:'interactive'});this.rawCtx=this.ctx;const wasRunning=this.ctx.state==='running',suspended=this.ctx.suspend();suspended.catch(error=>{this.initialSuspendError=error.message;});this.initialSuspend=wasRunning?suspended:Promise.resolve();this.watchContext(this.ctx);}return this.ctx;}
  watchContext(ctx) {ctx.addEventListener?.('statechange',()=>{if(ctx.state==='closed')this.ready=false;else if(this.ready)this.applyMixer();});}
  requestAudio() {this.audioRequested=true;}
  unlock() {this.requestAudio();const ctx=this.context();return ctx.state==='suspended'?resumeContext(ctx):Promise.resolve();}
  init() {if(this.ready)return Promise.resolve(this);if(!this.initPromise)this.initPromise=this.build().catch(error=>{this.initPromise=null;throw error;});return this.initPromise;}
  async build() {
    const ctx=this.context();this.ctx=ctx;this.rawCtx=ctx;
    await ctx.audioWorklet.addModule(new URL('./worklet/deck-processor.js',import.meta.url));
    this.buildMaster();await this.beatFx.ready;
    for(const deck of this.rig.decks)this.buildDeckChain(deck);
    await this.initialSuspend;
    this.ready=true;this.loader.useRelay();this.handFeed();this.applyMixer();return this;
  }
  async resume() {this.requestAudio();await this.init();await resumeContext(this.ctx);return this;}
  gain(value=1) {const node=stereo(this.ctx.createGain());node.gain.value=value;return node;}
  filter(type,hz) {const node=this.ctx.createBiquadFilter();node.type=type;node.frequency.value=hz;node.Q.value=.7;return node;}
  set(param,value,tau=.005) {if(!param||!Number.isFinite(value))return;param.setTargetAtTime(value,this.ctx.currentTime,tau);}
  buildMaster() {
    const c=this.ctx,g=value=>this.gain(value);
    for(const name of ['masterSum','masterBus','masterBeatFxDry','beatFxSendMaster','beatFxReturn','insertSendSum','insertPatch','insertReturnIn','insertReturn','efxReturnBus','masterGain','masterAtten','masterFormat','cueSumA','cueSumB','cueGainA','cueGainB','cueMasterA','cueMasterB','headphoneMaster','phonesBus','localOut','boothGain','boothAtten','boothFormat','boothMonitor','digitalRef','digitalFormat','digitalMonitor','testTone','testToneMaster','testToneBooth','micBeatFxDry','micBeatFxSend'])this[name]=g();
    this.beatFx=new BeatFxRack(c);this.micChannel=new MicChannel(c);this.micCapture=null;this.micStatus={state:'idle',reason:''};
    this.talkoverMid=this.filter('peaking',1000);this.talkoverDuck=g();
    this.masterSum.connect(this.talkoverMid).connect(this.talkoverDuck).connect(this.masterBeatFxDry).connect(this.masterBus);
    this.talkoverDuck.connect(this.beatFxSendMaster).connect(this.beatFx.input);this.beatFx.output.connect(this.beatFxReturn).connect(this.masterBus);
    this.micChannel.output.connect(this.micBeatFxDry).connect(this.masterBus);this.micChannel.output.connect(this.micBeatFxSend).connect(this.beatFx.input);
    this.insertReturnIn.connect(this.insertReturn).connect(this.masterSum);this.efxReturnBus.connect(this.insertReturnIn);
    this.insertSendSum.connect(this.insertPatch);this.insertPatch.connect(this.efxReturnBus);
    this.balanceSplit=c.createChannelSplitter(2);this.balanceLeft=g();this.balanceRight=g();this.balanceMerge=c.createChannelMerger(2);
    this.masterBus.connect(this.balanceSplit);this.balanceSplit.connect(this.balanceLeft,0);this.balanceSplit.connect(this.balanceRight,1);this.balanceLeft.connect(this.balanceMerge,0,0);this.balanceRight.connect(this.balanceMerge,0,1);
    this.masterLimiter=c.createDynamicsCompressor();this.masterLimiter.threshold.value=-1;this.masterLimiter.ratio.value=20;this.masterLimiter.knee.value=0;this.masterLimiter.attack.value=.003;this.masterLimiter.release.value=.1;
    this.balanceMerge.connect(this.masterGain).connect(this.masterLimiter).connect(this.masterAtten).connect(this.masterFormat);
    this.masterSplit=c.createChannelSplitter(2);this.masterFormat.connect(this.masterSplit);this.masterAnalysers=[c.createAnalyser(),c.createAnalyser()];this.masterAnalysers.forEach((n,i)=>{n.fftSize=2048;this.masterSplit.connect(n,i);});
    this.masterDelay=c.createDelay(2);this.masterFormat.connect(this.masterDelay).connect(this.localOut);this.localMuted=false;
    this.cueSumA.connect(this.cueGainA).connect(this.phonesBus);this.cueSumB.connect(this.cueGainB).connect(this.phonesBus);
    this.masterFormat.connect(this.cueMasterA).connect(this.headphoneMaster);this.masterFormat.connect(this.cueMasterB).connect(this.headphoneMaster);this.headphoneMaster.connect(this.phonesBus);
    // Split output is built from two mono sums, never from a stereo bus merger input.
    this.splitMerger=c.createChannelMerger(2);this.splitLeft=g(0);this.splitRight=g(0);this.splitMaster=g();
    this.phonesBus.connect(this.splitLeft);this.splitLeft.channelCount=1;this.splitLeft.connect(this.splitMerger,0,0);
    this.masterFormat.connect(this.splitMaster);this.splitMaster.channelCount=1;this.splitMaster.connect(this.splitRight);this.splitRight.channelCount=1;this.splitRight.connect(this.splitMerger,0,1);
    this.boothLow=this.filter('lowshelf',100);this.boothHigh=this.filter('highshelf',10000);this.masterBus.connect(this.boothGain).connect(this.boothLow).connect(this.boothHigh).connect(this.boothAtten).connect(this.boothFormat).connect(this.boothMonitor);this.boothMonitor.gain.value=0;this.boothMonitorOn=false;
    this.digitalLimiter=c.createDynamicsCompressor();this.masterBus.connect(this.digitalRef).connect(this.digitalLimiter).connect(this.digitalFormat).connect(this.digitalMonitor);this.digitalMonitor.gain.value=0;this.digitalMonitorOn=false;
    this.testToneLeft=g();this.testToneRight=g();this.testToneMerge=c.createChannelMerger(2);this.testTone.connect(this.testToneLeft);this.testTone.connect(this.testToneRight);this.testToneLeft.connect(this.testToneMerge,0,0);this.testToneRight.connect(this.testToneMerge,0,1);this.testToneMerge.connect(this.testToneMaster).connect(this.masterSum);this.testToneMerge.connect(this.testToneBooth).connect(this.boothFormat);this.testTone.gain.value=0;this.testToneMaster.gain.value=0;this.testToneBooth.gain.value=0;
  }
  buildDeckChain(deck) {
    const c=this.ctx,node=new AudioWorkletNode(c,'deck-processor',{numberOfInputs:0,numberOfOutputs:2,outputChannelCount:[2,2]});
    const chain={deck,node,seq:0,pcmId:null,loop:null,monitor:null,underruns:0,underrunLogged:-Infinity};
    for(const key of ['deckGate','extIn','remoteGate','bluetoothGate','returnIn','trim','fader','beatFxDry','beatFxSend','crossfader','insertSend','cueSendA','cueSendB','touchCue'])chain[key]=this.gain();
    chain.low=this.filter('lowshelf',320);chain.mid=this.filter('peaking',1000);chain.high=this.filter('highshelf',3200);chain.colorFx=new SoundColorFx(c);chain.meter=c.createAnalyser();chain.meter.fftSize=2048;
    node.connect(chain.deckGate,0);chain.deckGate.connect(chain.trim);chain.remoteGate.connect(chain.extIn);chain.bluetoothGate.connect(chain.extIn);chain.extIn.connect(chain.trim);this.efxReturnBus.connect(chain.returnIn);
    chain.trim.connect(chain.low).connect(chain.mid).connect(chain.high).connect(chain.colorFx.input);chain.colorFx.output.connect(chain.meter);
    chain.meter.connect(chain.fader).connect(chain.crossfader).connect(chain.beatFxDry).connect(this.masterSum);chain.fader.connect(chain.beatFxSend).connect(this.beatFx.input);chain.fader.connect(chain.insertSend);
    chain.meter.connect(chain.cueSendA).connect(this.cueSumA);chain.meter.connect(chain.cueSendB).connect(this.cueSumB);node.connect(chain.touchCue,1);chain.touchCue.connect(this.cueSumA);
    node.port.onmessage=event=>{const report=event.data;if(report.type==='position'){this.reports.set(deck.id,report);this.underran(chain,report);}};
    this.chains.set(deck.id,chain);for(const message of this.relayed)node.port.postMessage(message);return chain;
  }
  phonesOutputSupported() {return typeof globalThis.HTMLMediaElement?.prototype?.setSinkId==='function';}
  masterOutputSupported() {return typeof this.ctx?.setSinkId==='function'||typeof globalThis.AudioContext?.prototype?.setSinkId==='function';}
  async setMasterOutput(deviceId) {if(!this.ready)return {ok:false,error:'Use MASTER ON before changing outputs.'};if(!this.masterOutputSupported())return {ok:false,error:'This browser cannot select the master output.'};try{await (this.rawCtx||this.ctx).setSinkId(deviceId||'');this.masterDevice=deviceId||null;return {ok:true,deviceId:this.masterDevice};}catch(error){return {ok:false,error:error.message};}}
  async mediaOutput(bus,id,key) {
    if(!this.ready)return {ok:false,error:'Use MASTER ON before changing outputs.'};
    if(!id){const old=this[key+'Element'];if(old){old.pause();old.srcObject=null;}if(this[key+'Destination'])try{bus.disconnect(this[key+'Destination']);}catch{}this[key+'Destination']=null;this[key+'Element']=null;this[key+'Device']=null;return {ok:true,deviceId:null};}
    if(!this.phonesOutputSupported())return {ok:false,error:'Separate output devices are unavailable. Use MONO SPLIT.'};
    let element,destination;try{destination=this.ctx.createMediaStreamDestination();element=new Audio();element.srcObject=destination.stream;await element.setSinkId(id);bus.connect(destination);await element.play();const previous=this[key+'Element'];previous?.pause();if(this[key+'Destination'])try{bus.disconnect(this[key+'Destination']);}catch{}this[key+'Element']=element;this[key+'Destination']=destination;this[key+'Device']=id;return {ok:true,deviceId:id};}catch(error){element?.pause();if(destination)try{bus.disconnect(destination);}catch{}return {ok:false,error:error.message};}
  }
  async setPhonesOutput(deviceId) {return this.mediaOutput(this.phonesBus,deviceId,'phones');}
  async setSendOutput(deviceId) {return this.mediaOutput(this.insertSendSum,deviceId,'send');}
  async listOutputDevices() {if(!this.ready)return [];return (await navigator.mediaDevices?.enumerateDevices?.()||[]).filter(device=>device.kind==='audiooutput');}
  async listInputDevices() {if(!this.ready)return [];return (await navigator.mediaDevices?.enumerateDevices?.()||[]).filter(device=>device.kind==='audioinput');}
  async captureInput(deviceId) {if(!this.ready)throw new Error('Use MASTER ON before capturing audio.');const stream=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:false,noiseSuppression:false,autoGainControl:false,...(deviceId?{deviceId:{exact:deviceId}}:{})}});try{return {stream,source:this.ctx.createMediaStreamSource(stream),label:stream.getAudioTracks()[0]?.label||''};}catch(error){releaseMic({stream});throw error;}}
  stopCapture(cap) {disconnected(cap?.source);releaseMic(cap);return null;}
  async routeCapture(kind,deviceId,enabled,targets) {
    const generation=(this.captureRequests.get(kind)||0)+1;this.captureRequests.set(kind,generation);
    const key=kind+'Capture';this[key]=this.stopCapture(this[key]);if(!enabled||this.inputsPaused)return {ok:true};
    let capture;try{capture=await this.captureInput(deviceId);if(this.captureRequests.get(kind)!==generation){this.stopCapture(capture);return {ok:false,cancelled:true,superseded:true};}for(const target of targets())capture.source.connect(target);this[key]=capture;return {ok:true,label:capture.label};}
    catch(error){this.stopCapture(capture);return this.captureRequests.get(kind)===generation?{ok:false,error:error.message}:{ok:false,cancelled:true,superseded:true};}
  }
  async setReturnInput(deviceId,enabled=true) {this.inputIntent.return=enabled?deviceId??'':null;return this.routeCapture('return',deviceId,enabled,()=>[this.efxReturnBus]);}
  async setBluetoothInput(deviceId,enabled=true) {this.inputIntent.bluetooth=enabled?deviceId??'':null;return this.routeCapture('bluetooth',deviceId,enabled,()=>[...this.chains.values()].map(chain=>chain.bluetoothGate));}
  setMasterDelay(ms) {this.delayMs=clamp(ms,0,2000);if(this.masterDelay)this.set(this.masterDelay.delayTime,this.delayMs/1000);}
  latencyInfo() {return {output:Number.isFinite(this.ctx?.outputLatency)?Math.round(this.ctx.outputLatency*1000):null,base:Number.isFinite(this.ctx?.baseLatency)?Math.round(this.ctx.baseLatency*1000):null};}
  playTestTone(target='master',seconds=.7) {if(!this.ready||this.ctx.state!=='running')throw new Error('Use MASTER ON before testing audio.');const source=this.ctx.createOscillator(),gain=this.gain(0);source.frequency.value=target==='phones'?880:440;source.connect(gain).connect(target==='phones'?this.phonesBus:this.masterSum);const now=this.ctx.currentTime;gain.gain.setValueAtTime(0,now);gain.gain.linearRampToValueAtTime(.08,now+.015);gain.gain.setValueAtTime(.08,now+seconds-.03);gain.gain.linearRampToValueAtTime(0,now+seconds);source.start(now);source.stop(now+seconds);source.onended=()=>{disconnected(source);disconnected(gain);};this.lastTestTone=target;}
  async attachEffect(kind,processor,onMeter,loadModule) {
    await this.init();if(this[kind]){this.patchFxLoop();return this[kind];}const key=kind+'Attachment';if(this[key])return this[key];
    const pending=(async()=>{await loadModule();const unit={node:new AudioWorkletNode(this.ctx,processor,{numberOfInputs:1,numberOfOutputs:1,outputChannelCount:[2]})};unit.node.port.onmessage=event=>{if(event.data.type==='meter'){this[kind+'Meter']=event.data.meter;onMeter?.(event.data.meter);}};this[kind]=unit;this.patchFxLoop();return unit;})();this[key]=pending;
    const settled=()=>{if(this[key]===pending)this[key]=null;};pending.then(settled,settled);return pending;
  }
  async attachEfx1000({onMeter=null}={}) {return this.attachEffect('efx','efx1000',onMeter,()=>this.ctx.audioWorklet.addModule(new URL('./worklet/efx1000-processor.js',import.meta.url)));}
  async attachRmx1000({onMeter=null}={}) {return this.attachEffect('rmx','rmx1000',onMeter,()=>this.ctx.audioWorklet.addModule(new URL('./worklet/rmx1000-processor.js',import.meta.url)));}
  setFxLoop(order) {this.fxLoop=['EFX>RMX','RMX>EFX','EFX','RMX'].includes(order)?order:'EFX>RMX';this.patchFxLoop();}
  patchFxLoop() {if(!this.insertPatch)return;disconnected(this.insertPatch);disconnected(this.efx?.node);disconnected(this.rmx?.node);const chain=(this.fxLoop==='RMX>EFX'?[this.rmx?.node,this.efx?.node]:this.fxLoop==='EFX'?[this.efx?.node]:this.fxLoop==='RMX'?[this.rmx?.node]:[this.efx?.node,this.rmx?.node]).filter(Boolean);let from=this.insertPatch;for (const node of chain) { from.connect(node); from = node; }from.connect(this.efxReturnBus);}
  updateEfx1000(params,anchor=null) {this.efx?.node.port.postMessage({type:'params',params});if(anchor!=null)this.efx?.node.port.postMessage({type:'anchor',time:anchor});}
  updateRmx1000(params,events=[],anchor=null) {this.rmx?.node.port.postMessage({type:'params',params});if(anchor!=null)this.rmx?.node.port.postMessage({type:'anchor',time:anchor});if(events.length)this.rmx?.node.port.postMessage({type:'events',events});}
  deckStream(deckId) {const chain=this.chains.get(deckId);if(!chain)return null;if(!chain.streamDestination){chain.streamDestination=this.ctx.createMediaStreamDestination();chain.node.connect(chain.streamDestination,0);}return chain.streamDestination.stream;}
  masterStream() {if(!this.ready)return null;if(!this.masterDestination){this.masterDestination=this.ctx.createMediaStreamDestination();this.masterFormat.connect(this.masterDestination);}return this.masterDestination.stream;}
  setRemoteDeck(deckId,stream) {const chain=this.chains.get(deckId);if(!chain)return false;disconnected(this.remoteDecks[deckId]);if(stream){const source=this.ctx.createMediaStreamSource(stream);source.connect(chain.remoteGate);this.remoteDecks[deckId]=source;}else delete this.remoteDecks[deckId];if(this.ready)this.applyMixer();return true;}
  setLocalOutputMuted(muted) {this.localMuted=!!muted;if(this.ready)this.applyMixer();}
  attachSettings(settings) {this.settings=settings;if(this.ready)this.applySettings();}
  setBoothMonitor(on) {this.boothMonitorOn=!!on;if(this.boothMonitor)this.set(this.boothMonitor.gain,on?1:0);}
  setDigitalMasterMonitor(on) {this.digitalMonitorOn=!!on;if(this.digitalMonitor)this.set(this.digitalMonitor.gain,on?1:0);}
  digitalMasterStatus() {return {supported:!!this.ready,monitor:this.digitalMonitorOn,reference:this.settings?.digitalReferenceGain??1,mono:!!this.settings?.digitalMasterMono,sampleRate:this.ctx?.sampleRate??null};}
  connectFeed() {this.loader.useRelay();return null;}
  handFeed() {this.loader.useRelay();}
  relayToWorklet(message) {if(!this.chains.size){this.relayed.push(message);return;}for(const chain of this.chains.values())chain.node.port.postMessage(message);}
  loaderRestarted() {
    for(const entry of this.tracks.values())if(entry.kind!=='whole')entry.open=false;
    for(const chain of this.chains.values()){
      const entry=this.tracks.get(chain.pcmId);if(!entry||entry.kind==='whole')continue;
      chain.pcmId=null;entry.wantKey=null;
      if(!entry.reopening&&entry.file)entry.reopening=this.loader.open(entry.id,entry.file,{analyse:false,meta:entry.meta})
        .then(result=>{entry.meta=result.meta;entry.open=true;entry.wantKey=null;this.residencyAt=-Infinity;})
        .catch(()=>{entry.open=false;}).finally(()=>{entry.reopening=null;});
    }
  }
  async loadFile(deckId,file,{name,artist,onProgress=()=>{}}={}) {
    await this.init();const id=this.nextPcmId++;let result,entry;
    try{result=await this.loader.open(id,file,{onProgress});entry={id,kind:'stream',file,meta:result.meta,bytes:0,open:true,used:++this.useCount,wantKey:null};}
    catch(error){result=await this.decodeWhole(id,file,onProgress,error.probe);entry=this.wholeEntry(id,result);}
    const about={name:name||file.name.replace(/\.[^.]+$/,''),artist:artist||'FILE',duration:entry.meta.frames/entry.meta.rate,sampleRate:entry.meta.rate};
    const hash=await fileHash(file);about.cached=readAnalysisCache(hash);const track=this.installTrack(deckId,about,result.analysis,entry);track.hash=hash;writeAnalysisCache(hash,track);onProgress(1);return {track,meta:entry.meta};
  }
  async decodeWhole(id,file,onProgress=()=>{},probe=null) {
    if(file.size>WHOLE_DECODE_BYTES)throw Object.assign(new Error('This file needs a streaming decoder.'),{tooLong:true});
    onProgress(.05,'DECODING');const buffer=await this.ctx.decodeAudioData(await file.arrayBuffer());
    if(buffer.length*buffer.numberOfChannels*4>WHOLE_DECODE_BYTES)throw Object.assign(new Error('This track needs a streaming decoder.'),{tooLong:true});
    onProgress(.3,'ANALYSING');const result=await this.loader.ingestBuffer(id,buffer);result.meta={...probe,...result.meta};onProgress(.95,'LOADING');return result;
  }
  wholeEntry(id,result) {const entry={id,meta:result.meta,kind:'whole',file:null,via:'node',bytes:trackBytes(result.meta.frames,result.meta.channels),used:++this.useCount,open:true,wantKey:null,blocks:result.blocks};this.tracks.set(id,entry);if(result.blocks)this.relayToWorklet({type:'blocks',id,first:0,list:result.blocks});return entry;}
  installTrack(deckId,about,analysis,entry) {
    this.tracks.set(entry.id,entry);entry.used=++this.useCount;const meta={...about,duration:about.duration??entry.meta.frames/entry.meta.rate};const track=describeTrack(meta,analysis);
    if(about.cached)Object.assign(track,about.cached);track.pcmId=entry.id;this.rig.deck(deckId).loadTrack(track);this.trimResident();return track;
  }
  eject(deckId) {const deck=this.rig.deck(deckId);deck?.eject?.();const chain=this.chains.get(deckId);if(chain){chain.pcmId=null;chain.node.port.postMessage({type:'select',id:null,frames:0,channels:0,rate:this.ctx.sampleRate,seconds:0,seq:++chain.seq});}this.trimResident();}
  holds(track) {return !!track&&this.tracks.has(track.pcmId)&&this.tracks.get(track.pcmId).open;}
  get residentBytes() {return [...this.tracks.values()].reduce((sum,entry)=>sum+(entry.bytes||0),0);}
  bindTrack(chain,deck,now) {const id=deck.track?.pcmId??null;if(id===chain.pcmId)return;chain.pcmId=id;chain.loop=null;chain.lastCommandPosition=deck.position;chain.lastCommandTime=now;const entry=this.tracks.get(id);chain.node.port.postMessage({type:'select',id,seconds:deck.position||0,seq:++chain.seq,frames:entry?.meta.frames||0,rate:entry?.meta.rate||this.ctx.sampleRate,channels:entry?.meta.channels||0,at:now,speed:deck.playhead.effectiveRate||0});if(entry)entry.used=++this.useCount;}
  deckView(deck) {
    const span=loop=>loop?[loop.in,loop.out]:[],hot=(deck.cues?.values||[]).flatMap(point=>typeof point==='number'?[point]:span(point));
    const memory=(deck.cues?.memory||[]).flatMap(point=>[point.at,...span(point.loop)]);
    const points=[deck.cuePoint,...span(deck.loops),deck.touchCue,...hot,...memory].filter(Number.isFinite);
    const speed=deck.playhead?.effectiveRate||deck.rate*(deck.direction??1);
    return {position:deck.position||0,reverse:speed<0,points};
  }
  updateResidency(now) {if(now-this.residencyAt<.15)return;this.residencyAt=now;for(const entry of this.tracks.values()){if(entry.kind==='whole')continue;const views=this.rig.decks.filter(deck=>deck.track?.pcmId===entry.id).map(deck=>this.deckView(deck));if(!views.length)continue;const blocks=wantedBlocks(entry.meta,views),key=blocks.join(',');if(key!==entry.wantKey){entry.wantKey=key;this.loader.want(entry.id,blocks);}}}
  trimResident() {const active=new Set(this.rig.decks.map(deck=>deck.track?.pcmId));const spare=[...this.tracks.values()].filter(entry=>!active.has(entry.id)).sort((a,b)=>b.used-a.used);let bytes=0;spare.forEach((entry,index)=>{bytes+=entry.bytes||0;if(index>=this.spareFiles||bytes>this.spareBudget)this.release(entry);});}
  release(entry) {this.tracks.delete(entry.id);entry.open=false;entry.blocks=null;this.loader.close(entry.id);this.relayToWorklet({type:'forget',id:entry.id});}
  underran(chain,report) {chain.underruns=report.underruns||0;this.reportedBytes=report.residentBytes||0;}
  update(dt,audioTime) {
    if(!this.ready)return;const now=Number.isFinite(audioTime)?audioTime:this.ctx.currentTime;
    for(const deck of this.rig.decks){const chain=this.chains.get(deck.id);if(!chain)continue;this.bindTrack(chain,deck,now);const rate=Number(deck.playhead.effectiveRate)||0;chain.node.parameters.get('rate').setValueAtTime(rate,now);chain.node.parameters.get('pitchShift').setValueAtTime(deck.playhead.scratching?1:deck.pitchShift||1,now);this.correctPosition(chain,deck,rate,now);
      const loop=deck.loops?.active?{in:deck.loops.in,out:deck.loops.out}:null;if(JSON.stringify(loop)!==JSON.stringify(chain.loop)){chain.loop=loop;chain.node.port.postMessage({type:'loop',loop});}
      const monitor=Number.isFinite(deck.touchCue)?{seconds:deck.touchCue,rate:1}:null;if(JSON.stringify(monitor)!==JSON.stringify(chain.monitor)){chain.monitor=monitor;chain.node.port.postMessage({type:'monitor',monitor});}
    }
    this.updateResidency(now);this.applyMixer();this.readMeters();
  }
  correctPosition(chain,deck,rate,now) {const report=this.reports.get(deck.id);const previous=this.lastPositions.get(deck.id);const expected=previous?previous.position+previous.rate*(now-previous.at):deck.position;const intentional=Math.abs(this.loopDistance(deck.position,expected,chain.loop))>.006;const drift=report?.seq===chain.seq&&Math.abs(this.loopDistance(deck.position,this.predictedPosition(report,now),chain.loop))>.001;if(intentional||drift){chain.node.port.postMessage({type:'position',seconds:deck.position,seq:++chain.seq,at:now,speed:rate});}this.lastPositions.set(deck.id,{position:deck.position,rate,at:now});}
  predictedPosition(report,now) {return report.seconds+(now-report.at)*report.rate;}
  loopDistance(a,b,loop) {let distance=a-b;if(loop&&loop.out>loop.in){const length=loop.out-loop.in;distance=((distance+length/2)%length+length)%length-length/2;}return Math.abs(distance);}
  gateOutput(node,heard,target=this.ctx.destination) {if(target===this.ctx.destination&&typeof this.ctx.startRendering!=='function')heard=heard&&this.ctx.state==='running';const gates=target===this.ctx.destination?this.outputGates:this.topologyGates,key=gates.get(node);if(heard&&!key){node.connect(target);gates.set(node,target);}else if(!heard&&key){try{node.disconnect(key);}catch{}gates.delete(node);}}
  applyMixer() {
    if(!this.ready)return;const mixer=this.rig.mixer;
    // Even silent destination edges can trigger WebKit autoplay interruption.
    for(const node of [this.localOut,this.splitMerger,this.boothMonitor,this.digitalMonitor])this.gateOutput(node,true);
    for(const chain of this.chains.values()) {const index=chain.deck.mixerChannel,channel=mixer.channels[index];if(!channel)continue;const set=(node,value)=>this.set(node.gain,value);set(chain.deckGate,channel.inputSourceGain&&!this.remoteDecks[chain.deck.id]?1:0);set(chain.extIn,1);set(chain.remoteGate,channel.inputSourceGain&&this.remoteDecks[chain.deck.id]?1:0);set(chain.bluetoothGate,channel.inputSource==='Bluetooth'?1:0);set(chain.returnIn,channel.inputSource === 'RETURN'?1:0);this.gateOutput(chain.returnIn,channel.inputSource === 'RETURN',chain.trim);set(chain.trim,channel.trimGain);set(chain.fader,channel.faderGain);set(chain.crossfader,mixer.gainForChannel(index));
      for(const band of ['low','mid','high'])this.set(chain[band].gain,db(channel.eqGains[band]));chain.colorFx.setParameters(mixer.colorFxType,channel.colorFx,mixer.colorFxParameter,mixer.colorFxParameters(index)||{},mixer.colorFxEnabled);
      set(chain.beatFxDry,mixer.insertReplacesChannel(index)?0:mixer.beatFxDryGain(index));set(chain.beatFxSend,mixer.beatFxTapsChannel(index)?mixer.beatFxSendGain(index):0);const insertGain=mixer.insertSendGain(index);set(chain.insertSend,insertGain);this.gateOutput(chain.insertSend,insertGain>0,this.insertSendSum);set(chain.cueSendA,mixer.cueSend(index,'A'));set(chain.cueSendB,mixer.cueSend(index,'B'));set(chain.touchCue,Number.isFinite(chain.deck.touchCue)?1:0);
    }
    this.set(this.masterGain.gain,mixer.masterLevel);this.set(this.masterAtten.gain,mixer.masterAttenuationGain);this.set(this.masterBeatFxDry.gain,mixer.beatFxMasterDryGain);this.set(this.beatFxSendMaster.gain,mixer.beatFxSendMaster);this.set(this.beatFxReturn.gain,mixer.beatFxReturnGain);this.set(this.insertReturn.gain,mixer.insertOn?mixer.insertReturnGain:0);
    for(const section of ['A','B']){const hp=mixer.headphones[section];this.set(this['cueGain'+section].gain,hp.level*(1-hp.mix));this.set(this['cueMaster'+section].gain,hp.level*(hp.cueMaster?1:hp.mix));}
    const split=mixer.monoSplitActive;this.set(this.localOut.gain,!split&&!this.localMuted?1:0);this.set(this.splitLeft.gain,split&&!this.localMuted?1:0);this.set(this.splitRight.gain,split&&!this.localMuted?1:0);
    this.gateOutput(this.phonesBus,!split&&!this.phonesDevice);
    this.masterFormat.channelCount=mixer.masterMono?1:2;this.set(this.boothGain.gain,mixer.boothMuted?0:mixer.boothLevel);this.set(this.boothAtten.gain,mixer.boothAttenuationGain);this.set(this.boothLow.gain,mixer.boothEq.low);this.set(this.boothHigh.gain,mixer.boothEq.high);this.boothFormat.channelCount=mixer.boothMono?1:2;
    this.applySettings();this.applyMic();this.applyBeatFx();
  }
  applySettings() {const settings=this.settings;if(!settings)return;const balance=settings.balanceGains?.()||{left:1,right:1};this.set(this.balanceLeft.gain,balance.left??balance[0]??1);this.set(this.balanceRight.gain,balance.right??balance[1]??1);this.set(this.digitalRef.gain,settings.digitalReferenceGain??1);this.digitalFormat.channelCount=settings.digitalMasterMono?1:2;this.digitalLimiter.ratio.value=settings.digitalLimiterOn?20:1;
    const running=!!settings.soundCheck?.running,kind=settings.get?.('soundCheck.source')||'NOISE';if(running&&this.testToneSourceKind!==kind)this.startTestTone(kind);else if(!running&&this.testToneSource)this.stopTestTone();if(this.testToneSource){this.set(this.testTone.gain,settings.soundCheckVolumeGain??.1);if(this.testToneSource.frequency)this.set(this.testToneSource.frequency,settings.soundCheckFrequencyHz||1000);}const channels=settings.soundCheckChannels?.()||{left:1,right:1};this.set(this.testToneLeft.gain,channels.left);this.set(this.testToneRight.gain,channels.right);const tones=settings.soundCheckSends?.();if(tones){this.set(this.testToneMaster.gain,tones.master?1:0);this.set(this.testToneBooth.gain,tones.booth?1:0);}
  }
  startTestTone(kind='NOISE') {if(!this.ready)return;this.stopTestTone();let source;if(kind==='NOISE'){source=this.ctx.createBufferSource();source.buffer=this.testNoiseBuffer??=createNoiseBuffer(this.ctx);source.loop=true;}else{source=this.ctx.createOscillator();source.frequency.value=1000;}source.connect(this.testTone);this.testTone.gain.value=.1;source.start();this.testToneSource=source;this.testToneSourceKind=kind;}
  stopTestTone() {try{this.testToneSource?.stop();}catch{}disconnected(this.testToneSource);this.testToneSource=null;this.testToneSourceKind=null;if(this.testTone)this.testTone.gain.value=0;}
  applyMic() {const mic=this.rig.mixer.mic;this.micChannel.setLevels(mic.inputGains());this.micChannel.setEq(mic.eq);this.micChannel.setLowCut(mic.lowCut);this.micChannel.setFx(mic.fx,mic.fxParameter,this.rig.mixer.micEchoSeconds);this.micChannel.setReverb(mic.reverb,mic.reverbParameter);mic.setSignal(this.micChannel.readLevel());this.set(this.talkoverDuck.gain,mic.talkoverMode==='ADVANCED'?1:mic.duckGain);this.set(this.talkoverMid.gain,mic.talkoverMode==='ADVANCED'?mic.duckDb:0);this.set(this.micBeatFxDry.gain,this.rig.mixer.beatFxMicDryGain);this.set(this.micBeatFxSend.gain,this.rig.mixer.beatFxSendMic);}
  async openMic() {
    this.inputIntent.mic=true;this.stopMicCapture();const generation=this.micGeneration;if(this.inputsPaused)return this.micStatus;await this.init();if(this.micGeneration!==generation)return this.micStatus;
    const capture=await acquireMic(this.ctx);if(this.micGeneration!==generation){this.stopCapture(capture);return this.micStatus;}
    try{if(capture.source)capture.source.connect(this.micChannel.mic1);}catch(error){this.stopCapture(capture);throw error;}
    this.micCapture=capture;this.micStatus={state:capture.state,reason:capture.reason};this.rig.mixer.mic.setCapture(capture.state,capture.reason);return this.micStatus;
  }
  closeMic() {this.inputIntent.mic=false;this.stopMicCapture();}
  stopMicCapture() {this.micGeneration++;this.micCapture=this.stopCapture(this.micCapture);this.micStatus={state:'idle',reason:''};this.rig.mixer.mic.setCapture('idle','');}
  pauseInputs() {this.audioRequested=false;this.inputsPaused=true;this.inputRestoration=null;this.routeCapture('return','',false,()=>[]);this.routeCapture('bluetooth','',false,()=>[]);this.stopMicCapture();}
  resumeInputs() {
    if(!this.inputsPaused)return this.inputRestoration;this.inputsPaused=false;const desired={...this.inputIntent};
    const restoration=Promise.all([desired.return!==null?this.setReturnInput(desired.return):null,desired.bluetooth!==null?this.setBluetoothInput(desired.bluetooth):null,desired.mic?this.openMic():null]);this.inputRestoration=restoration;
    const settled=()=>{if(this.inputRestoration===restoration)this.inputRestoration=null;};restoration.then(settled,settled);return restoration;
  }
  applyBeatFx() {const fx=this.rig.mixer.beatFx;this.beatFx.setType(fx.type);this.beatFx.setTiming(fx.timeValue/1000||.5);this.beatFx.setDepth(fx.depth);this.beatFx.setMix(fx.level);this.beatFx.setBands(fx.frequencyBands);this.beatFx.setEngaged(fx.active);this.beatFx.setXpad(fx.xpadPosition,fx.xpadTarget);this.beatFx.setQuantizeGrid(fx.quantizeGrid);this.beatFx.alignToGrid({...this.gridState(),beats:fx.fraction});}
  readMeters() {const rms=node=>{node.getFloatTimeDomainData(this.meterData);let sum=0;for(const value of this.meterData)sum+=value*value;return Math.sqrt(sum/this.meterData.length);};for(const chain of this.chains.values())this.rig.mixer.channelMeters[chain.deck.mixerChannel]=rms(chain.meter);this.rig.mixer.masterMeter={left:rms(this.masterAnalysers[0]),right:rms(this.masterAnalysers[1])};}
  gridState() {const deck=this.rig.masterDeck;if(!deck?.loaded)return {available:false,state:'unavailable',bpm:null,beatPhase:null,gridSource:null};return {available:true,state:deck.track.gridDetected||deck.track.sourceBpm?'locked':'unmeasured',bpm:deck.bpm,beatPhase:deck.grid?.phase?.(deck.position)??((deck.position-(deck.grid?.offset||0))*deck.bpm/60%1+1)%1,gridSource:deck.id};}
  async renderProbe({seconds=1,rate=1,pitchRatio=1,bpm=128,signal='beats',toneHz=220}={}) {const sampleRate=44100,context=new OfflineAudioContext(2,Math.ceil(seconds*sampleRate),sampleRate);await context.audioWorklet.addModule(new URL('./worklet/deck-processor.js',import.meta.url));const track=signal==='tone'?renderToneTrack({seconds:seconds*Math.max(1,Math.abs(rate))+1,frequency:toneHz,sampleRate}):renderBeatProbe({sampleRate,bpm,bars:Math.ceil(seconds*bpm/240)+2});const blocks=toBlocks(track.channels);const node=new AudioWorkletNode(context,'deck-processor',{numberOfInputs:0,numberOfOutputs:2,outputChannelCount:[2,2],processorOptions:{messages:[{type:'blocks',id:1,first:0,list:blocks},{type:'select',id:1,frames:track.channels[0].length,rate:sampleRate,channels:2,seconds:0,seq:1}]}});node.parameters.get('rate').value=rate;node.parameters.get('pitchShift').value=rate?pitchRatio/Math.abs(rate):1;node.connect(context.destination);const buffer=await context.startRendering();const data=buffer.getChannelData(0);let sum=0,peak=0,crossings=0;for(let i=0;i<data.length;i++){sum+=data[i]*data[i];peak=Math.max(peak,Math.abs(data[i]));if(i&&((data[i-1]<=0&&data[i]>0)||(data[i-1]>=0&&data[i]<0)))crossings++;}const pitch=analysePitch(data,sampleRate,{min:60,max:1000});return {rate,pitchRatio,signal,rms:Math.sqrt(sum/data.length),peak,zeroCrossingRate:crossings/seconds,measuredHz:pitch.frequency,peaks:pitch.peaks,seconds};}
}
export function analysePitch(data,sampleRate,{min=80,max=800,step=1,window=16384,top=5}={}) {
  const samples=data.subarray(0,Math.min(data.length,window)),rank=[];
  for(let frequency=min;frequency<=max;frequency+=step){let re=0,im=0;for(let i=0;i<samples.length;i++){const phase=2*Math.PI*frequency*i/sampleRate;re+=samples[i]*Math.cos(phase);im+=samples[i]*Math.sin(phase);}rank.push({frequency,power:re*re+im*im});}
  rank.sort((a,b)=>b.power-a.power);const best=rank[0]||{frequency:0,power:0};return {frequency:best.frequency,power:best.power,peaks:rank.slice(0,top).map(row=>({frequency:row.frequency,db:Math.round(10*Math.log10(Math.max(1e-30,row.power)/Math.max(1e-30,best.power))*10)/10})),strength:0};
}
export async function fileHash(file) {
  const pieces=[new TextEncoder().encode(String(file.size)+':'),new Uint8Array(await file.slice(0,2097152).arrayBuffer())];
  if(file.size>3145728)pieces.push(new Uint8Array(await file.slice(Math.max(2097152,file.size-1048576)).arrayBuffer()));
  const bytes=new Uint8Array(pieces.reduce((sum,part)=>sum+part.length,0));let at=0;for(const part of pieces){bytes.set(part,at);at+=part.length;}
  const digest=await crypto.subtle.digest('SHA-256',bytes);return [...new Uint8Array(digest)].map(value=>value.toString(16).padStart(2,'0')).join('');
}
export function readAnalysisCache(hash) {try{const cached=JSON.parse(localStorage.getItem('cdj:analysis:'+hash)||'null');if(!cached||cached.v!==1)return null;const {v,...track}=cached;return track;}catch{return null;}}
export function writeAnalysisCache(hash,track) {try{localStorage.setItem('cdj:analysis:'+hash,JSON.stringify({v:1,bpm:track.bpm,gridOffset:track.gridOffset,gridDetected:track.gridDetected??false,detectedBpm:track.detectedBpm??null,key:track.key??null,keyName:track.keyName??null,keySemitone:track.keySemitone??null,keyDetected:track.keyDetected??null}));}catch{}}
export function recordingMimeType() {return ['audio/webm;codecs=opus','audio/mp4','audio/webm'].find(type=>globalThis.MediaRecorder?.isTypeSupported(type))||'';}
export class MixRecorder {
  constructor(engine) {this.engine=engine;this.recorder=null;this.parts=[];this.recording=false;}
  async start() {if(this.engine.access?.full===false)throw Error('Recording requires full membership');await this.engine.init();if(this.recording)return;this.parts=[];this.destination=this.engine.ctx.createMediaStreamDestination();this.engine.masterFormat.connect(this.destination);const mime=recordingMimeType();this.recorder=new MediaRecorder(this.destination.stream,mime?{mimeType:mime}:{});this.recorder.ondataavailable=event=>{if(event.data.size)this.parts.push(event.data);};this.recorder.start(1000);this.recording=true;}
  stop() {if(!this.recorder||!this.recording)return Promise.resolve(null);return new Promise(resolve=>{this.recorder.onstop=()=>{this.recording=false;try{this.engine.masterFormat.disconnect(this.destination);}catch{}this.destination.stream.getTracks().forEach(track=>track.stop());resolve(new Blob(this.parts,{type:this.recorder.mimeType}));};this.recorder.stop();});}
}
export function encodeWav(parts,rate) {
  const length=parts.reduce((sum,part)=>sum+(part.byteLength||0),0),header=new ArrayBuffer(44),view=new DataView(header);
  const text=(at,value)=>{for(let i=0;i<value.length;i++)view.setUint8(at+i,value.charCodeAt(i));};
  text(0,'RIFF');view.setUint32(4,36+length,true);text(8,'WAVE');text(12,'fmt ');view.setUint32(16,16,true);view.setUint16(20,1,true);view.setUint16(22,2,true);view.setUint32(24,rate,true);view.setUint32(28,rate*4,true);view.setUint16(32,4,true);view.setUint16(34,16,true);text(36,'data');view.setUint32(40,length,true);return new Blob([header,...parts],{type:'audio/wav'});
}
