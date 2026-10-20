import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parseRekordboxXml, flattenPlaylists, matchFiles, gridFromTempos, tonalityToCamelot, decodeLocation, applyToDeck, mediaEntryFor, VariableBeatGrid } from '../public/src/core/rekordbox.js';
import { Rig } from '../public/src/core/rig.js';
import { keySemitone } from '../public/src/core/media.js';

const xml = readFileSync(fileURLToPath(new URL('./fixtures/sample-rekordbox.xml', import.meta.url)), 'utf8');
const lib = parseRekordboxXml(xml);
let n = 0; const t = (name, fn) => { fn(); n += 1; console.log('ok', name); };

t('tracks and metadata', () => {
  assert.equal(lib.tracks.length, 3);
  const a = lib.tracks[0];
  assert.equal(a.name, 'Deep & Low'); assert.equal(a.artist, 'Ana'); assert.equal(a.album, 'EP1'); assert.equal(a.genre, 'House');
  assert.equal(a.bpm, 124); assert.equal(a.key, '8A'); assert.equal(a.rating, 4); assert.equal(a.color, 'RED');
  assert.equal(a.comments, 'opener'); assert.deepEqual(a.myTags, ['Warm', 'Vocal']);
  assert.equal(a.path, '/Users/dj/Music/House/Deep & Low.mp3');
  assert.equal(lib.tracks[1].color, 'AQUA'); assert.equal(lib.tracks[1].rating, 1);
});
t('locations', () => {
  assert.equal(decodeLocation('file://localhost/D:/Sets/Live%20Drums.wav'), 'D:/Sets/Live Drums.wav');
});
t('keys to Camelot match the display wheel', () => {
  assert.equal(tonalityToCamelot('Am'), '8A'); assert.equal(tonalityToCamelot('C'), '8B');
  assert.equal(tonalityToCamelot('F#'), '2B'); assert.equal(tonalityToCamelot('Ebm'), '2A');
  for (const [k, s] of [['Am', 9], ['C', 0], ['F#', 6], ['Ebm', 3]]) assert.equal(keySemitone(tonalityToCamelot(k)), s);
});
t('hot cues A-H, memory cues, loops, names, colours', () => {
  const a = lib.tracks[0];
  assert.equal(a.hotCues[0].at, 31.088); assert.equal(a.hotCues[0].name, 'Drop'); assert.equal(a.hotCues[0].color, '#28e214');
  assert.deepEqual(a.hotCues[1].loop, { in: 62.056, out: 77.54 });
  assert.equal(a.hotCues[7].name, 'Outro'); assert.equal(a.hotCues[2], null);
  assert.equal(a.memory.length, 2); assert.equal(a.memory[0].at, 0.12); assert.deepEqual(a.memory[1].loop, { in: 93, out: 96.871 });
});
t('playlist tree and folders', () => {
  const lists = flattenPlaylists(lib.tree);
  assert.deepEqual(lists.map((l) => l.name), ['Gigs / Friday', 'By path']);
  assert.deepEqual(lists[0].trackIds, ['102', '101']);
  assert.deepEqual(lists[1].trackIds, ['103']);
});
t('constant grid', () => {
  const g = gridFromTempos(lib.tracks[0].tempos);
  assert.equal(g.bpm, 124); assert.equal(g.offset, 0.12);
  assert.ok(Math.abs(g.positionToBeat(0.12 + 60 / 124 * 4) - 4) < 1e-9);
});
t('variable tempo grid', () => {
  const g = gridFromTempos(lib.tracks[1].tempos);
  assert.ok(g instanceof VariableBeatGrid); assert.ok(g.variable);
  // 98 BPM from 0.5 s to 10.296 s is 16 beats; then 102 BPM.
  assert.ok(Math.abs(g.positionToBeat(10.296) - 16) < 1e-3);
  assert.ok(Math.abs(g.positionToBeat(10.296 + 60 / 102) - 17) < 1e-3);
  assert.ok(Math.abs(g.beatToPosition(17) - (10.296 + 60 / 102)) < 1e-3);
  assert.equal(g.bpmAt(5), 98); assert.equal(g.bpmAt(20), 102);
  assert.ok(Math.abs(g.phase(10.296 + 30 / 102) - 0.5) < 1e-3);
});
t('unanalysed track has no grid', () => { assert.equal(gridFromTempos(lib.tracks[2].tempos), null); });
t('file matching: path tail, then name+size', () => {
  const files = [
    { path: 'House/Deep & Low.mp3', name: 'Deep & Low.mp3', size: 1 },
    { path: 'elsewhere/Live Drums.wav', name: 'Live Drums.wav', size: 50000000 },
    { path: 'x.flac', name: 'x.flac', size: 999 },
    { path: 'other/x.flac', name: 'x.flac', size: 123 },
  ];
  const m = matchFiles(lib.tracks, files);
  assert.equal(m.get('101'), files[0]);
  assert.equal(m.get('102'), files[1]);
  assert.equal(m.get('103'), files[2]); // path tail "x.flac" wins over name+size
  assert.equal(matchFiles(lib.tracks, [{ path: 'Live Drums.wav', name: 'Live Drums.wav', size: 1 }]).size, 1); // path tail
  assert.equal(matchFiles(lib.tracks, [{ path: 'q/Live Drums.wav', name: 'Live Drums.wav', size: 7 }]).size, 0);
});
t('browse entry carries filter fields', () => {
  const rig = new Rig({});
  const entry = rig.decks[0].media.push(mediaEntryFor(lib.tracks[0]));
  assert.equal(entry.rb, '101'); assert.equal(entry.rating, 4); assert.equal(entry.color, 'RED');
  assert.deepEqual(entry.myTags, ['WARM', 'VOCAL']); assert.equal(entry.key, '8A');
});
t('apply to a loaded deck: grid, hot cues, memory, loops', () => {
  const rig = new Rig({});
  const deck = rig.decks[0];
  deck.loadTrack({ duration: 300, bpm: 120, gridOffset: 0, name: 'Deep & Low', artist: 'Ana', keySemitone: 9 });
  applyToDeck(deck, lib.tracks[0]);
  assert.equal(deck.grid.bpm, 124); assert.equal(deck.grid.offset, 0.12);
  assert.equal(deck.cues.at(0), 31.088); assert.ok(deck.cues.isLoop(1)); assert.equal(deck.cues.at(7), 250);
  assert.equal(deck.cues.memory.length, 2); assert.equal(deck.cuePoint, 0.12);
  assert.equal(deck.track.key, '8A'); assert.equal(deck.track.keySemitone, 9);
  // sync still works on the imported grid
  const b = rig.decks[1]; b.loadTrack({ duration: 300, bpm: 126, gridOffset: 0, name: 'b', artist: 'b', keySemitone: 0 });
  rig.setMaster('B');
  assert.equal(rig.pressSync('A').on, true); assert.ok(Math.abs(deck.bpm - 126) < 0.05);
});
t('hot cue colours/names: drawn colour and HOT CUE COLOR ON light (p.58)', () => {
  const rig = new Rig({}); const deck = rig.decks[0];
  deck.loadTrack({ duration: 300, bpm: 120, gridOffset: 0, name: 'n', artist: 'a', keySemitone: 0 });
  applyToDeck(deck, lib.tracks[0]);
  assert.equal(deck.cues.colorFor(0), '#28e214'); assert.equal(deck.cues.nameFor(0), 'Drop');
  assert.equal(deck.cues.lightFor(0), '#00e07a'); // OFF: green for a cue point
  deck.cues.setColorSetting('ON');
  assert.equal(deck.cues.lightFor(0), '#28e214'); assert.equal(deck.cues.lightFor(1), '#ffa000'); // loop stays orange
  deck.loadTrack({ duration: 300, bpm: 120, gridOffset: 0, name: 'o', artist: 'a', keySemitone: 0 });
  assert.equal(deck.cues.nameFor(0), '');
});
t('rejects non-rekordbox XML', () => { assert.throws(() => parseRekordboxXml('<foo/>'), /DJ_PLAYLISTS/); });
console.log(`PASS ${n} tests`);
