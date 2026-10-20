import assert from 'node:assert/strict';
import { MixerSettings, settingsItem, POWER_MANAGEMENT_SECONDS, AUTO_STANDBY_SECONDS } from '../public/src/core/settings.js';
let n = 0; const t = (name, fn) => { fn(); n += 1; console.log('ok', name); };
t('item is POWER MANAGEMENT, OFF/ON, factory ON (p.77, p.84)', () => {
  const item = settingsItem('autoStandby');
  assert.equal(item.label, 'POWER MANAGEMENT'); assert.deepEqual(item.options, ['OFF', 'ON']); assert.equal(item.factory, 'ON');
  assert.equal(POWER_MANAGEMENT_SECONDS, 1200); assert.equal(AUTO_STANDBY_SECONDS, 1200);
  assert.equal(new MixerSettings().get('autoStandby'), 'ON');
});
t('Off mode after 20 minutes without channel audio (p.84)', () => {
  const s = new MixerSettings();
  s.advance(19 * 60 + 59); assert.notEqual(s.standbyState, 'off');
  s.advance(1); assert.equal(s.standbyState, 'off');
});
t('channel audio keeps it awake', () => {
  const s = new MixerSettings();
  for (let i = 0; i < 30; i += 1) s.advance(60, { input: 1 });
  assert.equal(s.standbyState, 'on');
});
t('WAKE UP exits Off mode and restarts the timer (p.47 item 6)', () => {
  const s = new MixerSettings(); s.advance(1200); assert.equal(s.standbyState, 'off');
  s.wake(); assert.equal(s.standbyState, 'on'); s.advance(1199); assert.notEqual(s.standbyState, 'off');
});
t('OFF never enters Off mode', () => {
  const s = new MixerSettings(); s.set('autoStandby', 'OFF');
  s.advance(36000); assert.equal(s.standbyState, 'on');
});
console.log(`PASS ${n} tests`);
