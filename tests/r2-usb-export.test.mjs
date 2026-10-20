import assert from 'node:assert/strict';
import { makePdb, makeAnlz } from './fixtures/make-export.mjs';
import { parsePdb, readDeviceString } from '../public/src/core/pdb.js';
import { parseAnlz, beatsToTempos } from '../public/src/core/anlz.js';
import { libraryFromExport } from '../public/src/core/usb-export.js';
let n = 0; const tests = []; const t = (name, fn) => tests.push([name, fn]);
const DAT = '/PIONEER/USBANLZ/P000/00000001/ANLZ0000.DAT';
const spec = {
  tracks: [
    { id: 1, title: 'E2E Kick', filePath: '/Contents/e2e-kick.wav', analyzePath: DAT, bpm: 120, artistId: 5, keyId: 2, duration: 10, rating: 4, colorId: 3, size: 1234 },
    ...Array.from({ length: 20 }, (_, i) => ({ id: 100 + i, title: `Filler ${i}`, filePath: `/Contents/f${i}.mp3`, analyzePath: '', bpm: 125 })),
    { id: 2, title: 'Café ünïcode', filePath: '/Contents/cafe.mp3', analyzePath: '', bpm: 99.5, wide: true },
  ],
  artists: [{ id: 5, name: 'Tester' }], keys: [{ id: 2, name: 'Am' }],
  tree: [{ id: 10, parentId: 0, name: 'Gigs', folder: true, sort: 0 }, { id: 11, parentId: 10, name: 'Friday', sort: 0 }, { id: 12, parentId: 0, name: 'Top', sort: 1 }],
  entries: [{ index: 1, trackId: 2, playlistId: 11 }, { index: 0, trackId: 1, playlistId: 11 }, { index: 0, trackId: 1, playlistId: 12 }],
};
const cues = [{ hot: 0, ms: 120 }, { hot: 1, ms: 4000, name: 'Drop', rgb: [0x28, 0xe2, 0x14] }, { hot: 3, ms: 8000, loopMs: 10000, name: 'Lp' }];
const beats = [{ beat: 1, bpm: 120, ms: 50 }, { beat: 2, bpm: 120, ms: 550 }, { beat: 3, bpm: 124, ms: 1050 }];
const files = { [DAT]: makeAnlz({ beats, cues, path: '/Contents/e2e-kick.wav' }), [DAT.replace('.DAT', '.EXT')]: makeAnlz({ cues, ext: true }) };
t('short and wide DeviceSQL strings', () => {
  const v = new DataView(Uint8Array.from([0x0d, 0x41, 0x42, 0x43, 0x44, 0x45]).buffer); assert.equal(readDeviceString(v, 0), 'ABCDE');
});
t('pdb: tracks across two row groups and two pages, joins, tree, entries', () => {
  const pdb = parsePdb(makePdb(spec));
  assert.equal(pdb.tracks.length, 22);
  const k = pdb.tracks.find((x) => x.id === '1');
  assert.equal(k.title, 'E2E Kick'); assert.equal(k.artist, 'Tester'); assert.equal(k.key, 'Am'); assert.equal(k.bpm, 120); assert.equal(k.filePath, '/Contents/e2e-kick.wav'); assert.equal(k.rating, 4);
  assert.equal(pdb.tracks.find((x) => x.id === '2').title, 'Café ünïcode');
  assert.equal(pdb.tree.length, 3); assert.equal(pdb.entries.length, 3);
});
t('anlz: beat grid, PCOB, PCO2 names/colours, path', () => {
  const dat = parseAnlz(files[DAT]); const ext = parseAnlz(files[DAT.replace('.DAT', '.EXT')]);
  assert.equal(dat.beats.length, 3); assert.equal(dat.path, '/Contents/e2e-kick.wav'); assert.equal(dat.cues.length, 3);
  const drop = ext.extCues.find((c) => c.hotCue === 1); assert.equal(drop.name, 'Drop'); assert.equal(drop.color, '#28e214');
  assert.deepEqual(beatsToTempos(dat.beats).map((x) => x.bpm), [120, 124]);
});
t('library: same shape as the XML import, folders, ordered playlists, cues', async () => {
  const lib = await libraryFromExport(makePdb(spec), async (p) => files[p] || null);
  const k = lib.tracks.find((x) => x.id === '1');
  assert.equal(k.key, '8A'); assert.equal(k.hotCues[0].name, 'Drop'); assert.equal(k.hotCues[0].at, 4); assert.equal(k.hotCues[0].color, '#28e214');
  assert.deepEqual(k.hotCues[2].loop, { in: 8, out: 10 }); assert.equal(k.memory[0].at, 0.12); assert.equal(k.tempos[0].inizio, 0.05);
  assert.equal(lib.tree.children[0].type, 'folder'); assert.equal(lib.tree.children[0].children[0].name, 'Friday');
  assert.deepEqual(lib.tree.children[0].children[0].trackIds, ['1', '2']); assert.equal(lib.tree.children[1].name, 'Top');
});
t('not a pdb / not an anlz', () => { assert.throws(() => parsePdb(new Uint8Array(64).fill(1).buffer)); assert.throws(() => parseAnlz(new Uint8Array(16))); });
for (const [name, fn] of tests) { await fn(); n += 1; console.log('ok', name); }
console.log(n, 'passed');
