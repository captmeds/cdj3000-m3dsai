// Black-box recorder for core/midi.js (public API only). Usage: node record-midi.mjs <midi module path>
// Free-text notes (`unsourced`, `note`) are recorded as presence only: the rewrite words its own notes.
import { pathToFileURL } from 'node:url';
const M = await import(pathToFileURL(process.argv[2]).href);
const { Deck } = await import(pathToFileURL(new URL('../../../public/src/core/deck.js', import.meta.url).pathname).href);
const r9 = x => (typeof x === 'number' && Number.isFinite(x) ? Math.round(x * 1e9) / 1e9 : x);
const norm = v => JSON.parse(JSON.stringify(v ?? null, (k, x) => ((k === 'unsourced' || k === 'note') ? (Array.isArray(x) ? x.length > 0 : typeof x === 'string' ? x.length > 0 : x) : k === 'MIDI_UNSOURCED' ? undefined : r9(x))));
const out = { exports: Object.keys(M).sort(), consts: {}, fns: [], settings: [], out: [], player: [] };
for (const [k, v] of Object.entries(M)) if (typeof v !== 'function') out.consts[k] = k === 'MIDI_UNSOURCED' ? { count: v.length } : norm(v);
const odd = [undefined, null, NaN, Infinity, -1, 0, 0.5, 1, 2, 3, 4, 8, 16, 32, 64, 0.25, 0.125, 1 / 16, 1 / 32, '4', 'x', true];
for (const b of odd) out.fns.push(['loop', String(b), norm(safe(() => M.beatLoopControl(b)))]);
for (const d of [undefined, -1, 1, 0, 'back', 'forward', 'x', 2]) for (const b of odd) out.fns.push(['jump', String(d), String(b), norm(safe(() => M.beatJumpControl(d, b)))]);
function safe(f) { try { return f(); } catch (e) { return 'ERR ' + (e?.constructor?.name ?? 'x'); } }
// MidiSettings
for (const o of [undefined, {}, { channel: 16 }, { channel: 0 }, { channel: 17 }, { channel: 3.6 }, { channel: '5' }, { buttonType: 'TRIGGER' }, { buttonType: 'x' }, { midiOn: false }, { midiOn: 0 }, { channel: 9, buttonType: 'TRIGGER', midiOn: false }]) {
  const s = safe(() => new M.MidiSettings(o)); if (typeof s === 'string') { out.settings.push([String(JSON.stringify(o)), s]); continue; }
  const row = [JSON.stringify(o) ?? 'u', norm(s.toJSON()), s.noteStatus, s.controlStatus];
  for (const v of [1, 16, 0, 17, -3, 2.4, 2.6, '7', 'x', null, NaN]) row.push(['ch', String(v), norm(safe(() => s.setChannel(v))), s.channel ?? null, s.noteStatus, s.controlStatus]);
  for (const v of ['TOGGLE', 'TRIGGER', 'toggle', 'x', null]) row.push(['bt', String(v), norm(safe(() => s.setButtonType(v))), norm(s.toJSON())]);
  for (const v of [true, false, 0, 1, 'x', null, undefined]) row.push(['on', String(v), norm(safe(() => s.setMidiOn(v))), norm(s.toJSON())]);
  out.settings.push(row);
}
// MidiOut
function mkPort(kind) { const sent = []; if (kind === 'none') return { port: undefined, sent }; if (kind === 'throw') return { port: { send() { throw new Error('closed'); } }, sent }; if (kind === 'nosend') return { port: {}, sent };
  return { port: { send(b) { sent.push(Array.from(b)); } }, sent }; }
