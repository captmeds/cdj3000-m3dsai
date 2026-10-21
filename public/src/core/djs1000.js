// Copyright (c) 2026 M3DS AI. All rights reserved. See LICENSE.
// Original performance-sampler model, DJS-1000 DRI1489-A p9-27,28-38.
// Browser adaptations: local projects/audio and equal slices; no manufacturer samples.
import { SeqClock } from './seq-clock.js';
import {trackExtras,STRIP_TARGETS} from './sampler-parameters.js';
const clamp = (v, a, b, d = a) => Number.isFinite(Number(v)) ? Math.max(a, Math.min(b, Number(v))) : d;
const index = (n, max) => { if (!Number.isInteger(n) || n < 0 || n >= max) throw new RangeError('Index outside sampler'); return n; };
const copy = x => JSON.parse(JSON.stringify(x));
export class Djs1000 {
  constructor({ now = () => 0, onEvent = () => {} } = {}) {
    this.now = now; this.onEvent = onEvent; this.clock = new SeqClock(); this.name = 'Untitled';
    this.scene = 0; this.pattern = 0; this.selected = 0; this.bar = 0; this.mode = 'TRACK';
    this.heldPads = new Map(); this.repeatCursors = new Map(); this.stripActive = false;
    this.recording = false; this.quantize = true; this.syncOn = false; this.master = false;
    this.projectBpm=120;this.syncSource='DECK';this.syncMode='BEAT';this.sceneTracks={};this.sceneNames={};this.userStrip={USER1:'VOLUME',USER2:'CUTOFF'};this.midiInput='';this.midiNotesOn=true;this.midiTransport=true;this.midiClockOut=true;this.midiSongPosition=true;this.metronome=false;this.countIn=0;this.padThreshold=0;this.velocityOn=true;
    this.stripMode = 'PITCH'; this.stripHold = false; this.strip = 0; this.tempoRange = 6; this.tempoPercent = 0;
    this.fxTracks=Array.from({length:16},(_,i)=>i);this.fxTime=.25;this.fxFeedback=.35;this.fxResonance=.2;this.fxSlope=12;this.fxPitch=3;this.inputSource='DECK A';this.recordSource='INPUT';this.inputLevel=1;this.recordLength=4;this.loopAfterRecord=false;this.monitorInput=false;this.clickCursor=-Infinity;
    this.fxOn = false; this.fxType = 'LPF'; this.fxDepth = 0; this.pausedBeat = 0; this.undoState = null; this.pendingPattern = null;
    this.tracks = Array.from({ length: 16 }, (_, i) => ({ name: `Track ${i + 1}`, sample: i, type: 'SAMPLE', volume: 0.75, pan: 0, pitch: 0,
      start: 0, end: 1, loopStart: 0, playback: 'oneshot', attack: 0, release: 0.01, choke: 0, mute: false, solo: false, midiChannel: i+1, midiNote: 36 + i,...trackExtras() }));
    this.patterns = {}; this.current();
  }
  get bpm() { return this.tempoPercent===-100?0:this.clock.bpm; }
  get playing() { return this.clock.running; }
  get syncPeriod() { return this.syncMode==='BAR'&&this.syncSource!=='MIDI'?4:1; }
  key(scene = this.scene, pattern = this.pattern) { return `${scene}:${pattern}`; }
  current() {
    const k = this.key(); if (!this.patterns[k]) this.patterns[k] = { length: 16, steps: Array.from({ length: 16 }, () => Array(64).fill(null)) };
    return this.patterns[k];
  }
  remember() { this.undoState = { patterns: copy(this.patterns), tracks:copy(this.tracks),sceneTracks:copy(this.sceneTracks),sceneNames:copy(this.sceneNames),scene: this.scene, pattern: this.pattern }; }
  undo() { if (!this.undoState) return false; const old = { patterns: this.patterns, tracks:this.tracks,sceneTracks:this.sceneTracks,sceneNames:this.sceneNames,scene: this.scene, pattern: this.pattern }; Object.assign(this, this.undoState); this.undoState = old; return true; }
  setBpm(bpm, at = this.now()) { this.projectBpm=clamp(bpm,20,300,120);this.clock.setBpm(this.projectBpm*(1+this.tempoPercent/100)||.01, at); if (this.playing) { this.clock.cursor=Math.ceil(this.clock.beatAt(at)*this.clock.division-1e-8); this.onEvent({type:'clear',time:at}); } }
  setTempoRange(range){if(![6,10,16,100].includes(range))return false;this.tempoRange=range;this.setTempoPercent(this.tempoPercent);return true;}
  setTempoPercent(percent,at=this.now()){const step=this.tempoRange===6?.02:this.tempoRange===100?.5:.05;const value=Math.round(clamp(percent,-this.tempoRange,this.tempoRange,0)/step)*step;this.tempoPercent=+value.toFixed(2);if(value===-100){this.stop(at);return;}this.clock.setBpm(this.projectBpm*(1+value/100),at);this.onEvent({type:'clear',time:at});}
  resetTempo(commit=false){if(commit&&this.bpm>0)this.projectBpm=this.bpm;this.setTempoPercent(0);}
  play(at = this.now()) { if(this.bpm<=0)return; if (this.playing) { this.pausedBeat = this.clock.beatAt(at); this.clock.stop(); this.onEvent({ type: 'stop', time: at }); } else { const period=this.syncPeriod,phase=Number.isFinite(this.externalPhase)?this.externalPhase+(at-(this.externalAt??at))*this.bpm/60:null;const delay=this.syncOn&&this.quantize&&phase!==null?(((this.pausedBeat-phase)%period+period)%period)*60/this.bpm:0;const count=this.countIn&&this.pausedBeat===0?this.countIn*4*60/this.bpm:0;this.countInUntil=at+delay+count;this.clickCursor=-Infinity;this.clock.start(this.countInUntil,this.pausedBeat); } }
  stop(at = this.now()) { this.clock.stop(); this.pausedBeat = 0; this.pendingPattern = null; this.onEvent({ type: 'stop', time: at }); }
  followClock(bpm,phase,at=this.now()){let changed=false;if(Number.isFinite(bpm)&&Math.abs(bpm-this.bpm)>0.001){this.clock.setBpm(bpm,at);changed=true;}const period=this.syncPeriod;this.externalPhase=Number.isFinite(phase)?((phase%period)+period)%period:null;this.externalAt=at;if(this.externalPhase!==null&&(!this.playing||at>=(this.countInUntil||0))){const beat=this.clock.beatAt(at),target=Math.round((beat-this.externalPhase)/period)*period+this.externalPhase;if(Math.abs(target-beat)>0.01){this.clock.nudge(target-beat,at);changed=true;}}if(changed){this.clock.cursor=Math.ceil(this.clock.beatAt(at)*4-1e-8);this.repeatCursors.clear();this.onEvent({type:'clear',time:at});}}
  setMode(mode) { if (!['TRACK', 'MUTE', 'SLICE', 'HOT SLICE', 'SCALE'].includes(mode)) return false; this.mode = mode; return true; }
  setTrack(i, patch) {
    const t = this.tracks[index(i,16)];Object.assign(t,trackExtras(patch,t));
    for (const [k,a,b] of [['volume',0,2],['pan',-1,1],['pitch',-48,48],['start',0,1],['end',0,1],['loopStart',0,1],['attack',0,10],['release',0,10],['choke',0,16],['midiChannel',1,16],['midiNote',0,127]]) if (k in patch) t[k] = clamp(patch[k],a,b,t[k]);
    if ('name' in patch) t.name = String(patch.name).slice(0,80);
    if (['oneshot','gate','loop'].includes(patch.playback)) t.playback = patch.playback;
    if (['SAMPLE','THROUGH','MIDI'].includes(patch.type)) t.type = patch.type;
    for (const k of ['mute','solo']) if (k in patch) t[k] = !!patch[k];
    if ('sample' in patch && (typeof patch.sample==='string' || Number.isInteger(patch.sample))) t.sample=patch.sample;
    if (t.end <= t.start) t.end = Math.min(1, t.start + 0.001);
    return t;
  }
  selectPattern(scene, pattern, queued = this.playing) {
    index(scene,16); index(pattern,16);
    if (queued) { this.pendingPattern={scene,pattern}; return; }
    if(scene!==this.scene){this.sceneTracks[this.scene]=copy(this.tracks);this.tracks=copy(this.sceneTracks[scene]||this.tracks);this.onEvent({type:'scene',scene,time:this.now()});}
    this.scene=scene;this.pattern=pattern;this.bar=0;this.current();
  }
  setLength(steps) { this.remember(); this.current().length = Math.round(clamp(steps,1,64,16)); this.bar=Math.min(this.bar,Math.floor((this.current().length-1)/16)); }
  setStep(track, step, value = true) {
    index(track,16);index(step,64);this.remember();
    this.current().steps[track][step] = !value ? null : { velocity:clamp(value.velocity,0,1,1), pitch:clamp(value.pitch,-48,48,0) };
  }
  toggleStep(step) { index(step,16); const n=this.bar*16+step; this.setStep(this.selected,n,!this.current().steps[this.selected][n]); }
  clearTrack(i = this.selected) { index(i,16);this.remember();this.current().steps[i].fill(null); }
  copyPattern(toScene,toPattern) { index(toScene,16);index(toPattern,16);this.remember();this.patterns[this.key(toScene,toPattern)]=copy(this.current()); }
  copyScene(to){index(to,16);this.remember();const entries=Object.entries(this.patterns).filter(([k])=>k.startsWith(this.scene+':'));for(const key of Object.keys(this.patterns))if(key.startsWith(to+':'))delete this.patterns[key];for(const [key,p]of entries)this.patterns[to+':'+key.split(':')[1]]=copy(p);this.sceneTracks[to]=copy(this.tracks);this.sceneNames[to]=this.sceneNames[this.scene]||'';}
  clearPattern(scene=this.scene,pattern=this.pattern){index(scene,16);index(pattern,16);this.remember();delete this.patterns[this.key(scene,pattern)];this.current();}
  clearScene(scene=this.scene){index(scene,16);this.remember();for(const key of Object.keys(this.patterns))if(key.startsWith(scene+':'))delete this.patterns[key];this.current();}
  copyTrack(to,{includeSequence=true}={}){index(to,16);this.remember();this.tracks[to]=copy(this.tracks[this.selected]);if(includeSequence)this.current().steps[to]=copy(this.current().steps[this.selected]);}
  emitTrack(i, velocity, at, extras = {}) {
    const t=this.audioTracks()[i]; if(t.mute || (this.tracks.some(t=>t.solo) && !t.solo)) return false;
    if(t.type==='THROUGH'){this.onEvent({type:'through',slot:i,time:at});return true;}
    this.onEvent({type:t.type==='MIDI'?'midi':'on',slot:i,sample:t.sample,time:at,velocity,volume:t.volume,pan:t.pan,
      pitch:t.pitch,hold:t.hold,stretch:t.stretch,sampleBpm:t.sampleBpm,bpm:this.bpm,lfo:copy(t.lfo),mode:t.playback,start:t.start,end:t.end,loopStart:t.loopStart,attack:t.attack,release:t.release,choke:t.choke,
      midiChannel:t.midiChannel,midiNote:t.midiNote,midiNotes:copy(t.midiNotes),midiCC:copy(t.midiCC),midiLength:t.midiLength*60/Math.max(.01,this.bpm)/4,midiTranspose:t.midiTranspose,...extras});return true;
  }
  pad(i, velocity=1, at=this.now()) {
    index(i,16); velocity=clamp(velocity,0,1,1);if(velocity<this.padThreshold)return;if(!this.velocityOn)velocity=1;
    if(this.mode==='MUTE') { this.tracks[i].mute=!this.tracks[i].mute;return; }
    if(this.mode==='TRACK') {
      this.heldPads.set(i,{track:i,velocity,extras:{},startedBeat:this.clock.beatAt(at)});this.selected=i;
      if(this.recording && this.playing) { const s=((Math.round(this.clock.beatAt(at)*4)%this.current().length)+this.current().length)%this.current().length;this.setStep(i,s,{velocity}); }
      return this.emitTrack(i,velocity,at);
    }
    if(this.tracks[this.selected].type==='MIDI'&&['SLICE','HOT SLICE'].includes(this.mode))return false;
    const extras=this.mode==='SCALE'?{pitch:this.tracks[this.selected].pitch+i}:{start:i/16,end:(i+1)/16,mode:this.mode==='HOT SLICE'?'oneshot':'gate'};this.heldPads.set(i,{track:this.selected,velocity,extras,startedBeat:this.clock.beatAt(at)});return this.emitTrack(this.selected,velocity,at,extras);
  }
  releasePad(i, at=this.now()) { const track=this.heldPads.get(i)?.track??(this.mode==='TRACK'?i:this.selected);this.heldPads.delete(i);this.repeatCursors.delete(i);this.onEvent({type:'clear',slot:track,tag:'repeat',time:at});this.onEvent({type:'off',slot:track,time:at}); }
  performanceSettings(){return{on:this.fxOn,type:this.fxType,depth:this.fxDepth,time:this.fxTime,feedback:this.fxFeedback,resonance:this.fxResonance,slope:this.fxSlope,pitch:this.fxPitch,tracks:[...this.fxTracks],bpm:this.bpm};}
  audioTracks(){const tracks=copy(this.tracks);const target=this.userStrip[this.stripMode];if(this.stripActive&&target){const t=tracks[this.selected],amount=this.strip;if(target==='VOLUME')t.volume=clamp(t.volume+amount,0,2);else if(target==='PAN')t.pan=clamp(t.pan+amount,-1,1);else if(target==='PITCH')t.pitch=clamp(t.pitch+amount*12,-48,48);else if(target==='CUTOFF')t.fx.cutoff=clamp(t.fx.cutoff*2**(amount*5),20,20000);else if(target==='FX DEPTH')t.fx.depth=clamp(t.fx.depth+amount,0,1);else if(target==='LFO SPEED')t.lfo.speed=clamp(t.lfo.speed*2**(amount*3),.01,32);else if(target==='RELEASE')t.release=clamp(t.release+amount,0,10);}return tracks;}
  tick(from,to) {
    if(this.playing&&(this.metronome||from<(this.countInUntil||0))){let beat=Math.max(Math.ceil(this.clock.beatAt(from)-1e-9),this.clickCursor);const end=this.clock.beatAt(to);for(;beat<end;beat++){const time=this.clock.timeAt(beat);if(this.metronome||time<(this.countInUntil||0))this.onEvent({type:'metronome',sample:'click',slot:'click',time,volume:beat%4===0?.3:.18,velocity:1});}this.clickCursor=beat;}
    if(this.stripMode==='REPEAT'&&this.stripActive){const interval=[1,0.5,0.25,0.125][Math.min(3,Math.floor((this.strip+1)*2))];if(this.repeatInterval!==interval){this.repeatCursors.clear();this.repeatInterval=interval;}const begin=this.clock.beatAt(from),end=this.clock.beatAt(to);
      for(const [pad,held]of this.heldPads){let n=this.repeatCursors.get(pad)??Math.max(Math.ceil(begin/interval),Math.floor(held.startedBeat/interval+1e-8)+1);for(let guard=0;guard<1024&&n*interval<end-1e-9;guard++,n++)if(n*interval>=begin-1e-9)this.emitTrack(held.track,held.velocity,this.clock.timeAt(n*interval),{...held.extras,tag:'repeat'});this.repeatCursors.set(pad,n);}
    }else {if(this.repeatInterval!==null&&this.repeatInterval!==undefined)this.onEvent({type:'clear',tag:'repeat',time:from});this.repeatCursors.clear();this.repeatInterval=null;}
    for(const e of this.clock.events(from,to)) {
      if(e.step%16===0 && this.pendingPattern) { const p=this.pendingPattern;this.pendingPattern=null;this.selectPattern(p.scene,p.pattern,false); }
      const p=this.current();const step=((e.step%p.length)+p.length)%p.length;
      for(let i=0;i<16;i++)if(p.steps[i][step]){const hit=p.steps[i][step];this.emitTrack(i,hit.velocity,e.time,{pitch:this.tracks[i].pitch+hit.pitch});}
    }
  }
  settings() { return { version:1,name:this.name,bpm:this.bpm||this.projectBpm,projectBpm:this.projectBpm,tempoRange:this.tempoRange,tempoPercent:this.tempoPercent,sceneTracks:{...copy(this.sceneTracks),[this.scene]:copy(this.tracks)},sceneNames:copy(this.sceneNames),userStrip:{...this.userStrip},syncMode:this.syncMode,midiInput:this.midiInput,midiNotesOn:this.midiNotesOn,midiTransport:this.midiTransport,midiClockOut:this.midiClockOut,midiSongPosition:this.midiSongPosition,metronome:this.metronome,countIn:this.countIn,padThreshold:this.padThreshold,velocityOn:this.velocityOn,scene:this.scene,pattern:this.pattern,tracks:copy(this.tracks),patterns:copy(this.patterns),syncOn:this.syncOn,quantize:this.quantize,midiPort:this.midiPort||'',syncSource:this.syncSource||'DECK',stripMode:this.stripMode,inputSource:this.inputSource,recordSource:this.recordSource,inputLevel:this.inputLevel,recordLength:this.recordLength,loopAfterRecord:this.loopAfterRecord,monitorInput:this.monitorInput,fxTracks:[...this.fxTracks],fxTime:this.fxTime,fxFeedback:this.fxFeedback,fxResonance:this.fxResonance,fxSlope:this.fxSlope,fxPitch:this.fxPitch,fxOn:this.fxOn,fxType:this.fxType,fxDepth:this.fxDepth }; }
  load(data) {
    if(!data || data.version!==1 || !Array.isArray(data.tracks) || data.tracks.length!==16 || data.tracks.some(t=>!t||typeof t!=='object') || !data.patterns || typeof data.patterns!=='object')throw new Error('Invalid sampler project');
    const next={};const keys=Object.keys(data.patterns);if(keys.length>256)throw new Error('Too many patterns');
    for(const k of keys){if(!/^([0-9]|1[0-5]):([0-9]|1[0-5])$/.test(k))throw new Error('Invalid pattern');const p=data.patterns[k];
      if(!p || !Array.isArray(p.steps) || p.steps.length!==16 || p.steps.some(t=>!Array.isArray(t)||t.length!==64))throw new Error('Invalid steps');
      next[k]={length:Math.round(clamp(p.length,1,64,16)),steps:p.steps.map(t=>t.map(h=>h?{velocity:clamp(h.velocity,0,1,1),pitch:clamp(h.pitch,-48,48,0)}:null))};}
    const sceneTracks={};for(const [key,tracks]of Object.entries(data.sceneTracks||{})){if(!/^(?:[0-9]|1[0-5])$/.test(key)||!Array.isArray(tracks)||tracks.length!==16||tracks.some(t=>!t||typeof t!=='object'))throw new Error('Invalid scene tracks');const check=new Djs1000();tracks.forEach((t,i)=>check.setTrack(i,t));sceneTracks[key]=check.tracks;}
    index(data.scene,16);index(data.pattern,16);this.stop();this.patterns=next;this.scene=data.scene;this.pattern=data.pattern;
    this.name=String(data.name||'Untitled').slice(0,80);data.tracks.forEach((t,i)=>this.setTrack(i,t));this.tempoPercent=0;this.setBpm(data.projectBpm??data.bpm);this.setTempoRange([6,10,16,100].includes(data.tempoRange)?data.tempoRange:6);this.setTempoPercent(data.tempoPercent??0);this.quantize=data.quantize!==false;this.syncOn=!!data.syncOn;this.midiPort=String(data.midiPort||'').slice(0,200);this.syncSource=data.syncSource==='MIDI'?'MIDI':'DECK';this.stripMode=['PITCH','REPEAT','USER1','USER2'].includes(data.stripMode)?data.stripMode:'PITCH';this.fxOn=!!data.fxOn;this.fxType=String(data.fxType||'LPF').slice(0,24);this.fxDepth=clamp(data.fxDepth,0,1,0);this.inputSource=['DECK A','DECK B','MIC'].includes(data.inputSource)?data.inputSource:'DECK A';this.recordSource=['INPUT','MASTER','RESAMPLE'].includes(data.recordSource)?data.recordSource:'INPUT';this.inputLevel=clamp(data.inputLevel,0,4,1);this.recordLength=[.25,.5,1,2,4,8,16,'MANUAL'].includes(data.recordLength)?data.recordLength:4;this.loopAfterRecord=!!data.loopAfterRecord;this.monitorInput=!!data.monitorInput;this.fxTracks=Array.isArray(data.fxTracks)?[...new Set(data.fxTracks.filter(i=>Number.isInteger(i)&&i>=0&&i<16))]:Array.from({length:16},(_,i)=>i);this.fxTime=clamp(data.fxTime,.001,4,.25);this.fxFeedback=clamp(data.fxFeedback,0,.9,.35);this.fxResonance=clamp(data.fxResonance,0,1,.2);this.fxSlope=data.fxSlope===24?24:12;this.fxPitch=clamp(data.fxPitch,-12,12,3);this.sceneTracks=sceneTracks;this.sceneNames=Object.fromEntries(Object.entries(data.sceneNames||{}).filter(([k])=>/^(?:[0-9]|1[0-5])$/.test(k)).map(([k,v])=>[k,String(v).slice(0,80)]));this.userStrip=Object.fromEntries(['USER1','USER2'].map(k=>[k,STRIP_TARGETS.includes(data.userStrip?.[k])?data.userStrip[k]:k==='USER1'?'VOLUME':'CUTOFF']));this.syncMode=data.syncMode==='BAR'?'BAR':'BEAT';this.midiInput=String(data.midiInput||'').slice(0,200);for(const k of ['midiNotesOn','midiTransport','midiClockOut','midiSongPosition','velocityOn'])this[k]=data[k]!==false;this.metronome=!!data.metronome;this.countIn=Math.round(clamp(data.countIn,0,4,0));this.padThreshold=clamp(data.padThreshold,0,1,0);this.current();
  }
}
