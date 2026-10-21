// Copyright (c) 2026 M3DS AI. All rights reserved. See LICENSE.
// Original model from AlphaTheta RMX-IGNITE DRI2033-A EN, p21-57.
// Hardware DSP and sound libraries are not included. Browser adaptations documented in docs/.
import { SeqClock } from './seq-clock.js';
export const IGNITE_BANDS = ['LOW','MID','HI'];
export const IGNITE_LEVER_FX = ['ECHO','REVERB','JUGGLE','REVERSE','SOLO','STRETCH'];
export const IGNITE_ISOLATE_FX = ['TAPE ECHO','REVERB','DRIVE','FILTER','DUCKER','RHYTHM'];
export const IGNITE_COLOR_FX = ['ECHO','SPACE','FILTER','PITCH','DECAY','SWING'];
export const IGNITE_TUNES = ['WARM','NEUTRAL','COOL'];
export const IGNITE_BPM_MODES = ['AUTO','TAP','SYNC','MIDI'];
export const IGNITE_ROLLS = ['1/8','1/4','1/2','1','2','1/6','1/3','2/3','3/4','4'];
const fraction = s => { const [a,b=1]=String(s).split('/').map(Number);return a/b; };
const clamp=(v,a,b,d=a)=>Number.isFinite(Number(v))?Math.max(a,Math.min(b,Number(v))):d;
const slotIndex=i=>{if(!Number.isInteger(i)||i<0||i>3)throw new RangeError('Invalid sample slot');return i;};
export class RmxIgnite {
  constructor({now=()=>0,onEvent=()=>{}}={}) {
    this.now=now;this.onEvent=onEvent;this.clock=new SeqClock();this.clock.start(now());this.bpmMode='AUTO';this.taps=[];
    this.inputFx=true;this.samplerFx=true;this.bypass=false;this.leverFx='ECHO';this.isolateFx='TAPE ECHO';
    this.levers={LOW:'OFF',MID:'OFF',HI:'OFF'};this.isolate={LOW:0,MID:0,HI:0};this.leverSub=0.5;this.isolateSub=0.5;this.echoBeat=0.25;
    this.releaseMode='DRY';this.releasing=false;this.colorFx='DECAY';this.color=0;this.volume=0.75;this.selected=0;
    this.preview=false;this.hold=false;this.overdub=false;this.holdDown=false;this.deleteDown=false;this.holdUsed=false;this.deleteUsed=false;
    this.slots=['Kick','Snare','Clap','Hat'].map((name,i)=>({name,sample:`ignite-${i}`,duration:0.5,mode:'oneshot',playing:false,muted:false}));
    this.rolls=new Map();this.rollOwners=new Map();this.heldRolls=new Map();this.cursors=new Map();this.recorded=[];this.overdubStart=null;this.lastLoopTick=-1;this.replayCursors?.clear();this.replayCursors=new Map();
    this.utility={reference:0,monoIn:false,monoOut:false,display:5,led:3,midiChannel:1,analogTune:'NEUTRAL',mixerDelaySync:true,powerManagement:true,midiIn:'',midiOut:''};this.midiWaiting=false;
  }
  get bpm(){return this.clock.bpm;}
  /** Utility settings (manual p54-55). Returns the stored value or undefined when rejected. */
  setUtility(key,v){const u=this.utility;
    if(key==='reference'||key==='led'||key==='midiChannel'){const [a,b]=key==='reference'?[0,6]:key==='led'?[1,3]:[1,16];const n=Number(v);if(!Number.isInteger(n)||n<a||n>b)return undefined;u[key]=n;}
    else if(key==='display'){if(v==='WHITE')u.display='WHITE';else{const n=Number(v);if(!Number.isInteger(n)||n<1||n>5)return undefined;u.display=n;}}
    else if(key==='analogTune'){if(!IGNITE_TUNES.includes(v))return undefined;u.analogTune=v;}
    else if(['monoIn','monoOut','mixerDelaySync','powerManagement'].includes(key))u[key]=!!v;
    else if(key==='midiIn'||key==='midiOut')u[key]=String(v||'').slice(0,200);
    else return undefined;return u[key];}
  /** External MIDI timing clock (browser adaptation): BPM and beat phase from a ClockFollower. */
  followMidi(bpm,phase,at=this.now()){if(this.bpmMode!=='MIDI')return false;if(!(bpm>=20&&bpm<=300)){this.midiWaiting=true;return false;}this.midiWaiting=false;this.clock.setBpm(bpm,at);
    if(Number.isFinite(phase)){const beat=this.clock.beatAt(at),target=Math.round(beat-phase)+phase;if(Math.abs(target-beat)>0.02){this.clock.nudge(target-beat,at);this.cursors.clear();}}return true;}
  setBpm(v,mode='TAP',at=this.now()){this.clock.setBpm(v,at);this.bpmMode=mode;}
  feed(bpm,phase,at=this.now(),players=[]) {
    // AUTO REF. PLAYER (p54): prefer the chosen player's tempo in AUTO when it is loaded and playing.
    const ref=this.utility.reference>0?players[this.utility.reference-1]:null;if(this.bpmMode==='AUTO'&&ref?.playing&&ref.bpm>0)bpm=ref.bpm;
    this.syncWaiting=this.bpmMode==='SYNC'&&!Number.isFinite(phase);
    if(this.bpmMode==='SYNC'&&Number.isFinite(bpm)){
      this.clock.setBpm(bpm,at);
      if(Number.isFinite(phase)){const beat=this.clock.beatAt(at),target=Math.round(beat-phase)+phase;if(Math.abs(target-beat)>0.01){this.clock.nudge(target-beat,at);this.cursors.clear();for(let i=0;i<4;i++)this.onEvent({type:'clear',slot:`ignite-${i}`,time:at});}}
    }else if(this.bpmMode==='AUTO'&&bpm>=70&&bpm<=180)this.clock.setBpm(bpm,at);
  }

