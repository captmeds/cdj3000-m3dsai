// Copyright (c) 2026 M3DS AI. All rights reserved. See LICENSE.
// Original block player. See docs/rewrite-engine.md for specification and evidence.
const BLOCK = 32768;
const modulo = (value, length) => ((value % length) + length) % length;
class DeckProcessor extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    const controls = [ ['rate', 0, -8, 8], ['pitchShift', 1, .25, 4], ['level', 1, 0, 2] ];
    return controls.map(([name, defaultValue, minValue, maxValue]) => ({
      name, defaultValue, minValue, maxValue, automationRate: 'k-rate',
    }));
  }
  constructor(options = {}) {
    super();this.stores=new Map();this.trackId=null;this.position=0;this.length=0;this.trackRate=sampleRate;this.channelCount=0;
    this.loop=null;this.seq=0;this.underruns=0;this.fade=0;this.rate=0;this.reportCountdown=0;this.monitor=null;this.grains=[];this.grainClock=0;
    this.port.onmessage=event=>this.onMessage(event.data);
    for(const message of options.processorOptions?.messages||[])this.onMessage(message);
  }
  onMessage(message) {
    if(!message)return;
    if(message.type==='feed') {message.port.onmessage=event=>this.onMessage(event.data);message.port.start?.();message.port.postMessage({type:'pong'});return;}
    if(message.type==='blocks') {
      let store=this.stores.get(message.id);if(!store){store=new Map();this.stores.set(message.id,store);}
      message.list.forEach((block,index)=>{if(block)store.set(message.first+index,block instanceof Int16Array?block:new Int16Array(block));});return;
    }
    if(message.type==='forget'){this.stores.delete(message.id);return;}
    if(message.type==='drop'){const store=this.stores.get(message.id);for(const index of message.blocks||[])store?.delete(index);return;}
    if(message.type==='select') {
      this.trackId=message.id;this.length=message.frames||0;this.trackRate=message.rate||sampleRate;this.channelCount=message.channels||0;this.loop=null;this.fade=0;
      this.jump(message);return;
    }
    if(message.type==='position'){this.jump(message);return;}
    if(message.type==='loop'){this.loop=message.loop;return;}
    if(message.type==='monitor'||message.type==='touchCue') {
      const data=message.monitor??message;this.monitor=data.active===false||message.monitor===null?null:{position:(data.seconds??data.position??0)*this.trackRate,rate:data.rate??1,fade:0};
    }
  }
  jump(message) {
    // Port callbacks may run between render quanta. Anchor a command when its
    // first samples are rendered, using that quantum's clock, not the callback's.
    this.pendingJump=message;
  }
  applyJump() {
    const message=this.pendingJump;if(!message)return;
    this.pendingJump=null;this.seq=message.seq??this.seq;
    if(message.type==='position'&&this.fade>0&&Math.abs(this.rate)>1e-5)
      this.seekTail={position:this.position,step:this.rate*this.trackRate/sampleRate,age:0,duration:Math.max(1,Math.round(sampleRate*.004))};
    else this.seekTail=null;
    this.position=((message.seconds||0)+(currentTime-(message.at??currentTime))*(message.speed||0))*this.trackRate;
    this.grains=[];this.grainClock=0;
  }
  wrap(position) {
    if(this.loop&&this.loop.out>this.loop.in){const start=this.loop.in*this.trackRate,end=this.loop.out*this.trackRate;if(position>=end||position<start)return start+modulo(position-start,end-start);}
    return position;
  }
  frame(position,channel) {
    const index=Math.floor(this.wrap(position));if(index<0||index>=this.length)return 0;
    const block=this.stores.get(this.trackId)?.get(Math.floor(index/BLOCK));
    if(!block){this.missing=true;return 0;}
    return block[(index%BLOCK)*this.channelCount+Math.min(channel,this.channelCount-1)]/32768||0;
  }
  read(position,channel) {
    // Cubic Hermite interpolation has a continuous slope at integer read positions.
    const n=Math.floor(position),x=position-n,a=this.frame(n-1,channel),b=this.frame(n,channel),c=this.frame(n+1,channel),d=this.frame(n+2,channel);
    return b+.5*x*(c-a+x*(2*a-5*b+4*c-d+x*(3*(b-c)+d-a)));
  }
  spawnGrain(readStep) {
    const duration=Math.round(sampleRate*.04);let start=this.position;
    const previous=this.grains.at(-1);
    if(previous) {
      // Correlate a short overlap to avoid imposing an unrelated waveform phase.
      let best=-Infinity,bestOffset=0;
      const offsets=[0];for(let distance=4;distance<=96;distance+=4)offsets.push(-distance,distance);
      for(const offset of offsets){let dot=0,aa=0,bb=0;for(let i=0;i<64;i+=4){const a=this.read(previous.start+(previous.age+i)*previous.step,0),b=this.read(start+offset+i*readStep,0);dot+=a*b;aa+=a*a;bb+=b*b;}
        // Silence has no phase to align. Ties retain the nearest nominal cursor.
        if(aa<1e-8||bb<1e-8)continue;
        const score=dot/Math.sqrt(aa*bb);if(score>best+1e-9){best=score;bestOffset=offset;}}
      start+=bestOffset;
    }
    this.grains.push({start,step:readStep,age:0,duration});
  }
  process(inputs,outputs,parameters) {
    this.applyJump();
    const playback=outputs[0],monitor=outputs[1];if(!playback?.[0])return true;
    const count=playback[0].length,rate=parameters.rate?.[0]||0,pitch=parameters.pitchShift?.[0]||1,level=parameters.level?.[0]??1;
    this.rate=rate;this.missing=false;const step=rate*this.trackRate/sampleRate;
    const stretch=Math.abs(rate)>1e-5&&Math.abs(pitch-1)>1e-4;
    if(!stretch)this.grains=[];
    for(let i=0;i<count;i++) {
      this.fade=Math.max(0,Math.min(1,this.fade+(Math.abs(rate)>1e-5?1:-1)/(sampleRate*.004)));
      if(stretch&&this.grainClock<=0){this.spawnGrain(rate*pitch*this.trackRate/sampleRate);this.grainClock=Math.round(sampleRate*.02);}
      for(let channel=0;channel<playback.length;channel++) {
        let value=0;
        if(stretch){let weight=0;for(const grain of this.grains){const w=Math.sin(Math.PI*grain.age/grain.duration)**2;value+=w*this.read(grain.start+grain.age*grain.step,channel);weight+=w;}if(weight>1e-6)value/=weight;}
        else value=this.read(this.position,channel);
        if(this.seekTail){const tail=this.seekTail,weight=.5-.5*Math.cos(Math.PI*Math.min(1,tail.age/tail.duration));value=this.read(tail.position,channel)*(1-weight)+value*weight;}
        playback[channel][i]=value*this.fade*level;
      }
      if(stretch){for(const grain of this.grains)grain.age++;this.grains=this.grains.filter(grain=>grain.age<grain.duration);this.grainClock--;}
      if(this.seekTail){this.seekTail.position+=this.seekTail.step;if(++this.seekTail.age>=this.seekTail.duration)this.seekTail=null;}
      this.position=this.wrap(this.position+step);
      if(this.monitor&&monitor){const state=this.monitor;state.fade=Math.min(1,state.fade+1/(sampleRate*.004));for(let channel=0;channel<monitor.length;channel++)monitor[channel][i]=this.read(state.position,channel)*state.fade;state.position=this.wrap(state.position+state.rate*this.trackRate/sampleRate);}
    }
    if(this.missing)this.underruns++;
    if(this.reportCountdown<=0){let residentBytes=0;for(const store of this.stores.values())for(const block of store.values())residentBytes+=block.byteLength;this.port.postMessage({type:'position',seconds:this.position/this.trackRate,rate,seq:this.seq,at:currentTime+count/sampleRate,underruns:this.underruns,residentBytes});this.reportCountdown=Math.round(sampleRate*.05);}
    this.reportCountdown-=count;return true;
  }
}
registerProcessor('deck-processor',DeckProcessor);
