// Copyright (c) 2026 M3DS AI. All rights reserved. See LICENSE.
// Independent DJM-style browser effects, assembled from Web Audio primitives.
import {createImpulseResponse} from './dsp-buffers.js';
import {BEAT_FX_TYPES,BEAT_FX_BALANCE_TYPES,beatFxBalanceGains,transDuty,mobiusOscillatorLevel,xpadFilterCutoffHz,xpadWaveform} from '../core/fx.js';
const moduleLoads=new WeakMap();
const memoryTypes=['DELAY','ECHO','SPIRAL','PING PONG','HELIX','ROLL','TRIPLET ROLL'];
const clamp=(x,a,b)=>Math.max(a,Math.min(b,Number(x)||0));

export class BeatFxRack {
  constructor(context) {
    this.ctx=context;this.type='DELAY';this.engaged=false;this.mix=0;this.depth=.5;this.timing=.5;this.quantizeGrid=false;this.gridKey=null;
    this.movingUnits=[];this.deadUnits=[];this.branches=new Map();this.captureAt=null;this.xpadPosition=.5;
    const gain=(value=1)=>{const n=context.createGain();n.gain.value=value;return n;};this.gain=gain;
    const filter=(type,hz)=>{const n=context.createBiquadFilter();n.type=type;n.frequency.value=hz;return n;};
    this.input=gain();this.output=gain();this.wet=gain(0);this.wet.connect(this.output);
    this.selected=gain();this.unselected=gain();this.unselected.connect(this.wet);
    // Complementary bands: low + (input-low-high) + high equals input exactly.
    const low=filter('lowpass',320),high=filter('highpass',3200),mid=gain();
    this.input.connect(low);this.input.connect(high);this.input.connect(mid);
    const subtractLow=gain(-1),subtractHigh=gain(-1);low.connect(subtractLow).connect(mid);high.connect(subtractHigh).connect(mid);
    this.bandPaths={};for(const[name,node]of[['low',low],['mid',mid],['high',high]]){
      const selected=gain(1),unselected=gain(0);node.connect(selected).connect(this.selected);node.connect(unselected).connect(this.unselected);this.bandPaths[name]={selected,unselected};
    }
    const branch=name=>{const input=gain(0),output=gain(0);this.selected.connect(input);output.connect(this.wet);const b={input,output};this.branches.set(name,b);return b;};
    for(const name of memoryTypes)branch(name);
    {
      const b=branch('REVERB');b.reverb=context.createConvolver();b.reverb.buffer=createImpulseResponse(context,{seconds:2.4,decay:3});b.tone=filter('lowpass',12000);
      b.input.connect(b.reverb).connect(b.tone).connect(b.output);
    }
    {
      const b=branch('FLANGER');b.delay=context.createDelay(.03);b.delay.delayTime.value=.006;b.depth=gain(.003);b.feedback=gain(.4);
      b.input.connect(b.delay).connect(b.output);b.delay.connect(b.feedback).connect(b.delay);
      b.unit=this.buildMovingUnit('FLANGER',b.delay.delayTime,{depth:b.depth});
    }
    {
      const b=branch('PHASER');let node=b.input;b.stages=[];b.depth=gain(500);
      for(let i=0;i<4;i++){const stage=filter('allpass',300+i*300);node.connect(stage);node=stage;b.stages.push(stage);b.depth.connect(stage.frequency);}
      node.connect(b.output);b.unit=this.buildMovingUnit('PHASER',b.depth,{toNode:true});
    }
    for(const name of ['FILTER','TRIPLET FILTER']) {
      const b=branch(name);b.filter=filter('lowpass',1000);b.filter.Q.value=.7;b.depth=gain(3600);
      b.input.connect(b.filter).connect(b.output);b.unit=this.buildMovingUnit(name,b.filter.detune,{depth:b.depth});
    }
    {
      const b=branch('TRANS');b.gate=gain(.5);b.input.connect(b.gate).connect(b.output);
      b.unit=this.buildMovingUnit('TRANS',b.gate.gain,{waveform:'pulse'});
    }
    {
      const b=branch('MOBIUS');b.oscillators=[];
      // Staggered rising/falling oscillators approximate an endlessly moving tone.
      for(let i=0;i<3;i++){const source=context.createOscillator(),level=gain(.08),depth=gain(1200),offset=i/3;
        source.frequency.value=110*2**(offset*2);source.connect(level).connect(b.output);
        const unit=this.buildMovingUnit('MOBIUS'+i,source.detune,{depth,waveform:'sawtooth',phase:offset});source.start();b.oscillators.push(source);b.levels??=[];b.levels.push(level);b.units??=[];b.units.push(unit);}
    }
    this.startUnits();this.timing=NaN;this.setTiming(.5);this.configure();
    if(!moduleLoads.has(context))moduleLoads.set(context,context.audioWorklet.addModule('/src/audio/worklet/beat-memory-processor.js'));
    this.ready=moduleLoads.get(context).then(()=>{
      for(const name of memoryTypes) {
        const b=this.branches.get(name);b.node=new AudioWorkletNode(context,'m3ds-beat-memory',{numberOfInputs:1,numberOfOutputs:1,outputChannelCount:[2],processorOptions:{type:name,seconds:this.timing,depth:this.depth,active:this.engaged&&this.type===name}});
        (['HELIX','ROLL','TRIPLET ROLL'].includes(name)?this.selected:b.input).connect(b.node).connect(b.output);
      }
      this.syncMemory();
    });
    // The engine exposes the readiness promise; avoid an unhandled rejection on shutdown.
    this.ready.catch(()=>{});
  }
  smooth(param,value) {param.setTargetAtTime(value,this.ctx.currentTime,.008);}
  get implemented() {return null;}
  buildMovingUnit(name,target,{depth=null,toNode=false,waveform='sine',phase=0}={}) {
    const node=this.ctx.createOscillator(),unit={name,node,target,depth,toNode,waveform,phase,startedAt:null,phaseTime:0,cycleAt:0,frequency:1/Math.abs(this.timing)};
    node.frequency.value=unit.frequency;
    if(depth){node.connect(depth);depth.connect(target);}else node.connect(target);
    this.movingUnits.push(unit);this.setWave(unit,phase);return unit;
  }
  setWave(unit,phase=unit.waveOffset??0) {
    unit.waveOffset=phase;
    const count=unit.waveform==='pulse'?96:unit.waveform==='sawtooth'?64:1,real=new Float32Array(count+1),imag=new Float32Array(count+1);
    const duty=transDuty(this.depth),angle=phase*2*Math.PI;
    for(let n=1;n<=count;n++) {
      let a=0,b=0;
      if(unit.waveform==='pulse'){a=Math.sin(2*Math.PI*n*duty)/(Math.PI*n);b=(1-Math.cos(2*Math.PI*n*duty))/(Math.PI*n);}
      else if(unit.waveform==='sawtooth')b=2/(Math.PI*n)*(this.timing<0?-1:1);
      else b=1;
      real[n]=a*Math.cos(n*angle)+b*Math.sin(n*angle);imag[n]=b*Math.cos(n*angle)-a*Math.sin(n*angle);
    }
    unit.node.setPeriodicWave(this.ctx.createPeriodicWave(real,imag,{disableNormalization:true}));
    if(unit.name==='TRANS')this.smooth(this.branches.get('TRANS').gate.gain,duty);
  }
  startUnits(when=this.ctx.currentTime) {for(const unit of this.movingUnits)if(unit.startedAt===null){unit.node.start(when);unit.startedAt=when;unit.phaseTime=when;unit.cycleAt=0;}}
  setQuantizeGrid(on) {this.quantizeGrid=Boolean(on);return this.quantizeGrid;}
  alignToGrid({state,bpm,beatPhase,gridSource,beats=1}={}) {
    if(state!=='locked'||!(bpm>0)||!Number.isFinite(beatPhase)){this.gridKey=null;return;}
    const key=[gridSource,bpm,beats,this.type,this.timing].join('/');if(key===this.gridKey)return;
    this.gridKey=key;const phase=((beatPhase/Math.max(.0625,Math.abs(beats)))%1+1)%1,now=this.ctx.currentTime;
    for(const unit of this.movingUnits){const elapsed=unit.startedAt===null?0:unit.cycleAt+(now-unit.phaseTime)*unit.frequency;this.setWave(unit,phase-elapsed+unit.phase);}
  }
  setEngaged(on) {
    const changed=this.engaged!==Boolean(on);this.engaged=Boolean(on);
    if(changed){this.captureAt=this.engaged?this.ctx.currentTime:null;this.capture();}
    this.configure();
  }
  setType(type) {
    if(!BEAT_FX_TYPES.includes(type))return;
    if(type!==this.type){this.type=type;this.gridKey=null;this.captureAt=this.engaged?this.ctx.currentTime:null;this.capture();}
    this.configure();
  }
  setTiming(seconds) {
    const value=Number(seconds);if(!Number.isFinite(value))return;
    const timing=(value<0?-1:1)*clamp(Math.abs(value),.001,32);
    if(timing===this.timing)return;this.timing=timing;
    for(const unit of this.movingUnits){const now=this.ctx.currentTime;unit.cycleAt+=(now-unit.phaseTime)*unit.frequency;unit.phaseTime=now;unit.frequency=1/Math.abs(timing);unit.node.frequency.setValueAtTime(unit.frequency,now);}
    for(const unit of this.movingUnits)if(unit.waveform==='sawtooth')this.setWave(unit);
    this.capture();
  }
  setDepth(depth) {
    const value=clamp(depth,0,1);if(value===this.depth)return;this.depth=value;
    this.smooth(this.branches.get('FLANGER').depth.gain,.0005+.004*value);
    this.smooth(this.branches.get('PHASER').depth.gain,100+900*value);
    for(const name of ['FILTER','TRIPLET FILTER'])this.smooth(this.branches.get(name).depth.gain,1200+3600*value);
    this.setWave(this.branches.get('TRANS').unit);
    this.capture();this.configure();
  }
  setXpad(position,target) {
    this.xpadPosition=clamp(position,0,1);
    if(this.type==='REVERB')this.smooth(this.branches.get('REVERB').tone.frequency,Math.min(this.ctx.sampleRate*.45,xpadFilterCutoffHz(this.xpadPosition)));
    if(this.type==='MOBIUS')for(const osc of this.branches.get('MOBIUS').oscillators)osc.type=xpadWaveform(this.xpadPosition);
  }
  setBands({low=true,mid=true,high=true}={}) {
    for(const[name,on]of Object.entries({low,mid,high})){this.smooth(this.bandPaths[name].selected.gain,on?1:0);this.smooth(this.bandPaths[name].unselected.gain,on?0:1);}
  }
  setMix(mix) {this.mix=clamp(mix,0,1);this.configure();}
  capture() {this.syncMemory();}
  syncMemory() {
    for(const name of memoryTypes){const b=this.branches.get(name);if(!b.node)continue;
      const settings={type:name,seconds:this.timing,depth:this.depth,active:this.engaged&&this.type===name},key=JSON.stringify(settings);
      if(b.lastSettings!==key){b.node.port.postMessage(settings);b.lastSettings=key;}
    }
  }
  configure() {
    if(!this.branches.size)return;
    const amount=BEAT_FX_BALANCE_TYPES.includes(this.type)?beatFxBalanceGains(this.mix).wet:this.mix;
    this.smooth(this.wet.gain,this.engaged?amount:0);
    for(const[name,b]of this.branches){const active=name===this.type;this.smooth(b.input.gain,active&&this.engaged?1:0);this.smooth(b.output.gain,active?1:0);}
    this.syncMemory();
    const mobius=this.branches.get('MOBIUS');for(const level of mobius.levels)this.smooth(level.gain,mobiusOscillatorLevel(this.depth)/3);
  }
}
