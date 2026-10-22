// Copyright (c) 2026 M3DS AI. All rights reserved. See LICENSE.
// Original source-channel adapter, from observed public mixer/engine node contracts.
// Uses the original M3DS AI SoundColorFx replacement (docs/rewrite-s5e-color.md).
export class SamplerChannel {
 constructor(engine,source,index=2){
  this.engine=engine;this.index=index;this.targets=new WeakMap();const ctx=engine.ctx;this.nodes=[];const gain=()=>{const n=ctx.createGain();this.nodes.push(n);return n;};
  this.input=gain();this.returnInput=gain();this.trim=gain();this.source=source;source.connect(this.input);this.input.connect(this.trim);engine.efxReturnBus.connect(this.returnInput);
  let last=this.trim;this.eq={};for(const [name,type,hz]of[['low','lowshelf',320],['mid','peaking',1000],['high','highshelf',3200]]){const n=ctx.createBiquadFilter();n.type=type;n.frequency.value=hz;n.Q.value=0.7;last.connect(n);last=n;this.eq[name]=n;this.nodes.push(n);}
  const existing=[...engine.chains.values()][0]?.colorFx;
  if(existing){this.color=new existing.constructor(ctx);last.connect(this.color.input);last=this.color.output;}
  this.meter=ctx.createAnalyser();this.meter.fftSize=256;last.connect(this.meter);this.nodes.push(this.meter);
  this.fader=gain();this.cross=gain();this.dry=gain();this.send=gain();this.insertSend=gain();this.cueA=gain();this.cueB=gain();
  this.meter.connect(this.fader);this.fader.connect(this.cross);this.cross.connect(this.dry);this.dry.connect(engine.masterSum);
  this.fader.connect(this.send);this.send.connect(engine.beatFx.input);this.fader.connect(this.insertSend);
  this.meter.connect(this.cueA);this.cueA.connect(engine.cueSumA);this.meter.connect(this.cueB);this.cueB.connect(engine.cueSumB);this.update();
 }
 update(){const m=this.engine.rig.mixer,c=m.channels[this.index],ctx=this.engine.ctx,t=ctx.currentTime;const value=(k,...a)=>typeof m[k]==='function'?m[k](...a):m[k];
  const set=(p,v)=>{const next=Number.isFinite(v)?v:0;if(this.targets.get(p)!==next){this.targets.set(p,next);p.setTargetAtTime(next,t,0.005);}};
  set(this.input.gain,c.inputSource==='LINE'?1:0);set(this.returnInput.gain,c.inputSource==='RETURN'?1:0);this.engine.gateOutput(this.returnInput,c.inputSource==='RETURN',this.trim);set(this.trim.gain,c.trimGain);set(this.fader.gain,c.faderGain);set(this.cross.gain,m.gainForChannel(this.index));
  for(const band of ['low','mid','high'])set(this.eq[band].gain,20*Math.log10(Math.max(0.00001,c.eqGains[band])));
  if(this.color){const params=m.colorFxParameters(this.index);this.color.setParameters(m.colorFxType,c.colorFx,m.colorFxParameter,params||{},m.colorFxEnabled);}
  set(this.dry.gain,m.insertReplacesChannel(this.index)?0:value('beatFxDryGain',this.index));
  set(this.send.gain,value('beatFxTapsChannel',this.index)?value('beatFxSendGain',this.index):0);const insertGain=m.insertSendGain(this.index);set(this.insertSend.gain,insertGain);this.engine.gateOutput(this.insertSend,insertGain>0,this.engine.insertSendSum);set(this.cueA.gain,m.cueSend(this.index,'A'));set(this.cueB.gain,m.cueSend(this.index,'B'));
 }
 dispose(){try{this.source.disconnect(this.input);this.engine.efxReturnBus.disconnect(this.returnInput);}catch{}for(const n of this.nodes){this.engine.gateOutput(n,false);try{n.disconnect();}catch{}}this.color?.output.disconnect();}
}
