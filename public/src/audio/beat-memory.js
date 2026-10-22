// Copyright (c) 2026 M3DS AI. All rights reserved. See LICENSE.
// Original sample-clock delay, cross-channel echo and immutable loop capture.
const clamp=(x,a,b)=>Math.max(a,Math.min(b,Number(x)||0));
export class BeatMemoryDsp {
  constructor(rate) {
    this.rate=rate;this.size=Math.ceil(rate*4.2)+2;this.line=[new Float32Array(this.size),new Float32Array(this.size)];
    this.head=0;this.seen=0;this.frozen=false;this.cursor=0;this.output=new Float64Array(2);this.settings={type:'DELAY',seconds:.5,depth:.5,active:false};
  }
  configure(settings) {
    const old=this.settings;this.settings={...old,...settings};
    if(this.settings.type!==old.type||!this.settings.active||this.settings.active!==old.active)this.frozen=false;
    if(this.frozen&&this.settings.type==='HELIX'&&this.settings.depth<.995)this.frozen=false;
  }
  read(channel,delay) {
    let position=(this.head-delay+this.size)%this.size;const first=Math.floor(position),fraction=position-first;
    return this.line[channel][first]*(1-fraction)+this.line[channel][(first+1)%this.size]*fraction;
  }
  process(left,right) {
    const p=this.settings,frames=clamp(Math.abs(p.seconds)*this.rate,1,this.size-2),count=Math.max(1,Math.round(frames));
    const roll=p.type==='ROLL'||p.type==='TRIPLET ROLL',hold=p.active&&(roll||p.type==='HELIX'&&p.depth>=.995);
    if(hold&&!this.frozen&&this.seen>=count){this.frozen=true;this.captureStart=(this.head-count+this.size)%this.size;this.captureFrames=count;this.cursor=0;}
    if(this.frozen) {
      const whole=Math.floor(this.cursor),fraction=this.cursor-whole;
      const index=(this.captureStart+whole)%this.size,next=(this.captureStart+(whole+1)%this.captureFrames)%this.size;
      for(let channel=0;channel<2;channel++)this.output[channel]=this.line[channel][index]*(1-fraction)+this.line[channel][next]*fraction;
      this.cursor=(this.cursor+this.captureFrames/count)%this.captureFrames;return this.output;
    }
    let l=this.read(0,frames),r=this.read(1,frames),writeL=left,writeR=right;
    if(p.type==='PING PONG') {
      l=this.read(0,frames/2);r=this.read(1,frames/2);
      writeL=(left+right)*.5+r*.6;writeR=l;
    }else {
      const feedback=p.type==='ECHO'?.6:p.type==='SPIRAL'?.1+.75*clamp(p.depth,0,1):p.type==='HELIX'?.2+.78*clamp(p.depth,0,1):0;
      writeL=left+l*feedback;writeR=right+r*feedback;
      if(roll&&this.seen<count){l=left;r=right;}
    }
    this.line[0][this.head]=clamp(writeL,-8,8);this.line[1][this.head]=clamp(writeR,-8,8);
    this.head=(this.head+1)%this.size;this.seen++;
    this.output[0]=Number.isFinite(l)?l:0;this.output[1]=Number.isFinite(r)?r:0;return this.output;
  }
}
