// Copyright (c) 2026 M3DS AI. All rights reserved. See LICENSE.
// Original track parameter schema from DJS-1000 DRI1489-A p28-49.
export const INSERT_FX=['OFF','COMPRESSOR','DELAY','DISTORTION','DUCKER','FLANGER','FILTER','PHASER'];
export const PERFORMANCE_FX=['HPF','LPF','DUB ECHO','PITCH ECHO','PITCH','LO-FI','REVERB','PLATE REVERB'];
export const LFO_SHAPES=['SINE','TRIANGLE','SAW','SQUARE','PULSE25','PULSE12','RANDOM'];
export const LFO_TARGETS=['OFF','PITCH','VOLUME','PAN','CUTOFF','FX DEPTH','START','LENGTH','ATTACK','RELEASE'];
export const STRIP_TARGETS=['PITCH','VOLUME','PAN','CUTOFF','FX DEPTH','LFO SPEED','RELEASE'];
export const number=(x,a,b,f=a)=>Number.isFinite(Number(x))?Math.max(a,Math.min(b,Number(x))):f;
const choice=(v,options,f)=>options.includes(v)?v:f;
export function trackExtras(p={},old={}){
 const fx={type:'OFF',depth:.5,time:.25,feedback:.35,cutoff:10000,resonance:.2,...old.fx};
 const lfo={target:'OFF',shape:'SINE',mode:'TRIGGER',speed:1,depth:0,phase:0,sync:false,...old.lfo};
 const f=p.fx&&typeof p.fx==='object'?p.fx:{},l=p.lfo&&typeof p.lfo==='object'?p.lfo:{};
 return {hold:number(p.hold??old.hold,0,32,0),sampleBpm:number(p.sampleBpm??old.sampleBpm,20,300,120),
  stretch:choice(p.stretch??old.stretch,['OFF','RESMPL','M.TMP'],'OFF'),
  midiLength:number(p.midiLength??old.midiLength,.25,64,1),midiTranspose:Math.round(number(p.midiTranspose??old.midiTranspose,-24,24,0)),
  midiNotes:(Array.isArray(p.midiNotes)?p.midiNotes:old.midiNotes||[0]).slice(0,4).map(n=>Math.round(number(n,-127,127,0))),
  midiCC:(Array.isArray(p.midiCC)?p.midiCC:old.midiCC||[]).slice(0,12).filter(v=>v&&typeof v==='object').map(v=>({cc:Math.round(number(v.cc,0,127)),value:Math.round(number(v.value,0,127)),active:v.active!==false})),
  midiBank:p.midiBank===null?null:p.midiBank&&typeof p.midiBank==='object'?{msb:Math.round(number(p.midiBank.msb,0,127)),lsb:Math.round(number(p.midiBank.lsb,0,127))}:old.midiBank||null,
  midiProgram:p.midiProgram===null?null:p.midiProgram===undefined?old.midiProgram??null:Math.round(number(p.midiProgram,0,127)),
  fx:{type:choice(f.type??fx.type,INSERT_FX,'OFF'),depth:number(f.depth??fx.depth,0,1,.5),time:number(f.time??fx.time,.001,4,.25),feedback:number(f.feedback??fx.feedback,0,.9,.35),cutoff:number(f.cutoff??fx.cutoff,20,20000,10000),resonance:number(f.resonance??fx.resonance,0,1,.2)},
  lfo:{target:choice(l.target??lfo.target,LFO_TARGETS,'OFF'),shape:choice(l.shape??lfo.shape,LFO_SHAPES,'SINE'),mode:choice(l.mode??lfo.mode,['TRIGGER','FREE','S&H'],'TRIGGER'),speed:number(l.speed??lfo.speed,.01,32,1),depth:number(l.depth??lfo.depth,-1,1,0),phase:number(l.phase??lfo.phase,0,.99,0),sync:!!(l.sync??lfo.sync)}
 };
}
export function lfoValue(config,ageSeconds,absoluteSeconds,bpm=120){
 const c=config||{};if(!c.depth||c.target==='OFF')return 0;const rate=c.sync?(bpm/60)/(c.speed||1):c.speed||1;
 let phase=(c.mode==='FREE'?absoluteSeconds:ageSeconds)*rate+(c.phase||0);phase=((phase%1)+1)%1;
 const shape=c.shape;let value=Math.sin(phase*Math.PI*2);
 if(shape==='TRIANGLE')value=1-4*Math.abs(phase-.5);else if(shape==='SAW')value=phase*2-1;else if(shape==='SQUARE')value=phase<.5?1:-1;else if(shape==='PULSE25')value=phase<.25?1:-1;else if(shape==='PULSE12')value=phase<.125?1:-1;
 else if(shape==='RANDOM'){const n=Math.floor((c.mode==='FREE'?absoluteSeconds:ageSeconds)*rate+(c.phase||0));value=Math.sin((n+1)*127.1)*43758.5453;value=(value-Math.floor(value))*2-1;}
 return value*(c.depth||0);
}
