// Black-box recorder for core/rig.js: drives the public Rig/syncTarget API with real Deck and
// Mixer instances and records returned values plus observable deck/mixer state.
// Usage: node record-rig.mjs <rig module url-or-path> > rig-golden.json
import { pathToFileURL } from 'node:url';
const M = await import(pathToFileURL(process.argv[2]).href);
const { Rig, syncTarget } = M;
let seed = 12345; const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
const pick = a => a[Math.floor(rnd() * a.length)];
const r6 = x => (typeof x === 'number' && Number.isFinite(x) ? Math.round(x * 1e9) / 1e9 : x);
const out = v => typeof v === 'symbol' ? 'SYMBOL:' + v.description : v && typeof v === 'object' ? (typeof v.id === 'string' && v.playhead ? { deck: v.id } : JSON.parse(JSON.stringify(v, (k, x) => r6(x)))) : r6(v);
function snap(r) {
  return { master: r.masterDeckId, decks: r.decks.map(d => ({ id: d.id, ch: d.mixerChannel, master: d.master, sync: d.sync, sf: r6(d.syncFactor), slider: r6(d.tempo.slider), rate: r6(d.tempo.rate), lock: d.tempo.syncLock,
    pos: r6(d.position), playing: d.playing, trim: r6(d.playhead.syncTrim), bpm: r6(d.bpm), loaded: d.loaded })), fxBpm: r6(r.mixer.beatFx.measuredBpm), fxAuto: r.mixer.beatFx.autoMeasured, chans: r.mixer.channels.map(c => c.crossfaderAssign + "/" + c.source).join(" "),
    stateKeys: Object.keys(r.state()).join(','), stateMaster: r.state().master };
}
const track = (bpm, offset, dur = 240) => ({ name: 't' + bpm, duration: dur, bpm, beatgrid: { bpm, offset }, waveform: [] });
const ids = ['A', 'B', 'C', 'D', 'Z', null, 1];
function op(r) {
  const n = r.decks.length, d = () => r.decks[Math.floor(rnd() * n)], id = () => rnd() < 0.9 ? r.decks[Math.floor(rnd() * n)].id : pick(ids);
  const k = pick(['load', 'load', 'eject', 'play', 'play', 'pause', 'seek', 'slider', 'fader', 'faderStart', 'xfStart', 'xf', 'patch', 'setMaster', 'pressMaster', 'successor', 'handOver', 'updateMaster', 'blocker', 'pressSync', 'pressSync', 'toggleSync', 'applySync',
    'align', 'phaseError', 'lockPhase', 'startAll', 'stopAll', 'advance', 'advance', 'advance', 'updateFaderStart', 'beatFxBpm', 'multiIo', 'insertSend', 'fxChannel', 'range', 'masterDeck', 'deck', 'abd']);
  const f = () => pick([undefined, 1, 2, 0.5]);
  switch (k) {
    case 'load': { const x = d(); x.loadTrack(track(pick([60, 90, 120, 124.5, 126, 128, 130, 140, 150, 174, 250]), pick([0, 0.05, 0.1234, 0.4]), pick([240, 30, 5]))); return [k, x.id]; }
    case 'eject': { const x = d(); x.eject(); return [k, x.id]; }
    case 'play': { const x = d(); x.play(); return [k, x.id]; }
    case 'pause': { const x = d(); x.pause(); return [k, x.id]; }
    case 'seek': { const x = d(); const t = r6(rnd() * 200); x.seek(t); return [k, x.id, t]; }
    case 'slider': { const x = d(); const v = r6(rnd() * 2 - 1); x.tempo.setSlider(v); return [k, x.id, v]; }
    case 'fader': { const i = Math.floor(rnd() * r.mixer.channels.length), v = pick([0, 0.2, 1]); r.mixer.channels[i].fader = v; return [k, i, v]; }
    case 'faderStart': r.mixer.faderStart = !r.mixer.faderStart; return [k, r.mixer.faderStart];
    case 'xfStart': r.mixer.crossfaderStart = !r.mixer.crossfaderStart; return [k, r.mixer.crossfaderStart];
    case 'xf': { const v = pick([-1, 0, 1]); r.mixer.setCrossfader?.(v); return [k, v]; }
    case 'patch': { const a = id(), c = pick([0, 1, 2, 3, 5, -1]); return [k, a, c, out(r.patchDeck(a, c))]; }
    case 'setMaster': { const a = id(); return [k, a, out(r.setMaster(a))]; }
    case 'pressMaster': { const a = id(); return [k, a, out(r.pressMaster(a))]; }
    case 'successor': { const o = pick([undefined, {}, { playingOnly: true }, { playingOnly: false }]); return [k, o, out(r.masterSuccessor(o))]; }
    case 'handOver': { const o = pick([undefined, {}, { playingOnly: true }, { playingOnly: false }]); return [k, o, out(r.handOverMaster(o))]; }
    case 'updateMaster': return [k, out(r.updateMaster())];
    case 'blocker': { const a = id(); return [k, a, out(r.syncBlocker(a))]; }
    case 'pressSync': { const a = id(); return [k, a, out(r.pressSync(a))]; }
    case 'toggleSync': { const a = id(); return [k, a, out(r.toggleSync(a))]; }
    case 'applySync': { const x = d(); return [k, x.id, out(r.applySync(x))]; }
    case 'align': { const x = d(), m = pick([undefined, d()]), q = f(); return [k, x.id, m?.id, q, out(r.alignPhase(x, m, q))]; }
    case 'phaseError': { const x = d(), m = d(), q = f(); return [k, x.id, m.id, q, out(r.phaseError(x, m, q))]; }
    case 'lockPhase': { const x = d(), m = d(), q = pick([1, 2, 0.5]); return [k, x.id, m.id, q, out(r.lockPhase(x, m, q))]; }
    case 'startAll': return [k, out(r.startAll())];
    case 'stopAll': return [k, out(r.stopAll())];
    case 'advance': { const t = pick([0.001, 0.01, 0.02, 0.1, 0.5, 0]); return [k, t, out(r.advance(t))]; }
    case 'updateFaderStart': return [k, out(r.updateFaderStart())];
    case 'beatFxBpm': return [k, out(r.beatFxBpm())];
    case 'multiIo': return [k, out(r.multiIoDeck())];
    case 'insertSend': { const v = pick(['CH1', 'CH2', 'CH3', 'CH4', 'MIC', 'MASTER']); r.mixer.insert.sendChannel = v; return [k, v]; }
    case 'fxChannel': { const v = pick(['MASTER', 'CH1', 'CH2', 'CH3', 'CH4', 'MIC', 'CROSSFADER A', 'CROSSFADER B']); r.mixer.beatFx.channel = v; return [k, v]; }
    case 'range': { const x = d(), v = pick([6, 10, 16, 'WIDE']); x.tempo.setRange?.(v); return [k, x.id, v]; }
    case 'masterDeck': return [k, out(r.masterDeck)];
    case 'deck': { const a = id(); return [k, a, out(r.deck(a))]; }
    case 'abd': return [k, out(r.deckA), out(r.deckB)];
  }
}
const cases = [];
const configs = [undefined, {}, { deckCount: 4 }, { deckCount: 4, channels: 4 }, { deckCount: 2, channels: 2 }, { tempoRange: 16 }, { tempoRange: 6, vinylSpeedAdjust: 0.3 }, { deckCount: 3 }];
for (let s = 0; s < 360; s++) {
  const cfg = configs[s % configs.length]; const r = new Rig(cfg); const steps = [];
  steps.push(['init', snap(r)]);
  for (let i = 0; i < 18; i++) { let o; try { o = op(r); } catch (e) { o = ['ERR', String(e.message)]; } steps.push([o, snap(r)]); }
  cases.push({ cfg, steps });
}
const st = [];
for (const m of [0, 60, 100, 120, 128, 140, 200]) for (const g of [0, 50, 63, 64, 65, 100, 118, 120, 126, 128, 130, 138, 141, 160, 250, 256, 270]) for (const range of [6, 10, 16, 100]) for (const p of [undefined, 1, 2, 0.5, 3]) {
  let res; try { res = syncTarget({ bpm: g, grid: { bpm: g }, tempo: { rangePercent: range }, loaded: true }, { bpm: m, loaded: true, grid: { bpm: m } }, p); } catch (e) { res = 'ERR'; } st.push([m, g, range, p ?? null, out(res)]);
}
const consts = Object.fromEntries(Object.keys(M).filter(k => k !== 'Rig' && k !== 'syncTarget').map(k => [k, M[k] === undefined ? '__undefined__' : M[k]]));
process.stdout.write(JSON.stringify({ exports: Object.keys(M).sort(), consts, syncTarget: st, cases }));