  tap(at=this.now()){if(this.bpmMode!=='TAP'){this.taps=[];this.bpmMode='TAP';}if(this.taps.length&&at-this.taps.at(-1)>2)this.taps=[];this.taps.push(at);if(this.taps.length>8)this.taps.shift();if(this.taps.length>=3)this.setBpm(60*(this.taps.length-1)/(at-this.taps[0]),'TAP',at);return this.bpm;}
  phaseReset(at=this.now()){this.clock.sync(this.bpm,0,at);this.cursors.clear();this.lastLoopTick=-1;}
  nudge(amount,at=this.now()){this.clock.nudge(amount,at);this.cursors.clear();}
  chooseLever(fx){if(!IGNITE_LEVER_FX.includes(fx))return false;this.leverFx=this.leverFx===fx?null:fx;return true;}
  chooseIsolate(fx){if(!IGNITE_ISOLATE_FX.includes(fx))return false;this.isolateFx=this.isolateFx===fx?null:fx;return true;}
  setLever(band,pos){if(!IGNITE_BANDS.includes(band)||!['OFF','ON','HOLD'].includes(pos))return false;this.levers[band]=pos;return true;}
  releaseLever(band){if(this.levers[band]==='ON')this.levers[band]='OFF';}
  setIsolate(band,v){if(IGNITE_BANDS.includes(band))this.isolate[band]=clamp(v,-1,1,0);}
  setKnob(name,v){if(['leverSub','isolateSub','volume'].includes(name))this[name]=clamp(v,0,1,0.5);if(name==='color')this.color=clamp(v,-1,1,0);if(name==='echoBeat')this.echoBeat=clamp(v,1/16,1,0.25);}
  setColor(fx){if(IGNITE_COLOR_FX.includes(fx))this.colorFx=fx;}
  assign(i,patch){const current=this.slots[slotIndex(i)];const duration=clamp(patch.duration,0.001,16,current.duration);
    if(this.slots.reduce((n,s,j)=>n+(j===i?duration:s.duration),0)>16+1e-6)throw new Error('Sample bank exceeds 16 seconds');
    if(patch.sample!==undefined && typeof patch.sample!=='string' && !Number.isInteger(patch.sample))throw new Error('Invalid sample');
    Object.assign(current,{name:String(patch.name??current.name).slice(0,80),duration,sample:patch.sample??current.sample,mode:['oneshot','loop'].includes(patch.mode)?patch.mode:current.mode});return current;
  }
  holdPress(){this.holdDown=true;this.holdUsed=false;}
  holdRelease(){this.holdDown=false;if(!this.holdUsed&&!this.overdub){this.hold=!this.hold;if(!this.hold){this.heldRolls.clear();this.cursors.clear();this.onEvent({type:'clear',tag:'roll',time:this.now()});}}}
  deletePress(){this.deleteDown=true;this.deleteUsed=false;}
  deleteRelease(){this.deleteDown=false;if(!this.deleteUsed){this.overdub=!this.overdub;this.hold=false;this.heldRolls.clear();if(!this.overdub){this.overdubStart=null;this.lastLoopTick=-1;this.replayCursors?.clear();}}}
  record(op,at){if(!this.overdub)return null;const absolute=this.clock.beatAt(at);if(this.overdubStart===null){this.overdubStart=absolute;for(const old of this.recorded)old.createdCycle=-1;}const elapsed=absolute-this.overdubStart;
    const entry={...op,beat:((elapsed%4)+4)%4,createdCycle:Math.floor(elapsed/4),startedBeat:absolute,duration:op.kind==='roll'?4:0};if(this.recorded.length<512){this.recorded.push(entry);return entry;}return null;}

