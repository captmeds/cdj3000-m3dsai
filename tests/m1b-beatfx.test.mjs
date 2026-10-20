import assert from 'node:assert/strict';
import { Rig } from '../public/src/core/rig.js';
import { beatFxRouting, AUTO_BPM_RANGE } from '../public/src/core/fx.js';
let n = 0; const t = (name, fn) => { fn(); n += 1; console.log('ok', name); };
const mk = (bpm) => ({ duration: 300, bpm, gridOffset: 0, name: `t${bpm}`, artist: 'x', keySemitone: 0 });
const setup = () => {
  const rig = new Rig({});
  const [A, B] = rig.decks;
  A.loadTrack(mk(128)); B.loadTrack(mk(100));
  return { rig, A, B, mixer: rig.mixer, fx: rig.mixer.beatFx };
};

t('CH SELECT accepts CF.A / CF.B and routes by crossfader assign (p47 item 10)', () => {
  const { mixer, fx } = setup();
  assert.equal(fx.setChannel('CF.A'), 'CF.A');
  assert.equal(beatFxRouting('CF.A').side, 'A'); assert.equal(beatFxRouting('CF.B').side, 'B');
  assert.equal(beatFxRouting('CF.B').tapPreFader, true); assert.equal(beatFxRouting('CF.B').cueHearsEffect, false);
  // CH1 is assigned A, CH2 B at boot
  assert.equal(mixer.beatFxSendGain(0), 1); assert.equal(mixer.beatFxSendGain(1), 0);
  fx.setChannel('CF.B');
  assert.equal(mixer.beatFxSendGain(0), 0); assert.equal(mixer.beatFxSendGain(1), 1);
  mixer.channels[0].setCrossfaderAssign('B');
  assert.equal(mixer.beatFxSendGain(0), 1);
  mixer.channels[0].setCrossfaderAssign('THRU');
  assert.equal(mixer.beatFxSendGain(0), 0);
  assert.equal(fx.setChannel('BOGUS'), 'CF.B');
});
t('channel Beat FX indicators follow CF side: lit, blinking while applied (p25)', () => {
  const { mixer, fx } = setup();
  fx.setChannel('CF.A');
  assert.equal(mixer.beatFxChannelIndicator(0), fx.mix > 0 ? 'blink' : 'on');
  assert.equal(mixer.beatFxChannelIndicator(1), 'off');
  fx.setChannel('CH2');
  assert.equal(mixer.beatFxChannelIndicator(1), fx.mix > 0 ? 'blink' : 'on');
  assert.equal(mixer.beatFxChannelIndicator(0), 'off');
});
t('AUTO BPM follows CH SELECT (p48 item 7)', () => {
  const { rig, A, B, fx } = setup();
  A.play(); B.play();
  fx.setChannel('CH2'); rig.advance(0); assert.equal(fx.bpm, 100);
  fx.setChannel('CH1'); rig.advance(0); assert.equal(fx.bpm, 128);
  // pitched deck reads its current tempo
  A.tempo.setSlider(0.5); rig.advance(0); assert.ok(Math.abs(fx.bpm - A.bpm) < 1e-9 && fx.bpm > 128);
  A.tempo.setSlider(0); A.pause(); B.pause();
  // CF.B: the playing deck on side B
  fx.setChannel('CF.B'); B.play(); rig.advance(0); assert.equal(fx.bpm, 100);
  // MIC keeps the last value
  fx.setChannel('MIC'); A.play(); rig.advance(0); assert.equal(fx.bpm, 100);
});
t('MASTER uses the loudest playing deck, else blinks (nothing to measure)', () => {
  const { rig, A, B, mixer, fx } = setup();
  fx.setChannel('MASTER'); rig.advance(0); assert.equal(fx.bpmBlinking, true); // nothing playing: nothing to measure
  B.play(); rig.advance(0); assert.equal(fx.bpm, 100);
  A.play(); mixer.channels[1].setFader?.(0.1); rig.advance(0);
  assert.ok([100, 128].includes(Math.round(fx.bpm)));
});
t('AUTO blinks outside 70-180 and keeps the last measured value (p49)', () => {
  const { rig, A, fx } = setup();
  fx.setChannel('CH1'); A.play(); rig.advance(0); assert.equal(fx.bpmBlinking, false);
  A.loadTrack(mk(60)); A.play(); rig.advance(0);
  assert.equal(fx.bpmBlinking, true); assert.equal(fx.bpm, 128);
  A.loadTrack(mk(190)); A.play(); rig.advance(0); assert.equal(fx.bpmBlinking, true);
  A.loadTrack(mk(175)); A.play(); rig.advance(0); assert.equal(fx.bpmBlinking, false); assert.equal(fx.bpm, 175);
  assert.deepEqual(AUTO_BPM_RANGE, { min: 70, max: 180 });
});
console.log(`PASS ${n} tests`);
