// Copyright (c) 2026 M3DS AI. All rights reserved. See LICENSE.
import test from 'node:test';
import assert from 'node:assert/strict';
import { LibraryPreview, PREVIEW_FILE_LIMIT, PREVIEW_PCM_LIMIT } from '../public/src/audio/library-preview.js';
const flush = () => new Promise(resolve => setImmediate(resolve));
function fixture() {
  const edges = [], sources = [], decoded = { length: 16000, numberOfChannels: 1, duration: 1 };
  const ctx = { state: 'running', decodes: 0,
    async decodeAudioData() { this.decodes++; return decoded; },
    createGain() { return { name: 'preview gain', gain: { value: 0 }, connect(to) { edges.push([this.name,to.name]); return to; }, disconnect() { this.disconnected=true; } }; },
    createBufferSource() { const source={ name:'preview source',connect(to){edges.push([this.name,to.name]);return to;},disconnect(){this.disconnected=true;},start(...args){this.started=args;},stop(){this.stopped=true;} };sources.push(source);return source; },
  };
  const hp = { level:.5,mix:0,monoSplit:true };
  const app = { engine:{ready:true,ctx,cueSumA:{name:'cue A'},phonesDevice:null,masterDevice:null},rig:{mixer:{headphones:{A:hp}},decks:[{playing:true,position:20,track:'keep A'},{playing:true,position:10,track:'keep B'}]},samplerRack:{patch:{poweredOff:false}},cueSetup:{setup:{active:true,mode:'split'}} };
  const file={size:1000,reads:0,async arrayBuffer(){this.reads++;return new ArrayBuffer(8);}};
  const player=new LibraryPreview(app); const play=(id='one',f=file)=>player.play({id,name:id,fileFor:()=>f});
  return {app,hp,ctx,decoded,file,player,play,edges,sources};
}

