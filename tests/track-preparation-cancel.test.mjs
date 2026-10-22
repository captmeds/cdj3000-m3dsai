import test from 'node:test';
import assert from 'node:assert/strict';
import {PreparationLibrary} from '../public/src/audio/track-preparation.js';
const deferred=()=>{let resolve;const promise=new Promise(done=>resolve=done);return {promise,resolve};};
for(const phase of ['file bytes','audio write','index write'])test('preparation cancellation during '+phase+' leaves no partial or indexed audio',async()=>{
  const library=new PreparationLibrary(),gate=deferred(),started=deferred(),existing={id:'prep:existing',name:'Existing.wav',bytes:4,modified:1},rows=new Map([['prep:existing',{id:'prep:existing',bytes:new ArrayBuffer(4)}],['prep:index',{id:'prep:index',records:[existing]}]]);library.records=[existing];let held=false;
  const pause=async()=>{held=true;started.resolve();await gate.promise;};
  library.analyse=async()=>({duration:12,bpm:128});
  library.store={get:async id=>rows.get(id),delete:async id=>rows.delete(id),put:async value=>{if(!held&&(phase==='audio write'&&value.id!=='prep:index'||phase==='index write'&&value.id==='prep:index'))await pause();rows.set(value.id,structuredClone(value));}};
  const file={name:'Cancel.wav',size:4,lastModified:1,type:'audio/wav',arrayBuffer:async()=>{if(phase==='file bytes'&&!held)await pause();return new ArrayBuffer(4);}};
  const importing=library.import([file]);await started.promise;assert.equal(library.busy,true);library.cancel();gate.resolve();await importing;
  assert.equal(library.busy,false);assert.deepEqual(library.records,[existing]);assert.deepEqual(rows.get('prep:index').records,[existing]);assert.deepEqual([...rows.keys()].sort(),['prep:existing','prep:index']);
  // A cancelled operation must not poison the next legitimate import.
  await library.import([file]);assert.equal(library.records.length,2);assert.equal(rows.get('prep:index').records.length,2);assert.equal(rows.has(library.records[1].id),true);
});
