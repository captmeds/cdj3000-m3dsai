// Copyright (c) 2026 M3DS AI. All rights reserved. See LICENSE.
// Original performance-sampler model, DJS-1000 DRI1489-A p9-27,28-38.
// Browser adaptations: local projects/audio and equal slices; no manufacturer samples.
import { SeqClock } from './seq-clock.js';
const clamp = (v, a, b, d = a) => Number.isFinite(Number(v)) ? Math.max(a, Math.min(b, Number(v))) : d;
const index = (n, max) => { if (!Number.isInteger(n) || n < 0 || n >= max) throw new RangeError('Index outside sampler'); return n; };
const copy = x => JSON.parse(JSON.stringify(x));
export class Djs1000 {
  constructor({ now = () => 0, onEvent = () => {} } = {}) {
    this.now = now; this.onEvent = onEvent; this.clock = new SeqClock(); this.name = 'Untitled';
    this.scene = 0; this.pattern = 0; this.selected = 0; this.bar = 0; this.mode = 'TRACK';
    this.heldPads = new Map(); this.repeatCursors = new Map(); this.stripActive = false;
    this.recording = false; this.quantize = true; this.syncOn = false; this.master = false;
    this.stripMode = 'PITCH'; this.stripHold = false; this.strip = 0; this.tempoRange = 6; this.tempoPercent = 0;
    this.fxOn = false; this.fxType = 'LPF'; this.fxDepth = 0; this.pausedBeat = 0; this.undoState = null; this.pendingPattern = null;
    this.tracks = Array.from({ length: 16 }, (_, i) => ({ name: `Track ${i + 1}`, sample: i, type: 'SAMPLE', volume: 0.75, pan: 0, pitch: 0,
      start: 0, end: 1, loopStart: 0, playback: 'oneshot', attack: 0, release: 0.01, choke: 0, mute: false, solo: false, midiChannel: 1, midiNote: 36 + i }));
    this.patterns = {}; this.current();
  }
  get bpm() { return this.clock.bpm; }
  get playing() { return this.clock.running; }
  key(scene = this.scene, pattern = this.pattern) { return `${scene}:${pattern}`; }
  current() {
    const k = this.key(); if (!this.patterns[k]) this.patterns[k] = { length: 16, steps: Array.from({ length: 16 }, () => Array(64).fill(null)) };
    return this.patterns[k];
  }
  remember() { this.undoState = { patterns: copy(this.patterns), scene: this.scene, pattern: this.pattern }; }
  undo() { if (!this.undoState) return false; const old = { patterns: this.patterns, scene: this.scene, pattern: this.pattern }; Object.assign(this, this.undoState); this.undoState = old; return true; }
  setBpm(bpm, at = this.now()) { this.clock.setBpm(bpm, at); if (this.playing) { this.clock.cursor=Math.ceil(this.clock.beatAt(at)*this.clock.division-1e-8); this.onEvent({type:'clear',time:at}); } }
  play(at = this.now()) { if (this.playing) { this.pausedBeat = this.clock.beatAt(at); this.clock.stop(); this.onEvent({ type: 'stop', time: at }); } else { const phase=this.externalPhase;const delay=this.syncOn&&this.quantize&&Number.isFinite(phase)?((this.pausedBeat%1-phase+1)%1)*60/this.bpm:0;this.clock.start(at+delay,this.pausedBeat); } }
  stop(at = this.now()) { this.clock.stop(); this.pausedBeat = 0; this.pendingPattern = null; this.onEvent({ type: 'stop', time: at }); }
  followClock(bpm,phase,at=this.now()){let changed=false;if(Number.isFinite(bpm)&&Math.abs(bpm-this.bpm)>0.001){this.clock.setBpm(bpm,at);changed=true;}this.externalPhase=Number.isFinite(phase)?((phase%1)+1)%1:null;if(this.externalPhase!==null){const beat=this.clock.beatAt(at),target=Math.round(beat-this.externalPhase)+this.externalPhase;if(Math.abs(target-beat)>0.01){this.clock.nudge(target-beat,at);changed=true;}}if(changed){this.clock.cursor=Math.ceil(this.clock.beatAt(at)*4-1e-8);this.repeatCursors.clear();this.onEvent({type:'clear',time:at});}}
  setMode(mode) { if (!['TRACK', 'MUTE', 'SLICE', 'HOT SLICE', 'SCALE'].includes(mode)) return false; this.mode = mode; return true; }
  setTrack(i, patch) {
    const t = this.tracks[index(i,16)];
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
  emitTrack(i, velocity, at, extras = {}) {
    const t=this.tracks[i]; if(t.mute || (this.tracks.some(t=>t.solo) && !t.solo)) return false;
    this.onEvent({type:t.type==='MIDI'?'midi':'on',slot:i,sample:t.sample,time:at,velocity,volume:t.volume,pan:t.pan,
      pitch:t.pitch,mode:t.playback,start:t.start,end:t.end,loopStart:t.loopStart,attack:t.attack,release:t.release,choke:t.choke,
      midiChannel:t.midiChannel,midiNote:t.midiNote,...extras});return true;
  }
  pad(i, velocity=1, at=this.now()) {
    index(i,16); velocity=clamp(velocity,0,1,1);
    if(this.mode==='MUTE') { this.tracks[i].mute=!this.tracks[i].mute;return; }
    if(this.mode==='TRACK') {
      this.heldPads.set(i,{track:i,velocity,extras:{},startedBeat:this.clock.beatAt(at)});this.selected=i;
      if(this.recording && this.playing) { const s=((Math.round(this.clock.beatAt(at)*4)%this.current().length)+this.current().length)%this.current().length;this.setStep(i,s,{velocity}); }
      return this.emitTrack(i,velocity,at);
    }
    const extras=this.mode==='SCALE'?{pitch:this.tracks[this.selected].pitch+i}:{start:i/16,end:(i+1)/16,mode:this.mode==='HOT SLICE'?'oneshot':'gate'};this.heldPads.set(i,{track:this.selected,velocity,extras,startedBeat:this.clock.beatAt(at)});return this.emitTrack(this.selected,velocity,at,extras);
  }
  releasePad(i, at=this.now()) { const track=this.heldPads.get(i)?.track??(this.mode==='TRACK'?i:this.selected);this.heldPads.delete(i);this.repeatCursors.delete(i);this.onEvent({type:'clear',slot:track,tag:'repeat',time:at});this.onEvent({type:'off',slot:track,time:at}); }
  tick(from,to) {
    if(this.stripMode==='REPEAT'&&this.stripActive){const interval=[1,0.5,0.25,0.125][Math.min(3,Math.floor((this.strip+1)*2))];if(this.repeatInterval!==interval){this.repeatCursors.clear();this.repeatInterval=interval;}const begin=this.clock.beatAt(from),end=this.clock.beatAt(to);
      for(const [pad,held]of this.heldPads){let n=this.repeatCursors.get(pad)??Math.max(Math.ceil(begin/interval),Math.floor(held.startedBeat/interval+1e-8)+1);for(let guard=0;guard<1024&&n*interval<end-1e-9;guard++,n++)if(n*interval>=begin-1e-9)this.emitTrack(held.track,held.velocity,this.clock.timeAt(n*interval),{...held.extras,tag:'repeat'});this.repeatCursors.set(pad,n);}
    }else {if(this.repeatInterval!==null&&this.repeatInterval!==undefined)this.onEvent({type:'clear',tag:'repeat',time:from});this.repeatCursors.clear();this.repeatInterval=null;}
    for(const e of this.clock.events(from,to)) {
      if(e.step%16===0 && this.pendingPattern) { const p=this.pendingPattern;this.pendingPattern=null;this.selectPattern(p.scene,p.pattern,false); }
      const p=this.current();const step=((e.step%p.length)+p.length)%p.length;
      for(let i=0;i<16;i++)if(p.steps[i][step]){const hit=p.steps[i][step];this.emitTrack(i,hit.velocity,e.time,{pitch:this.tracks[i].pitch+hit.pitch});}
    }
  }
  settings() { return { version:1,name:this.name,bpm:this.bpm,scene:this.scene,pattern:this.pattern,tracks:copy(this.tracks),patterns:copy(this.patterns),syncOn:this.syncOn,quantize:this.quantize,midiPort:this.midiPort||'',syncSource:this.syncSource||'DECK',stripMode:this.stripMode,fxOn:this.fxOn,fxType:this.fxType,fxDepth:this.fxDepth }; }
  load(data) {
    if(!data || data.version!==1 || !Array.isArray(data.tracks) || data.tracks.length!==16 || data.tracks.some(t=>!t||typeof t!=='object') || !data.patterns || typeof data.patterns!=='object')throw new Error('Invalid sampler project');
    const next={};const keys=Object.keys(data.patterns);if(keys.length>256)throw new Error('Too many patterns');
    for(const k of keys){if(!/^([0-9]|1[0-5]):([0-9]|1[0-5])$/.test(k))throw new Error('Invalid pattern');const p=data.patterns[k];
      if(!p || !Array.isArray(p.steps) || p.steps.length!==16 || p.steps.some(t=>!Array.isArray(t)||t.length!==64))throw new Error('Invalid steps');
      next[k]={length:Math.round(clamp(p.length,1,64,16)),steps:p.steps.map(t=>t.map(h=>h?{velocity:clamp(h.velocity,0,1,1),pitch:clamp(h.pitch,-48,48,0)}:null))};}
    index(data.scene,16);index(data.pattern,16);this.stop();this.patterns=next;this.scene=data.scene;this.pattern=data.pattern;
    this.name=String(data.name||'Untitled').slice(0,80);data.tracks.forEach((t,i)=>this.setTrack(i,t));this.setBpm(data.bpm);this.quantize=data.quantize!==false;this.syncOn=!!data.syncOn;this.midiPort=String(data.midiPort||'').slice(0,200);this.syncSource=data.syncSource==='MIDI'?'MIDI':'DECK';this.stripMode=['PITCH','REPEAT','USER1','USER2'].includes(data.stripMode)?data.stripMode:'PITCH';this.fxOn=!!data.fxOn;this.fxType=String(data.fxType||'LPF').slice(0,24);this.fxDepth=clamp(data.fxDepth,0,1,0);this.current();
  }
}