  emit(i,at,extras={}){const s=this.slots[i];if(s.muted&&extras.recorded)return;this.onEvent({type:'on',slot:`ignite-${i}`,sample:s.sample,time:at,velocity:1,volume:this.volume,mode:s.mode,choke:`ignite-${i}`,...extras});}
  pad(i,at=this.now()){
    const s=this.slots[slotIndex(i)];this.selected=i;
    if(this.deleteDown){this.deleteUsed=true;this.recorded=this.recorded.filter(e=>e.slot!==i||e.kind!=='pad');return;}
    if(this.holdDown){this.holdUsed=true;if(this.overdub)s.muted=!s.muted;else if(this.preview)this.onEvent({type:'preview',slot:`ignite-${i}`,sample:s.sample,time:at,velocity:1,volume:this.volume});return;}
    if(s.mode==='loop'&&s.playing){s.playing=false;this.onEvent({type:'stop',slot:`ignite-${i}`,time:at});return;}
    s.playing=s.mode==='loop';this.emit(i,at);if(s.mode==='oneshot')this.record({kind:'pad',slot:i},at);
  }
  roll(division,down,at=this.now()){
    if(!IGNITE_ROLLS.includes(division))return false;const i=this.selected;const key=`${i}:${division}`;
    if(down){
      if(this.deleteDown){this.deleteUsed=true;this.recorded=this.recorded.filter(e=>e.slot!==i||e.kind!=='roll');return true;}
      if(this.holdDown&&this.overdub){this.holdUsed=true;for(const e of this.recorded)if(e.slot===i&&e.kind==='roll')e.muted=!e.muted;return true;}
      this.rolls.set(key,{slot:i,division});this.rollOwners.set(division,key);this.heldRolls.delete(key);this.cursors.set(key,Math.floor(this.clock.beatAt(at)/fraction(division)+1e-8)+1);this.emit(i,at);this.rolls.get(key).recorded=this.record({kind:'roll',slot:i,division},at);
    }else {const owner=this.rollOwners.get(division)||key,op=this.rolls.get(owner);this.rolls.delete(owner);this.rollOwners.delete(division);if(op?.recorded)op.recorded.duration=Math.max(1/32,Math.min(4,this.clock.beatAt(at)-op.recorded.startedBeat));if(this.hold&&op)this.heldRolls.set(owner,op);else {this.cursors.delete(owner);if(op)this.onEvent({type:'clear',slot:`ignite-${op.slot}`,tag:'roll',time:at});}}
    return true;
  }
  release(down,at=this.now()){
    this.releasing=!!down;if(down)return;
    this.leverFx=null;this.isolateFx=null;
    this.rolls.clear();this.rollOwners.clear();this.heldRolls.clear();this.cursors.clear();this.hold=false;this.overdub=false;this.overdubStart=null;this.lastLoopTick=-1;this.replayCursors?.clear();
    for(let i=0;i<4;i++){this.slots[i].playing=false;this.onEvent({type:'stop',slot:`ignite-${i}`,time:at});}
  }
  tick(from,to){
    const start=this.clock.beatAt(from),end=this.clock.beatAt(to);if(end<=start)return;
    const rolls=new Map([...this.heldRolls,...this.rolls]);
    for(const [key,op] of rolls){const interval=fraction(op.division);let n=this.cursors.get(key)??Math.ceil(start/interval-1e-8);
      for(let guard=0;guard<1024&&n*interval<end-1e-9;guard++,n++){let beat=n*interval;if(beat<start-1e-9)continue;
        if(this.colorFx==='SWING'&&n%2)beat+=this.color*interval*0.4;
        this.emit(op.slot,Math.max(from,this.clock.timeAt(beat)),{velocity:1/Math.sqrt(rolls.size),mode:'oneshot',tag:'roll'});}
      this.cursors.set(key,n);
    }
    if(this.overdubStart===null)return;
    // Scheduled loop positions are absolute beats, not frame-rate-dependent counters.
    const a=Math.max(Math.floor((start-this.overdubStart-4)/4),0),b=Math.floor((end-this.overdubStart)/4),liveRecorded=new Set([...this.rolls.values()].map(r=>r.recorded));
    for(let loop=a;loop<=Math.min(a+16,b);loop++)for(const op of this.recorded){
      if(loop<=(op.createdCycle??-1)||op.muted||liveRecorded.has(op))continue;
      const interval=op.kind==='roll'?fraction(op.division):4,count=op.kind==='roll'?Math.max(1,Math.ceil(op.duration/interval)):1;
      for(let n=0;n<count;n++){const beat=this.overdubStart+loop*4+op.beat+n*interval;
        if(beat<start-1e-9||beat>=end-1e-9||beat<=(this.replayCursors.get(op)??-Infinity)+1e-9)continue;
        this.emit(op.slot,this.clock.timeAt(beat),{recorded:true});this.replayCursors.set(op,beat);
      }
    }
  }

