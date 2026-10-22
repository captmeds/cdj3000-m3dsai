// Copyright (c) 2026 M3DS AI. All rights reserved. See LICENSE.
// DJM-A9 style BEAT FX and SOUND COLOR FX model: effect tables, parameter laws and the BEAT FX unit state.
// Effect descriptions quote the Pioneer DJ DJM-A9 operating instructions.
import { clamp } from './units.js';

const lerp = (lo, hi, t) => lo + (hi - lo) * t;
const unit = (v) => clamp(v, 0, 1);
const wrap = (i, d, n) => (i + d + n) % n;

export const BEAT_FX_TYPES = ['DELAY', 'ECHO', 'PING PONG', 'SPIRAL', 'HELIX', 'REVERB', 'FLANGER', 'PHASER', 'FILTER', 'TRIPLET FILTER', 'TRANS', 'ROLL', 'TRIPLET ROLL', 'MOBIUS'];

// Beat ladders selectable with the BEAT buttons, per effect family.
const quarterLadder = [1 / 16, 1 / 8, 1 / 4, 1 / 3, 1 / 2, 2 / 3, 3 / 4, 1, 2, 4, 8, 16];
const straightLadder = [1 / 16, 1 / 8, 1 / 4, 1 / 2, 1, 2, 4, 8, 16];
const longLadder = [...straightLadder, 32, 64];
const tripletLadder = [1 / 12, 1 / 6, 1 / 3, 2 / 3, 4 / 3, 8 / 3, 4];
const reverbLadder = [1, 10, 20, 30, 40, 50, 60, 70, 80, 90, 100];
const mobiusLadder = [...longLadder, ...longLadder.slice().reverse().map((b) => -b)];

export const BEAT_FX_BEATS = {
  DELAY: quarterLadder, ECHO: quarterLadder, 'PING PONG': quarterLadder, SPIRAL: quarterLadder,
  HELIX: straightLadder, TRANS: straightLadder, ROLL: straightLadder,
  REVERB: reverbLadder,
  FLANGER: longLadder, PHASER: longLadder, FILTER: longLadder,
  'TRIPLET FILTER': tripletLadder, 'TRIPLET ROLL': tripletLadder,
  MOBIUS: mobiusLadder,
};
export const BEAT_FX_DEFAULT_BEATS = {
  DELAY: 1, ECHO: 1, 'PING PONG': 1, SPIRAL: 1, HELIX: 1, TRANS: 1, ROLL: 1, REVERB: 50,
  FLANGER: 4, PHASER: 4, FILTER: 4, 'TRIPLET FILTER': 4 / 3, 'TRIPLET ROLL': 1 / 3, MOBIUS: 4,
};
export const BEAT_FX_FRACTIONS = BEAT_FX_BEATS.DELAY;

const BALANCE = 'balance between the original sound and the effect sound';
const ms = (min, max, extra) => ({ min, max, unit: 'ms', ...extra });
const beats = (min, max, extra) => ({ min, max, ...extra });
const spec = (description, time, beatRange, levelDepth, levelDepthRole, xpad, kind = 'fraction') =>
  ({ description, time, beatRange, levelDepth, levelDepthRole, xpad, beats: kind });
