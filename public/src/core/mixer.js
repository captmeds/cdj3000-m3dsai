/**
 * DJM-style mixer model: channels, crossfader, headphones, mic, insert, color FX.
 *
 * Original M3DS work for DJPRO3000. Behaviour matches the prior public API
 * as recorded by tests/fixtures/s5/record-mixer.mjs (golden + digests).
 *
 * Copyright (c) 2026 M3DS AI
 * SPDX-License-Identifier: MIT
 */
import { assertLive } from './guard.js';
import { clamp, dbToGain } from './units.js';
import {
  BEAT_FX_BALANCE_TYPES,
  BeatFx,
  beatFxRouting,
  SOUND_COLOR_FX,
  soundColorParameters,
  beatFxBalanceGains,
} from './fx.js';

export const BOOTH_EQ_MAX_DB = 6;
export const BOOTH_EQ_MIN_DB = -12;
export const BOOTH_MUTE_WHEN_MIC = ['OFF', 'ON'];
export const CROSSFADER_ASSIGN = ['A', 'THRU', 'B'];
export const CROSSFADER_CURVES = ['steep', 'intermediate', 'gradual'];
export const EQ_CURVES = ['ISOLATOR', 'EQUALIZER'];
export const EQ_MAX_DB = 6;
export const EQ_MIN_DB = -26;
export const FADER_CURVES = ['steep-top', 'gradual', 'steep-bottom'];
export const FADER_CURVE_LABELS = {
  'steep-top': 'steep at the top',
  gradual: 'gradual',
  'steep-bottom': 'steep from the bottom',
};
export const HEADPHONE_SECTIONS = ['A', 'B'];
export const INPUT_SOURCES = ['Bluetooth', 'USB A, B', 'DIGITAL', 'LINE', 'PHONO', 'RETURN', 'USB'];
export const INSERT_SOURCES = ['RETURN', 'USB'];
export const MIC_ECHO_BEATS = [0.125, 0.25, 0.5, 0.75, 1, 2, 4, 8];
export const MIC_EQ_MAX_DB = 12;
export const MIC_EQ_MIN_DB = -12;
export const MIC_FX_TYPES = ['ECHO', 'PITCH', 'MEGAPHONE'];
export const MIC_INPUTS = ['mic1', 'mic2'];
export const MIC_LOW_CUT_HZ = 100;
export const MIC_LOW_CUT_OPTIONS = ['OFF', 'ON'];
export const OUTPUT_ATTENUATION_DB = [0, -3, -6, -9, -12];
export const OUTPUT_FORMATS = ['STEREO', 'MONO'];
export const PHANTOM_LOCKS = ['LOCKED', 'UNLOCKED'];
export const RIG_INPUT_SOURCE = 'DIGITAL';
export const SEND_CHANNELS = ['CH1', 'CH2', 'CH3', 'CH4', 'CF.A', 'CF.B', 'MASTER'];
export const SEND_LEVEL_DEFAULT = 0.5;
export const TALKOVER_DEFAULT_DB = -18;
export const TALKOVER_GATE = 0.02;
export const TALKOVER_LEVELS_DB = [-Infinity, -24, -18, -12, -6];
export const TALKOVER_MODES = ['ADVANCED', 'NORMAL'];
export const TRIM_MAX_DB = 9;
export const TRIM_MIN_DB = -26;

