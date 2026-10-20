import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseRekordboxXml, exportRekordboxXml, captureFromDeck } from '../public/src/core/rekordbox.js';
import { CueBank } from '../public/src/core/hotcues.js';
let n = 0; const t = (name, fn) => { fn(); n += 1; console.log('ok', name); };
const xml = `<?xml version="1.0"?><DJ_PLAYLISTS Version="1.0.0"><PRODUCT Name="rekordbox"/><COLLECTION Entries="1">
<TRACK TrackID="7" Name="A &amp; B" Artist="X" Location="file://localhost/Music/a%20b.mp3" AverageBpm="124.00" Tonality="Am" TotalTime="300" Size="1000">
<TEMPO Inizio="0.050" Bpm="124.00" Metro="4/4" Battito="1"/>
<POSITION_MARK Name="" Type="0" Start="1.000" Num="-1"/>
<POSITION_MARK Name="Drop" Type="0" Start="32.000" Num="0" Red="40" Green="226" Blue="20"/>
</TRACK></COLLECTION><PLAYLISTS><NODE Type="0" Name="ROOT" Count="1"><NODE Type="0" Name="Gigs" Count="1"><NODE Name="Fri" Type="1" KeyType="0" Entries="1"><TRACK Key="7"/></NODE></NODE></NODE></PLAYLISTS></DJ_PLAYLISTS>`;
t('round trip keeps tracks, cues, grid and playlists', () => {
  const lib = parseRekordboxXml(xml);
  const back = parseRekordboxXml(exportRekordboxXml(lib));
  assert.equal(back.tracks[0].name, 'A & B'); assert.equal(back.tracks[0].path, lib.tracks[0].path);
  assert.equal(back.tracks[0].hotCues[0].name, 'Drop'); assert.equal(back.tracks[0].hotCues[0].color, '#28e214');
  assert.equal(back.tracks[0].memory[0].at, 1); assert.equal(back.tracks[0].tempos[0].bpm, 124);
  assert.deepEqual(back.tree, lib.tree); assert.equal(back.tracks[0].tonality, 'Am');
});
t('edits on the deck are exported (hot cue, loop, memory)', () => {
  const lib = parseRekordboxXml(xml);
  const cues = new CueBank(); cues.set(0, 32); cues.setLoop(2, { in: 60, out: 64 }); cues.names = ['Drop', null, 'Loop']; cues.colors = ['#28e214', null, '#ff0000'];
  cues.saveMemory(1); cues.saveMemory(90.5);
  captureFromDeck(lib.tracks[0], { cues });
  const out = exportRekordboxXml(lib);
  assert.match(out, /Name="Loop" Type="4" Start="60.000" End="64.000" Num="2" Red="255" Green="0" Blue="0"/);
  const back = parseRekordboxXml(out);
  assert.deepEqual(back.tracks[0].hotCues[2].loop, { in: 60, out: 64 });
  assert.deepEqual(back.tracks[0].memory.map((m) => m.at), [1, 90.5]);
});
t('escapes XML specials in names', () => {
  const lib = parseRekordboxXml(xml); lib.tracks[0].hotCues[0].name = '<"x">';
  assert.equal(parseRekordboxXml(exportRekordboxXml(lib)).tracks[0].hotCues[0].name, '<"x">');
});
console.log(n, 'passed');
