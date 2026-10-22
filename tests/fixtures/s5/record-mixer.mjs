// Black-box recorder for core/mixer.js (public API only). Usage: node record-mixer.mjs <mixer module path> [seed] [sessions]
import { pathToFileURL } from 'node:url';
const M = await import(pathToFileURL(process.argv[2]).href);
const fxMod = await import(pathToFileURL(new URL('../../../public/src/core/fx.js', import.meta.url).pathname).href);
const _fxTypes = fxMod.SOUND_COLOR_FX ?? ['FILTER'];
const r9 = x => (typeof x === 'number' && Number.isFinite(x) ? Math.round(x * 1e9) / 1e9 : x);
const norm = v => JSON.parse(JSON.stringify(v === undefined ? '<undef>' : v, (k, x) => {
  if (typeof x === 'string' && (k === 'note' || k === 'reason' || k === 'captureReason')) return x.length > 0;
  if (typeof x === 'number' && !Number.isFinite(x)) return String(x);
  if (x === undefined) return '<undef>';
  return r9(x);
}));
function safe(f) { try { return norm(f()); } catch (e) { return 'ERR ' + (e?.constructor?.name ?? 'x'); } }

const out = { exports: Object.keys(M).sort(), consts: {}, fns: {}, sessions: [] };
for (const [k, v] of Object.entries(M)) {
  if (typeof v === 'function') continue;
  out.consts[k] = norm(v);
}

const junk = [undefined, null, NaN, 'x', '', true, false, 0, 1, -1, 0.5, 2.6, -200, 200, '5', 'ON', 'OFF', -Infinity, Infinity];
const unit = [undefined, null, NaN, -2, -1, -0.5, -0.01, 0, 0.01, 0.25, 0.5, 0.75, 0.99, 1, 1.5, 2, 'x', true, false];
const dbish = [undefined, null, NaN, -30, -26, -18, -12, -6, -3, 0, 3, 6, 9, 12, 20, 'x', -Infinity];

out.fns.lampStyle = [];
for (const law of Object.keys(M.MIXER_LAMP_LAWS ?? { 'channel.beatFx': 1 })) {
  for (const st of [{}, { on: true }, { on: false }, { second: true }, { on: true, second: true }, { x: 1 }]) {
    out.fns.lampStyle.push([law, JSON.stringify(st), safe(() => M.lampStyle(law, st))]);
  }
}
out.fns.lampStyleOdd = [null, undefined, 'bogus', ''].map(l => safe(() => M.lampStyle(l, { on: true })));
out.fns.mixerHeldControls = safe(() => M.mixerHeldControls());
out.fns.MixerChannel_faderGainFor = [];
for (const curve of [...(M.FADER_CURVES ?? []), 'x', undefined]) {
  for (const f of unit) out.fns.MixerChannel_faderGainFor.push([String(curve), String(f), safe(() => M.MixerChannel.faderGainFor(f, curve))]);
}

const seed0 = Number(process.argv[3] ?? 424242);
const sessions = Number(process.argv[4] ?? 80);
let seed = seed0;
const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
const pick = a => a[Math.floor(rnd() * a.length)];

const mixerGetters = [
  'crossfader', 'crossfaderCurve', 'eqCurve', 'masterLevel', 'masterMono', 'masterAttenuationDb',
  'boothLevel', 'boothMono', 'boothAttenuationDb', 'boothMuteWhenMicOn', 'boothMuted',
  'colorFxType', 'colorFxParameter', 'colorFxEnabled', 'centerLock',
  'faderStart', 'crossfaderStart', 'peakHold',
];
const mixerMethods = [
  'channelLevel', 'channelFadersUp', 'crossfaderGains', 'gainForChannel', 'headphoneGains',
  'monitorGains', 'monoSplitActive', 'monoSplitGains', 'cueMasterSend', 'cueSend',
  'masterOutputGain', 'masterAttenuationGain', 'boothOutputGain', 'boothAttenuationGain', 'boothGainLevel',
  'beatFxSendGain', 'beatFxReturnGain', 'beatFxDryGain', 'beatFxMasterDryGain', 'beatFxMicDryGain',
  'beatFxSendMaster', 'beatFxSendMic', 'beatFxBalance', 'beatFxChannelIndicator', 'beatFxTapsChannel',
  'insertOn', 'insertAutoOff', 'insertSendGain', 'insertReturnGain', 'insertReplacesChannel',
  'micEchoSeconds', 'colorFxParameters', 'linkCueArmedFor', 'toJSON',
];

function channelState(ch) {
  return safe(() => ({
    json: ch.toJSON?.() ?? null,
    trimDb: ch.trimDb, fader: ch.fader, faderCurve: ch.faderCurve, faderGain: ch.faderGain,
    eq: ch.eq, eqGains: ch.eqGains, cueA: ch.cueA, cueB: ch.cueB,
    crossfaderAssign: ch.crossfaderAssign, colorFx: ch.colorFx,
    inputSource: ch.inputSource, source: ch.source, name: ch.name, index: ch.index,
    isCued: typeof ch.isCued === 'function' ? { A: ch.isCued('A'), B: ch.isCued('B') } : null,
    gainChain: typeof ch.gainChain === 'function' ? ch.gainChain() : null,
    inputSourceGain: typeof ch.inputSourceGain === 'function' ? ch.inputSourceGain() : null,
  }));
}