export const BEAT_FX_SPECS = {
  DELAY: spec('Outputs a delay sound once according to the beat.', ms(1, 4000), beats(1 / 16, 16), BALANCE, 'balance', 'delay time'),
  ECHO: spec('Outputs a delay sound several times while attenuating it according to the beat.', ms(1, 4000), beats(1 / 16, 16), BALANCE, 'balance', 'delay time'),
  'PING PONG': spec('Outputs a delay sound with different delay times for the left and right several times while attenuating it according to the beat, producing a stereo-like effect.', ms(10, 4000), beats(1 / 16, 16), BALANCE, 'balance', 'delay time'),
  SPIRAL: spec('Adds reverberation to the input sound.', ms(10, 4000), beats(1 / 16, 16), BALANCE + ', and feedback', 'balance-and-feedback', 'delay time'),
  HELIX: spec('Records the input sound, and outputs the recorded sound repeatedly according to the specified beat fraction.', ms(10, 4000), beats(1 / 16, 16), 'ratio of sound overlay; all the way clockwise fixes the output sound', 'overlay-ratio', 'effect time'),
  REVERB: spec('Adds reverberation to the input sound.', { min: 1, max: 100, unit: 'percent' }, { min: 1, max: 100, unit: 'percent' }, BALANCE, 'balance', 'cut-off frequency for the filter', 'level'),
  FLANGER: spec('Adds a cyclic flanger effect according to the beat.', ms(10, 32000), beats(1 / 16, 64), 'effect level', 'effect-level', 'moving cycle of the effect'),
  PHASER: spec('Adds a cyclic phaser effect according to the beat.', ms(10, 32000), beats(1 / 16, 64), 'effect level', 'effect-level', 'moving cycle of the effect'),
  FILTER: spec('Changes the cut-off frequency cyclically for the filter according to the beat.', ms(10, 32000), beats(1 / 16, 64), 'effect level', 'effect-level', 'moving cycle of the effect'),
  'TRIPLET FILTER': spec('Changes the cut-off frequency cyclically for the filter according to the beat (based on 3 beats).', ms(10, 32000), beats(1 / 12, 4), 'effect level', 'effect-level', 'moving cycle of the effect'),
  TRANS: spec('Cuts the sound cyclically according to the beat.', ms(10, 16000), beats(1 / 16, 16), BALANCE + ', and duty', 'balance-and-duty', 'cut cycle'),
  ROLL: spec('Records the input sound when the ON/OFF button is pressed, and outputs the recorded sound repeatedly according to the specified beat fraction.', ms(10, 4000), beats(1 / 16, 16), BALANCE, 'balance', 'effect time'),
  'TRIPLET ROLL': spec('Records the input sound when the ON/OFF button is pressed, and outputs the recorded sound repeatedly according to the specified beat fraction (based on 3 beats).', ms(10, 4000), beats(1 / 12, 4), BALANCE, 'balance', 'effect time'),
  MOBIUS: spec('Changes the frequency of the sounding oscillator to keep rising or falling in time with the beat.', ms(10, 32000, { signed: true }), beats(-64, 64, { signed: true }), 'volume of the oscillator', 'oscillator-volume', 'waveform of the oscillator'),
};
export const BEAT_FX_BALANCE_TYPES = BEAT_FX_TYPES.filter((t) => ['DELAY', 'ECHO', 'PING PONG', 'SPIRAL', 'REVERB', 'TRANS', 'ROLL', 'TRIPLET ROLL'].includes(t));

// Equal-power dry/wet crossfade for the LEVEL/DEPTH balance knob.
export function beatFxBalanceGains(mix) {
  const m = unit(Number(mix) || 0);
  return { dry: Math.cos((m * Math.PI) / 2), wet: Math.sin((m * Math.PI) / 2) };
}

export const TRANS_DUTY_RANGE = { min: 0.1, max: 1 };
export function transDuty(level) { return lerp(TRANS_DUTY_RANGE.max, TRANS_DUTY_RANGE.min, unit(level)); }
export function transGateOffset(level) { return 2 * transDuty(level) - 1; }
export const SPIRAL_FEEDBACK_RANGE = { min: 0.1, max: 0.85 };
export function spiralFeedback(level) { return lerp(SPIRAL_FEEDBACK_RANGE.min, SPIRAL_FEEDBACK_RANGE.max, unit(level)); }
export const HELIX_OVERLAY_RANGE = { min: 0.2, max: 0.98 };
export function helixOverlayFeedback(level) { return lerp(HELIX_OVERLAY_RANGE.min, HELIX_OVERLAY_RANGE.max, unit(level)); }
export const MOBIUS_LEVEL_RANGE = { min: 0.1, max: 0.6 };
export function mobiusOscillatorLevel(level) { return lerp(MOBIUS_LEVEL_RANGE.min, MOBIUS_LEVEL_RANGE.max, unit(level)); }

export const XPAD_TIME_SPAN = { min: 0.5, max: 1.5 };
export const REVERB_XPAD_CUTOFF_HZ = { min: 300, max: 15300 };
export function xpadFilterCutoffHz(position) { return lerp(REVERB_XPAD_CUTOFF_HZ.min, REVERB_XPAD_CUTOFF_HZ.max, unit(position)); }
export const MOBIUS_XPAD_WAVEFORMS = ['sine', 'triangle', 'sawtooth', 'square'];
export function xpadWaveform(position) {
  const n = MOBIUS_XPAD_WAVEFORMS.length;
  return MOBIUS_XPAD_WAVEFORMS[Math.min(n - 1, Math.floor(unit(position) * n))];
}

