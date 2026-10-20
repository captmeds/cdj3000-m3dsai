import assert from 'node:assert/strict';
import { Rig } from '../public/src/core/rig.js';
let n = 0; const t = (name, fn) => { fn(); n += 1; console.log('ok', name); };
const mk = (bpm) => ({ duration: 300, bpm, gridOffset: 0, name: `t${bpm}`, artist: 'x', keySemitone: 0 });
const setup = () => { const rig = new Rig({}); const [A, B] = rig.decks; A.loadTrack(mk(128)); B.loadTrack(mk(100)); return { rig, A, B, mixer: rig.mixer, fx: rig.mixer.beatFx }; };
t('CH: paused deck has no sound -> blinks, value kept (p49)', () => {
  const { rig, A, fx } = setup(); fx.setChannel('CH1'); A.play(); rig.advance(0); assert.equal(fx.bpm, 128);
  A.pause(); rig.advance(0); assert.equal(fx.bpmBlinking, true); assert.equal(fx.bpm, 128);
});
t('CH: empty channel blinks (CH3 with nothing patched)', () => { const { rig, A, fx } = setup(); A.play(); fx.setChannel('CH3'); rig.advance(0); assert.equal(fx.bpmBlinking, true); });
t('CH follows the M6 patch: deck B on CH3', () => {
  const { rig, B, fx } = setup(); rig.patchDeck('B', 2); B.play(); fx.setChannel('CH3'); rig.advance(0); assert.equal(fx.bpm, 100); assert.equal(fx.bpmBlinking, false);
  fx.setChannel('CH2'); rig.advance(0); assert.equal(fx.bpmBlinking, true);
});
t('tempo-adjusted BPM is used', () => { const { rig, A, fx } = setup(); fx.setChannel('CH1'); A.tempo.setSlider(-0.5); A.play(); rig.advance(0); assert.ok(Math.abs(fx.bpm - A.bpm) < 1e-6 && fx.bpm < 128); });
t('CF.A follows only side A decks; no fallback to the master', () => {
  const { rig, A, B, fx } = setup(); fx.setChannel('CF.A'); B.play(); rig.advance(0); assert.equal(fx.bpmBlinking, true);
  A.play(); rig.advance(0); assert.equal(fx.bpm, 128); fx.setChannel('CF.B'); rig.advance(0); assert.equal(fx.bpm, 100);
});
t('CF side reads a playing deck even with its fader down (pre-fader tap)', () => {
  const { rig, A, mixer, fx } = setup(); mixer.channels[0].setFader?.(0); fx.setChannel('CF.A'); A.play(); rig.advance(0); assert.equal(fx.bpm, 128); assert.equal(fx.bpmBlinking, false);
});
t('MASTER: deck with fader down is not in the master mix', () => {
  const { rig, A, B, mixer, fx } = setup(); fx.setChannel('MASTER'); A.play(); B.play();
  if (mixer.channels[0].setFader) { mixer.channels[0].setFader(0); rig.advance(0); assert.equal(fx.bpm, 100); }
});
t('TAP mode unchanged by AUTO measuring', () => {
  const { rig, A, fx } = setup(); fx.setChannel('CH1'); fx.setTappedBpm(90); A.play(); rig.advance(0); assert.equal(fx.bpmMode, 'TAP'); assert.equal(fx.bpm, 90); assert.equal(fx.bpmBlinking, false);
});
console.log(`PASS ${n} tests`);
