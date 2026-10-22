// Black-box recorder for core/fx.js (public API only). Usage: node record-fx.mjs <fx module path> [seed] [sessions]
import { pathToFileURL } from 'node:url';
const M = await import(pathToFileURL(process.argv[2]).href);
const r9 = x => (typeof x === 'number' && Number.isFinite(x) ? Math.round(x * 1e9) / 1e9 : x);
const norm = v => JSON.parse(JSON.stringify(v === undefined ? '<undef>' : v, (k, x) => typeof x === 'number' && !Number.isFinite(x) ? String(x) : r9(x)));
function safe(f) { try { return norm(f()); } catch (e) { return 'ERR ' + (e?.constructor?.name ?? 'x'); } }
const out = { exports: Object.keys(M).sort(), consts: {}, fns: {}, beatfx: [] };
for (const [k, v] of Object.entries(M)) if (typeof v !== 'function') out.consts[k] = norm(v);
const nums = [undefined, null, NaN, -Infinity, -1, -0.5, 0, 0.001, 0.1, 0.25, 0.33, 0.5, 0.66, 0.75, 0.9, 0.999, 1, 1.5, 2, 'x', '0.5', true];
for (const f of ['beatFxBalanceGains', 'transDuty', 'transGateOffset', 'spiralFeedback', 'helixOverlayFeedback', 'mobiusOscillatorLevel', 'xpadFilterCutoffHz', 'xpadWaveform'])
  out.fns[f] = nums.map(v => [String(v), safe(() => M[f](v))]);
const chans = [undefined, null, 'x', ...(M.BEAT_FX_SELECTS ?? []), 'CH1', 'MASTER', 'MIC', 'CF.A', 'CF.B', 1];
out.fns.beatFxRouting = chans.map(c => [String(c), safe(() => M.beatFxRouting(c))]);
const q = [];
for (const ph of [undefined, NaN, -0.5, 0, 0.0001, 0.1, 0.25, 0.5, 0.75, 0.9, 0.9999, 1, 1.3, 3.7]) for (const bpm of [undefined, 0, 60, 120, 128.5, 200]) for (const g of [undefined, true, false, 0.25, 0.5, 1, 2, 4]) q.push([String(ph), String(bpm), String(g), safe(() => M.quantizeOffsetSeconds(ph, { bpm, quantizeGrid: g }))]);
q.push(['noopts', safe(() => M.quantizeOffsetSeconds(0.3))]);
out.fns.quantizeOffsetSeconds = q;
const hz = [undefined, NaN, 0, 20, 50, 100, 200, 400, 800, 1000, 2000, 4000, 8000, 12000, 16000, 20000, 30000];
const eqs = [undefined, {}, { hi: 0, mid: 0, low: 0 }, { hi: -26, mid: 6, low: 6 }, { hi: 6, mid: -26, low: -26 }, { hi: 3, mid: -3, low: 0 }, { low: -10 }];
out.fns.noiseQuality = hz.flatMap(h => eqs.map((e, i) => [String(h), i, safe(() => M.noiseQuality(h, e))]));
const sc = [];
const vals = [undefined, NaN, -2, -1, -0.999, -0.75, -0.5, -0.25, -0.1, -0.01, -0.001, 0, 0.001, 0.01, 0.1, 0.25, 0.5, 0.75, 0.999, 1, 2, 'x'];
for (const t of [...(M.SOUND_COLOR_FX ?? []), 'bogus', undefined]) for (const v of vals) for (const p of [undefined, 0, 0.25, 0.5, 1, -1, 2]) for (let ei = 0; ei < (p === 0.5 ? eqs.length : 1); ei++)
  sc.push([String(t), String(v), String(p), ei, safe(() => M.soundColorParameters(t, v, p, eqs[ei]))]);
