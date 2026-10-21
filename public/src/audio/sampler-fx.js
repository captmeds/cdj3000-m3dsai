// Copyright (c) 2026 M3DS AI. All rights reserved. See LICENSE.
// Original bounded stereo DSP from the function descriptions in DJS-1000 p27,38-39.
// Browser algorithms are independent approximations, not manufacturer DSP.
const clamp=(v,a,b)=>Math.max(a,Math.min(b,Number(v)||0));
export class SamplerFx {
 constructor(rate){this.rate=rate;this.type='OFF';this.settings={};this.out=new Float64Array(2);this.filter=new Float64Array(8);this.allpass=new Float64Array(8);this.env=0;this.head=0;this.line=null;this.held=new Float64Array(2);this.holdFrame=-1;}
 configure(settings={}){const type=settings.type||'OFF';if(type!==this.type){this.line?.[0].fill(0);this.line?.[1].fill(0);this.filter.fill(0);this.allpass.fill(0);this.env=0;}this.type=type;this.settings={...settings};if(!this.line&&['DELAY','DUB ECHO','PITCH ECHO','REVERB','PLATE REVERB','FLANGER'].includes(type))this.line=[new Float32Array(Math.ceil(this.rate*4.1)),new Float32Array(Math.ceil(this.rate*4.1))];}
 read(channel,delay){const a=this.line[channel],size=a.length;let p=(this.head-clamp(delay,1,size-2)+size)%size;const i=Math.floor(p),f=p-i;return a[i]*(1-f)+a[(i+1)%size]*f;}
 process(left,right,frame,bpm=120,modulation=0,target='OFF'){
  const p=this.settings,type=this.type,wet=clamp((p.depth??.5)+(target==='FX DEPTH'?modulation:0),0,1);let l=left,r=right;
  if(type==='OFF'||wet===0){this.out[0]=l;this.out[1]=r;return this.out;}
  const time=frame/this.rate,beat=time*bpm/60;
  if(type==='COMPRESSOR'){const peak=Math.max(Math.abs(l),Math.abs(r));this.env+=(peak-this.env)*(peak>this.env?.02:.0005);const threshold=10**((-30+wet*20)/20),ratio=2+(p.feedback??.35)*18;const gain=this.env>threshold?Math.pow(threshold/this.env,1-1/ratio):1;l*=gain;r*=gain;}
  else if(type==='DISTORTION'){const drive=1+wet*40;l=Math.tanh(l*drive)/(1+wet*2);r=Math.tanh(r*drive)/(1+wet*2);}
  else if(type==='DUCKER'){const phase=((beat%1)+1)%1,gain=(1-wet)+wet*Math.min(1,phase*3)**2;l*=gain;r*=gain;}
  else if(type==='FILTER'||type==='LPF'||type==='HPF'){
   let hz=type==='LPF'?20000*Math.pow(.001,wet):type==='HPF'?20*Math.pow(1000,wet):p.cutoff??10000;if(target==='CUTOFF')hz*=2**(modulation*5);hz=clamp(hz,20,Math.min(20000,this.rate*.45));
   const a=1-Math.exp(-2*Math.PI*hz/this.rate);for(let c=0;c<2;c++){const input=c?r:l;const z=c*4,res=clamp(p.resonance,0,.8);let x=input-this.filter[z+1]*res;this.filter[z]+=a*(x-this.filter[z]);this.filter[z+1]+=a*(this.filter[z]-this.filter[z+1]);let out=type==='HPF'?input-this.filter[z+1]:this.filter[z+1];if(p.slope===24){this.filter[z+2]+=a*(out-this.filter[z+2]);this.filter[z+3]+=a*(this.filter[z+2]-this.filter[z+3]);out=this.filter[z+3];}if(c)r=out;else l=out;}
  }else if(type==='PHASER'){const a=.2+.65*(.5+.5*Math.sin(time*2*Math.PI*(p.time||.25)));for(let c=0;c<2;c++){let x=c?r:l;for(let k=0;k<4;k++){const i=c*4+k,y=-a*x+this.allpass[i];this.allpass[i]=x+a*y;x=y;}if(c)r=(right+x)*.5;else l=(left+x)*.5;}}
  else if(type==='LO-FI'){const hold=1+Math.floor(wet*31);if(frame%hold===0||this.holdFrame<0){const bits=2+Math.round((1-wet)*14),q=2**bits;this.held[0]=Math.round(l*q)/q;this.held[1]=Math.round(r*q)/q;this.holdFrame=frame;}l=this.held[0];r=this.held[1];}
  else if(this.line){
   const feedback=clamp(p.feedback??.35,0,.9);let delay=clamp(p.time??.25,.001,4)*this.rate;
   if(type==='FLANGER')delay=this.rate*(.002+.006*(.5+.5*Math.sin(time*2*Math.PI*.25)));
   let dl=0,dr=0;
   if(type==='REVERB'||type==='PLATE REVERB'){const scale=type==='PLATE REVERB'?.65:1;for(const [i,d]of [.0297,.0371,.0411,.0437].entries()){const t=this.rate*d*scale*(.5+(p.time||.25)*2);dl+=this.read(0,t)*(i%2?-.25:.25);dr+=this.read(1,t*1.07)*.25;}}
   else if(type==='PITCH ECHO'){const ratio=2**(clamp(p.pitch??3,-12,12)/12),grain=this.rate*.05;for(let c=0;c<2;c++){let shifted=0;for(let k=0;k<2;k++){const phase=(frame/grain+k*.5)%1,w=Math.sin(Math.PI*phase)**2;shifted+=this.read(c,delay+grain-phase*grain*(ratio-1))*w;}if(c)dr=shifted;else dl=shifted;}}
   else{dl=this.read(0,delay);dr=this.read(1,delay);}
   this.line[0][this.head]=clamp(left+dl*feedback,-4,4);this.line[1][this.head]=clamp(right+dr*feedback,-4,4);this.head=(this.head+1)%this.line[0].length;
   l=type==='FLANGER'?(left+dl)*.5:dl;r=type==='FLANGER'?(right+dr)*.5:dr;
  }
  this.out[0]=Number.isFinite(l)?left*(1-wet)+l*wet:0;this.out[1]=Number.isFinite(r)?right*(1-wet)+r*wet:0;return this.out;
 }
}