export const CHANNEL_BEAT_FX = ['CH1', 'CH2', 'CH3', 'CH4', 'MIC', 'MASTER'];
export const BEAT_FX_CHANNEL_SELECTS = ['CH1', 'CH2', 'CH3', 'CH4'];
export const BEAT_FX_CROSSFADER_SELECTS = ['CF.A', 'CF.B'];
export const BEAT_FX_SELECTS = [...BEAT_FX_CHANNEL_SELECTS, 'MIC', 'MASTER', ...BEAT_FX_CROSSFADER_SELECTS];
export const BEAT_FX_TAP = { CHANNEL: 'channel-post-eq-pre-fader', MASTER: 'master-sum', MIC: 'mic-post-fx' };
export const BEAT_FX_RETURN = 'master-sum';

// Where the BEAT FX send is taken from and returned to for a CH SELECT position.
export function beatFxRouting(channel = 'MASTER') {
  const ch = BEAT_FX_SELECTS.includes(channel) ? channel : 'MASTER';
  const send = (tap, tapPreFader, cueHearsEffect) => ({ tap, returnTo: BEAT_FX_RETURN, tapPreFader, cueHearsEffect });
  if (BEAT_FX_CROSSFADER_SELECTS.includes(ch)) return { channel: ch, channelIndex: null, side: ch.slice(3), ...send(BEAT_FX_TAP.CHANNEL, true, false) };
  const index = BEAT_FX_CHANNEL_SELECTS.indexOf(ch);
  const head = { side: null, channel: ch, channelIndex: index < 0 ? null : index };
  if (index >= 0) return { ...head, ...send(BEAT_FX_TAP.CHANNEL, true, false) };
  if (ch === 'MIC') return { ...head, ...send(BEAT_FX_TAP.MIC, false, false) };
  return { ...head, ...send(BEAT_FX_TAP.MASTER, false, true) };
}

export const FX_FREQUENCY_BANDS = ['LOW', 'MID', 'HI'];
export const FX_FREQUENCY_SPLIT_HZ = { low: 250, mid: 1000, high: 4000 };
export const BPM_MODES = ['AUTO', 'TAP'];
export const BEAT_FX_QUANTIZE_DEFAULT = true;
export const FX_FREQUENCY_DEFAULT = true;
export const AUTO_BPM_RANGE = { min: 70, max: 180 };

const ON_BEAT = 0.002; // beat phases this close after a beat start immediately
// Seconds to wait until the next beat when QUANTIZE holds an effect start.
export function quantizeOffsetSeconds(beatPhase, { bpm, quantizeGrid = true } = {}) {
  if (!quantizeGrid) return 0;
  const tempo = Number(bpm);
  if (!Number.isFinite(tempo) || tempo <= 0) return 0;
  const p = Number(beatPhase);
  const into = p - Math.floor(p);
  if (into < ON_BEAT) return 0;
  return ((1 - into) * 60) / tempo;
}

const TAP_KEEP = 9; // taps averaged for TAP tempo
const bandKey = (band) => {
  const k = String(band).toUpperCase();
  return FX_FREQUENCY_BANDS.includes(k) ? k.toLowerCase() : null;
};
const allBands = () => ({ low: FX_FREQUENCY_DEFAULT, mid: FX_FREQUENCY_DEFAULT, hi: FX_FREQUENCY_DEFAULT });
const inAutoRange = (n) => Number.isFinite(n) && n >= AUTO_BPM_RANGE.min && n <= AUTO_BPM_RANGE.max;

export class BeatFx {
  constructor({ bpm = 120 } = {}) {
    this.bpmMode = 'AUTO';
    this.measuredBpm = bpm;
    this.tappedBpm = bpm;
    this.autoMeasured = false;
    this.taps = [];
    this.type = BEAT_FX_TYPES[0];
    this.beatsByType = { ...BEAT_FX_DEFAULT_BEATS };
    this.timeMillis = null;
    this.quantize = BEAT_FX_QUANTIZE_DEFAULT;
    this.quantizeGrid = true;
    this.level = 0.5;
    this.depth = 0.5;
    this.active = false;
    this.channel = 'MASTER';
    this.crossfaderBpm = null;
    this.frequencyBands = allBands();
    this.storedSetting = null;
    this.xpadTouched = false;
    this.xpadPosition = 0.5;
  }

