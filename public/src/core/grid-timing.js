// Copyright (c) 2026 M3DS AI. All rights reserved. See LICENSE.
// Original S4 timing model. Audio onset/tempo detection remains a separate stage.
export class BeatGrid {
 constructor(bpm=120,offset=0){this.bpm=bpm;this.offset=offset;}
 get beatSeconds(){return 60/this.bpm;}
 positionToBeat(seconds){return(seconds-this.offset)/this.beatSeconds;}
 beatToPosition(beat){return this.offset+beat*this.beatSeconds;}
 nearestBeat(seconds){return this.beatToPosition(Math.round(this.positionToBeat(seconds)));}
 snap(seconds){return Math.max(0,this.nearestBeat(seconds));}
 barPosition(seconds){const beatIndex=Math.floor(this.positionToBeat(seconds));return{beat:((beatIndex%4)+4)%4+1,bar:Math.floor(beatIndex/4)+1,beatIndex};}
 phase(seconds){const beat=this.positionToBeat(seconds);return beat-Math.floor(beat);}
 half(){return new BeatGrid(this.bpm/2,this.offset);}
 double(){return new BeatGrid(this.bpm*2,this.offset);}
 shiftBars(bars){return new BeatGrid(this.bpm,this.offset+bars*4*this.beatSeconds);}
 toJSON(){return{bpm:this.bpm,offset:this.offset};}
}
export class TapTempo {
 constructor({window=8,minBpm=60,maxBpm=200}={}){this.taps=[];this.windowSize=window;this.minBpm=minBpm;this.maxBpm=maxBpm;}
 tap(seconds){if(this.taps.length&&seconds-this.taps.at(-1)>120/this.minBpm)this.reset();this.taps.push(seconds);while(this.taps.length>this.windowSize+1)this.taps.shift();if(this.taps.length<2)return null;const gaps=this.taps.slice(1).map((t,i)=>t-this.taps[i]).sort((a,b)=>a-b),bpm=60/gaps[Math.floor(gaps.length/2)];return bpm>=this.minBpm&&bpm<=this.maxBpm?bpm:null;}
 reset(){this.taps=[];}
}