function micState(mic) {
  if (!mic) return null;
  return safe(() => ({
    json: mic.toJSON?.() ?? null,
    micOn: mic.micOn, levels: mic.levels, eq: mic.eq, eqGains: mic.eqGains,
    lowCut: mic.lowCut, talkover: mic.talkover, talkoverMode: mic.talkoverMode, talkoverLevelDb: mic.talkoverLevelDb,
    phantom: mic.phantom, phantomLock: mic.phantomLock, pushToTalk: mic.pushToTalk,
    fx: mic.fx, fxParameter: mic.fxParameter, reverb: mic.reverb, reverbParameter: mic.reverbParameter,
    echoBeats: mic.echoBeats, signal: mic.signal, capture: mic.capture, captureState: mic.captureState,
    on: mic.on, ducking: mic.ducking, duckDb: typeof mic.duckDb === 'function' ? mic.duckDb() : mic.duckDb,
    duckGain: typeof mic.duckGain === 'function' ? mic.duckGain() : mic.duckGain,
    inputGains: typeof mic.inputGains === 'function' ? mic.inputGains() : null,
  }));
}

function mixerState(m) {
  const o = { json: safe(() => m.toJSON()) };
  for (const g of mixerGetters) o[g] = safe(() => m[g]);
  for (const g of mixerMethods) {
    if (g === 'channelLevel' || g === 'gainForChannel' || g === 'beatFxChannelIndicator' || g === 'beatFxTapsChannel' || g === 'insertReplacesChannel' || g === 'linkCueArmedFor') {
      o[g] = [0, 1, 2, 3, 'CH1', 'MASTER', 'MIC', 'x', undefined].map(a => [String(a), safe(() => m[g](a))]);
    } else if (g === 'cueSend') {
      o[g] = ['A', 'B', 'x', undefined].map(s => [String(s), safe(() => m.cueSend(s))]);
    } else {
      o[g] = safe(() => m[g]());
    }
  }
  o.channels = (m.channels ?? []).map(channelState);
  o.mic = micState(m.mic);
  o.link = safe(() => m.linkCue?.toJSON?.() ?? m.linkCue);
  o.headphones = safe(() => m.headphones);
  o.insert = safe(() => m.insert);
  o.boothEq = safe(() => m.boothEq);
  return o;
}

