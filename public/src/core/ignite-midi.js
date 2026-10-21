// Copyright (c) 2026 M3DS AI. All rights reserved. See LICENSE.
/**
 * IGNITE-style unit MIDI (browser adaptation of manual p52/p55: MIDI CH setting; "the MIDI
 * timing clock is always sent"). The manufacturer's message list is published separately and
 * is NOT reproduced here: the note map below is an original M3DS assignment, documented in
 * docs/rmx-ignite-plan.md. Input notes/clock are read only on the selected MIDI channel.
 */
import {ClockFollower,CLOCK,START,STOP,CONTINUE,PPQN} from './midi-clock.js';
import {IGNITE_ROLLS} from './rmx-ignite.js';
export const IGNITE_PAD_NOTE=36;   // pads A-D = notes 36-39
export const IGNITE_ROLL_NOTE=48;  // roll divisions in IGNITE_ROLLS order = notes 48-57
export class IgniteMidi {
 constructor(unit,{audioNow=()=>0,wake=()=>{}}={}){this.unit=unit;this.audioNow=audioNow;this.wake=wake;this.input=null;this.follower=new ClockFollower();this.pulses=0;this.received=0;this.listener=e=>this.handle(e.data,e.timeStamp);}
 setInput(input){if(input===this.input)return;this.input?.removeEventListener?.('midimessage',this.listener);this.input=input||null;this.follower=new ClockFollower();this.pulses=0;this.input?.addEventListener?.('midimessage',this.listener);}
 handle(data,at=0){const u=this.unit;if(!data||!data.length)return false;const status=data[0];
  if(status>=0xf8){if(u.bpmMode!=='MIDI')return false;const bpm=this.follower.handle(data,at);
   if(status===START){this.pulses=0;u.phaseReset(this.audioNow());this.wake();}
   else if(status===CONTINUE)this.wake();
   else if(status===CLOCK){this.pulses++;const b=this.follower.bpm;if(b)u.followMidi(b,(this.pulses%PPQN)/PPQN,this.audioNow());else u.midiWaiting=true;}
   else if(status===STOP){u.midiWaiting=false;}
   if(bpm)u.followMidi(bpm,undefined,this.audioNow());return true;}
  const kind=status&0xf0,channel=(status&0x0f)+1;if(channel!==u.utility.midiChannel)return false;const note=data[1],vel=data[2]||0;
  const on=kind===0x90&&vel>0,off=kind===0x80||(kind===0x90&&vel===0);if(!on&&!off)return false;
  const pad=note-IGNITE_PAD_NOTE,roll=note-IGNITE_ROLL_NOTE;this.received++;
  if(pad>=0&&pad<4){if(on){this.wake();u.pad(pad);}return true;}
  if(roll>=0&&roll<IGNITE_ROLLS.length){if(on)this.wake();u.roll(IGNITE_ROLLS[roll],on);return true;}
  return false;}
}
