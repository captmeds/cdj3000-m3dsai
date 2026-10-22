// Copyright (c) 2026 M3DS AI. All rights reserved. See LICENSE.
// Original Web Audio graphs using the independently rewritten core/fx parameter laws.
import { soundColorParameters } from '../core/fx.js';

const finite = (value, fallback = 0) => Number.isFinite(value) ? value : fallback;
const limit = (value, min, max) => Math.min(max, Math.max(min, finite(value,min)));
const types = ['SPACE','DUB ECHO','SWEEP','NOISE','CRUSH','FILTER'];

// Repeatable generated sound, with no manufacturer or third-party sample library.
function randomSource(seed) {
  return () => { seed = (Math.imul(seed,1664525)+1013904223)>>>0; return seed / 2147483648 - 1; };
}
function generatedBuffer(context, seconds, decay = 0) {
  const count = Math.max(1,Math.round(context.sampleRate * seconds));
  const buffer = context.createBuffer(2,count,context.sampleRate),random = randomSource(0x4d334453);
  for(let channel=0;channel<2;channel++) {
    const samples=buffer.getChannelData(channel);
    for(let i=0;i<count;i++)samples[i]=random()*(decay?Math.pow(1-i/count,decay):1);
  }
  return buffer;
}
function quantizer(bits) {
  const values = new Float32Array(32769),levels=2**bits;
  for(let i=0;i<values.length;i++)values[i]=Math.round((i/(values.length-1)*2-1)*levels)/levels;
  return values;
}

export class SoundColorFx {
  constructor(context) {
    this.ctx=context;
    this.input=context.createGain();this.output=context.createGain();this.dry=context.createGain();
    this.input.connect(this.dry).connect(this.output);
    this.branches=new Map();this.lastBits=null;this.spaceFeedback=null;
    const branch = name => {
      const input=context.createGain(),output=context.createGain();input.gain.value=0;output.gain.value=0;
      this.input.connect(input);output.connect(this.output);
      const state={input,output};this.branches.set(name,state);return state;
    };
    {
      const b=branch('SPACE');b.tone=context.createBiquadFilter();b.tone.type='lowpass';
      b.reverb=context.createConvolver();b.reverb.buffer=generatedBuffer(context,2,2.5);
      b.input.connect(b.tone).connect(b.reverb).connect(b.output);
    }
    {
      const b=branch('DUB ECHO');b.delay=context.createDelay(2);b.feedback=context.createGain();
      b.feedback.gain.value=0;b.tone=context.createBiquadFilter();b.tone.type='lowpass';
      b.input.connect(b.delay).connect(b.tone).connect(b.output);
      b.tone.connect(b.feedback).connect(b.delay);
    }
    {
      const b=branch('SWEEP');b.filter=context.createBiquadFilter();b.input.connect(b.filter).connect(b.output);
    }
    {
      const b=branch('NOISE');b.noise=context.createBufferSource();b.noise.buffer=generatedBuffer(context,1);
      b.noise.loop=true;b.filter=context.createBiquadFilter();b.filter.type='lowpass';
      b.noise.connect(b.filter).connect(b.output);b.noise.start();
    }
    {
      const b=branch('CRUSH');b.shaper=context.createWaveShaper();b.highpass=context.createBiquadFilter();
      b.highpass.type='highpass';b.shaper.curve=quantizer(8);
      b.input.connect(b.shaper).connect(b.highpass).connect(b.output);
    }
    {
      const b=branch('FILTER');b.filter=context.createBiquadFilter();b.input.connect(b.filter).connect(b.output);
    }
  }
  setParameters(type,value,parameter=.5,eq={},enabled=true) {
    const context=this.ctx,now=context.currentTime;
    const smooth = (param,value) => param.setTargetAtTime(value,now,.008);
    const frequency = value => limit(value,10,context.sampleRate*.49);
    const active=enabled&&types.includes(type)&&Math.abs(finite(value))>1e-6;
    const params=soundColorParameters(type,limit(value,-1,1),limit(parameter,0,1),eq);
    const amount=active?limit(params.amount,0,1):0;
    const additive=['SPACE','DUB ECHO','NOISE'].includes(type);
    smooth(this.dry.gain,additive?1:1-amount);
    for(const [name,branch] of this.branches) {
      smooth(branch.input.gain,active&&name===type?1:0);
      smooth(branch.output.gain,active&&name===type?amount*(additive?.6:1):0);
    }
    if(!active)return;
    const b=this.branches.get(type);
    switch(type) {
      case 'SPACE':
        smooth(b.tone.frequency,frequency(params.toneHz));
        if(this.spaceFeedback!==params.feedback){
          const feedback=limit(params.feedback,0,.9);
          b.reverb.buffer=generatedBuffer(context,1+3*feedback,4-3*feedback);
          this.spaceFeedback=params.feedback;
        }
        break;
      case 'DUB ECHO':
        smooth(b.delay.delayTime,limit(params.seconds,.001,1.9));
        smooth(b.tone.frequency,frequency(params.toneHz));smooth(b.feedback.gain,limit(params.feedback,0,.9));break;
      case 'SWEEP':
        b.filter.type=params.mode;smooth(b.filter.frequency,frequency(params.centerHz));smooth(b.filter.Q,limit(params.q,.05,20));break;
      case 'NOISE':
        b.filter.type=value>0?'highpass':'lowpass';
        smooth(b.filter.frequency,frequency(params.cutoffHz));smooth(b.filter.Q,limit(params.noiseQ,.05,12));
        smooth(b.output.gain,amount*limit(params.volume,0,1)*.18);break;
      case 'CRUSH':
        if(this.lastBits!==params.bits){b.shaper.curve=quantizer(params.bits);this.lastBits=params.bits;}
        smooth(b.highpass.frequency,frequency(params.highpassHz));break;
      case 'FILTER':
        b.filter.type=params.mode;smooth(b.filter.frequency,frequency(params.cutoffHz));
        smooth(b.filter.Q,limit(Math.SQRT1_2*10**(params.resonanceDb/20),.5,4));break;
    }
  }
}
