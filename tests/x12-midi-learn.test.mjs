import assert from 'node:assert/strict';
import { MidiLearn, parseMidi, relativeDelta, detectCcMode, validateMidiLearn, MIDI_LEARN_FORMAT } from '../public/src/core/midi-learn.js';
let n = 0; const t = (name, fn) => { fn(); n += 1; console.log('ok', name); };
const mem = () => { const m = new Map(); return { read: (k) => m.get(k), write: (k, v) => m.set(k, JSON.parse(JSON.stringify(v))) }; };
const fader = (v = 0.5) => ({ kind: 'fader', v, get norm() { return this.v; }, setNorm(x) { this.v = x; } });
const button = () => ({ kind: 'button', log: [], press() { this.log.push('down'); }, release() { this.log.push('up'); } });
const jog = () => ({ kind: 'jog', steps: 0, nudge(s) { this.steps += s; } });
const rig = () => { const h = { f: fader(0), b: button(), j: jog(), k: fader(0.5) }; return { h, ml: new MidiLearn({ store: mem(), resolve: (id) => h[id] || null }) }; };
const learn = (ml, id, data, dev = 'X') => { ml.setActive(true); ml.select(id); const r = ml.handle(data, dev); ml.setActive(false); return r; };
t('parse note/cc/pb and labels', () => {
  assert.equal(parseMidi([0x90, 36, 100]).label, 'NOTE 36 ch1'); assert.equal(parseMidi([0xb6, 7, 1]).label, 'CC 7 ch7');
  assert.equal(parseMidi([0xe0, 0x7f, 0x7f]).value, 16383); assert.equal(parseMidi([0xf8]), null);
});
t('relative decoding: 1/127 and 63/65', () => { assert.equal(relativeDelta(1), 1); assert.equal(relativeDelta(127), -1); assert.equal(relativeDelta(65), 1); assert.equal(relativeDelta(63), -1); assert.equal(relativeDelta(64), 0); });
t('cc mode detection', () => { assert.equal(detectCcMode([40, 41, 42]), 'absolute'); assert.equal(detectCcMode([1, 1]), 'relative'); assert.equal(detectCcMode([65, 65]), 'relative'); assert.equal(detectCcMode([1, 127]), 'relative'); assert.equal(detectCcMode([5]), null); });
t('note learns as a button: press/release', () => { const { h, ml } = rig(); const r = learn(ml, 'b', [0x90, 36, 127]); assert.equal(r.mode, 'button'); assert.equal(ml.labelFor('b'), 'NOTE 36 ch1'); ml.handle([0x90, 36, 100], 'X'); ml.handle([0x80, 36, 0], 'X'); assert.deepEqual(h.b.log, ['down', 'up']); });
t('note-off while learning is ignored', () => { const { ml } = rig(); ml.setActive(true); ml.select('b'); ml.handle([0x80, 1, 0], 'X'); assert.equal(ml.selected, 'b'); });
t('CC learns as absolute fader with soft takeover', () => {
  const { h, ml } = rig(); h.f.v = 0.5; learn(ml, 'f', [0xb0, 7, 10]);
  ml.handle([0xb0, 7, 11], 'X'); ml.handle([0xb0, 7, 12], 'X'); assert.equal(h.f.v, 0.5, 'no jump far from value');
  ml.handle([0xb0, 7, 70], 'X'); assert.ok(Math.abs(h.f.v - 70 / 127) < 1e-9, 'crossed -> caught');
  ml.handle([0xb0, 7, 127], 'X'); assert.equal(h.f.v, 1);
  h.f.v = 0.2; ml.handle([0xb0, 7, 120], 'X'); assert.equal(h.f.v, 0.2, 'moved on screen -> waits again');
});
t('relative encoder on jog (two\'s complement and offset-64)', () => { const { h, ml } = rig(); const r = learn(ml, 'j', [0xb1, 16, 1]); assert.equal(r.mode, 'relative'); ml.handle([0xb1, 16, 3], 'X'); ml.handle([0xb1, 16, 126], 'X'); ml.handle([0xb1, 16, 65], 'X'); assert.equal(h.j.steps, 3 - 2 + 1); });
t('auto-detected relative CC on a knob nudges it', () => { const { h, ml } = rig(); learn(ml, 'k', [0xb0, 20, 1]); ml.handle([0xb0, 20, 1], 'X'); const b = ml.bindingsFor('k')[0].binding; assert.equal(b.mode, 'relative'); assert.ok(h.k.v > 0.5); });
t('min/max/invert', () => { const { h, ml } = rig(); h.f.v = 0.75; learn(ml, 'f', [0xb0, 7, 0]); ml.setOptions('f', { min: 0.25, max: 0.75, invert: true }); ml.handle([0xb0, 7, 0], 'X'); assert.equal(h.f.v, 0.75); ml.handle([0xb0, 7, 127], 'X'); assert.equal(h.f.v, 0.25); });
t('pitch bend drives a fader 14-bit', () => { const { h, ml } = rig(); h.f.v = 1; learn(ml, 'f', [0xe0, 0x7f, 0x7f]); ml.handle([0xe0, 0x7f, 0x7f], 'X'); ml.handle([0xe0, 0, 0x40], 'X'); assert.ok(Math.abs(h.f.v - 8192 / 16383) < 1e-9); });
t('per device: same CC on two devices maps separately; clear', () => {
  const { h, ml } = rig(); h.f.v = 0; learn(ml, 'f', [0xb0, 7, 0], 'DevA'); assert.equal(ml.handle([0xb0, 7, 0], 'DevB'), null);
  assert.ok(ml.handle([0xb0, 7, 0], 'DevA')); assert.equal(ml.clear('f'), 1); assert.equal(ml.labelFor('f'), '');
});
t('rebinding replaces the old binding for that control', () => { const { ml } = rig(); learn(ml, 'b', [0x90, 1, 1]); learn(ml, 'b', [0x90, 2, 1]); assert.equal(ml.labelFor('b'), 'NOTE 2 ch1'); });
t('persist per device + export/import; bad files refused', () => {
  const store = mem(); const a = new MidiLearn({ store, resolve: () => button() }); learn(a, 'deckA|button|PLAY|1', [0x92, 5, 1], 'Launch Control');
  const b = new MidiLearn({ store }); assert.equal(b.labelFor('deckA|button|PLAY|1'), 'NOTE 5 ch3'); assert.ok(b.devices['Launch Control']);
  const c = new MidiLearn({ store: mem() }); assert.equal(c.importFile(JSON.stringify(a.exportFile())).ok, true); assert.equal(c.labelFor('deckA|button|PLAY|1'), 'NOTE 5 ch3');
  for (const bad of ['x', '{}', JSON.stringify({ format: MIDI_LEARN_FORMAT, version: 1, devices: { d: { 'cc:17:1': { target: 'a' } } } }), JSON.stringify({ format: MIDI_LEARN_FORMAT, version: 1, devices: { d: { 'cc:1:1': { target: 5 } } } })]) assert.equal(validateMidiLearn(bad).ok, false);
});
console.log(`${n} passed`);
