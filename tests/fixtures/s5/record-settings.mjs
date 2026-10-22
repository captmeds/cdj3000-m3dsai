// Black-box recorder for core/settings.js (public API only). Usage: node record-settings.mjs <settings module path> [seed] [sessions]
// Free-text notes (`note`, `reason`, WIRELESS_LAN_REASON) are recorded as presence only: the rewrite words its own notes.
import { pathToFileURL } from 'node:url';
const M = await import(pathToFileURL(process.argv[2]).href);
const here = (p) => pathToFileURL(new URL(p, import.meta.url).pathname).href;
const { Mixer } = await import(here('../../../public/src/core/mixer.js'));
const { MidiOut, MidiSettings } = await import(here('../../../public/src/core/midi.js'));
const r9 = x => (typeof x === 'number' && Number.isFinite(x) ? Math.round(x * 1e9) / 1e9 : x);
const norm = v => JSON.parse(JSON.stringify(v === undefined ? '<undef>' : v, (k, x) => (k === 'note' || k === 'reason') && typeof x === 'string' ? x.length > 0 : typeof x === 'number' && !Number.isFinite(x) ? String(x) : x === undefined ? '<undef>' : r9(x)));
function safe(f) { try { return norm(f()); } catch (e) { return 'ERR ' + (e?.constructor?.name ?? 'x'); } }
const out = { exports: Object.keys(M).sort(), consts: {}, fns: {}, sessions: [] };
for (const [k, v] of Object.entries(M)) if (typeof v !== 'function') out.consts[k] = k === 'WIRELESS_LAN_REASON' ? typeof v === 'string' && v.length > 0 : norm(v);
const items = M.SETTINGS_ITEMS ?? [];
const keys = [...items.map(i => i.key), 'bogus', undefined];
out.fns.settingsItem = keys.map(k => [String(k), safe(() => M.settingsItem(k))]);
out.fns.settingsMenuItems = [...(M.UTILITY_MENUS ?? []), 'bogus', undefined].map(m => [String(m), safe(() => M.settingsMenuItems(m)?.map(i => i.key))]);
out.fns.isValueItem = [...items, {}, null, undefined, { kind: 'enum' }, { kind: 'range' }, { kind: 'action' }].map((i, n) => [n, safe(() => M.isValueItem(i))]);
out.fns.factorySettings = safe(() => M.factorySettings());
out.fns.settingsBinding = keys.map(k => [String(k), safe(() => M.settingsBinding(k))]);
const junk = [undefined, null, NaN, 'x', '', true, false, 0, 1, -1, 0.5, 2.6, -200, 200, '5', 'on', 'OFF', 'ON', -Infinity, 'NONE'];
const valuesFor = (it) => [...(it.options ?? []), ...(it.range ? [it.range.min, it.range.max, it.range.min - 1, it.range.max + 1, (it.range.min + it.range.max) / 2, it.range.min + 0.4, String(it.range.max)] : []), ...junk];
out.fns.snapToItem = items.flatMap(it => valuesFor(it).flatMap(v => [[it.key, String(v), safe(() => M.snapToItem(it, v))], [it.key, String(v), 'fb', safe(() => M.snapToItem(it, v, 'FB'))]]));
out.fns.snapToItemOdd = [[null, 1], [undefined, 1], [{}, 1], [{ kind: 'range' }, 3], [{ kind: 'enum', options: [] }, 3]].map(([it, v]) => safe(() => M.snapToItem(it, v)));
// sessions
function mkStore(log) { const m = new Map(); return { read(k) { log.push(['r', k]); return m.has(k) ? JSON.parse(m.get(k)) : null; }, write(k, v) { log.push(['w', k, norm(v)]); m.set(k, JSON.stringify(v ?? null)); }, m }; }
const seed0 = Number(process.argv[3] ?? 31337), sessions = Number(process.argv[4] ?? 80);
let seed = seed0; const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648); const pick = a => a[Math.floor(rnd() * a.length)];
const getters = ['items', 'selectedItem', 'lock', 'locked', 'soundCheckFrequencyHz', 'soundCheckXpadPosition', 'soundCheckVolumeGain', 'digitalReferenceGain', 'digitalMasterMono', 'digitalLimiterOn', 'displayBrightness', 'displayWhite', 'indicatorBrightness', 'standbyState', 'dimmed', 'asleep', 'standbySecondsLeft'];
const valueItems = items.filter(i => i.options || i.range);
const mixerOps = [m => m.setCrossfaderCurve?.(pick(['LEFT', 'CENTER', 'RIGHT', 'steep'])), m => m.setEqCurve?.(pick(['ISOLATOR', 'EQ'])), m => { if (m.mic) m.mic.on = rnd() < 0.5; }, m => m.setFaderStart?.(rnd() < 0.5), m => { m.masterMono = rnd() < 0.5; }, m => { m.boothAttenuationDb = pick([0, -3, -6]); }];
const ops = [
  s => s.set(pick(valueItems).key, pick(valuesFor(pick([pick(valueItems), pick(valueItems)])))), s => { const it = pick(valueItems); return s.set(it.key, pick(valuesFor(it))); }, s => { const it = pick(valueItems); return s.set(it.key, pick(valuesFor(it))); },
  s => s.set(pick(keys), pick(junk)), s => s.get(pick(keys)), s => s.step(pick(keys), pick([undefined, 1, -1, 2, 0, 'x'])), s => s.step(pick(valueItems).key, pick([1, -1])),
  s => s.menuPage(pick([...(M.UTILITY_MENUS ?? []), 'x'])), s => s.selectMenu(pick([...(M.UTILITY_MENUS ?? []), 'x', undefined])), s => s.selectItem(pick(keys)), s => s.stepSelection(pick([undefined, 1, -1, 3, -3, 0])),
  s => s.toggleSoundCheck(), s => s.setSoundCheckRunning(pick([true, false, 0, 1])), s => s.setSoundCheckXpad(pick([undefined, NaN, -1, 0, 0.1, 0.5, 0.77, 1, 2, 'x'])), s => s.setSoundCheckFrequency(pick([undefined, 'x', 0, 20, 63, 100, 1000, 1234, 16000, 20000, 99999])),
  s => s.soundCheckChannels(), s => s.soundCheckSends(), s => s.balanceGains(),
  s => s.advance(pick([0, 0.5, 1, 10, 59, 61, 120, 600, 1199, 1201, 5000, -1, NaN]), pick([undefined, {}, { input: 0 }, { input: 0.0001 }, { input: 0.01 }, { input: 1 }])), s => s.noteActivity(), s => s.wake(),
  s => s.syncFrom(), s => s.applyTo(), s => s.applyTo(undefined, { skipNone: true }), s => s.snapshot(), s => s.snapshot(pick([['MY SETTINGS'], ['MIXER SETTINGS'], [], undefined])), s => s.applySnapshot(pick([s.snapshot(), s.snapshot(['MY SETTINGS']), null, {}, { 'mixer.balance': 5 }, { values: { 'mixer.balance': 9 } }, 'x'])),
  s => s.saveOwnerSetting(), s => s.loadOwnerSetting(), s => s.saveMySettings(), s => s.loadMySettings(), s => s.factoryReset(), s => s.reset(),
  s => s.midiItem(pick(['my.midiChannel', 'my.midiButtonType', 'mixer.balance', 'x'])), s => s.attachMidi(pick([null, new MidiOut({ settings: new MidiSettings({ channel: 3 }) })])),
  s => s.readStore(pick(['ownerSetting', 'mySettings', 'x'])), s => s.writeStore(pick(['ownerSetting', 'x']), pick([null, { a: 1 }, 5])),
  s => { pick(mixerOps)(s.mixer); return 'mx'; },
];
for (let n = 0; n < sessions; n++) {
  const log = []; const store = mkStore(log); const mixer = new Mixer();
  const opts = pick([{ store, mixer }, { store, mixer, standbySeconds: 30, dimSeconds: 5 }, { mixer }, { store, mixer, midi: new MidiOut() }, { store, mixer, standbySeconds: 0 }]);
  if (n % 11 === 7) { const pre = new M.MixerSettings({ store, mixer: new Mixer() }); pre.set('mixer.balance', 40); pre.saveOwnerSetting?.(); pre.set('my.talkoverLevel', -6); pre.saveMySettings?.(); }
  log.length = 0;
  const s = new M.MixerSettings(opts);
  const state = () => { const o = { json: safe(() => s.toJSON()), mixer: safe(() => s.mixer?.toJSON?.()) }; for (const g of getters) o[g] = safe(() => (g === 'items' ? s[g]?.map(i => i.key) : g === 'selectedItem' ? s[g]?.key : s[g])); o.midi = safe(() => s.midi?.settings?.toJSON?.() ?? null); return o; };
  let prev = state(); const rows = [[JSON.stringify(Object.keys(opts)), prev, log.splice(0)]];
  const delta = (cur) => { const d = {}; for (const k of Object.keys(cur)) if (JSON.stringify(cur[k]) !== JSON.stringify(prev[k])) d[k] = cur[k]; prev = cur; return d; };
  for (let i = 0; i < 50; i++) { const k = Math.floor(rnd() * ops.length); const ret = safe(() => ops[k](s)); rows.push([k, ret, delta(state()), log.splice(0)]); }
  out.sessions.push(rows);
}
process.stdout.write(JSON.stringify(out));
