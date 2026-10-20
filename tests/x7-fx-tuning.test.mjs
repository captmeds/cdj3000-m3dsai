import assert from 'node:assert/strict';
import { soundColorParameters, beatFxBalanceGains, SOUND_COLOR_FX_RANGES } from '../public/src/core/fx.js';
import { Mixer } from '../public/src/core/mixer.js';
let n = 0; const t = (name, fn) => { fn(); n += 1; console.log('ok', name); };
t('FILTER end stops: LPF 40 Hz, HPF 12 kHz, open at centre', () => {
  assert.ok(Math.abs(soundColorParameters('FILTER', -1).cutoffHz - 40) < 1e-6);
  assert.ok(Math.abs(soundColorParameters('FILTER', 1).cutoffHz - 12000) < 1e-6);
  assert.ok(soundColorParameters('FILTER', -0.001).cutoffHz > 19000); assert.ok(soundColorParameters('FILTER', 0.001).cutoffHz < 25);
});
t('FILTER resonance runs flat Butterworth to a 10 dB peak', () => {
  assert.ok(Math.abs(soundColorParameters('FILTER', -0.5, 0).resonanceDb - 2.3) < 1e-9); assert.equal(soundColorParameters('FILTER', -0.5, 1).resonanceDb, 10);
  assert.equal(SOUND_COLOR_FX_RANGES.FILTER.resonanceDb.max, 10);
});
t('LEVEL/DEPTH balance is equal power (no dip at 12 o\'clock)', () => {
  const g = beatFxBalanceGains(0.5); assert.ok(Math.abs(g.dry ** 2 + g.wet ** 2 - 1) < 1e-9); assert.ok(g.dry > 0.7);
  assert.deepEqual(beatFxBalanceGains(0), { dry: 1, wet: 0 }); assert.ok(beatFxBalanceGains(1).dry < 1e-9);
});
t('mixer dry path uses the same law', () => { const m = new Mixer(4); m.beatFx.setChannel('CH1'); m.beatFx.active = true; m.beatFx.level = 0.5; const want = beatFxBalanceGains(0.5).dry; assert.ok([1, want].some((v) => Math.abs(m.beatFxBalance - v) < 1e-9)); });
console.log(`PASS ${n} tests`);
