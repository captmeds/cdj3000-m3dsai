import {writeFileSync} from 'node:fs';
export function script({BeatGrid,TapTempo}){
 const out=[];
 for(const bpm of [60,90,120,127.7,200,300,0,-20])for(const offset of [-2.25,0,.175,3]){
  const g=new BeatGrid(bpm,offset);
  out.push({grid:g.toJSON(),seconds:g.beatSeconds,half:g.half().toJSON(),double:g.double().toJSON(),shift:[-2,0,1,3].map(n=>g.shiftBars(n).toJSON())});
  for(const position of [-4,-.001,0,.17,.25,.5,1,2.725,20])out.push({position,beat:g.positionToBeat(position),back:g.beatToPosition(position),nearest:g.nearestBeat(position),snap:g.snap(position),bar:g.barPosition(position),phase:g.phase(position)});
 }
 for(const options of [{},{window:3,minBpm:80,maxBpm:150},{window:1},{window:12,minBpm:40,maxBpm:250}]){
  const tap=new TapTempo(options);let now=0;
  for(const delta of [0,.5,.5,.55,.45,.5,.5,.5,.5,.5,.5,.5,2.5,.5,.4,.4,.4,.4,0,-.1,.3,.25,.2,1.1,1.9,2,2.01]){now+=delta;out.push({options,time:now,bpm:tap.tap(now),taps:tap.taps.slice()});}
  tap.reset();out.push({reset:tap.taps.slice()});
 }
 return JSON.parse(JSON.stringify(out));
}
if(process.argv[2])try{writeFileSync(new URL('./grid-timing-golden.json',import.meta.url),JSON.stringify(script(await import(process.argv[2]))));}catch(e){process.stderr.write(e.message+'\n');process.exitCode=1;}
