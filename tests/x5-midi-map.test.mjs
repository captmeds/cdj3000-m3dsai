import assert from 'node:assert/strict';
import { Rig } from '../public/src/core/rig.js';
import { MidiMapper, defaultMidiMap, validateMidiMap, MIDI_MAP_FORMAT, MIDI_MAP_ACTIONS } from '../public/src/core/midi-map.js';
let n = 0; const t = (name, fn) => { fn(); n += 1; console.log('ok', name); };
const mk = (bpm) => ({ duration: 300, bpm, gridOffset: 0, name: `t${bpm}`, artist: 'x', keySemitone: 0 });
const mem = () => { const m = new Map(); return { read: (k) => m.get(k), write: (k, v) => m.set(k, v) }; };
const setup = () => { const rig = new Rig({}); rig.decks.forEach((d) => d.loadTrack(mk(120))); return { rig, mm: new MidiMapper(rig, { store: mem() }) }; };
t('default map: note 0 ch1 plays deck 1, note 0 ch2 deck 2', () => {
  const { rig, mm } = setup(); mm.handle([0x90, 0, 127]); assert.equal(rig.deck('A').playing, true); assert.equal(rig.deck('B').playing, false);
  mm.handle([0x91, 0, 127]); assert.equal(rig.deck('B').playing, true);
});
t('note off / velocity 0 releases (CUE sampler)', () => { const { rig, mm } = setup(); mm.handle([0x90, 1, 127]); mm.handle([0x90, 1, 0]); assert.equal(rig.deck('A').playing, false); });
t('CC fader, crossfader, EQ centre detent', () => {
  const { rig, mm } = setup(); mm.handle([0xb0, 7, 0]); assert.equal(rig.mixer.channels[0].fader, 0); mm.handle([0xb0, 7, 127]); assert.equal(rig.mixer.channels[0].fader, 1);
  mm.handle([0xb0, 8, 0]); assert.equal(rig.mixer.crossfader, -1); mm.handle([0xb0, 8, 127]); assert.equal(rig.mixer.crossfader, 1);
  mm.handle([0xb0, 17, 64]); assert.equal(rig.mixer.channels[0].eq.high, 0); mm.handle([0xb0, 17, 0]); assert.equal(rig.mixer.channels[0].eq.high, -26);
});
t('learn binds the next message, replacing the old binding', () => {
  const { rig, mm } = setup(); mm.learn('ch2.fader'); const r = mm.handle([0xb5, 42, 10]); assert.equal(r.learned, 'ch2.fader');
  assert.equal(mm.keyFor('ch2.fader'), 'cc:6:42'); assert.equal(defaultMidiMap()['cc:2:7'], 'ch2.fader'); assert.equal(mm.map['cc:2:7'], undefined);
  mm.handle([0xb5, 42, 127]); assert.equal(rig.mixer.channels[1].fader, 1);
});
t('mapping persists in the store and round-trips as a file; bad files refused', () => {
  const store = mem(); const rig = new Rig({}); const a = new MidiMapper(rig, { store }); a.learn('deckA.play'); a.handle([0x9f, 99, 100]);
  const b = new MidiMapper(rig, { store }); assert.equal(b.keyFor('deckA.play'), 'note:16:99');
  const f = JSON.stringify(a.exportFile()); const c = new MidiMapper(rig, { store: mem() }); assert.equal(c.importFile(f).ok, true); assert.equal(c.keyFor('deckA.play'), 'note:16:99');
  for (const bad of ['x', '{}', JSON.stringify({ format: MIDI_MAP_FORMAT, version: 1, map: { 'note:17:1': 'deckA.play' } }), JSON.stringify({ format: MIDI_MAP_FORMAT, version: 1, map: { 'note:1:1': 'evil' } })]) assert.equal(validateMidiMap(bad).ok, false);
});
t('relative jog CC bends a playing deck', () => { const { rig, mm } = setup(); rig.deck('A').play(); mm.handle([0xb0, 16, 5]); assert.ok(rig.deck('A').playhead.bend > 0); });
t('every action has a handler', () => { for (const a of MIDI_MAP_ACTIONS) assert.ok(a.kind === 'button' ? typeof a.press === 'function' : typeof a.value === 'function', a.id); });
t('clock/sysex/other messages are ignored', () => { const { mm } = setup(); assert.equal(mm.handle([0xf8]), null); assert.equal(mm.handle([0xe0, 0, 64]), null); });
console.log(`PASS ${n} tests`);
t('MIDI CHANNEL (p.76): deck 1 set to ch 5 answers the default layout on ch 5', () => { const { rig, mm } = setup(); rig.deck('A').setMidiChannel('5'); mm.handle([0x94, 0, 127]); assert.equal(rig.deck('A').playing, true); });
