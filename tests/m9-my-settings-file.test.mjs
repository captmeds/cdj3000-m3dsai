import assert from 'node:assert/strict';
import { Rig } from '../public/src/core/rig.js';
import { MixerSettings } from '../public/src/core/settings.js';
import { buildSettingsFile, parseSettingsFile, applySettingsFile, SETTINGS_FILE_FORMAT } from '../public/src/core/settings-file.js';
let n = 0; const t = (name, fn) => { fn(); n += 1; console.log('ok', name); };
const mk = (bpm) => ({ duration: 300, bpm, gridOffset: 0, name: `t${bpm}`, artist: 'x', keySemitone: 0 });
const setup = () => { const rig = new Rig({}); rig.decks.forEach((d) => d.loadTrack(mk(120)));
  const settings = new MixerSettings({ mixer: rig.mixer }); const decks = rig.decks.map((deck) => ({ id: deck.id, deck, panel: null }));
  return { rig, settings, fx: rig.mixer.beatFx, decks };
};
t('round trip: MY SETTINGS, stored Beat FX setting and deck settings (p79, p85-86)', () => {
  const a = setup();
  a.settings.set('my.beatFxQuantize', 'OFF');
  a.fx.beatsByType.ECHO = 0.5; a.fx.frequencyBands.low = false; a.fx.storeSetting();
  a.decks[0].deck.setTempoRange?.(a.decks[0].deck.tempo.range === 16 ? 6 : 16); const range = a.decks[0].deck.tempo.range;
  const text = JSON.stringify(buildSettingsFile({ settings: a.settings, beatFx: a.fx, decks: a.decks }));
  const b = setup();
  const parsed = parseSettingsFile(text); assert.equal(parsed.ok, true, parsed.error);
  const report = applySettingsFile(parsed.data, { settings: b.settings, beatFx: b.fx, decks: b.decks });
  assert.equal(b.settings.get('my.beatFxQuantize'), 'OFF');
  assert.equal(b.fx.beatsByType.ECHO, 0.5); assert.equal(b.fx.frequencyBands.low, false); assert.ok(b.fx.storedSetting);
  assert.equal(b.decks[0].deck.tempo.range, range); assert.deepEqual(Object.keys(report.decks).sort(), ['A', 'B']);
});
t('bad files are refused with a clear message', () => {
  const bad = ['', 'not json', '{"format":"other"}', JSON.stringify({ format: SETTINGS_FILE_FORMAT, version: 9, mixer: { mySettings: {} } }),
    JSON.stringify({ format: SETTINGS_FILE_FORMAT, version: 1 }),
    JSON.stringify({ format: SETTINGS_FILE_FORMAT, version: 1, mixer: { mySettings: { 'evil.key': 1 } } }),
    JSON.stringify({ format: SETTINGS_FILE_FORMAT, version: 1, mixer: { mySettings: {}, beatFxSetting: { beats: { NOPE: 1 }, bands: {} } } }),
    JSON.stringify({ format: SETTINGS_FILE_FORMAT, version: 1, mixer: { mySettings: {}, beatFxSetting: { beats: { ECHO: -1 }, bands: {} } } }),
    'x'.repeat(300 * 1024)];
  for (const text of bad) { const r = parseSettingsFile(text); assert.equal(r.ok, false); assert.ok(typeof r.error === 'string' && r.error.length > 5); }
});
t('a refused file changes nothing', () => {
  const a = setup(); const before = JSON.stringify(a.settings.snapshot('MY SETTINGS'));
  assert.equal(parseSettingsFile('{"format":"x"}').ok, false); assert.equal(JSON.stringify(a.settings.snapshot('MY SETTINGS')), before);
});
t('out-of-list values are snapped, not applied raw', () => {
  const a = setup(); const text = JSON.stringify({ format: SETTINGS_FILE_FORMAT, version: 1, mixer: { mySettings: { 'my.beatFxQuantize': 'BANANA' } } });
  const p = parseSettingsFile(text); assert.equal(p.ok, true); applySettingsFile(p.data, { settings: a.settings, beatFx: a.fx, decks: [] });
  assert.ok(['ON', 'OFF'].includes(a.settings.get('my.beatFxQuantize')));
});
t('a playing deck skips its part (CDJ p.82)', () => {
  const a = setup(); const text = JSON.stringify(buildSettingsFile({ settings: a.settings, beatFx: a.fx, decks: a.decks }));
  const b = setup(); b.decks[1].deck.play(); const r = applySettingsFile(parseSettingsFile(text).data, { settings: b.settings, beatFx: b.fx, decks: b.decks });
  assert.deepEqual(r.skipped, ['B']); assert.equal(r.decks.A, true);
});
console.log(`PASS ${n} tests`);