  get bpm() { return this.bpmMode === 'TAP' ? this.tappedBpm : this.measuredBpm; }
  set bpm(value) { this.setMeasuredBpm(value); }
  setMeasuredBpm(bpm) {
    const n = Number(bpm);
    if (Number.isNaN(n)) return this.measuredBpm;
    if (!inAutoRange(n)) return this.setUnmeasured();
    this.measuredBpm = n;
    this.autoMeasured = true;
    return n;
  }
  setUnmeasured() { this.autoMeasured = false; return this.measuredBpm; }
  setBpmMode(mode) {
    const m = String(mode).toUpperCase();
    if (BPM_MODES.includes(m)) this.bpmMode = m;
    return this.bpmMode;
  }
  toggleBpmMode() { return this.setBpmMode(this.bpmMode === 'TAP' ? 'AUTO' : 'TAP'); }

  get tapCount() { return this.taps.length; }
  tapTempo(timeSeconds) {
    const t = Number(timeSeconds);
    if (timeSeconds === undefined || Number.isNaN(t)) return null;
    const last = this.taps[this.taps.length - 1];
    if (last !== undefined && t - last > 120 / AUTO_BPM_RANGE.min) this.taps = [];
    this.taps.push(t);
    if (this.taps.length > TAP_KEEP) this.taps.shift();
    if (this.taps.length < 3) return null;
    const span = this.taps[this.taps.length - 1] - this.taps[0];
    return this.setTappedBpm((60 * (this.taps.length - 1)) / span);
  }
  setBpmFromTimeKnob(ms) {
    const n = Number(ms);
    if (!Number.isFinite(n) || n <= 0) return null;
    return this.setTappedBpm(60000 / n);
  }
  nudgeBpm(steps = 1) {
    const s = Math.round(Number(steps));
    if (!Number.isFinite(s)) return null;
    return this.setTappedBpm(Math.round((this.tappedBpm + 0.1 * s) * 10) / 10);
  }
  setTappedBpm(bpm) {
    if (typeof bpm === 'boolean' || bpm == null) return null;
    const n = Number(bpm);
    if (!inAutoRange(n)) return null;
    this.tappedBpm = n;
    this.bpmMode = 'TAP';
    // a new tapped tempo restarts the beat at 1/1 where the ladder has it
    if (this.fractions?.includes(1)) this.beatsByType[this.type] = 1;
    return n;
  }
  clearTaps() { this.taps = []; }

  setTimeMillis(ms) {
    const n = Number(ms);
    if (Number.isNaN(n)) return this.timeMillis;
    if (this.type === 'REVERB') {
      this.timeMillis = null;
      this.beatsByType.REVERB = Math.round(clamp(n, 1, 100));
      return this.fraction;
    }
    const { min, max, signed } = this.spec.time;
    const mag = clamp(Math.abs(n), min, max);
    this.timeMillis = signed && n < 0 ? -mag : mag;
    return this.timeMillis;
  }
  get timeValue() {
    if (this.type === 'REVERB') return this.fraction;
    return this.timeMillis ?? this.effectMillis;
  }
  clearTime() { this.timeMillis = null; return null; }
  get timeSeconds() { return this.timeMillis == null ? null : this.timeMillis / 1000; }

  setQuantize(on) { this.quantize = Boolean(on); return this.quantize; }
  setQuantizeGrid(on) { this.quantizeGrid = Boolean(on); return this.quantizeGrid; }
  get quantizeState() { return !this.quantize ? 'off' : this.quantizeGrid ? 'locked' : 'unavailable'; }
  get bpmBlinking() { return this.bpmMode === 'AUTO' && !this.autoMeasured; }
  get engaged() { return this.active || this.xpadTouched; }
  indicator(channel = this.channel) { return channel !== this.channel ? 'off' : this.mix > 0 ? 'blink' : 'on'; }