  settings(){return{version:1,preview:this.preview,bpm:this.bpm,bpmMode:this.bpmMode,inputFx:this.inputFx,samplerFx:this.samplerFx,bypass:this.bypass,leverFx:this.leverFx,isolateFx:this.isolateFx,isolate:{...this.isolate},leverSub:this.leverSub,isolateSub:this.isolateSub,echoBeat:this.echoBeat,releaseMode:this.releaseMode,colorFx:this.colorFx,color:this.color,volume:this.volume,slots:this.slots.map(({playing,muted,...s})=>({...s})),utility:{...this.utility}};}
  load(s){if(!s||s.version!==1||!Array.isArray(s.slots)||s.slots.length!==4||s.slots.some(x=>!x||typeof x!=='object'||!Number.isFinite(x.duration)||x.duration<0.001||x.duration>16||(typeof x.sample!=='string'&&!Number.isInteger(x.sample)))||s.slots.reduce((n,x)=>n+Number(x.duration),0)>16)throw new Error('Invalid IGNITE settings');
    this.preview=!!s.preview;this.setBpm(s.bpm,IGNITE_BPM_MODES.includes(s.bpmMode)?s.bpmMode:'AUTO');
    for(const k of ['inputFx','samplerFx','bypass'])if(k in s)this[k]=!!s[k];
    this.leverFx=IGNITE_LEVER_FX.includes(s.leverFx)?s.leverFx:null;this.isolateFx=IGNITE_ISOLATE_FX.includes(s.isolateFx)?s.isolateFx:null;
    for(const b of IGNITE_BANDS)this.setIsolate(b,s.isolate?.[b]);for(const k of ['leverSub','isolateSub','echoBeat','color','volume'])this.setKnob(k,s[k]);
    this.releaseMode=s.releaseMode==='MUTE'?'MUTE':'DRY';this.setColor(s.colorFx);this.slots=s.slots.map(v=>({name:String(v.name||'Sample').slice(0,80),sample:v.sample,duration:v.duration,mode:v.mode==='loop'?'loop':'oneshot',playing:false,muted:false}));
    const su=s.utility&&typeof s.utility==='object'?s.utility:{};for(const k of ['reference','display','led','midiChannel','analogTune','midiIn','midiOut'])if(k in su)this.setUtility(k,su[k]);
    this.utility.monoIn=!!su.monoIn;this.utility.monoOut=!!su.monoOut;if('mixerDelaySync'in su)this.utility.mixerDelaySync=!!su.mixerDelaySync;if('powerManagement'in su)this.utility.powerManagement=!!su.powerManagement;
  }
}
