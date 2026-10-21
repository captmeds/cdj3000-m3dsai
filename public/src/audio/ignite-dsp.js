// Copyright (c) 2026 M3DS AI. All rights reserved. See LICENSE.
// Original browser DSP adaptation of RMX-IGNITE DRI2033-A p24-44.
// Band crossovers and reverb/rhythm/stretch algorithms are M3DS designs, not hardware replicas.
const limit=(v,a,b,d=0)=>Number.isFinite(v)?Math.max(a,Math.min(b,v)):d;
export class IgniteDsp {
  constructor(rate=48000){
    this.rate=rate;this.size=Math.ceil(rate*4)+2;this.pos=0;this.state={bpm:120,echoBeat:0.25,inputFx:true,samplerFx:true,bypass:false,leverFx:null,isolateFx:null,levers:{},isolate:{},leverSub:0.5,isolateSub:0.5,releasing:false,releaseMode:'DRY',colorFx:'DECAY',color:0,phaseOffset:0};
    this.lp=Array.from({length:2},()=>[0,0]);this.filters=Array.from({length:2},()=>[0,0,0]);
    this.hist=Array.from({length:2},()=>Array.from({length:3},()=>new Float32Array(this.size)));
    this.iso=Array.from({length:2},()=>Array.from({length:3},()=>new Float32Array(this.size)));
    this.fx=Array.from({length:2},()=>Array.from({length:3},()=>new Float32Array(this.size)));
    this.tail=Array.from({length:2},()=>new Float32Array(this.size));this.sampleHist=Array.from({length:2},()=>new Float32Array(this.size));this.sampleLp=[0,0];
    this.releaseWas=false;this.releaseAge=0;
  }
  setState(s){this.state={...this.state,...s,levers:{...(s.levers||this.state.levers)},isolate:{...(s.isolate||this.state.isolate)}};}
  read(buf,delay){const p=(this.pos-limit(delay,1,this.size-2,1)+this.size)%this.size;const a=Math.floor(p),f=p-a;return buf[a]*(1-f)+buf[(a+1)%this.size]*f;}
  verb(buf,scale){return (this.read(buf,this.rate*0.043*scale)+this.read(buf,this.rate*0.071*scale)*0.7+this.read(buf,this.rate*0.113*scale)*0.5)/2.2;}
  process(input,sampler,output,frame=0){
    const u=this.state.utility||{};
    if(u.monoIn&&input.length>1){const n=input[0].length;if(!this.monoBuf||this.monoBuf.length!==n)this.monoBuf=new Float32Array(n);for(let i=0;i<n;i++)this.monoBuf[i]=(input[0][i]+input[1][i])*0.5;input=[this.monoBuf,this.monoBuf];}
    this.core(input,sampler,output,frame);
    const tune=u.analogTune==='WARM'?1:u.analogTune==='COOL'?-1:0;
    if(tune){const a=1-Math.exp(-2*Math.PI*800/this.rate);this.tilt||=[0,0];for(let ch=0;ch<output.length;ch++){const o=output[ch];let lp=this.tilt[Math.min(ch,1)];for(let i=0;i<o.length;i++){lp+=a*(o[i]-lp);const hp=o[i]-lp;o[i]=lp*(1+0.12*tune)+hp*(1-0.12*tune);}this.tilt[Math.min(ch,1)]=lp;}}
    if(u.monoOut&&output.length>1){const l=output[0],r=output[1];for(let i=0;i<l.length;i++){const m=(l[i]+r[i])*0.5;l[i]=m;r[i]=m;}}
  }
  core(input,sampler,output,frame=0){
    const s=this.state,bpm=limit(s.bpm,20,300,120),beatFrames=this.rate*60/bpm,delay=beatFrames*limit(s.echoBeat,1/16,1,0.25);
    const a1=1-Math.exp(-2*Math.PI*400/this.rate),a2=1-Math.exp(-2*Math.PI*2500/this.rate);
    const sub=limit(s.leverSub,0,1,0.5),isub=limit(s.isolateSub,0,1,0.5),color=limit(s.color,-1,1);
    const keys=['LOW','MID','HI'];const active=keys.map(k=>s.levers[k]==='ON'||s.levers[k]==='HOLD');const solo=s.leverFx==='SOLO'&&active.some(Boolean);
    if(s.releasing&&!this.releaseWas)this.releaseAge=0;this.releaseWas=!!s.releasing;
    for(let i=0;i<(output[0]?.length||0);i++){
      const beat=(frame+i)/beatFrames+limit(s.phaseOffset,-1e8,1e8);const fraction=((beat%1)+1)%1;
      for(let ch=0;ch<output.length;ch++){
        const c=Math.min(ch,1);const raw=limit(input[c]?.[i]??input[0]?.[i]??0,-16,16),sample=limit(sampler[c]?.[i]??sampler[0]?.[i]??0,-16,16);
        let smp=sample;const sh=this.sampleHist[c];
        if(s.colorFx==='ECHO'&&color){const echo=this.read(sh,delay);smp+=echo*Math.abs(color);sh[this.pos]=sample+echo*Math.abs(color)*0.7;}
        else if(s.colorFx==='SPACE'&&color){const reverb=this.verb(sh,0.5+Math.abs(color)*3);smp+=reverb*Math.abs(color);sh[this.pos]=sample+reverb*0.6;}
        else {sh[this.pos]=sample;if(s.colorFx==='FILTER'&&color){const hz=color<0?20000*2**(color*9):30*2**(color*9);const alpha=1-Math.exp(-2*Math.PI*Math.min(this.rate*0.45,hz)/this.rate);this.sampleLp[c]+=alpha*(sample-this.sampleLp[c]);smp=color<0?this.sampleLp[c]:sample-this.sampleLp[c];}}
        const routed=(s.inputFx?raw:0)+(s.samplerFx?smp:0),excluded=(s.inputFx?0:raw)+(s.samplerFx?0:smp);
        this.lp[c][0]+=a1*(routed-this.lp[c][0]);this.lp[c][1]+=a2*(routed-this.lp[c][1]);const low=this.lp[c][0],mid=this.lp[c][1]-low,high=routed-this.lp[c][1];
        let sum=0;
        for(let band=0;band<3;band++){
          const x=band===0?low:band===1?mid:high,knob=limit(s.isolate[keys[band]],-1,1),amount=Math.abs(knob);let y=x;const hist=this.hist[c][band],iso=this.iso[c][band],fx=this.fx[c][band];hist[this.pos]=x;
          if(s.isolateFx&&knob){
            if(['TAPE ECHO','REVERB'].includes(s.isolateFx)){const wet=s.isolateFx==='REVERB'?this.verb(iso,0.4+isub*3):this.read(iso,delay*(1+Math.sin(beat*0.3)*0.001));iso[this.pos]=Math.tanh(x+wet*(0.1+isub*0.82));y=knob<0?x*(1+knob):x+wet*knob;}
            else if(s.isolateFx==='DRIVE'){const drive=1+amount*(2+isub*20);y=knob<0?x*(1+knob):Math.tanh(x*drive)/Math.sqrt(drive);}
            else if(s.isolateFx==='FILTER'){const hz=knob<0?18000*2**(-amount*9):25*2**(amount*9);const alpha=1-Math.exp(-2*Math.PI*Math.min(this.rate*0.45,hz)/this.rate);this.filters[c][band]+=alpha*(x-this.filters[c][band]);y=knob<0?this.filters[c][band]:x-this.filters[c][band];}
            else if(s.isolateFx==='DUCKER'){const shape=0.3+isub*4;const env=Math.pow(knob<0?fraction:1-fraction,shape);y=x*(1-amount+amount*env);}
            else if(s.isolateFx==='RHYTHM'){const segment=Math.floor(((beat%4+4)%4)*4);const jump=((segment*(knob>0?5:3))%16)/4;y=x*(1-amount)+this.read(hist,Math.max(1,(jump+0.25)*beatFrames))*amount;}
          }else iso[this.pos]=x;
          const echo=this.read(fx,delay);fx[this.pos]=y+(s.leverFx==='ECHO'?echo*(0.2+sub*0.65):0);
          if(solo&&!active[band])y=y*(1-sub)+echo*sub*0.5;
          else if(active[band]&&s.leverFx){
            let wet=y;
            if(s.leverFx==='ECHO')wet=y+echo;
            else if(s.leverFx==='REVERB')wet=y+this.verb(fx,1+sub*2);
            else if(s.leverFx==='JUGGLE')wet=this.read(fx,beatFrames/2);
            else if(s.leverFx==='REVERSE')wet=this.read(hist,(fraction*2+1)*beatFrames);
            else if(s.leverFx==='STRETCH')wet=this.read(hist,(1+((beat%4+4)%4)*(1-sub*0.9))*beatFrames);
            if(s.leverFx!=='SOLO')y=s.leverFx==='STRETCH'?wet:y*(1-sub)+wet*sub;
          }
          sum+=y;
        }
        const tail=this.tail[c];let out=sum+excluded;
        if(s.releasing){const echo=this.read(tail,delay);tail[this.pos]=echo*0.65;out=(s.releaseMode==='MUTE'?0:raw)+echo*Math.exp(-this.releaseAge/(this.rate*4));}
        else tail[this.pos]=sum;
        output[ch][i]=s.bypass?raw+sample:limit(out,-16,16);
      }
      this.pos=(this.pos+1)%this.size;if(s.releasing)this.releaseAge++;
    }
  }
}