export const MIXER_LAMP_LAWS = {
  "channel.beatFx": {
    "page": 25,
    "item": 8,
    "on": "lit",
    "second": "blink",
    "secondWhat": "the effect is applied to this channel",
    "printed": "Lights up on the channel selected with the [CH SELECT] button."
  },
  "master.clip": {
    "page": 26,
    "item": 14,
    "on": "lit",
    "printed": "Lights up when excessive volume is output from the [MASTER 1] or [MASTER 2] terminals."
  },
  "mic.talkover": {
    "page": 34,
    "item": 3,
    "on": "lit",
    "printed": "Turns microphone talkover on and off. The button lights up when it’s turned on."
  },
  "mic.fx": {
    "page": 35,
    "item": 4,
    "on": "lit",
    "printed": "Select an effect to apply to the microphone sound. The selected button lights up."
  },
  "mic.reverb": {
    "page": 35,
    "item": 6,
    "on": "lit",
    "printed": "Turns the microphone reverb on and off. The button lights up when it’s turned on."
  },
  "mic.beatFx": {
    "page": 35,
    "item": 8,
    "on": "lit",
    "second": "blink",
    "secondWhat": "Beat FX is applied to the microphone sound",
    "printed": "Lights up when the [CH SELECT] button in the Beat FX section is set to [MIC], and blinks when Beat FX is applied to the microphone sound."
  },
  "mic.button": {
    "page": 35,
    "item": 9,
    "on": "lit",
    "printed": "Turn the microphone on and off. The button lights up when it’s turned on."
  },
  "mic.phantom": {
    "page": 35,
    "item": 10,
    "on": "lit",
    "printed": "The button lights up when it’s turned on and DC+48 V phantom power is supplied to the XLR plug of the [MIC 1] terminal."
  },
  "colorFx.centerLock": {
    "page": 38,
    "item": 1,
    "on": "lit",
    "printed": "Lights up when the [CENTER LOCK] switch is set to [ON]."
  },
  "colorFx.button": {
    "page": 38,
    "item": 3,
    "on": "blink",
    "printed": "Selects a Sound Color FX. The selected button blinks."
  },
  "multiIo.usbIndicator": {
    "page": 44,
    "item": 6,
    "on": "lit",
    "second": "blink",
    "secondWhat": "an incompatible mobile device is connected",
    "printed": "Lights up when a compatible mobile device is connected, and blinks when an incompatible mobile device is connected."
  },
  "insert.button": {
    "page": 44,
    "item": 4,
    "on": "blink",
    "printed": "Turns the Insert method on and off. The button blinks when it’s turned on."
  },
  "beatFx.indicator": {
    "page": 47,
    "item": 1,
    "on": "lit",
    "second": "blink",
    "secondWhat": "Beat FX is being applied",
    "printed": "The Beat FX indicator of the channel selected with the [CH SELECT] button lights up, and blinks when Beat FX is being applied."
  },
  "beatFx.quantize": {
    "page": 47,
    "item": 6,
    "on": "lit",
    "printed": "Press to turn Quantize on and off. The button lights up when it’s turned on."
  },
  "beatFx.fxFrequency": {
    "page": 47,
    "item": 8,
    "on": "lit",
    "printed": "Selects the range ([LOW]/[MID]/[HI]) to apply Beat FX to. The selected button lights up."
  },
  "beatFx.chSelect": {
    "page": 47,
    "item": 10,
    "on": "lit",
    "printed": "Selects a channel to apply a Beat FX to. The selected button lights up."
  },
  "beatFx.onOff": {
    "page": 47,
    "item": 13,
    "on": "blink",
    "printed": "Turns Beat FX on and off. The button blinks when it’s turned on."
  },
  "usb.connectionIndicator": {
    "page": 57,
    "item": 2,
    "on": "blink",
    "second": "blink",
    "secondWhat": "a PC/Mac without the dedicated software is connected, which blinks slowly",
    "printed": "Blinks when a PC/Mac is connected, and slowly blinks when a PC/Mac without the dedicated software installed is connected."
  },
  "midi.onOff": {
    "page": 58,
    "item": 3,
    "on": "lit",
    "printed": "Turns MIDI on and off. The button lights up when it’s turned on."
  },
  "midi.startStop": {
    "page": 58,
    "item": 4,
    "on": "lit",
    "printed": "The button lights up after the start message is sent, and turns off after the stop message is sent."
  },
  "bluetooth.pairing": {
    "page": 59,
    "item": 1,
    "on": "lit",
    "second": "blink",
    "secondWhat": "the unit is waiting to pair or to connect",
    "printed": "Blinks: The unit is waiting to pair (blinks at regular intervals) or to connect (blinks twice repeatedly). Lights up: The unit is connected with a Bluetooth device."
  }
};

