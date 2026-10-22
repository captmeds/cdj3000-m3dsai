// Copyright (c) 2026 M3DS AI. All rights reserved. See LICENSE.
// Original sampler clock adapter using public rig/deck timing APIs, not prior rig source.
const wrap=x=>x-Math.floor(x),clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
export class SamplerMaster {
 constructor(app,unit,status=()=>{}){this.app=app;this.unit=unit;this.status=status;this.enabled=false;const r=app.rig;this.original={};
  const intercept=(name,fn)=>{const original=r[name].bind(r);this.original[name]=original;r[name]=(...args)=>this.enabled?fn(...args):original(...args);};
  intercept('updateMaster',()=>{});intercept('updateSync',()=>{this.unit.syncOn=false;for(const d of r.decks)if(d.sync){this.apply(d);this.lock(d);}});intercept('applySync',d=>this.apply(d));intercept('alignPhase',d=>this.align(d));intercept('phaseError',d=>this.error(d));intercept('lockPhase',(d,m,dt)=>this.lock(d,dt));intercept('syncBlocker',d=>this.blocker(d));intercept('pressSync',id=>this.sync(r.deck(id)));intercept('toggleSync',id=>this.sync(r.deck(id)));intercept('beatFxBpm',()=>r.mixer.beatFx.bpmMode==='TAP'?this.original.beatFxBpm():unit.bpm);
  for(const name of ['setMaster','pressMaster']){const original=r[name].bind(r);this.original[name]=original;r[name]=id=>{if(id==='DJS')return this.set(true);if(this.enabled){this.set(false,id);return r.deck(id);}return original(id);};}
  intercept('state',()=>({...this.original.state(),master:'DJS'}));const grid=app.engine.gridState.bind(app.engine);app.engine.gridState=(...args)=>this.enabled?this.grid():grid(...args);
 }
 get now(){return this.app.engine.ctx?.currentTime||0;}
 get beat(){return this.unit.playing?this.unit.clock.beatAt(this.now):(this.unit.pausedBeat||0);}
 grid(){return{available:this.unit.playing&&this.unit.bpm>0,bpm:this.unit.bpm,beatPhase:wrap(this.beat)};}
 target(d){const bpm=d?.grid?.bpm;if(!(bpm>0&&this.unit.bpm>0))return null;const range=d.tempo.range==='WIDE'?1:Number(d.tempo.range)/100;for(const factor of [...new Set([d.syncFactor||1,1,.5,2])]){const rate=this.unit.bpm*factor/bpm;if(Number.isFinite(rate)&&rate>0&&Math.abs(rate-1)<=range+1e-9)return{rate,factor};}return null;}
 blocker(d){if(!d?.loaded)return 'LOAD A TRACK';if(!this.target(d))return 'OUT OF TEMPO RANGE';return null;}
 apply(d){if(!d?.sync)return false;const t=this.target(d);if(!t){d.releaseSync();this.status('Deck '+d.id+': '+this.blocker(d));return false;}d.master=false;d.syncFactor=t.factor;d.tempo.rate=t.rate;d.tempo.outOfRange=false;return true;}
 sync(d){if(d.sync){d.releaseSync();return{on:false,message:null};}const message=this.blocker(d);if(message)return{on:false,message};d.setSync(true);this.apply(d);this.align(d);return{on:true,message:null};}
 // A stationary report may predate an in-flight play/seek command. Chasing it
 // repeatedly seeks the deck before the DSP can acknowledge moving playback.
 position(d){const e=this.app.engine,report=e.reports?.get(d.id);if(report&&this.now-report.at<.25&&!(d.playing&&report.rate===0)){const p=e.predictedPosition(report,this.now);if(Number.isFinite(p))return p;}return d.position;}
 error(d){if(!d?.loaded)return 0;const delta=d.grid.positionToBeat(this.position(d))-this.beat*(d.syncFactor||1);return(delta-Math.round(delta))*d.beatSeconds;}
 align(d){if(!d?.loaded||!this.unit.playing)return 0;const targetPhase=wrap(this.beat*(d.syncFactor||1)),beat=d.grid.positionToBeat(d.position);let target=Math.round(beat-targetPhase)+targetPhase;while(d.grid.beatToPosition(target)<0)target++;const before=d.position;d.seek(d.grid.beatToPosition(target));return d.position-before;}
 lock(d){if(!d?.sync||!d.playing||!this.unit.playing||d.playhead.scratching||d.playhead.bend||d.direction<0){if(d?.playhead)d.playhead.syncTrim=1;return;}const error=this.error(d);if(Math.abs(error)>.02){this.align(d);d.playhead.syncTrim=1;}else d.playhead.syncTrim=clamp(1-error*2,.98,1.02);}
 set(on,id){const r=this.app.rig;if(on&&!(this.unit.bpm>0)){this.status('Set a nonzero sampler tempo first.');return false;}if(!!on===this.enabled)return this.enabled;this.enabled=!!on;this.unit.master=this.enabled;if(on){this.unit.syncOn=false;this.unit.externalPhase=null;for(const d of r.decks){d.master=false;if(d.loaded){d.setSync(true);this.apply(d);this.align(d);}}this.status('SAMPLER MASTER · decks follow when SYNC is on');}else{for(const d of r.decks){d.releaseSync();d.playhead.syncTrim=1;}this.original.setMaster(id||r.masterDeckId||'A');this.status('Deck tempo master restored.');}return this.enabled;}
}
