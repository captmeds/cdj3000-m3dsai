import assert from 'node:assert/strict';
import {test} from 'node:test';
import {PreparationLibrary} from '../public/src/audio/track-preparation.js';

for (const boundary of ['read', 'audio-write', 'index-write']) {
 test(`cancel during ${boundary} preserves prior tracks without an incomplete import`, async () => {
  const library = new PreparationLibrary();
  const previous = {id:'prep:existing', name:'existing.wav', bytes:1};
  library.records = [previous];
  const rows = new Map([['prep:index', {records:[previous]}]]);
  let cancelled = false;
  const cancel = point => {
   if (point === boundary && !cancelled) { cancelled = true; library.cancel(); }
  };
  library.store = {
   async put(record) {
    rows.set(record.id, structuredClone(record));
    cancel(record.id === 'prep:index' ? 'index-write' : 'audio-write');
   },
   async delete(id) { rows.delete(id); }
  };
  library.analyse = async () => ({duration:1, bpm:120});
  const file = {name:'new.wav', size:8, lastModified:1, type:'audio/wav', async arrayBuffer() {
   cancel('read'); return new ArrayBuffer(8);
  }};
  await library.import([file]);
  assert.equal(cancelled, true);
  assert.equal(library.busy, false);
  assert.deepEqual(library.records, [previous]);
  assert.deepEqual(rows.get('prep:index').records, [previous]);
  assert.deepEqual([...rows.keys()], ['prep:index']);
 });
}