  get spec() { return BEAT_FX_SPECS[this.type]; }
  get fractions() { return BEAT_FX_BEATS[this.type]; }
  get fraction() { return this.beatsByType[this.type]; }
  get levelDepthRole() { return this.spec.levelDepthRole; }
  get effectSeconds() {
    if (this.type === 'REVERB') return 0;
    if (this.timeMillis != null) return this.timeMillis / 1000;
    return (60 / Number(this.bpm)) * this.fraction;
  }
  get effectMillis() { return this.effectSeconds * 1000; }
  get direction() { return this.effectSeconds < 0 ? -1 : 1; }
  cycleFraction(direction = 1) {
    const ladder = this.fractions;
    this.beatsByType[this.type] = ladder[wrap(ladder.indexOf(this.fraction), Number(direction), ladder.length)];
    this.timeMillis = null;
    return this.fraction;
  }
  setFraction(fraction) {
    if (this.fractions.includes(fraction)) this.beatsByType[this.type] = fraction;
    this.timeMillis = null;
    return this.fraction;
  }
  cycleType(direction = 1) {
    this.type = BEAT_FX_TYPES[wrap(BEAT_FX_TYPES.indexOf(this.type), Number(direction), BEAT_FX_TYPES.length)];
    this.timeMillis = null;
    return this.type;
  }
  setChannel(channel) { if (BEAT_FX_SELECTS.includes(channel)) this.channel = channel; return this.channel; }
  setFrequencyBand(band, on) {
    const k = bandKey(band);
    if (!k) return null;
    this.frequencyBands[k] = Boolean(on);
    return this.frequencyBands[k];
  }
  toggleFrequencyBand(band) {
    const k = bandKey(band);
    if (!k) return null;
    return this.setFrequencyBand(k, !this.frequencyBands[k]);
  }
  get fullBandwidth() { return Object.values(this.frequencyBands).every(Boolean); }
  get factorySetting() { return { beats: { ...BEAT_FX_DEFAULT_BEATS }, bands: allBands(), quantize: BEAT_FX_QUANTIZE_DEFAULT }; }
  get settingSource() { return this.storedSetting ? 'stored' : 'factory'; }
  storeSetting() {
    this.storedSetting = { beats: { ...this.beatsByType }, bands: { ...this.frequencyBands } };
    return this.storedSetting;
  }
  loadSetting() {
    const s = this.storedSetting ?? this.factorySetting;
    this.beatsByType = { ...s.beats };
    this.frequencyBands = { ...s.bands };
    this.timeMillis = null;
    return s;
  }
  setLevel(level) { this.level = unit(Number(level)); return this.level; }
  setDepth(depth) { this.depth = unit(Number(depth)); return this.depth; }
  touchXpad() { this.xpadTouched = true; return true; }
  releaseXpad() { this.xpadTouched = false; return false; }
  setXpad(position) {
    const n = Number(position);
    this.xpadPosition = unit(n);
    return this.xpadPosition;
  }
  get xpadTarget() { return this.spec.xpad; }
  get xpadMovesTime() { return this.type !== 'REVERB' && this.type !== 'MOBIUS'; }
  get xpadEffectSeconds() {
    const s = this.effectSeconds;
    if (!this.xpadTouched || !this.xpadMovesTime) return s;
    return s * lerp(XPAD_TIME_SPAN.min, XPAD_TIME_SPAN.max, this.xpadPosition);
  }
  toggle() { this.active = !this.active; return this.active; }
  get mix() { return this.engaged ? this.level : 0; }
  get captureSeconds() { return Math.abs(this.effectSeconds); }
}

export const SOUND_COLOR_FX = ['SPACE', 'DUB ECHO', 'SWEEP', 'NOISE', 'CRUSH', 'FILTER'];
export const SOUND_COLOR_FX_SPECS = {
  SPACE: { description: 'Adds reverberation.', colorCcw: 'adds reverberation to the middle frequency range and low frequency range', colorCw: 'adds reverberation to the middle frequency range and high frequency range', parameter: 'Feedback' },
  'DUB ECHO': { description: 'Adds reverberating echo by outputting the sounds slightly delayed from the original sound several times and attenuating them.', colorCcw: 'adds reverberating echo to the middle frequency range', colorCw: 'adds reverberating echo to the high frequency range', parameter: 'Feedback' },
  SWEEP: { description: 'Adds a notch filter effect or a bandpass filter effect.', colorCcw: 'gradually increases the bandwidth of the notch filter', colorCw: 'gradually narrows the bandwidth of the bandpass filter', parameter: 'Center frequency of the filter' },
  NOISE: { description: 'Outputs filtered white noise mixed with the sound of the channel.', colorCcw: 'lowers the cut-off frequency for the filter which passes white noise through', colorCw: 'raises the cut-off frequency for the filter which passes white noise through', parameter: 'Volume of the noise', eqIso: 'Noise quality' },
  CRUSH: { description: 'Outputs a \u2018crushed\u2019 version of the original sound.', colorCcw: 'outputs the crush sound', colorCw: 'passes the crush sound through the high-pass filter', parameter: 'Crush effect' },
  FILTER: { description: 'Outputs filtered sound.', colorCcw: 'lowers the cut-off frequency of the low-pass filter', colorCw: 'raises the cut-off frequency of the high-pass filter', parameter: 'Resonance' },
};
export const SOUND_COLOR_FX_RANGES = {
  FILTER: { cutoffHz: { min: 20, max: 20000 }, lowpassMinHz: 40, highpassMaxHz: 12000, resonanceDb: { min: 2.3, max: 10 } },
  CRUSH: { bits: { min: 2, max: 16 }, highpassHz: { min: 200, max: 6200 } },
  NOISE: { centerHz: 1200, octaves: 4 },
  SWEEP: { centerHz: { min: 120, max: 12120 }, q: { notch: { min: 0.7, max: 4.7 }, bandpass: { min: 0.7, max: 12.7 } } },
  'DUB ECHO': { seconds: { min: 0.125, max: 1.125 }, toneHz: { mid: 1200, high: 6000 }, feedbackMax: 0.95 },
  SPACE: { toneHz: { low: 400, high: 4000 }, feedbackMax: 0.6 },
};
export const CHANNEL_EQ_DB = { min: -26, max: 6 };

