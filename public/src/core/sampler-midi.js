// Copyright (c) 2026 M3DS AI. All rights reserved. See LICENSE.
// Original Web MIDI sampler adapter, DJS-1000 manual p20,43-45,52-54.
// Own queue permits STOP to cancel future notes without clearing another unit's MIDI.
import {ClockFollower,CLOCK,START,STOP,CONTINUE,PPQN} from './midi-clock.js';
const limit=(x,a,b)=>Math.max(a,Math.min(b,Math.round(Number(x)||0)));
export class SamplerMidi {
 constructor(unit,{now=()=>performance.now(),audioNow=()=>0,wake=()=>{},enabled=()=>true}={}){this.unit=unit;this.enabled=enabled;this.now=now;this.audioNow=audioNow;this.wake=wake;this.port=null;this.pending=[];this.active=new Map();this.serial=0;this.follower=new ClockFollower();this.pulses=0;this.lastClock=-Infinity;this.input=null;this.listener=e=>this.receive(e.data,e.receivedTime??e.timeStamp??this.now());}
 setPort(port){if(port===this.port)return;this.stop();this.port=port;}
 setInput(input){if(input===this.input)return;this.input?.removeEventListener('midimessage',this.listener);this.input=input;this.follower=new ClockFollower();this.lastClock=-Infinity;this.input?.addEventListener('midimessage',this.listener);}
 enqueue(event){if(!this.enabled()||!this.port||!this.unit.midiNotesOn)return false;const channel=limit(event.midiChannel-1,0,15),at=this.now()+Math.max(0,(event.time-this.audioNow())*1000);
  for(const cc of event.midiCC||[])if(cc.active)this.pending.push({at,bytes:[0xb0|channel,limit(cc.cc,0,127),limit(cc.value,0,127)]});
  for(const note of new Set((event.midiNotes||[0]).slice(0,4).map(interval=>Math.round(event.midiNote+(event.midiTranspose||0)+(event.pitch||0)+interval)).filter(n=>n>=0&&n<=127))){const key=channel+':'+note,token=++this.serial;
   this.pending.push({at,bytes:[0x90|channel,note,limit(event.velocity*127,1,127)],key,token,on:true});
   this.pending.push({at:at+Math.max(1,(event.midiLength||.125)*1000),bytes:[0x80|channel,note,0],key,token,on:false});
  }this.pending.sort((a,b)=>a.at-b.at);return true;
 }
 program(track){if(!this.enabled()||!this.port||!this.unit.midiNotesOn||track.type!=='MIDI')return;const ch=limit(track.midiChannel-1,0,15);if(track.midiBank){this.port.send([0xb0|ch,0,track.midiBank.msb]);this.port.send([0xb0|ch,32,track.midiBank.lsb]);}if(track.midiProgram!==null)this.port.send([0xc0|ch,track.midiProgram]);}
 tick(){if(!this.enabled()||!this.port)return;const horizon=this.now()+8;while(this.pending.length&&this.pending[0].at<=horizon){const e=this.pending.shift();if(e.on){this.active.set(e.key,{token:e.token,bytes:[e.bytes[0]-0x10,e.bytes[1],0]});}else if(e.key){if(this.active.get(e.key)?.token!==e.token)continue;this.active.delete(e.key);}this.port.send(e.bytes,Math.max(this.now(),e.at));}}
 stop(){this.pending=[];if(this.port)for(const note of this.active.values())this.port.send(note.bytes);this.active.clear();}
 receive(data,at=this.now()){
  if(!this.enabled()||!data?.length)return;const u=this.unit,status=data[0];
  if(u.syncSource==='MIDI'&&u.syncOn&&(status>=0xf8||status===0xf2)){const bpm=this.follower.handle(data,at);if(bpm)u.followClock(bpm,(this.pulses%PPQN)/PPQN,this.audioNow());
   if(status===START){this.pulses=0;this.wake();u.pausedBeat=0;u.clock.start(this.audioNow(),0);}
   else if(status===CONTINUE){this.wake();u.clock.start(this.audioNow(),this.pulses/PPQN);}
   else if(status===STOP){u.pausedBeat=this.pulses/PPQN;u.clock.stop();u.onEvent({type:'stop',time:this.audioNow()});}
   else if(status===0xf2){this.pulses=(data[1]+128*data[2])*6;}
   else if(status===CLOCK){this.pulses++;this.lastClock=at;u.externalPhase=(this.pulses%PPQN)/PPQN;u.syncWaiting=false;const beat=u.clock.beatAt(this.audioNow()),target=this.pulses/PPQN;if(this.follower.running&&Math.abs(target-beat)>.08)u.followClock(this.follower.bpm||u.bpm,target%1,this.audioNow());}
   return;
  }
  const kind=status&0xf0,channel=(status&15)+1,pad=data[1]-36;
  if(kind===0x90&&data[2]>0&&pad>=0&&pad<16){this.wake();u.pad(pad,data[2]/127,this.audioNow());}
  else if((kind===0x80||(kind===0x90&&data[2]===0))&&pad>=0&&pad<16)u.releasePad(pad,this.audioNow());
  else if(kind===0xb0){const t=u.tracks.findIndex(v=>v.midiChannel===channel);if(t>=0){const n=data[2]/127;if(data[1]===7)u.setTrack(t,{volume:n*2});if(data[1]===10)u.setTrack(t,{pan:n*2-1});}}
  else if(kind===0xe0){u.stripMode='PITCH';u.strip=((data[1]+128*data[2])-8192)/8192;u.stripActive=u.strip!==0;}
 }
}
