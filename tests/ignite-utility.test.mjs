import {test} from 'node:test';import assert from 'node:assert/strict';
import {RmxIgnite} from '../public/src/core/rmx-ignite.js';
import {IgniteDsp} from '../public/src/audio/ignite-dsp.js';
import {IgniteMidi} from '../public/src/core/ignite-midi.js';
test('utility settings validate manual ranges and roundtrip',()=>{
 const u=new RmxIgnite();assert.equal(u.setUtility('display','WHITE'),'WHITE');assert.equal(u.setUtility('display',6),undefined);assert.equal(u.setUtility('led',0),undefined);assert.equal(u.setUtility('midiChannel',16),16);assert.equal(u.setUtility('midiChannel',17),undefined);
 assert.equal(u.setUtility('analogTune','WARM'),'WARM');assert.equal(u.setUtility('analogTune','HOT'),undefined);assert.equal(u.setUtility('reference',2),2);assert.equal(u.setUtility('mixerDelaySync',false),false);assert.equal(u.setUtility('bogus',1),undefined);u.setUtility('monoOut',true);u.bpmMode='MIDI';
 const v=new RmxIgnite();v.load(u.settings());assert.deepEqual(v.utility,u.utility);assert.equal(v.bpmMode,'MIDI');
 const w=new RmxIgnite();w.load({...u.settings(),utility:{display:'X',led:9,midiChannel:0,analogTune:'?'}});assert.equal(w.utility.display,5);assert.equal(w.utility.led,3);assert.equal(w.utility.midiChannel,1);assert.equal(w.utility.analogTune,'NEUTRAL');
});
test('AUTO REF. PLAYER prefers a playing reference deck only in AUTO',()=>{
 const u=new RmxIgnite();u.setUtility('reference',2);u.feed(120,undefined,0,[{playing:true,bpm:100},{playing:true,bpm:128}]);assert.equal(u.bpm,128);
 u.feed(120,undefined,1,[{playing:true,bpm:100},{playing:false,bpm:90}]);assert.equal(u.bpm,120);u.bpmMode='TAP';u.feed(150,undefined,2,[null,{playing:true,bpm:140}]);assert.equal(u.bpm,120);
});
test('DSP mono input/output and analog tune stay finite; neutral stereo untouched',()=>{
 const n=256,input=[Float32Array.from({length:n},(_,i)=>Math.sin(i*.3)*.4),new Float32Array(n)],out=()=>[new Float32Array(n),new Float32Array(n)];
 const mono=new IgniteDsp(8000);mono.setState({utility:{monoIn:true}});const a=out();mono.process(input,[],a);for(let i=0;i<n;i++){assert.ok(Math.abs(a[0][i]-input[0][i]/2)<1e-6);assert.ok(Math.abs(a[1][i]-input[0][i]/2)<1e-6);}
 const mo=new IgniteDsp(8000);mo.setState({utility:{monoOut:true}});const b=out();mo.process(input,[],b);for(let i=0;i<n;i++)assert.equal(b[0][i],b[1][i]);
 for(const t of ['WARM','COOL']){const d=new IgniteDsp(8000);d.setState({utility:{analogTune:t}});const c=out();d.process(input,[],c);assert.ok(c.every(ch=>ch.every(Number.isFinite)));assert.ok(c[0].some((x,i)=>Math.abs(x-input[0][i])>1e-4));}
 const neutral=new IgniteDsp(8000);const c=out();neutral.process(input,[],c);for(let i=0;i<n;i++)assert.ok(Math.abs(c[0][i]-input[0][i])<1e-6);
});
test('MIDI: channel-filtered pads/rolls and external clock in MIDI tempo mode',()=>{
 const events=[],u=new RmxIgnite({onEvent:e=>events.push(e)}),m=new IgniteMidi(u);u.setUtility('midiChannel',3);
 assert.equal(m.handle([0x90,37,100]),false);assert.equal(events.length,0);assert.equal(m.handle([0x92,37,100]),true);assert.equal(events.at(-1).slot,'ignite-1');
 assert.equal(m.handle([0x92,49,100]),true);assert.ok(u.rolls.size+u.heldRolls.size>0);m.handle([0x82,49,0]);
 assert.equal(m.handle([0xf8],0),false);u.bpmMode='MIDI';const step=60000/(125*24);for(let k=0;k<60;k++)m.handle([0xf8],k*step);assert.equal(u.bpm,125);assert.equal(u.midiWaiting,false);
});
