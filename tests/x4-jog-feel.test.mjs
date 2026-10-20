import assert from 'node:assert/strict';
import { Playhead } from '../public/src/core/transport.js';
let n = 0; const t = (name, fn) => { fn(); n += 1; console.log('ok', name); };
const ph = (o = {}) => { const p = new Playhead({ trackSeconds: 300, ...o }); p.seek(100); return p; };
const dt = 1 / 60;
t('scratch follows the hand 1:1 over time (one turn = 1.8 s of track)', () => {
  const p = ph(); p.play(); p.advance(dt); p.jogTouch(); const start = p.position;
  for (let i = 0; i < 60; i += 1) { p.jogRotate(1 / 60); p.advance(dt); } // one turn in one second
  for (let i = 0; i < 30; i += 1) p.advance(dt);
  assert.ok(Math.abs(p.position - start - 1.8) < 0.12, `moved ${p.position - start}`);
});
t('hand held still stops the record quickly (lag < 0.1 s)', () => {
  const p = ph(); p.play(); p.advance(dt); p.jogTouch();
  for (let i = 0; i < 6; i += 1) p.advance(dt); assert.ok(Math.abs(p.effectiveRate) < 0.05, `rate ${p.effectiveRate}`);
});
t('irregular pointer events do not drop the rate to zero between them', () => {
  const p = ph(); p.play(); p.jogTouch();
  const rates = []; for (let i = 0; i < 60; i += 1) { if (i % 2 === 0) p.jogRotate(2 / 60); p.advance(dt); if (i > 10) rates.push(p.effectiveRate); }
  assert.ok(Math.min(...rates) > 0.2, `min ${Math.min(...rates)}`);
});
t('backwards scratch plays backwards', () => { const p = ph(); p.play(); p.jogTouch(); for (let i = 0; i < 10; i += 1) { p.jogRotate(-1 / 60); p.advance(dt); } assert.ok(p.effectiveRate < 0); });
t('VINYL SPEED ADJ release: platter inertia carries the hand speed into the spin-up', () => {
  const p = ph({ vinylSpeedAdjust: 1, vinylSpeedAdjustMode: 'TOUCH&RELEASE' }); p.play(); p.jogTouch();
  for (let i = 0; i < 20; i += 1) { p.jogRotate((0.5 / 1.8) / 60); p.advance(dt); } // hand at ~half speed
  p.jogRelease(); assert.ok(p.envelope > 0.3 && p.envelope < 0.7, `env ${p.envelope}`);
  for (let i = 0; i < 60; i += 1) p.advance(dt); assert.equal(p.envelope, 1);
});
t('no release time: back at speed instantly', () => { const p = ph(); p.play(); p.jogTouch(); p.advance(dt); p.jogRelease(); assert.equal(p.envelope, 1); });
t('brake time stops over the setting', () => {
  const p = ph({ vinylSpeedAdjust: 0.6, vinylSpeedAdjustMode: 'TOUCH' }); p.play(); p.advance(dt); p.pause();
  p.advance(0.3); assert.ok(p.envelope > 0.4 && p.envelope < 0.6); p.advance(0.4); assert.equal(p.envelope, 0);
});
t('heavier JOG ADJUST follows slower', () => {
  const run = (tension) => { const p = ph(); p.platterTension = tension; p.play(); p.jogTouch(); p.jogRotate(0.05); p.advance(dt); return p.effectiveRate; };
  assert.ok(run(0) > run(1));
});
console.log(`PASS ${n} tests`);