export const MIXER_HELD_CONTROLS = [
  {
    "name": "PHONES A terminals",
    "section": "headphones",
    "page": 31,
    "reason": "Not available in the browser mixer model."
  },
  {
    "name": "PHONES B terminals",
    "section": "headphones",
    "page": 10,
    "reason": "Not available in the browser mixer model."
  },
  {
    "name": "A, B (USB) ports",
    "section": "usb",
    "page": 57,
    "reason": "Not available in the browser mixer model."
  },
  {
    "name": "USB connection indicator",
    "section": "usb",
    "page": 57,
    "reason": "Not available in the browser mixer model."
  },
  {
    "name": "MIDI START/STOP button",
    "section": "midi",
    "page": 58,
    "reason": "Not available in the browser mixer model."
  },
  {
    "name": "Mobile device connection terminal",
    "section": "multiIo",
    "page": 44,
    "reason": "Not available in the browser mixer model."
  },
  {
    "name": "USB connection indicator (MULTI I/O)",
    "section": "multiIo",
    "page": 44,
    "reason": "Not available in the browser mixer model."
  },
  {
    "name": "BLUETOOTH PAIRING button",
    "section": "bluetooth",
    "page": 59,
    "reason": "Not available in the browser mixer model."
  },
  {
    "name": "Wireless antenna",
    "section": "bluetooth",
    "page": 62,
    "reason": "Not available in the browser mixer model."
  },
  {
    "name": "PHONO terminals",
    "section": "rear",
    "page": 11,
    "reason": "Not available in the browser mixer model."
  },
  {
    "name": "LINE terminals",
    "section": "rear",
    "page": 11,
    "reason": "Not available in the browser mixer model."
  },
  {
    "name": "DIGITAL CH IN terminals",
    "section": "rear",
    "page": 11,
    "reason": "Not available in the browser mixer model."
  },
  {
    "name": "MIC 1 / MIC 2 terminals",
    "section": "rear",
    "page": 11,
    "reason": "Not available in the browser mixer model."
  },
  {
    "name": "MASTER 1 / MASTER 2 terminals",
    "section": "rear",
    "page": 11,
    "reason": "Not available in the browser mixer model."
  },
  {
    "name": "BOOTH terminals",
    "section": "rear",
    "page": 11,
    "reason": "Not available in the browser mixer model."
  },
  {
    "name": "REC OUT terminals",
    "section": "rear",
    "page": 11,
    "reason": "Not available in the browser mixer model."
  },
  {
    "name": "DIGITAL MASTER OUT terminal",
    "section": "rear",
    "page": 11,
    "reason": "Not available in the browser mixer model."
  },
  {
    "name": "LINK terminal",
    "section": "rear",
    "page": 11,
    "reason": "Not available in the browser mixer model."
  },
  {
    "name": "AC IN and the power button",
    "section": "rear",
    "page": 10,
    "reason": "Not available in the browser mixer model."
  },
  {
    "name": "Setting Utility",
    "section": "software",
    "page": 15,
    "reason": "Not available in the browser mixer model."
  }
];


export function lampStyle(law, state = {}) {
  const spec = MIXER_LAMP_LAWS[law] ?? MIXER_LAMP_LAWS['channel.beatFx'];
  if (!spec) return 'lit';
  if (state && state.second) return spec.second ?? spec.on ?? 'lit';
  return spec.on ?? 'lit';
}

export function mixerHeldControls() {
  return MIXER_HELD_CONTROLS.map((h) => ({ ...h }));
}

function unit(v) {
  return clamp(Number(v), 0, 1);
}

function nearest(list, v, current, finiteOnly = false) {
  const n = Number(v);
  if (Number.isNaN(n) || (finiteOnly && !Number.isFinite(n))) return current;
  let best = list[0];
  for (const o of list) if (Math.abs(o - n) < Math.abs(best - n)) best = o;
  return best;
}

function pickList(list, value, fallback) {
  return list.includes(value) ? value : fallback;
}

function snapDb(value, min, max, fallback = 0) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return clamp(n, min, max);
}

function eqGain(db) {
  return dbToGain(db);
}

// The three crossfader curves of the manual; past the cut point on steep the far side falls linearly.
const STEEP_CUT = 0.7;

function crossfaderGainsFor(pos, curve) {
  if (curve === 'steep') {
    return {
      a: pos <= STEEP_CUT ? 1 : (1 - pos) / (1 - STEEP_CUT),
      b: pos >= -STEEP_CUT ? 1 : (1 + pos) / (1 - STEEP_CUT),
    };
  }
  const t = (pos + 1) / 2;
  if (curve === 'gradual') return { a: 1 - t, b: t };
  return { a: t <= 0.5 ? 1 : 2 * (1 - t), b: t >= 0.5 ? 1 : 2 * t };
}

export class LinkCue {
  constructor() {
    this.held = false;
    this.deckId = null;
    this.monitoring = null;
  }
  arm(deckId) {
    this.deckId = deckId;
    return deckId;
  }
  armedFor(deckId) {
    return this.held && this.deckId === deckId;
  }
  press(deckId) {
    if (deckId != null) this.deckId = deckId;
    this.held = true;
    return true;
  }
  release() {
    this.held = false;
    return false;
  }
  touchCueAt() {
    return null;
  }
  releaseTouchCue() {
    return null;
  }
  toJSON() {
    return { held: this.held, deckId: this.deckId, monitoring: this.monitoring };
  }
}

export class MixerChannel {
  static faderGainFor(fader, curve) {
    const x = Number(fader);
    if (!Number.isFinite(x)) return NaN;
    const t = clamp(x, 0, 1);
    const c = FADER_CURVES.includes(curve) ? curve : 'gradual';
    if (c === 'gradual') return t;
    if (c === 'steep-top') return t ** 3.2;
    // steep-bottom: 1 - (1-t)^3
    return 1 - (1 - t) ** 3;
  }