const EQ_DB_PER_OCTAVE = 16; // channel EQ dB that shift the noise filter by one octave
const eqDb = (v) => clamp(v ?? 0, CHANNEL_EQ_DB.min, CHANNEL_EQ_DB.max);
// NOISE: the channel EQ/ISOLATOR shapes the noise (HI/LOW tilt the cutoff, MID sets the Q).
export function noiseQuality(cutoffHz, eq = {}) {
  const tilt = (eqDb(eq.high) - eqDb(eq.low)) / EQ_DB_PER_OCTAVE;
  return { cutoffHz: cutoffHz * 2 ** tilt, q: 2 ** (eqDb(eq.mid) / EQ_DB_PER_OCTAVE) };
}
const logSweep = (from, to, t) => from * (to / from) ** t;

// COLOR knob value (-1..1), PARAMETER knob (0..1) and channel EQ to effect parameters.
export function soundColorParameters(type, value, parameter = 0.5, eq = {}) {
  const v = Number(value);
  const amount = clamp(Math.abs(v), 0, 1);
  const clockwise = v >= 0;
  const p = unit(parameter);
  const R = SOUND_COLOR_FX_RANGES;
  switch (type) {
    case 'DUB ECHO':
      return { mode: 'delay', amount, feedback: p * R['DUB ECHO'].feedbackMax, seconds: lerp(R['DUB ECHO'].seconds.min, R['DUB ECHO'].seconds.max, amount), toneHz: clockwise ? R['DUB ECHO'].toneHz.high : R['DUB ECHO'].toneHz.mid };
    case 'SWEEP': {
      const q = clockwise ? lerp(R.SWEEP.q.bandpass.min, R.SWEEP.q.bandpass.max, amount) : lerp(R.SWEEP.q.notch.max, R.SWEEP.q.notch.min, amount);
      return { mode: clockwise ? 'bandpass' : 'notch', amount, centerHz: logSweep(R.SWEEP.centerHz.min, R.SWEEP.centerHz.max, p), q };
    }
    case 'NOISE': {
      const shaped = noiseQuality(R.NOISE.centerHz * 2 ** (R.NOISE.octaves * v), eq);
      return { mode: 'noise', amount, cutoffHz: shaped.cutoffHz, noiseQ: shaped.q, volume: p };
    }
    case 'CRUSH':
      return { mode: 'bits', amount, bits: Math.round(lerp(R.CRUSH.bits.max, R.CRUSH.bits.min, p)), highpassHz: v > 0 ? lerp(R.CRUSH.highpassHz.min, R.CRUSH.highpassHz.max, amount) : 20 };
    case 'FILTER': {
      const cutoffHz = clockwise ? logSweep(R.FILTER.cutoffHz.min, R.FILTER.highpassMaxHz, amount) : logSweep(R.FILTER.cutoffHz.max, R.FILTER.lowpassMinHz, amount);
      return { mode: clockwise ? 'highpass' : 'lowpass', amount, cutoffHz, resonance: p, resonanceDb: lerp(R.FILTER.resonanceDb.min, R.FILTER.resonanceDb.max, p) };
    }
    default:
      return { mode: 'reverb', amount, wet: amount, feedback: p * R.SPACE.feedbackMax, toneHz: clockwise ? R.SPACE.toneHz.high : R.SPACE.toneHz.low };
  }
}
