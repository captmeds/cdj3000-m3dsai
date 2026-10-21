// Copyright (c) 2026 M3DS AI. All rights reserved. See LICENSE.
// Original patch controller using observed public mixer and audio-bus contracts.
export class RigPatch {
 constructor(app,djs,ignite){this.app=app;this.djs=djs;this.ignite=ignite;}
 connect(){
  const {rig,engine,efx,rmx}=this.app,m=rig.mixer;
  // Remove RETURN inputs before selecting MASTER send: a return must never feed itself.
  for(const c of m.channels)if(c.inputSource==='RETURN')c.setInputSource('DIGITAL');
  m.channels[0].setInputSource('DIGITAL');m.channels[1].setInputSource('DIGITAL');m.channels[2].setInputSource('LINE');
  for(const c of m.channels.slice(0,3))c.setFader(1);
  m.setCrossfader(0.5);m.setInsertSendChannel('MASTER');m.setInsertSendLevel(1);m.setInsert(true);
  rmx.setFxLoop('EFX>RMX');engine.setFxLoop?.('EFX>RMX');rmx.setConnection('SEND/RETURN');rmx.fxInput=true;rmx.fxXpad=true;rmx.bpmMode='AUTO';
  efx.bypass=false;efx.bpmMode='AUTO';
  Object.assign(this.ignite,{bypass:false,inputFx:true,samplerFx:true,bpmMode:'SYNC'});
  this.djs.syncSource='DECK';this.djs.syncOn=true;
  this.tick();return this.describe();
 }
 tick(){
  const {rig,efx,rmx,engine}=this.app,master=rig.masterDeck;
  // A standalone sampler can supply tempo while both decks are stopped.
  const sampler=this.djs.playing&&!master?.playing;
  const bpm=sampler?this.djs.bpm:master?.bpm;
  if(!(bpm>0))return;
  const now=engine.ctx?.currentTime||0,grid=engine.ready?engine.gridState():{};
  const phase=sampler?((this.djs.clock.beatAt(now)%1)+1)%1:master?.playing&&grid.available?grid.beatPhase:undefined;
  if(rig.mixer.insert.sendChannel==='MASTER'){efx.feedAutoBpm(bpm);rmx.feedAutoBpm(bpm);this.ignite.feed(bpm,phase,now);}
 }
 describe(){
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