  constructor(index) {
    this.index = index;
    this.name = `CH${index + 1}`;
    this.trimDb = 0;
    this.eq = { high: 0, mid: 0, low: 0 };
    this.fader = 1;
    this.faderCurve = 'gradual';
    this.cueA = false;
    this.cueB = false;
    this.crossfaderAssign = 'THRU';
    this.colorFx = 0;
    this.source = this.name;
    this.inputSource = RIG_INPUT_SOURCE;
    this.trimGain = 1;
    this.eqGains = { high: 1, mid: 1, low: 1 };
    this.faderGain = 1;
  }

  get cue() {
    return this.cueA;
  }

  get inputSourceGain() {
    return this.inputSource === RIG_INPUT_SOURCE ? 1 : 0;
  }

  get gainChain() {
    return {
      trim: this.trimGain,
      eq: { ...this.eqGains },
      fader: this.faderGain,
      colorFx: this.colorFx,
      source: this.inputSourceGain,
    };
  }

  isCued(section) {
    if (section === 'A') return this.cueA;
    if (section === 'B') return this.cueB;
    return false;
  }

  recompute() {
    this.trimGain = dbToGain(this.trimDb);
    this.eqGains = { high: dbToGain(this.eq.high), mid: dbToGain(this.eq.mid), low: dbToGain(this.eq.low) };
    this.faderGain = MixerChannel.faderGainFor(this.fader, this.faderCurve);
    return this;
  }

  setTrimDb(db) {
    this.trimDb = clamp(Number(db), TRIM_MIN_DB, TRIM_MAX_DB);
    this.recompute();
    return this.trimDb;
  }

  setEq(band, db) {
    if (band !== 'high' && band !== 'mid' && band !== 'low') return null;
    this.eq[band] = clamp(Number(db), EQ_MIN_DB, EQ_MAX_DB);
    this.recompute();
    return this.eq[band];
  }

  setFader(v) {
    this.fader = unit(v);
    this.recompute();
    return this.fader;
  }

  setFaderCurve(curve) {
    this.faderCurve = pickList(FADER_CURVES, curve, this.faderCurve);
    this.recompute();
    return this.faderCurve;
  }

  setCue(on) {
    this.cueA = Boolean(on);
    return this.cue;
  }

  setCueFor(section, on) {
    if (section === 'A') this.cueA = Boolean(on);
    else if (section === 'B') this.cueB = Boolean(on);
    return section === 'A' ? this.cueA : section === 'B' ? this.cueB : false;
  }

  setCrossfaderAssign(assign) {
    this.crossfaderAssign = pickList(CROSSFADER_ASSIGN, assign, this.crossfaderAssign);
    return this.crossfaderAssign;
  }

  setColorFx(v) {
    this.colorFx = clamp(Number(v), -1, 1);
    return this.colorFx;
  }

  setInputSource(src) {
    this.inputSource = pickList(INPUT_SOURCES, src, this.inputSource);
    return this.inputSource;
  }
}

export class MicSection {
  constructor() {
    this.micOn = false;
    this.pushToTalk = false;
    this.levels = { mic1: 0.7, mic2: 0.7 };
    this.eq = { high: 0, low: 0 };
    this.eqGains = { high: 1, low: 1 };
    this.talkover = false;
    this.talkoverMode = 'ADVANCED';
    this.talkoverLevelDb = TALKOVER_DEFAULT_DB;
    this.fx = null;
    this.fxParameter = 0.5;
    this.reverb = false;
    this.reverbParameter = 0.5;
    this.lowCut = true;
    this.echoBeats = 1;
    this.phantom = false;
    this.phantomLock = 'LOCKED';
    this.capture = false;
    this.captureState = 'idle';
    this.captureReason = '';
    this.signal = 0;
  }

  get on() {
    return this.micOn || this.pushToTalk;
  }

  get ducking() {
    return Boolean(this.on && this.talkover);
  }

  get duckDb() {
    return this.ducking ? this.talkoverLevelDb : 0;
  }

  get duckGain() {
    return dbToGain(this.duckDb);
  }

  inputGains() {
    if (!this.on) return { mic1: 0, mic2: 0 };
    return { ...this.levels };
  }

  setMicOn(on) {
    this.micOn = Boolean(on);
    return this.micOn;
  }

  toggleMic() {
    this.micOn = !this.micOn;
    return this.micOn;
  }

  setLevel(input, level) {
    if (!MIC_INPUTS.includes(input)) return null;
    this.levels[input] = unit(level);
    return this.levels[input];
  }

  setEq(band, db) {
    if (band !== 'high' && band !== 'low') return null;
    this.eq[band] = clamp(Number(db), MIC_EQ_MIN_DB, MIC_EQ_MAX_DB);
    this.eqGains[band] = dbToGain(this.eq[band]);
    return this.eq[band];
  }

  setLowCut(v) {
    this.lowCut = Boolean(v);
    return this.lowCut;
  }

