// Copyright (c) 2026 M3DS AI. All rights reserved. See LICENSE.
// Original microphone graph from public control contracts and Web Audio primitives.
import {createImpulseResponse} from './dsp-buffers.js';
const bounded=(x,a,b)=>Math.max(a,Math.min(b,Number(x)||0));

export class MicChannel {
  constructor(context) {
    this.ctx=context;
    const gain=(value=1)=>{const node=context.createGain();node.gain.value=value;return node;};
    const filter=(type,frequency)=>{const node=context.createBiquadFilter();node.type=type;node.frequency.value=frequency;return node;};
    this.mic1=gain(0);this.mic2=gain(0);this.input=gain();this.output=gain();
    this.mic1.connect(this.input);this.mic2.connect(this.input);
    this.meter=context.createAnalyser();this.meter.fftSize=256;this.levelData=new Float32Array(this.meter.fftSize);
    this.lowCut=filter('highpass',100);this.lowCut.Q.value=.7;
    this.eqLow=filter('lowshelf',100);this.eqHigh=filter('highshelf',10000);
    this.input.connect(this.meter);this.input.connect(this.lowCut).connect(this.eqLow).connect(this.eqHigh);
    this.dry=gain();this.eqHigh.connect(this.dry).connect(this.output);
    this.echo=context.createDelay(4);this.echoFeedback=gain(0);this.echoTone=filter('lowpass',4000);this.echoGain=gain(0);
    this.eqHigh.connect(this.echo).connect(this.echoTone).connect(this.echoGain).connect(this.output);
    this.echoTone.connect(this.echoFeedback).connect(this.echo);
    this.megaHigh=filter('highpass',500);this.megaLow=filter('lowpass',3000);
    this.megaShaper=context.createWaveShaper();this.megaGain=gain(0);this.lastDrive=null;
    this.eqHigh.connect(this.megaHigh).connect(this.megaLow).connect(this.megaShaper).connect(this.megaGain).connect(this.output);
    this.pitchGain=gain(0);this.pitchGain.connect(this.output);this.pitchVoices=[];
    // Two overlapping read heads suppress the discontinuity at the delay ramp wrap.
    // Each delay ramp has a zero-weight raised-cosine window at its discontinuity.
    for(let head=0;head<2;head++) {
      const delay=context.createDelay(.2);delay.delayTime.value=.08;
      const ramp=context.createOscillator(),depth=gain(0),window=context.createOscillator(),weight=gain(.5),windowDepth=gain(-.5);
      const real=new Float32Array(65),imag=new Float32Array(65);
      for(let harmonic=1;harmonic<65;harmonic++)imag[harmonic]=2/(Math.PI*harmonic)*(head&&harmonic%2?-1:1);
      ramp.setPeriodicWave(context.createPeriodicWave(real,imag,{disableNormalization:true}));
      window.setPeriodicWave(context.createPeriodicWave(Float32Array.from([0,head?-1:1]),new Float32Array(2),{disableNormalization:true}));
      ramp.frequency.value=0;window.frequency.value=0;
      ramp.connect(depth).connect(delay.delayTime);window.connect(windowDepth).connect(weight.gain);
      this.eqHigh.connect(delay).connect(weight).connect(this.pitchGain);ramp.start();window.start();
      this.pitchVoices.push({ramp,depth,window});
    }
    this.reverb=context.createConvolver();this.reverb.buffer=createImpulseResponse(context,{seconds:1.8,decay:3});
    this.reverbGain=gain(0);this.eqHigh.connect(this.reverb).connect(this.reverbGain).connect(this.output);
  }
  smooth(param,value) {param.setTargetAtTime(value,this.ctx.currentTime,.008);}
  setLevels({mic1=0,mic2=0}={}) {
    this.smooth(this.mic1.gain,bounded(mic1,0,2));this.smooth(this.mic2.gain,bounded(mic2,0,2));
  }
  setLowCut(on) {this.smooth(this.lowCut.frequency,on?100:20);}
  setEq({high=0,low=0}={}) {
    this.smooth(this.eqHigh.gain,bounded(high,-12,12));this.smooth(this.eqLow.gain,bounded(low,-12,12));
  }
  setFx(type=null,parameter=.5,seconds=.5) {
    const p=bounded(parameter,0,1),echo=type==='ECHO',pitch=type==='PITCH',mega=type==='MEGAPHONE';
    this.smooth(this.dry.gain,pitch||mega?0:1);
    this.smooth(this.echoGain.gain,echo?p:0);this.smooth(this.echoFeedback.gain,echo?.2+.6*p:0);
    this.smooth(this.echo.delayTime,bounded(seconds,.001,3.9));this.smooth(this.pitchGain.gain,pitch?1:0);
    const ratio=2**((p-.5)*2),speed=Math.abs(1-ratio)/.125;
    for(const voice of this.pitchVoices){this.smooth(voice.ramp.frequency,speed);this.smooth(voice.window.frequency,speed);this.smooth(voice.depth.gain,pitch?(ratio>=1?.0625:-.0625):0);}
    const drive=3+17*p;
    if(mega&&drive!==this.lastDrive) {
      const curve=new Float32Array(4097),normal=Math.tanh(drive);
      for(let i=0;i<curve.length;i++)curve[i]=Math.tanh((2*i/(curve.length-1)-1)*drive)/normal;
      this.megaShaper.curve=curve;this.lastDrive=drive;
    }
    this.smooth(this.megaGain.gain,mega?.45:0);
  }
  setReverb(on,parameter=.5) {this.smooth(this.reverbGain.gain,on?.15+.85*bounded(parameter,0,1):0);}
  readLevel() {
    this.meter.getFloatTimeDomainData(this.levelData);let sum=0;
    for(const sample of this.levelData)sum+=sample*sample;
    return Math.sqrt(sum/this.levelData.length);
  }
}
