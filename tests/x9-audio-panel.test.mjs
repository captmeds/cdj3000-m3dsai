import test from 'node:test';
import assert from 'node:assert/strict';
import { audioDeviceNote, readAudioConfig, writeAudioConfig, AUDIO_CONFIG_KEY } from '../public/src/ui/audio-panel.js';

const mem = () => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)) }; };

test('audio config: merge-saved and read back; junk reads as empty', () => {
  const s = mem();
  writeAudioConfig({ mix: 0.3 }, s); writeAudioConfig({ monoSplit: true }, s);
  assert.deepEqual(readAudioConfig(s), { mix: 0.3, monoSplit: true });
  s.setItem(AUDIO_CONFIG_KEY, '{nope'); assert.deepEqual(readAudioConfig(s), {});
});

test('device note: Safari, single output, several outputs', () => {
  assert.match(audioDeviceNote({ masterSupported: false, phonesSupported: false, outputs: [] }), /Safari.*MONO SPLIT/);
  assert.match(audioDeviceNote({ masterSupported: true, phonesSupported: true, outputs: [{ deviceId: 'default' }, { deviceId: 'a' }] }), /Only one output.*MONO SPLIT/);
  assert.equal(audioDeviceNote({ masterSupported: true, phonesSupported: true, outputs: [{ deviceId: 'a' }, { deviceId: 'b' }] }), '');
});

import { deviceChangeAction, bluetoothNote } from '../public/src/ui/audio-panel.js';
test('device change: drop vanished choice, restore when it returns', () => {
  const outs = [{ deviceId: 'spk' }];
  assert.equal(deviceChangeAction({ saved: 'pods', active: 'pods', outputs: outs }), 'drop');
  assert.equal(deviceChangeAction({ saved: 'pods', active: null, outputs: [...outs, { deviceId: 'pods' }] }), 'restore');
  assert.equal(deviceChangeAction({ saved: '', active: null, outputs: outs }), null);
  assert.equal(deviceChangeAction({ saved: 'pods', active: 'pods', outputs: [{ deviceId: 'pods' }] }), null);
});
test('bluetooth latency note', () => {
  assert.match(bluetoothNote('AirPods Max'), /150–300 ms/);
  assert.match(bluetoothNote('JBL Bluetooth'), /Bluetooth/);
  assert.equal(bluetoothNote('MacBook Pro Speakers'), '');
});

import { cueLeaks } from '../public/src/ui/audio-panel.js';
import { Rig } from '../public/src/core/rig.js';
test('cue leak warning: cued + playing + fader up (and crossfader open) only', () => {
  const r = new Rig(); const B = r.deck('B'); const ch = r.mixer.channels[B.mixerChannel];
  Object.defineProperty(B, 'playing', { get: () => true, configurable: true });
  ch.setCueFor('A', true); ch.setFader(1); assert.deepEqual(cueLeaks(r), ['DECK 2']);
  ch.setFader(0); assert.deepEqual(cueLeaks(r), []);
  ch.setFader(1); ch.setCrossfaderAssign('A'); r.mixer.setCrossfader(1); assert.deepEqual(cueLeaks(r), []);
  r.mixer.setCrossfader(0); assert.deepEqual(cueLeaks(r), ['DECK 2']);
  ch.setCueFor('A', false); assert.deepEqual(cueLeaks(r), []);
});