  setTalkover(on) {
    this.talkover = Boolean(on);
    return this.talkover;
  }

  setTalkoverMode(mode) {
    this.talkoverMode = pickList(TALKOVER_MODES, mode, this.talkoverMode);
    return this.talkoverMode;
  }

  setTalkoverLevelDb(db) {
    this.talkoverLevelDb = nearest(TALKOVER_LEVELS_DB, db, this.talkoverLevelDb);
    return this.talkoverLevelDb;
  }

  setPhantom(on) {
    this.phantom = this.phantomLock === 'LOCKED' ? false : Boolean(on);
    return this.phantom;
  }

  setPhantomLock(lock) {
    this.phantomLock = pickList(PHANTOM_LOCKS, lock, this.phantomLock);
    if (this.phantomLock === 'LOCKED') this.phantom = false;
    return this.phantomLock;
  }

  setPushToTalk(on) {
    this.pushToTalk = Boolean(on);
    return this.pushToTalk;
  }

  setFx(type) {
    if (type == null || type === 'OFF') this.fx = null;
    else if (MIC_FX_TYPES.includes(type)) this.fx = type;
    return this.fx;
  }

  setFxParameter(v) {
    this.fxParameter = unit(v);
    return this.fxParameter;
  }

  setReverb(on) {
    this.reverb = Boolean(on);
    return this.reverb;
  }

  setReverbParameter(v) {
    this.reverbParameter = unit(v);
    return this.reverbParameter;
  }

  setEchoBeats(beats) {
    if (MIC_ECHO_BEATS.includes(beats)) this.echoBeats = beats;
    return this.echoBeats;
  }

  cycleEchoBeats(dir = 1) {
    const n = MIC_ECHO_BEATS.length;
    const i = MIC_ECHO_BEATS.indexOf(this.echoBeats) + Number(dir);
    this.echoBeats = MIC_ECHO_BEATS[((i % n) + n) % n];
    return this.echoBeats;
  }

  setSignal(v) {
    this.signal = unit(v);
    return this.signal;
  }

  setCapture(state, reason = '') {
    this.captureState = state;
    this.capture = state === 'live';
    this.captureReason = reason;
    if (!this.capture) this.signal = 0;
    return state;
  }

  toJSON() {
    return {
      on: this.on,
      micOn: this.micOn,
      pushToTalk: this.pushToTalk,
      levels: { ...this.levels },
      eq: { ...this.eq },
      talkover: this.talkover,
      talkoverMode: this.talkoverMode,
      talkoverLevelDb: this.talkoverLevelDb,
      ducking: this.ducking,
      fx: this.fx,
      fxParameter: this.fxParameter,
      reverb: this.reverb,
      reverbParameter: this.reverbParameter,
      lowCut: this.lowCut,
      echoBeats: this.echoBeats,
      phantom: this.phantom,
      phantomLock: this.phantomLock,
      capture: this.captureState,
      captureReason: this.captureReason,
      signal: this.signal,
    };
  }
}

export class Mixer {
  constructor(channelCount = 4) {
    assertLive('mixer');
    this.crossfader = 0;
    this.crossfaderCurve = 'gradual';
    this.eqCurve = 'ISOLATOR';
    this.masterLevel = 0.8;
    this.masterMono = false;
    this.masterAttenuationDb = 0;
    this.boothLevel = 0.8;
    this.boothMono = false;
    this.boothAttenuationDb = 0;
    this.boothMuteWhenMicOn = false;
    this.boothEq = { high: 0, low: 0 };
    this.boothEqGains = { high: 1, low: 1 };
    this.colorFxType = 'FILTER';
    this.colorFxParameter = 0.5;
    this.colorFxEnabled = true;
    this.centerLock = false;
    this.faderStart = false;
    this.crossfaderStart = false;
    this.peakHold = false;

    this.masterMeter = { left: 0, right: 0 };
    this.insert = {
      engaged: false,
      source: 'RETURN',
      sendChannel: 'CH1',
      sendLevel: SEND_LEVEL_DEFAULT,
    };
    this.headphones = {
      A: { mix: 0, level: 0.7, monoSplit: false, cueMaster: false },
      B: { mix: 0, level: 0.7, monoSplit: false, cueMaster: false },
    };
    this.channels = Array.from({ length: channelCount }, (_, i) => new MixerChannel(i));
    this.channelMeters = this.channels.map(() => 0);
    this.mic = new MicSection();
    this.linkCue = new LinkCue();
    this.beatFx = new BeatFx({ bpm: 120 });
    for (const ch of this.channels) ch.recompute();
  }