const ops = [
  m => m.setCrossfader(pick(unit)),
  m => m.setCrossfaderCurve(pick([...(M.CROSSFADER_CURVES ?? []), 'x', undefined, 'LEFT'])),
  m => m.setEqCurve(pick([...(M.EQ_CURVES ?? []), 'EQ', 'ISOLATOR', 'x', undefined])),
  m => m.setFaderCurve(pick([...(M.FADER_CURVES ?? []), 'x', undefined])),
  m => m.setMasterLevel(pick(unit)),
  m => m.setMasterMono(pick([true, false, 0, 1, undefined])),
  m => m.setMasterFormat(pick([...(M.OUTPUT_FORMATS ?? []), 'x', undefined])),
  m => m.setMasterAttenuationDb(pick([...(M.OUTPUT_ATTENUATION_DB ?? []), ...dbish])),
  m => m.setBoothLevel(pick(unit)),
  m => m.setBoothMono(pick([true, false, 0, 1])),
  m => m.setBoothFormat(pick([...(M.OUTPUT_FORMATS ?? []), 'x'])),
  m => m.setBoothAttenuationDb(pick([...(M.OUTPUT_ATTENUATION_DB ?? []), ...dbish])),
  m => m.setBoothMuteWhenMicOn(pick([...(M.BOOTH_MUTE_WHEN_MIC ?? []), true, false, 'x'])),
  m => m.setBoothEq(pick(['high', 'low', 'mid', 'x']), pick(dbish)),
  m => m.setColorFxType(pick([..._fxTypes, 'x', undefined])),
  m => m.setColorFxParameter(pick(unit)),
  m => m.cycleColorFxType(pick([undefined, 1, -1, 2, 0])),
  m => m.toggleColorFxType(),
  m => m.setCenterLock(pick([true, false, 0, 1])),
  m => m.setMonoSplit(pick([true, false, 0, 1, 'A', 'B', undefined])),
  m => m.setHeadphoneLevel(pick(['A', 'B', undefined]), pick(unit)),
  m => m.setHeadphoneMix(pick(['A', 'B', undefined]), pick(unit)),
  m => m.setCueMaster(pick(['A', 'B', undefined]), pick([true, false, 0, 1])),
  m => m.setInsert(pick([true, false, 0, 1, undefined])),
  m => m.toggleInsert(),
  m => m.setInsertSource(pick([...(M.INSERT_SOURCES ?? []), 'x', undefined])),
  m => m.setInsertSendChannel(pick([...(M.SEND_CHANNELS ?? []), 'x', undefined])),
  m => m.setInsertSendLevel(pick(unit)),
  m => m.setBpm(pick([undefined, 0, 60, 120, 128.5, 200, NaN, 'x'])),
  m => m.setLinkCue(pick([true, false, 0, 1]), pick([null, 'deck-1', 'deck-2', undefined])),
  m => m.touchCueAt(pick([0, 0.5, 1, -1, 2]), pick([null, 'deck-1'])),
  m => m.releaseTouchCue(),
  // channel ops
  m => { const ch = pick(m.channels); return ch.setTrimDb(pick(dbish)); },
  m => { const ch = pick(m.channels); return ch.setEq(pick(['high', 'mid', 'low', 'x']), pick(dbish)); },
  m => { const ch = pick(m.channels); return ch.setFader(pick(unit)); },
  m => { const ch = pick(m.channels); return ch.setFaderCurve(pick([...(M.FADER_CURVES ?? []), 'x'])); },
  m => { const ch = pick(m.channels); return ch.setCue(pick(['A', 'B', 'x', undefined]), pick([true, false, 0, 1])); },
  m => { const ch = pick(m.channels); return ch.setCueFor(pick(['A', 'B']), pick([true, false])); },
  m => { const ch = pick(m.channels); return ch.setCrossfaderAssign(pick([...(M.CROSSFADER_ASSIGN ?? []), 'x'])); },
  m => { const ch = pick(m.channels); return ch.setColorFx(pick(unit)); },
  m => { const ch = pick(m.channels); return ch.setInputSource(pick([...(M.INPUT_SOURCES ?? []), ...(M.RIG_INPUT_SOURCE ? [M.RIG_INPUT_SOURCE] : []), 'x'])); },
  m => { const ch = pick(m.channels); return ch.cue(pick(['A', 'B'])); },
  m => { const ch = pick(m.channels); return ch.recompute(); },
  // mic ops
  m => m.mic?.setMicOn(pick([true, false, 0, 1])),
  m => { m.mic && (m.mic.on = pick([true, false])); return m.mic?.on; },
  m => m.mic?.setLevel(pick([...(M.MIC_INPUTS ?? ['mic1', 'mic2']), 'x']), pick(unit)),
  m => m.mic?.setEq(pick(['high', 'mid', 'low', 'x']), pick(dbish)),
  m => m.mic?.setLowCut(pick([...(M.MIC_LOW_CUT_OPTIONS ?? []), true, false, 'x'])),
  m => m.mic?.setTalkover(pick([true, false, 0, 1])),
  m => m.mic?.setTalkoverMode(pick([...(M.TALKOVER_MODES ?? []), 'x'])),
  m => m.mic?.setTalkoverLevelDb(pick([...(M.TALKOVER_LEVELS_DB ?? []), ...dbish])),
  m => m.mic?.setPhantom(pick([true, false, 0, 1])),
  m => m.mic?.setPhantomLock(pick([...(M.PHANTOM_LOCKS ?? []), 'x'])),
  m => m.mic?.setPushToTalk(pick([true, false, 0, 1])),
  m => m.mic?.setFx(pick([...(M.MIC_FX_TYPES ?? []), 'OFF', 'x', undefined])),
  m => m.mic?.setFxParameter(pick(unit)),
  m => m.mic?.setReverb(pick([true, false, 0, 1])),
  m => m.mic?.setReverbParameter(pick(unit)),
  m => m.mic?.setEchoBeats(pick([...(M.MIC_ECHO_BEATS ?? []), 0, 3, 'x'])),
  m => m.mic?.cycleEchoBeats(pick([undefined, 1, -1, 2])),
  m => m.mic?.setSignal(pick(unit)),
  m => m.mic?.setCapture(pick([true, false, 'denied', 'x', undefined])),
  m => m.mic?.duckDb?.() ?? m.mic?.duckDb,
  m => m.mic?.inputGains?.(),
];

for (let n = 0; n < sessions; n++) {
  const m = new M.Mixer(pick([undefined, {}, { bpm: 120 }, { peakHold: true }]));
  let prev = mixerState(m);
  const rows = [prev];
  const delta = (cur) => {
    const d = {};
    for (const k of Object.keys(cur)) {
      if (JSON.stringify(cur[k]) !== JSON.stringify(prev[k])) d[k] = cur[k];
    }
    prev = cur;
    return d;
  };
  for (let i = 0; i < 40; i++) {
    const k = Math.floor(rnd() * ops.length);
    const ret = safe(() => ops[k](m));
    rows.push([k, ret, delta(mixerState(m))]);
  }
  out.sessions.push(rows);
}
process.stdout.write(JSON.stringify(out));