out.fns.soundColorParameters = sc;
// BeatFx sessions
const seed0 = Number(process.argv[3] ?? 777), sessions = Number(process.argv[4] ?? 200);
let seed = seed0; const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648); const pick = a => a[Math.floor(rnd() * a.length)];
const getters = ['bpm', 'tapCount', 'timeValue', 'timeSeconds', 'quantizeState', 'bpmBlinking', 'spec', 'fractions', 'fraction', 'levelDepthRole', 'effectSeconds', 'effectMillis', 'direction', 'fullBandwidth', 'factorySetting', 'settingSource', 'xpadTarget', 'xpadMovesTime', 'xpadEffectSeconds', 'mix', 'captureSeconds'];
const anyNum = () => pick([undefined, null, NaN, 'x', -1, 0, 0.3, 0.5, 1, 2, 60, 90, 120, 127.6, 128, 175, 300, 999, 1, 10, 100, 1000, 4000, 8000, 30000]);
const ops = [
  b => b.setMeasuredBpm(pick([undefined, null, 0, 60, 120, 128.37, 180, 250, 'x', NaN])), b => b.setUnmeasured(), b => b.setBpmMode(pick([...(M.BPM_MODES ?? []), 'x', undefined])), b => b.toggleBpmMode(),
  b => b.tapTempo(tt += pick([0.5, 0.47, 0.46875, 0.3, 2.5, 0.01, 0, -1, 5])), b => b.setBpmFromTimeKnob(anyNum()), b => b.nudgeBpm(pick([undefined, 1, -1, 10, -10, 0.5, 'x'])), b => b.setTappedBpm(anyNum()), b => b.clearTaps(),
  b => b.setTimeMillis(anyNum()), b => b.clearTime(), b => b.setQuantize(pick([true, false, 0, 1, undefined])), b => b.setQuantizeGrid(pick([true, false, 0, 1, undefined])),
  b => b.cycleFraction(pick([undefined, 1, -1, 2, 0])), b => b.setFraction(pick([...(b.fractions ?? []), 0.33, 'x', undefined, 1, 0.5, 2, 4, 16, 64])), b => b.cycleType(pick([undefined, 1, -1, 0, 3])),
  b => b.setChannel(pick([...(M.BEAT_FX_SELECTS ?? []), 'x', undefined, 'CH1'])), b => b.setFrequencyBand(pick([...(M.FX_FREQUENCY_BANDS ?? []), 'x', undefined]), pick([true, false, 0, 1])), b => b.toggleFrequencyBand(pick([...(M.FX_FREQUENCY_BANDS ?? []), 'x'])),
  b => b.storeSetting(), b => b.loadSetting(), b => b.setLevel(pick([undefined, NaN, -1, 0, 0.25, 0.5, 0.8, 1, 2])), b => b.setDepth(pick([undefined, NaN, -1, 0, 0.25, 0.5, 0.8, 1, 2])),
  b => b.touchXpad(), b => b.releaseXpad(), b => b.setXpad(pick([undefined, NaN, -1, 0, 0.1, 0.33, 0.5, 0.7, 0.99, 1, 2])), b => b.toggle(), b => { b.bpm = anyNum(); }, b => b.indicator(pick([undefined, 'CH1', 'MASTER', 'x'])),
  b => b.setTimeMillis(pick([1, 10, 100, 500, 1000, 4000])), b => b.setBpmMode('TAP'), b => b.setBpmMode('AUTO'),
];
let tt = 0;
const state = b => { const s = {}; for (const g of getters) s[g] = safe(() => b[g]); s.own = safe(() => ({ ...b })); for (const ch of [undefined, 'CH1', 'MASTER']) s['ind' + ch] = safe(() => b.indicator(ch)); return s; };
for (let s = 0; s < sessions; s++) {
  tt = rnd() * 10; const b = new M.BeatFx(pick([undefined, {}, { bpm: 120 }, { bpm: 0 }, { bpm: 300 }, { bpm: 'x' }, { bpm: 133.3 }]));
  let prev = state(b); const rows = [prev];
  const delta = (cur) => { const d = {}; for (const key of Object.keys(cur)) { const x = JSON.stringify(cur[key]); if (x !== JSON.stringify(prev[key])) d[key] = cur[key]; } prev = cur; return d; };
  for (let i = 0; i < 40; i++) { const k = Math.floor(rnd() * ops.length); const ret = safe(() => ops[k](b)); rows.push([k, ret, delta(state(b))]); }
  out.beatfx.push(rows);
}
process.stdout.write(JSON.stringify(out));