  get masterAttenuationGain() {
    return dbToGain(this.masterAttenuationDb);
  }
  get masterOutputGain() {
    return this.masterLevel * this.masterAttenuationGain;
  }
  get boothAttenuationGain() {
    return dbToGain(this.boothAttenuationDb);
  }
  get boothGainLevel() {
    return this.boothLevel;
  }
  get boothOutputGain() {
    return this.boothMuted ? 0 : this.boothLevel * this.boothAttenuationGain;
  }
  get boothMuted() {
    return Boolean(this.boothMuteWhenMicOn && this.mic.on);
  }
  get channelFadersUp() {
    return this.channels.reduce((n, ch) => n + (ch.fader > 0 ? 1 : 0), 0);
  }
  get monoSplitActive() {
    return HEADPHONE_SECTIONS.some((s) => this.headphones[s].monoSplit);
  }
  get insertOn() {
    return Boolean(this.insert.engaged) && !this.insertAutoOff;
  }
  // The insert drops out when a routed channel is itself fed from the return input (feedback guard).
  get insertAutoOff() {
    return this.channels.some((ch, i) => ch.inputSource === 'RETURN' && this.#insertRoutes(i));
  }
  get insertReturnGain() {
    return this.insert.engaged ? 1 : 0;
  }
  get beatFxSendMaster() {
    return this.beatFx.channel === 'MASTER' ? 1 : 0;
  }
  get beatFxSendMic() {
    return this.beatFx.channel === 'MIC' ? 1 : 0;
  }
  get beatFxBalance() {
    const fx = this.beatFx;
    if (!fx.active || !BEAT_FX_BALANCE_TYPES.includes(fx.type)) return 1;
    return beatFxBalanceGains(fx.level).dry;
  }
  get beatFxReturnGain() {
    return 1;
  }
  get beatFxMasterDryGain() {
    return this.beatFxSendMaster ? this.beatFxBalance : 1;
  }
  get beatFxMicDryGain() {
    return this.beatFxSendMic ? this.beatFxBalance : 1;
  }
  get micEchoSeconds() {
    const bpm = Number(this.beatFx?.bpm) || 120;
    return (this.mic.echoBeats * 60) / bpm;
  }

  setCrossfader(v) {
    this.crossfader = clamp(Number(v), -1, 1);
    return this.crossfader;
  }
  setCrossfaderCurve(c) {
    this.crossfaderCurve = pickList(CROSSFADER_CURVES, c, this.crossfaderCurve);
    return this.crossfaderCurve;
  }
  setEqCurve(c) {
    this.eqCurve = pickList(EQ_CURVES, c, this.eqCurve);
    for (const ch of this.channels) ch.recompute();
    return this.eqCurve;
  }
  setFaderCurve(c) {
    const curve = pickList(FADER_CURVES, c, null);
    if (!curve) return this.channels[0]?.faderCurve ?? null;
    for (const ch of this.channels) ch.setFaderCurve(curve);
    return curve;
  }
  setMasterLevel(v) {
    this.masterLevel = unit(v);
    return this.masterLevel;
  }
  setMasterMono(v) {
    this.masterMono = Boolean(v);
    return this.masterMono;
  }
  setMasterFormat(f) {
    if (OUTPUT_FORMATS.includes(f)) this.masterMono = f === 'MONO';
    return this.masterMono ? 'MONO' : 'STEREO';
  }
  setMasterAttenuationDb(db) {
    this.masterAttenuationDb = nearest(OUTPUT_ATTENUATION_DB, db, this.masterAttenuationDb, true);
    return this.masterAttenuationDb;
  }
  setBoothLevel(v) {
    this.boothLevel = unit(v);
    return this.boothLevel;
  }
  setBoothMono(v) {
    this.boothMono = Boolean(v);
    return this.boothMono;
  }
  setBoothFormat(f) {
    if (OUTPUT_FORMATS.includes(f)) this.boothMono = f === 'MONO';
    return this.boothMono ? 'MONO' : 'STEREO';
  }
  setBoothAttenuationDb(db) {
    this.boothAttenuationDb = nearest(OUTPUT_ATTENUATION_DB, db, this.boothAttenuationDb, true);
    return this.boothAttenuationDb;
  }
  setBoothMuteWhenMicOn(v) {
    this.boothMuteWhenMicOn = Boolean(v);
    return this.boothMuteWhenMicOn;
  }
  setBoothEq(band, db) {
    if (band !== 'high' && band !== 'low') return null;
    this.boothEq[band] = clamp(Number(db), BOOTH_EQ_MIN_DB, BOOTH_EQ_MAX_DB);
    this.boothEqGains[band] = dbToGain(this.boothEq[band]);
    return this.boothEq[band];
  }
  setColorFxType(type) {
    if (SOUND_COLOR_FX.includes(type)) this.colorFxType = type;
    return this.colorFxType;
  }
  setColorFxParameter(v) {
    this.colorFxParameter = unit(v);
    return this.colorFxParameter;
  }
  cycleColorFxType(dir = 1) {
    const n = SOUND_COLOR_FX.length;
    const i = SOUND_COLOR_FX.indexOf(this.colorFxType) + Number(dir);
    this.colorFxType = SOUND_COLOR_FX[((i % n) + n) % n];
    return this.colorFxType;
  }
  toggleColorFxType(type) {
    if (!SOUND_COLOR_FX.includes(type)) return this.colorFxType;
    if (this.colorFxEnabled && this.colorFxType === type) {
      this.colorFxEnabled = false;
      return null;
    }
    this.colorFxType = type;
    this.colorFxEnabled = true;
    return type;
  }
  setCenterLock(on) {
    this.centerLock = Boolean(on);
    return this.centerLock;
  }
  setMonoSplit(section, on) {
    if (!HEADPHONE_SECTIONS.includes(section)) return null;
    this.headphones[section].monoSplit = Boolean(on);
    return this.headphones[section].monoSplit;
  }
  setHeadphoneLevel(section, level) {
    const s = this.headphones[section];
    if (!HEADPHONE_SECTIONS.includes(section)) return null;
    s.level = unit(level);
    return s.level;
  }
  setHeadphoneMix(section, mix) {
    const s = this.headphones[section];
    if (!HEADPHONE_SECTIONS.includes(section)) return null;
    s.mix = unit(mix);
    return s.mix;
  }
  setCueMaster(section, on) {
    if (!HEADPHONE_SECTIONS.includes(section)) return null;
    this.headphones[section].cueMaster = Boolean(on);
    return this.headphones[section].cueMaster;
  }
  setInsert(on) {
    this.insert.engaged = Boolean(on);
    return this.insert.engaged;
  }
  toggleInsert() {
    this.insert.engaged = !this.insert.engaged;
    return this.insert.engaged;
  }
  setInsertSource(src) {
    this.insert.source = pickList(INSERT_SOURCES, src, this.insert.source);
    return this.insert.source;
  }
  setInsertSendChannel(ch) {
    this.insert.sendChannel = pickList(SEND_CHANNELS, ch, this.insert.sendChannel);
    return this.insert.sendChannel;
  }
  setInsertSendLevel(v) {
    this.insert.sendLevel = unit(v);
    return this.insert.sendLevel;
  }
  setBpm(bpm) {
    this.beatFx.setMeasuredBpm(bpm);
    return this.beatFx.bpm;
  }
  setLinkCue(held, deckId) {
    if (held) this.linkCue.press(deckId);
    else this.linkCue.release();
    return Boolean(held);
  }
  touchCueAt(pos, deckId) {
    return this.linkCue.touchCueAt(pos, deckId);
  }
  releaseTouchCue(deckId) {
    return this.linkCue.releaseTouchCue(deckId);
  }

  crossfaderGains() {
    return crossfaderGainsFor(this.crossfader, this.crossfaderCurve);
  }

  channelLevel(i) {
    const ch = this.channels[i];
    if (!ch || this.insertReplacesChannel(i)) return 0;
    const g = ch.eqGains;
    const eq = (g.high + g.mid + g.low) / 3;
    return this.masterLevel * ch.trimGain * eq * ch.faderGain * this.gainForChannel(i) * ch.inputSourceGain;
  }

  gainForChannel(i) {
    const ch = this.channels[i];
    if (!ch) return 0;
    const xf = this.crossfaderGains();
    if (ch.crossfaderAssign === 'A') return xf.a;
    if (ch.crossfaderAssign === 'B') return xf.b;
    return 1;
  }

  headphoneGains(section = 'A') {
    const s = this.headphones[section] ?? this.headphones.A;
    const angle = (s.mix * Math.PI) / 2;
    return { cue: Math.cos(angle) * s.level, master: Math.sin(angle) * s.level };
  }

  monitorGains() {
    const a = this.headphoneGains('A');
    const b = this.headphoneGains('B');
    return { cue: a.cue + b.cue, master: a.master + b.master };
  }

  monoSplitGains() {
    const active = this.monoSplitActive;
    const { A, B } = this.headphones;
    return {
      active,
      left: { cueA: active ? A.level : 0, cueB: 0 },
      right: { cueA: 0, cueB: active ? B.level : 0, master: active ? A.level : 0 },
    };
  }

  cueMasterSend(section) {
    return this.headphones[section]?.cueMaster ? 1 : 0;
  }

  cueSend(channelIndex) {
    return this.channels[channelIndex]?.cueA ? 1 : 0;
  }

  colorFxParameters(channelIndex) {
    const ch = this.channels[channelIndex];
    if (!ch) return null;
    if (!this.colorFxEnabled) return { mode: 'bypass', amount: 0 };
    return soundColorParameters(this.colorFxType, ch.colorFx, this.colorFxParameter);
  }

  beatFxSendGain(channelIndex) {
    const sel = this.beatFx.channel;
    if (typeof channelIndex !== 'number') return 0;
    if (sel === `CH${channelIndex + 1}`) return 1;
    if (sel === 'CF.A' || sel === 'CF.B') {
      return this.channels[channelIndex]?.crossfaderAssign === sel.slice(3) ? 1 : 0;
    }
    return 0;
  }

  beatFxDryGain(channelIndex) {
    return this.beatFxSendGain(channelIndex) ? this.beatFxBalance : 1;
  }

  beatFxChannelIndicator(channelIndex) {
    if (!this.beatFxSendGain(channelIndex)) return 'off';
    return this.beatFx.active ? 'blink' : 'on';
  }

  beatFxTapsChannel(channelIndex) {
    return this.beatFxSendGain(channelIndex) > 0;
  }

  #insertFeeds(channelIndex) {
    const ch = this.channels[channelIndex];
    if (typeof channelIndex !== 'number' || !ch) return 0;
    const want = this.insert.sendChannel;
    if (want === ch.name) return 1;
    if (want === 'MASTER') return this.gainForChannel(channelIndex);
    if (want === 'CF.A' || want === 'CF.B') {
      return ch.crossfaderAssign === want.slice(3) ? this.gainForChannel(channelIndex) : 0;
    }
    return 0;
  }