const controls = Object.keys(M.MIDI_CONTROLS);
function valuesFor(e) {
  if (e.signal === 'select' || e.signal === 'radio') return [...Object.keys(e.positions ?? {}), 'bogus', null, 0, 1];
  if (e.signal === 'onoff') return [true, false, 1, 0, 'x', null];
  const m = e.model ?? {}; return [-1e9, -1, 0, 0.001, 0.25, 0.5, 0.75, 0.999, 1, 2, NaN, 'x', null, true, m.min, m.max, m.min != null ? (m.min + m.max) / 2 : 0.3, -4, -0.06, 0.06, 4, 0.5, -30, -31, 30, 31, 5, -5];
}
const settingsSets = [{}, { channel: 16 }, { buttonType: 'TRIGGER' }, { midiOn: false }];
for (const so of settingsSets) for (const pk of ['ok', 'none', 'throw', 'nosend']) {
  const { port, sent } = mkPort(pk); const settings = new M.MidiSettings(so); const o = new M.MidiOut({ port, settings });
  const rows = []; const full = pk === 'ok' && (so.channel || !Object.keys(so).length || so.buttonType);
  for (const c of [...(full ? controls : controls.filter((_, i) => i % 9 === 0)), 'nope']) {
    const e = M.MIDI_CONTROLS[c] ?? {};
    for (const v of (full ? valuesFor(e) : valuesFor(e).slice(0, 4))) { sent.length = 0; const ret = safe(() => o.send(c, v)); rows.push([c, String(v), norm(ret), sent.slice(), norm(o.state(c)), norm(o.lastSent)]); }
    if (e.signal === 'onoff' || c === 'nope') for (const step of ['press', 'release', 'press', 'press', 'release', 'on', 'off', 'on']) { sent.length = 0; const ret = safe(() => step === 'on' ? o.setState(c, true) : step === 'off' ? o.setState(c, false) : o[step](c)); rows.push([c, step, norm(ret), sent.slice(), norm(o.state(c))]); }
    rows.push(['entry', c, norm(o.entry(c)), norm(safe(() => o.lawFor(o.entry(c) ?? {}))), norm(safe(() => o.statusFor(o.entry(c) ?? {})))]);
  }
  for (const f of ['clock', 'start', 'stop', 'clock']) { sent.length = 0; rows.push([f, norm(safe(() => o[f]())), sent.slice()]); }
  rows.push(['json', norm(o.toJSON()), norm(o.portError)]); sent.length = 0; rows.push(['reset', norm(safe(() => o.reset())), sent.slice(), norm(o.toJSON())]);
  const p2 = mkPort('ok'); rows.push(['setPort', norm(safe(() => o.setPort(p2.port)))]); o.send(controls[0], 0.5); rows.push(['afterSetPort', p2.sent.slice(), norm(o.toJSON())]);
  out.out.push([JSON.stringify(so), pk, rows]);
}
// PlayerMidi with a real Deck
let seed = 4242; const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648); const pick = a => a[Math.floor(rnd() * a.length)];
const track = (bpm, d = 240) => ({ name: 't' + bpm, artist: 'a', duration: d, bpm, beatgrid: { bpm, offset: 0.05 }, waveform: [] });
const deckOps = [
  d => d.loadTrack(track(pick([120, 128, 140]), pick([240, 20]))), d => d.play(), d => d.pause(), d => d.togglePlay(), d => d.cueDown(), d => d.cueUp(), d => d.seek(rnd() * 100), d => d.setTempoSlider(rnd() * 2 - 1),
  d => d.cycleTempoRange(), d => d.setMasterTempo(rnd() < 0.5), d => d.setQuantize(rnd() < 0.5), d => d.fourBeatLoop(), d => d.exitLoop(), d => d.reloop(), d => d.loopIn(), d => d.loopOut(), d => d.setSync(rnd() < 0.5), d => d.setMaster(rnd() < 0.5),
  d => d.hotCueDown(pick(['A', 'B', 'C'])), d => d.hotCueUp(pick(['A', 'B', 'C'])), d => d.toggleSlip(), d => d.toggleReverse(), d => d.advance(pick([0.01, 0.1, 1])), d => d.setKeyShift(pick([-1, 0, 2])), d => d.toggleJogMode(), d => d.setPlayerNumber(pick(['AUTO', 1, 2, 3, 4, 5, 6])),
  d => d.setMidiChannel(pick(['1', '2', '16', 3])), d => d.beatJump(pick([-1, 1])), d => d.touchJog(), d => d.rotateJog(rnd() - 0.5), d => d.releaseJog(), d => d.eject(), d => d.setTimeMode(pick(['ELAPSED', 'REMAIN'])), d => d.setAutoCue(rnd() < 0.5)];
for (let s = 0; s < 60; s++) {
  const { port, sent } = mkPort(s % 7 === 3 ? 'throw' : 'ok'); const deck = new Deck({ id: 'A' }); const pm = new M.PlayerMidi({ deck, port, controlMode: s % 3 === 0 ? false : s % 3 === 1 ? true : undefined });
  const rows = [['init', pm.channel(), norm(pm.snapshot()), norm(pm.toJSON())]];
  for (let i = 0; i < 30; i++) { const k = Math.floor(rnd() * deckOps.length); let err = null; try { deckOps[k](deck); } catch (e) { err = 'ERR'; }
    sent.length = 0; const ret = safe(() => pm.poll()); rows.push([k, err, norm(ret), sent.slice(), pm.channel()]);
    if (rnd() < 0.15) { const v = rnd() < 0.5; rows.push(['mode', v, norm(safe(() => pm.setControlMode(v)))]); }
    if (rnd() < 0.1) { sent.length = 0; const c = pick(controls); rows.push(['send', c, norm(safe(() => pm.send(c, 1))), sent.slice()]); }
    if (rnd() < 0.1) { sent.length = 0; const c = pick(controls); rows.push(['pr', c, norm(safe(() => pm.press(c))), norm(safe(() => pm.release(c))), sent.slice()]); }
  }
  sent.length = 0; rows.push(['reset', norm(safe(() => pm.reset())), sent.slice(), norm(pm.toJSON()), norm(pm.snapshot())]);
  out.player.push(rows);
}
process.stdout.write(JSON.stringify(out));