test('headphone preview refuses an unapplied route and never reads audio',async()=>{
  const f=fixture();f.app.cueSetup.setup.active=false;assert.equal(await f.play(),false);assert.match(f.player.state.message,/HEADPHONE SETUP/);assert.equal(f.file.reads,0);assert.equal(f.sources.length,0);
});
test('MASTER OFF and suspended contexts cannot start or decode a preview',async()=>{
  const f=fixture();f.app.samplerRack.patch.poweredOff=true;assert.equal(await f.play(),false);f.app.samplerRack.patch.poweredOff=false;f.ctx.state='suspended';assert.equal(await f.play(),false);assert.equal(f.ctx.decodes,0);
});
test('audition connects only to CUE, preserves both decks and limits playback duration',async()=>{
  const f=fixture(),before=structuredClone(f.app.rig.decks);f.decoded.duration=60;assert.equal(await f.play(),true);
  assert.deepEqual(f.edges,[['preview source','preview gain'],['preview gain','cue A']]);assert.deepEqual(f.sources[0].started,[0,0,30]);assert.deepEqual(f.app.rig.decks,before);
  f.player.stop();assert.equal(f.sources[0].stopped,true);assert.equal(f.sources[0].disconnected,true);assert.equal(f.player.source,null);
});
test('separate route requires distinct applied outputs and consistent mono setting',async()=>{
  const f=fixture();Object.assign(f.app.cueSetup.setup,{mode:'separate',phones:'hp'});f.hp.monoSplit=false;f.app.engine.masterDevice='speakers';f.app.engine.phonesDevice='hp';assert.equal(await f.play(),true);
  f.app.engine.phonesDevice='speakers';f.player.tick();assert.equal(f.player.source,null);assert.match(f.player.state.message,/routing changed/);
});
test('cancel during decode never starts audio after the result arrives',async()=>{
  const f=fixture();let finish;f.ctx.decodeAudioData=()=>new Promise(resolve=>finish=resolve);const pending=f.play();await flush();f.player.stop('Canceled',true);finish(f.decoded);assert.equal(await pending,false);assert.equal(f.sources.length,0);assert.equal(f.player.cache,null);
});
test('rapid selections serialize decode and only the newest selection plays',async()=>{
  const f=fixture();let finish;let count=0;f.ctx.decodeAudioData=()=>++count===1?new Promise(resolve=>finish=resolve):Promise.resolve(f.decoded);
  const one=f.play('one');await flush();const second={...f.file};const two=f.play('two',second);await flush();assert.equal(count,1);finish(f.decoded);assert.equal(await one,false);assert.equal(await two,true);assert.equal(f.sources.length,1);assert.equal(f.player.state.id,'two');assert.equal(count,2);
});
test('route changes while decoding invalidate the result without changing deck state',async()=>{
  const f=fixture();let finish;f.ctx.decodeAudioData=()=>new Promise(resolve=>finish=resolve);const pending=f.play();await flush();f.hp.monoSplit=false;finish(f.decoded);assert.equal(await pending,false);assert.equal(f.sources.length,0);assert.match(f.player.state.message,/routing changed/);
});
test('preview cache retains one file and is reusable only in the same context',async()=>{
  const f=fixture();await f.play();f.player.stop();await f.play();assert.equal(f.file.reads,1);assert.equal(f.ctx.decodes,1);
  const two={...f.file};await f.play('two',two);assert.equal(f.ctx.decodes,2);assert.equal(f.player.cache.file,two);f.player.stop('',true);assert.equal(f.player.cache,null);
});
test('file and PCM limits fail without connecting an audio source',async()=>{
  const f=fixture();f.file.size=PREVIEW_FILE_LIMIT+1;assert.equal(await f.play(),false);assert.equal(f.file.reads,0);
  f.file.size=1000;f.decoded.length=PREVIEW_PCM_LIMIT;assert.equal(await f.play(),false);assert.equal(f.sources.length,0);assert.match(f.player.state.message,/too large/);
});
test('decode failure and normal end clean up preview state',async()=>{
  const f=fixture();f.ctx.decodeAudioData=async()=>{throw Error('Bad audio');};assert.equal(await f.play(),false);assert.match(f.player.state.message,/Bad audio/);assert.equal(f.player.source,null);
  f.ctx.decodeAudioData=async()=>f.decoded;await f.play();f.sources[0].onended();assert.equal(f.player.state.status,'idle');assert.equal(f.player.source,null);
});
test('muting headphones or turning the mix fully to master stops preview',async()=>{
  for(const setting of ['level','mix']){const f=fixture();await f.play();f.hp[setting]=setting==='level'?0:1;f.player.tick();assert.equal(f.player.source,null);assert.equal(f.sources[0].stopped,true);}
});
test('scrubbing seeks only the cached CUE source and clamps track boundaries without decoding again',async()=>{
  const f=fixture();f.decoded.duration=90;f.ctx.currentTime=10;await f.play();f.ctx.currentTime=13;
  assert.equal(f.player.position,3);const before=structuredClone(f.app.rig.decks);
  assert.equal(f.player.seek(45),true);assert.deepEqual(f.sources[1].started,[0,45,30]);assert.equal(f.sources[0].stopped,true);
  assert.equal(f.ctx.decodes,1);assert.deepEqual(f.app.rig.decks,before);assert.deepEqual(f.edges.slice(-2),[['preview source','preview gain'],['preview gain','cue A']]);
  f.player.seek(500);assert.ok(f.sources[2].started[1]<90);assert.ok(f.sources[2].started[2]<.021);
  assert.equal(f.player.seek(NaN),false);f.player.stop();assert.equal(f.player.seek(20),false);assert.equal(f.sources.length,3);
});
test('a routing change during scrubbing stops CUE and cannot restart a stopped audition',async()=>{
  const f=fixture();await f.play();f.app.samplerRack.patch.poweredOff=true;
  assert.equal(f.player.seek(10),false);assert.equal(f.player.cache,null);assert.equal(f.player.source,null);
  f.app.samplerRack.patch.poweredOff=false;assert.equal(f.player.seek(10),false);assert.equal(f.sources.length,1);
});
