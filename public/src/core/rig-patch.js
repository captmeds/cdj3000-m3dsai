// Copyright (c) 2026 M3DS AI. All rights reserved. See LICENSE.
// Original patch controller using observed public mixer and audio-bus contracts.
import {resumeContext} from '../audio/native-context.js';
import {awaitPowerStep} from './power-step.js';
import {effectClock} from './effect-clock.js';
export class RigPatch {
 constructor(app,djs,ignite){this.app=app;this.djs=djs;this.ignite=ignite;this.poweredOff=false;this.disconnected=false;this.powerListeners=new Set();}
 connect(audio){
  this.disconnected=false;
  const {rig,engine,efx,rmx}=this.app,m=rig.mixer;
  // Remove RETURN inputs before selecting MASTER send: a return must never feed itself.
  for(const c of m.channels)if(c.inputSource==='RETURN')c.setInputSource('DIGITAL');
  m.channels[0].setInputSource('DIGITAL');m.channels[1].setInputSource('DIGITAL');m.channels[2].setInputSource('LINE');
  for(const c of m.channels.slice(0,3))c.setFader(1);
  m.setCrossfader(0.5);m.setInsertSource('RETURN');m.setInsertSendChannel('MASTER');m.setInsertSendLevel(1);m.setInsert(true);
  rmx.setFxLoop('EFX>RMX');engine.setFxLoop?.('EFX>RMX');rmx.setConnection('SEND/RETURN');rmx.fxInput=true;rmx.fxXpad=true;rmx.bpmMode='AUTO';
  efx.bypass=false;efx.bpmMode='AUTO';
  Object.assign(this.ignite,{bypass:false,inputFx:true,samplerFx:true,bpmMode:'SYNC'});
  this.djs.syncSource='DECK';this.djs.syncOn=!this.app.samplerRack?.master?.enabled;
  audio?.setConnected(true);this.tick();return this.describe();
 }
 disconnect(audio){this.app.samplerRack?.master?.set(false);this.disconnected=true;const m=this.app.rig.mixer;m.setInsert(false);m.setInsertSendLevel(0);m.channels[2].setInputSource('DIGITAL');this.djs.syncOn=false;this.ignite.bpmMode='TAP';this.app.efx.bpmMode='TAP';this.app.rmx.bpmMode='TAP';audio?.setConnected(false);return this.describe();}
 watchPower(listener){this.powerListeners.add(listener);return()=>this.powerListeners.delete(listener);}
 notifyPower(){for(const listener of this.powerListeners)listener();}
 async powerOn(audio){
  const ready=audio.ready,generation=this.powerGeneration=(this.powerGeneration||0)+1;
  this.poweredOff=false;this.app.engine.requestAudio?.();this.notifyPower();
  const current=()=>!this.poweredOff&&generation===this.powerGeneration;
  const cancel=()=>{if(this.poweredOff){if(this.app.engine.inputsPaused===false)this.app.engine.pauseInputs?.();if(this.app.engine.ctx?.state==='running')this.app.engine.ctx.suspend().catch(()=>{});}};
  const step=operation=>awaitPowerStep(this,current,operation,cancel);
  if(!ready){
   // Keep initial resume in the first ensure continuation while retaining the
   // generation/cancellation guard across both native promises.
   if(!await step(async()=>{await audio.ensure();if(current())await resumeContext(this.app.engine.ctx);else cancel();}))return false;
  }else{
   if(!await step(()=>audio.ensure()))return false;
   if(this.app.engine.ctx.state==='suspended'&&!await step(()=>new Promise(resolve=>setTimeout(resolve,0))))return false;
   if(!await step(()=>resumeContext(this.app.engine.ctx)))return false;
  }
  if(!await step(()=>this.app.engine.resumeInputs?.()))return false;
  return true;
 }
 async powerOff(audio){
  const generation=this.powerGeneration=(this.powerGeneration||0)+1;this.poweredOff=true;this.app.engine.pauseInputs?.();this.notifyPower();
  await this.app.samplerRack?.recorder?.stop();if(generation!==this.powerGeneration)return;
  this.stopPlayback(audio);const {engine}=this.app;
  if(engine.ctx){if(!engine.ready)await engine.init();if(engine.ctx.state!=='suspended')await engine.ctx.suspend();}
 }
 // Preset recall stops every source while retaining the user's active context.
 async prepareRecall(audio){
  const generation=this.powerGeneration=(this.powerGeneration||0)+1;
  this.app.engine.pauseInputs?.();this.notifyPower();
  await this.app.samplerRack?.recorder?.stop();
  if(generation!==this.powerGeneration||this.poweredOff)return false;
  this.stopPlayback(audio);return true;
 }
 stopPlayback(audio){
  const {rig,rmx,engine}=this.app;rig.stopAll();this.djs.heldPads.clear();this.djs.repeatCursors.clear();this.djs.stop();audio.midi?.stop();audio.stopCapture?.();
  for(const key of ['rolls','rollOwners','heldRolls','cursors','replayCursors'])this.ignite[key].clear();
  this.ignite.hold=false;this.ignite.overdub=false;this.ignite.overdubStart=null;this.ignite.releasing=false;
  for(let i=0;i<4;i++){this.ignite.slots[i].playing=false;if(audio.ready)audio.event('ignite',{type:'stop',slot:`ignite-${i}`,time:engine.ctx.currentTime});}
  rmx.releasePad();rmx.padTouch=false;rmx.heldPos=null;rmx.hold=false;rmx.overdub='OFF';rmx.events.push({type:'odStop'});
  for(const track of audio.micStream?.getTracks()||[])track.stop();audio.micStream=null;audio.micSource=null;
 }
 tick(){
  const {rig,efx,rmx,engine}=this.app,master=rig.masterDeck;
  if(engine.ctx&&engine.ctx!==this.watchedContext){this.watchedContext=engine.ctx;engine.ctx.addEventListener('statechange',()=>{if(this.poweredOff&&engine.ctx.state==='running')engine.ctx.suspend().catch(()=>{});});}
  if(this.poweredOff&&engine.ctx?.state==='running')engine.ctx.suspend().catch(()=>{});
  if(this.poweredOff){if(rig.deckA?.playing||rig.deckB?.playing)rig.stopAll();if(this.djs.playing)this.djs.stop();return;}
  if(this.disconnected)return;
  // A standalone sampler can supply tempo while both decks are stopped.
  const {sampler,bpm}=effectClock(rig,this.app.samplerRack||{djs:this.djs});
  if(!(bpm>0))return;
  const now=engine.ctx?.currentTime||0,grid=engine.ready?engine.gridState():{};
  const phase=sampler?((this.djs.clock.beatAt(now)%1)+1)%1:master?.playing&&grid.available?grid.beatPhase:undefined;
  if(rig.mixer.insert.sendChannel==='MASTER'){efx.feedAutoBpm(bpm);rmx.feedAutoBpm(bpm);this.ignite.feed(bpm,phase,now,rig.decks);}
 }
 isConnected(){const {rig,efx,rmx}=this.app,m=rig.mixer;const inserted=typeof m.insertOn==='function'?m.insertOn():m.insertOn;return !this.disconnected&&!!inserted&&m.insert.sendChannel==='MASTER'&&m.insert.sendLevel>0&&m.channels[2].inputSource==='LINE'&&!m.channels.some(c=>c.inputSource==='RETURN')&&['EFX>RMX','RMX>EFX'].includes(rmx.fxLoop)&&!efx.bypass&&rmx.fxInput&&!this.ignite.bypass&&this.ignite.inputFx;}
 describe(){
  if(this.poweredOff)return 'MASTER OFF · all devices cold and dark';
  if(this.disconnected)return 'RIG DISCONNECTED · effect loop, sampler patch and clock links off';
  const {rig,engine,efx,rmx}=this.app,m=rig.mixer,problems=[];
  const inserted=typeof m.insertOn==='function'?m.insertOn():m.insertOn;
  if(!inserted)problems.push('mixer insert off');
  if(m.insert.sendChannel!=='MASTER')problems.push('send '+m.insert.sendChannel);
  if(!(m.insert.sendLevel>0))problems.push('send level zero');
  if(m.channels.some(c=>c.inputSource==='RETURN'))problems.push('RETURN input selected');
  if(m.channels[2].inputSource!=='LINE')problems.push('CH3 needs LINE');
  if(!['EFX>RMX','RMX>EFX'].includes(rmx.fxLoop))problems.push('one effector excluded');
  if(efx.bypass)problems.push('EFX bypass');if(!rmx.fxInput)problems.push('RMX INPUT off');if(this.ignite.bypass)problems.push('IGNITE bypass');if(!this.ignite.inputFx)problems.push('IGNITE INPUT off');
  if(problems.length)return 'Full rig incomplete: '+problems.join(' · ');
  const order=rmx.fxLoop==='RMX>EFX'?'RMX-1000 → EFX-1000':'EFX-1000 → RMX-1000';
  return `Decks + CH3 sampler → ${order} → IGNITE → master · ${engine.ctx?.state==='running'?'audio ready':engine.ready?'power off':'press a pad or PLAY to start audio'}`;
 }
}
