// Copyright (c) 2026 M3DS AI. All rights reserved. See LICENSE.
import test from 'node:test';
import assert from 'node:assert/strict';
import { SetSession, filterSet, SET_SESSION_KEY } from '../public/src/ui/set-session.js';
const storage = () => ({ value: null, getItem() { return this.value; }, setItem(key, value) { assert.equal(key, SET_SESSION_KEY); this.value = value; } });
const rows = [{ rowId: 'one', name: 'Same.wav', bytes: 100, modified: 5, bpm: 124, key: '8A' }, { rowId: 'two', name: 'Same.wav', bytes: 100, modified: 5, bpm: 128, key: '9A' }, { rowId: 'unknown', name: 'Unknown' }];
test('combined BPM and key filtering excludes unknowns and retains inclusive boundaries', () => {
  const filters = { query: '', min: '124', max: '128', key: '', sort: 'BPM' };
  assert.deepEqual(filterSet(rows, filters).map(r => r.rowId), ['one', 'two']);
  filters.key = '9A'; assert.deepEqual(filterSet(rows, filters).map(r => r.rowId), ['two']);
  filters.min = filters.max = filters.key = ''; assert.equal(filterSet(rows, filters).length, 3);
  filters.min = '140'; filters.max = '120'; assert.equal(filterSet(rows, filters).length, 0);
});
test('set searching and sorting do not mutate source order or the queue', () => {
  assert.deepEqual(filterSet(rows, { query: 'same', min: '', max: '', key: '', sort: 'BPM' }).map(r => r.bpm), [124, 128]);
  assert.deepEqual(rows.map(r => r.rowId), ['one', 'two', 'unknown']);
});
test('duplicate names retain distinct queue identities; moving and removing obey boundaries', () => {
  const session = new SetSession(storage()); session.remember(rows);
  session.enqueue('one'); session.enqueue('two'); session.enqueue('one'); session.enqueue('absent');
  assert.deepEqual(session.queue, ['one', 'two']); session.move('one', -1); session.move('absent', 1); assert.deepEqual(session.queue, ['one', 'two']);
  session.move('two', -1); assert.deepEqual(session.queue, ['two', 'one']); session.remove('two'); assert.deepEqual(session.queue, ['one']);
});
test('recall restores metadata and workspace without retaining audio, file handles or playback', () => {
  const store = storage(), session = new SetSession(store);
  session.remember([{ ...rows[0], file: { secretAudio: 'bytes' }, record: { pcm: 'bytes' }, playing: true, position: 30 }]);
  session.enqueue('one'); session.update({ query: 'Same', min: '120', key: '8A', tab: 'queue', view: 'performance', dockCompact: true });
  const recalled = new SetSession(store); assert.deepEqual(recalled.queue, ['one']); assert.equal(recalled.settings.dockCompact, true); assert.equal(recalled.settings.query, 'Same');
  assert.equal(recalled.catalog[0].file, undefined); assert.equal(recalled.catalog[0].record, undefined); assert.equal(recalled.catalog[0].playing, undefined); assert.ok(!store.value.includes('secretAudio'));
});
test('missing and malformed storage cannot break preparation or replay untrusted queue items', () => {
  for (const value of ['broken json', JSON.stringify({ version: 2 }), JSON.stringify({ version: 1, catalog: rows, queue: ['one', 'one', 'injected'], settings: { view: 'autoplay', tab: 'oops', dockWide: 'yes' } })]) {
    const store = storage(); store.value = value; const session = new SetSession(store);
    assert.equal(session.settings.view, 'rig'); assert.equal(session.settings.dockWide, undefined); assert.ok(!session.queue.includes('injected'));
  }
  const unavailable = new SetSession({ getItem() { throw Error('Disabled'); }, setItem() { throw Error('Quota'); } });
  unavailable.remember(rows); unavailable.enqueue('one'); assert.deepEqual(unavailable.queue, ['one']); assert.match(unavailable.warning, /not be saved/);
});
