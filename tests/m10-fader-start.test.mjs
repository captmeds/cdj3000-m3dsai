import assert from 'node:assert/strict';
import { Rig } from '../public/src/core/rig.js';
import { MixerSettings, factorySettings } from '../public/src/core/settings.js';
let n = 0; const t = (name, fn) => { fn(); n += 1; console.log('ok', name); };
const mk = (bpm) => ({ duration: 300, bpm, gridOffset: 0, name: `t${bpm}`, artist: 'x', keySemitone: 0 });
const setup = () => { const rig = new Rig({}); const [A, B] = rig.decks; A.loadTrack(mk(128)); B.loadTrack(mk(100));
  const settings = new MixerSettings({ mixer: rig.mixer }); A.setCuePoint?.(10); A.cuePoint = 10; A.seek(10); B.cuePoint = 20; B.seek(20);
  rig.mixer.channels.forEach((c) => c.setFader(0)); rig.advance(0); return { rig, A, B, mixer: rig.mixer, settings }; };
t('off by default (extra, not in manual)', () => {
  assert.equal(factorySettings().faderStart, 'OFF'); assert.equal(factorySettings().crossfaderStart, 'OFF');
  const { rig, A, mixer } = setup(); mixer.channels[0].setFader(1); rig.advance(0); assert.equal(A.playing, false);
});
t('fader up from 0 plays from the cue point; fully down back-cues', () => {
  const { rig, A, mixer, settings } = setup(); settings.set('faderStart', 'ON'); assert.equal(mixer.faderStart, true);
  A.seek(50); rig.advance(0);
  mixer.channels[0].setFader(0.3); rig.advance(0); assert.equal(A.playing, true); assert.ok(Math.abs(A.position - 10) < 0.05);
  rig.advance(1); assert.ok(A.position > 10.5);
  mixer.channels[0].setFader(0.8); rig.advance(0); assert.equal(A.playing, true);
  mixer.channels[0].setFader(0); rig.advance(0); assert.equal(A.playing, false); assert.ok(Math.abs(A.position - 10) < 1e-6);
});
t('only the deck on that channel moves', () => {
  const { rig, A, B, mixer, settings } = setup(); settings.set('faderStart', 'ON');
  mixer.channels[1].setFader(1); rig.advance(0); assert.equal(B.playing, true); assert.equal(A.playing, false);
});
t('works with the CH3/CH4 patch (deck A on CH3)', () => {
  const { rig, A, mixer, settings } = setup(); settings.set('faderStart', 'ON'); rig.patchDeck('A', 2); rig.advance(0);
  mixer.channels[0].setFader(1); rig.advance(0); assert.equal(A.playing, false);
  mixer.channels[2].setFader(1); rig.advance(0); assert.equal(A.playing, true);
  mixer.channels[2].setFader(0); rig.advance(0); assert.equal(A.playing, false); assert.ok(Math.abs(A.position - 10) < 1e-6);
});
t('crossfader start: opening side A plays CH1, closing it back-cues; THRU unaffected', () => {
  const { rig, A, B, mixer, settings } = setup(); mixer.channels.forEach((c) => c.setFader(1)); settings.set('crossfaderStart', 'ON');
  mixer.setCrossfader(1); rig.advance(0); // full B: side A closed
  mixer.setCrossfader(1); rig.advance(0);
  assert.equal(A.playing, false);
  mixer.setCrossfader(0); rig.advance(0); assert.equal(A.playing, true);
  mixer.setCrossfader(1); rig.advance(0); assert.equal(A.playing, false); assert.ok(Math.abs(A.position - 10) < 1e-6);
  mixer.channels[1].setCrossfaderAssign('THRU'); rig.advance(0); B.pause(); mixer.setCrossfader(-1); rig.advance(0); assert.equal(B.playing, false);
});
t('turning it on does not fire on the current positions', () => {
  const { rig, A, mixer, settings } = setup(); mixer.channels[0].setFader(1); rig.advance(0);
  settings.set('faderStart', 'ON'); rig.advance(0); assert.equal(A.playing, false);
});
console.log(`PASS ${n} tests`);