  insertSendGain(channelIndex) {
    if (this.insertAutoOff) return 0;
    const f = this.#insertFeeds(channelIndex);
    return f ? this.insert.sendLevel * f : 0;
  }

  // Whether a channel sits on the insert send route at all, independent of its gain.
  #insertRoutes(i) {
    const ch = this.channels[i];
    if (!ch) return false;
    const send = this.insert.sendChannel;
    if (send === 'MASTER') return true;
    if (send === 'CF.A') return ch.crossfaderAssign === 'A';
    if (send === 'CF.B') return ch.crossfaderAssign === 'B';
    return send === ch.name;
  }

  insertReplacesChannel(channelIndex) {
    return Boolean(this.insert.engaged) && this.#insertRoutes(channelIndex);
  }

  linkCueArmedFor(deckId) {
    return this.linkCue.armedFor(deckId);
  }

  toJSON() {
    return {
      crossfader: this.crossfader,
      crossfaderCurve: this.crossfaderCurve,
      eqCurve: this.eqCurve,
      masterLevel: this.masterLevel,
      masterOutput: { attenuationDb: this.masterAttenuationDb, format: this.masterMono ? 'MONO' : 'STEREO' },
      boothLevel: this.boothLevel,
      boothEq: { ...this.boothEq },
      boothOutput: {
        attenuationDb: this.boothAttenuationDb,
        format: this.boothMono ? 'MONO' : 'STEREO',
        muteWhenMicOn: this.boothMuteWhenMicOn,
        muted: this.boothMuted,
      },
      colorFx: {
        type: this.colorFxType,
        parameter: this.colorFxParameter,
        centerLock: this.centerLock,
        on: this.colorFxEnabled,
      },
      insert: {
        engaged: this.insert.engaged,
        source: this.insert.source,
        sendChannel: this.insert.sendChannel,
        sendLevel: this.insert.sendLevel,
        on: this.insertOn,
        autoOff: this.insertAutoOff,
      },
      linkCue: this.linkCue.toJSON(),
      beatFx: this.beatFx
        ? {
            type: this.beatFx.type,
            beat: this.beatFx.fraction ?? this.beatFx.beatsByType?.[this.beatFx.type] ?? 1,
            timeMillis: this.beatFx.timeMillis,
            bpm: this.beatFx.bpm,
            bpmMode: this.beatFx.bpmMode,
            quantize: this.beatFx.quantize,
            channel: this.beatFx.channel,
            level: this.beatFx.level,
            depth: this.beatFx.depth,
            active: this.beatFx.active,
            bands: { ...(this.beatFx.frequencyBands ?? { low: true, mid: true, hi: true }) },
          }
        : null,
      mic: this.mic.toJSON(),
      headphones: {
        A: { ...this.headphones.A },
        B: { ...this.headphones.B },
      },
      channels: this.channels.map((ch) => ({
        trimDb: ch.trimDb,
        eq: { high: ch.eq.high, mid: ch.eq.mid, low: ch.eq.low },
        fader: ch.fader,
        cueA: ch.cueA,
        cueB: ch.cueB,
        assign: ch.crossfaderAssign,
        colorFx: ch.colorFx,
        inputSource: ch.inputSource,
      })),
    };
  }
}
