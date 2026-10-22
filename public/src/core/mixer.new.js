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

function unit(v, fallback = 0) {
  const n = Number(v);
  if (!Number.isFinite(n)) return fallback;
  return clamp(n, 0, 1);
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

const STEEP_CUT = 0.7;

function crossfaderGainsFor(pos, curve) {
  const x = clamp(Number(pos) || 0, -1, 1);
  if (curve === 'gradual') {
    return { a: 0.5 * (1 - x), b: 0.5 * (1 + x) };
  }
  if (curve === 'intermediate') {
    return {
      a: x < 0 ? 1 : 1 - x,
      b: x > 0 ? 1 : 1 + x,
    };
  }
  // steep: full both near centre; cut the leaving side past ±0.7
  let a = 1;
  let b = 1;
  if (x > STEEP_CUT) a = clamp(1 - (x - STEEP_CUT) / (1 - STEEP_CUT), 0, 1);
  if (x < -STEEP_CUT) b = clamp(1 - (-STEEP_CUT - x) / (1 - STEEP_CUT), 0, 1);
  if (x >= 1) a = 0;
  if (x <= -1) b = 0;
  return { a, b };
}

export class LinkCue {
  constructor() {
    this.held = false;
    this.deckId = null;
    this.monitoring = null;
    this._armed = null;
  }
  arm(deckId) {
    this._armed = deckId ?? null;
    return deckId;
  }
  armedFor(deckId) {
    return this.held && this.deckId === deckId;
  }
  press(deckId) {
    this.held = true;
    this.deckId = deckId ?? null;
    return this.toJSON();
  }
  release() {
    this.held = false;
    return this.toJSON();
  }
  touchCueAt(_pos, _deckId) {
    return this.toJSON();
  }
  releaseTouchCue(_deckId) {
    return this.toJSON();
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

  constructor(index, mixer) {
    this.index = index;
    this.name = `CH${index + 1}`;
    this.mixer = mixer;
    this.trimDb = 0;
    this.trimGain = 1;
    this.eq = { high: 0, mid: 0, low: 0 };
    this.eqGains = { high: 1, mid: 1, low: 1 };
    this.fader = 1;
    this.faderCurve = 'gradual';
    this.faderGain = 1;
    this.cueA = false;
    this.cueB = false;
    this.crossfaderAssign = 'THRU';
    this.colorFx = 0;
    this.source = this.name;
    this.inputSource = RIG_INPUT_SOURCE;
  }

  get cue() {
    return this.cueA;
  }

  get inputSourceGain() {
    return 1;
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
    this.eqGains = {
      high: eqGain(this.eq.high),
      mid: eqGain(this.eq.mid),
      low: eqGain(this.eq.low),
    };
    this.faderGain = MixerChannel.faderGainFor(this.fader, this.faderCurve);
    if (!Number.isFinite(this.faderGain)) this.faderGain = 0;
    return this.gainChain;
  }

  setTrimDb(db) {
    this.trimDb = snapDb(db, TRIM_MIN_DB, TRIM_MAX_DB, this.trimDb);
    this.recompute();
    return this.trimDb;
  }

  setEq(band, db) {
    if (!['high', 'mid', 'low'].includes(band)) return this.eq;
    this.eq[band] = snapDb(db, EQ_MIN_DB, EQ_MAX_DB, this.eq[band]);
    this.recompute();
    return this.eq;
  }

  setFader(v) {
    this.fader = unit(v, this.fader);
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
    this.colorFx = unit(v, this.colorFx);
    return this.colorFx;
  }

  setInputSource(src) {
    this.inputSource = pickList(INPUT_SOURCES, src, this.inputSource);
    return this.inputSource;
  }

  toJSON() {
    return {
      index: this.index,
      name: this.name,
      trimDb: this.trimDb,
      eq: { ...this.eq },
      fader: this.fader,
      faderCurve: this.faderCurve,
      cueA: this.cueA,
      cueB: this.cueB,
      crossfaderAssign: this.crossfaderAssign,
      colorFx: this.colorFx,
      source: this.source,
      inputSource: this.inputSource,
      trimGain: this.trimGain,
      eqGains: { ...this.eqGains },
      faderGain: this.faderGain,
    };
  }
}

export class MicSection {
  constructor(mixer) {
    this.mixer = mixer;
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
    this.capture = 'idle';
    this.captureState = false;
    this.captureReason = '';
    this.signal = 0;
  }

  get on() {
    return this.micOn;
  }
  set on(v) {
    this.micOn = Boolean(v);
  }

  get ducking() {
    return Boolean(this.micOn && this.talkover);
  }

  get duckDb() {
    if (!this.ducking) return 0;
    if (this.talkoverLevelDb == null || !Number.isFinite(this.talkoverLevelDb)) return null;
    return this.talkoverLevelDb;
  }

  get duckGain() {
    const db = this.duckDb;
    if (db == null) return this.ducking ? 0 : 1;
    return dbToGain(db);
  }

  inputGains() {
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
    if (!MIC_INPUTS.includes(input)) return this.levels;
    this.levels[input] = unit(level, this.levels[input]);
    return this.levels;
  }

  setEq(band, db) {
    if (!['high', 'low'].includes(band)) return this.eq;
    this.eq[band] = snapDb(db, MIC_EQ_MIN_DB, MIC_EQ_MAX_DB, this.eq[band]);
    this.eqGains[band] = dbToGain(this.eq[band]);
    return this.eq;
  }

  setLowCut(v) {
    if (v === true || v === 'ON') this.lowCut = true;
    else if (v === false || v === 'OFF') this.lowCut = false;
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
    if (db === -Infinity || db === '-INF' || db === null) {
      this.talkoverLevelDb = null;
      return this.talkoverLevelDb;
    }
    const n = Number(db);
    if (!Number.isFinite(n)) return this.talkoverLevelDb;
    // snap to allowed list if close
    let best = TALKOVER_DEFAULT_DB;
    let bestD = Infinity;
    for (const opt of TALKOVER_LEVELS_DB) {
      if (opt == null || !Number.isFinite(opt)) continue;
      const d = Math.abs(opt - n);
      if (d < bestD) {
        bestD = d;
        best = opt;
      }
    }
    if (n < -30) {
      this.talkoverLevelDb = null;
      return this.talkoverLevelDb;
    }
    this.talkoverLevelDb = best;
    return this.talkoverLevelDb;
  }

  setPhantom(on) {
    if (this.phantomLock === 'LOCKED') return false;
    this.phantom = Boolean(on);
    return this.phantom;
  }

  setPhantomLock(lock) {
    this.phantomLock = pickList(PHANTOM_LOCKS, lock, this.phantomLock);
    return this.phantomLock;
  }

  setPushToTalk(on) {
    this.pushToTalk = Boolean(on);
    return this.pushToTalk;
  }

  setFx(type) {
    if (type == null || type === 'OFF') {
      this.fx = null;
      return this.fx;
    }
    this.fx = pickList(MIC_FX_TYPES, type, this.fx);
    return this.fx;
  }

  setFxParameter(v) {
    this.fxParameter = unit(v, this.fxParameter);
    return this.fxParameter;
  }

  setReverb(on) {
    this.reverb = Boolean(on);
    return this.reverb;
  }

  setReverbParameter(v) {
    this.reverbParameter = unit(v, this.reverbParameter);
    return this.reverbParameter;
  }

  setEchoBeats(beats) {
    const n = Number(beats);
    if (!Number.isFinite(n)) return this.echoBeats;
    let best = this.echoBeats;
    let bestD = Infinity;
    for (const opt of MIC_ECHO_BEATS) {
      const d = Math.abs(opt - n);
      if (d < bestD) {
        bestD = d;
        best = opt;
      }
    }
    this.echoBeats = best;
    return this.echoBeats;
  }

  cycleEchoBeats(dir = 1) {
    const d = Math.trunc(Number(dir) || 1);
    const i = MIC_ECHO_BEATS.indexOf(this.echoBeats);
    const idx = ((i < 0 ? 0 : i) + d + MIC_ECHO_BEATS.length * 8) % MIC_ECHO_BEATS.length;
    this.echoBeats = MIC_ECHO_BEATS[idx];
    return this.echoBeats;
  }

  setSignal(v) {
    this.signal = unit(v, 0);
    return this.signal;
  }

  setCapture(v) {
    if (v === true || v === 'true') {
      this.capture = 'idle';
      this.captureState = true;
      this.captureReason = '';
      return true;
    }
    if (v === 'denied') {
      this.capture = 'denied';
      this.captureState = false;
      this.captureReason = 'denied';
      return 'denied';
    }
    this.capture = 'idle';
    this.captureState = false;
    this.captureReason = '';
    return this.capture;
  }

  toJSON() {
    return {
      on: this.micOn,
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
      capture: this.capture,
      captureReason: this.captureReason,
      signal: this.signal,
    };
  }
}

export class Mixer {
  constructor(opts = {}) {
    assertLive?.();
    this.crossfader = 0;
    this.crossfaderCurve = 'gradual';
    this.eqCurve = 'ISOLATOR';
    this.masterLevel = 0.8;
    this.masterMono = false;
    this.masterAttenuationDb = 0;
    this.masterFormat = 'STEREO';
    this.boothLevel = 0.8;
    this.boothMono = false;
    this.boothAttenuationDb = 0;
    this.boothFormat = 'STEREO';
    this.boothMuteWhenMicOn = false;
    this.boothEq = { high: 0, low: 0 };
    this.boothEqGains = { high: 1, low: 1 };
    this.colorFxType = 'FILTER';
    this.colorFxParameter = 0.5;
    this.colorFxEnabled = true;
    this.centerLock = false;
    this.faderStart = false;
    this.crossfaderStart = false;
    this.peakHold = Boolean(opts.peakHold);
    this.channelMeters = [0, 0, 0, 0];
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
    this.channels = [0, 1, 2, 3].map((i) => new MixerChannel(i, this));
    this.mic = new MicSection(this);
    this.linkCue = new LinkCue();
    this.beatFx = new BeatFx(opts.bpm != null ? { bpm: opts.bpm } : { bpm: 120 });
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
    return this.boothLevel * this.boothAttenuationGain;
  }
  get boothMuted() {
    return Boolean(this.boothMuteWhenMicOn && this.mic?.micOn);
  }
  get channelFadersUp() {
    return this.channels.reduce((n, ch) => n + (ch.fader > 0 ? 1 : 0), 0);
  }
  get monoSplitActive() {
    return HEADPHONE_SECTIONS.some((s) => this.headphones[s].monoSplit);
  }
  get insertOn() {
    return Boolean(this.insert.engaged);
  }
  get insertAutoOff() {
    return Boolean(this.insert.autoOff);
  }
  get insertReturnGain() {
    return this.insert.engaged ? 1 : 0;
  }
  get beatFxSendMaster() {
    const r = beatFxRouting(this.beatFx?.channel);
    return r?.channel === 'MASTER' ? 1 : 0;
  }
  get beatFxSendMic() {
    const r = beatFxRouting(this.beatFx?.channel);
    return r?.channel === 'MIC' ? 1 : 0;
  }
  get beatFxBalance() {
    return this.beatFx?.active ? beatFxBalanceGains?.(0.5)?.wet ?? Math.SQRT1_2 : 1;
  }
  get beatFxReturnGain() {
    return this.beatFx?.active ? 1 : 0;
  }
  get beatFxMasterDryGain() {
    return this.beatFx?.active && beatFxRouting(this.beatFx.channel)?.channel === 'MASTER'
      ? Math.SQRT1_2
      : 1;
  }
  get beatFxMicDryGain() {
    return this.beatFx?.active && beatFxRouting(this.beatFx.channel)?.channel === 'MIC'
      ? Math.SQRT1_2
      : 1;
  }
  get micEchoSeconds() {
    const bpm = Number(this.beatFx?.bpm) || 120;
    return (this.mic.echoBeats * 60) / bpm;
  }

  setCrossfader(v) {
    const n = Number(v);
    this.crossfader = Number.isFinite(n) ? clamp(n, -1, 1) : this.crossfader;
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
    if (!curve) return this.channels[0]?.faderCurve;
    for (const ch of this.channels) ch.setFaderCurve(curve);
    return curve;
  }
  setMasterLevel(v) {
    this.masterLevel = unit(v, this.masterLevel);
    return this.masterLevel;
  }
  setMasterMono(v) {
    this.masterMono = Boolean(v);
    return this.masterMono;
  }
  setMasterFormat(f) {
    this.masterFormat = pickList(OUTPUT_FORMATS, f, this.masterFormat);
    this.masterMono = this.masterFormat === 'MONO';
    return this.masterFormat;
  }
  setMasterAttenuationDb(db) {
    this.masterAttenuationDb = pickList(OUTPUT_ATTENUATION_DB, Number(db), this.masterAttenuationDb);
    if (!OUTPUT_ATTENUATION_DB.includes(this.masterAttenuationDb)) {
      const n = Number(db);
      if (Number.isFinite(n)) {
        let best = 0;
        let bestD = Infinity;
        for (const opt of OUTPUT_ATTENUATION_DB) {
          const d = Math.abs(opt - n);
          if (d < bestD) {
            bestD = d;
            best = opt;
          }
        }
        this.masterAttenuationDb = best;
      }
    }
    return this.masterAttenuationDb;
  }
  setBoothLevel(v) {
    this.boothLevel = unit(v, this.boothLevel);
    return this.boothLevel;
  }
  setBoothMono(v) {
    this.boothMono = Boolean(v);
    return this.boothMono;
  }
  setBoothFormat(f) {
    this.boothFormat = pickList(OUTPUT_FORMATS, f, this.boothFormat);
    this.boothMono = this.boothFormat === 'MONO';
    return this.boothFormat;
  }
  setBoothAttenuationDb(db) {
    const n = Number(db);
    if (!Number.isFinite(n)) return this.boothAttenuationDb;
    let best = this.boothAttenuationDb;
    let bestD = Infinity;
    for (const opt of OUTPUT_ATTENUATION_DB) {
      const d = Math.abs(opt - n);
      if (d < bestD) {
        bestD = d;
        best = opt;
      }
    }
    this.boothAttenuationDb = best;
    return this.boothAttenuationDb;
  }
  setBoothMuteWhenMicOn(v) {
    if (v === true || v === 'ON') this.boothMuteWhenMicOn = true;
    else if (v === false || v === 'OFF') this.boothMuteWhenMicOn = false;
    return this.boothMuteWhenMicOn ? 'ON' : 'OFF';
  }
  setBoothEq(band, db) {
    if (!['high', 'low'].includes(band)) return this.boothEq;
    this.boothEq[band] = snapDb(db, BOOTH_EQ_MIN_DB, BOOTH_EQ_MAX_DB, this.boothEq[band]);
    this.boothEqGains[band] = dbToGain(this.boothEq[band]);
    return this.boothEq;
  }
  setColorFxType(type) {
    this.colorFxType = pickList(SOUND_COLOR_FX, type, this.colorFxType);
    return this.colorFxType;
  }
  setColorFxParameter(v) {
    this.colorFxParameter = unit(v, this.colorFxParameter);
    return this.colorFxParameter;
  }
  cycleColorFxType(dir = 1) {
    const d = Math.trunc(Number(dir) || 1);
    const i = SOUND_COLOR_FX.indexOf(this.colorFxType);
    const idx = ((i < 0 ? 0 : i) + d + SOUND_COLOR_FX.length * 8) % SOUND_COLOR_FX.length;
    this.colorFxType = SOUND_COLOR_FX[idx];
    return this.colorFxType;
  }
  toggleColorFxType() {
    return this.cycleColorFxType(1);
  }
  setCenterLock(on) {
    this.centerLock = Boolean(on);
    return this.centerLock;
  }
  setMonoSplit(section, on) {
    if (section === true || section === false || section === 0 || section === 1) {
      // legacy: apply to A
      this.headphones.A.monoSplit = Boolean(section);
      return this.headphones.A.monoSplit;
    }
    if (!HEADPHONE_SECTIONS.includes(section)) return null;
    this.headphones[section].monoSplit = Boolean(on);
    return this.headphones[section].monoSplit;
  }
  setHeadphoneLevel(section, level) {
    const s = HEADPHONE_SECTIONS.includes(section) ? section : 'A';
    this.headphones[s].level = unit(level, this.headphones[s].level);
    return this.headphones[s].level;
  }
  setHeadphoneMix(section, mix) {
    const s = HEADPHONE_SECTIONS.includes(section) ? section : 'A';
    this.headphones[s].mix = unit(mix, this.headphones[s].mix);
    return this.headphones[s].mix;
  }
  setCueMaster(section, on) {
    const s = HEADPHONE_SECTIONS.includes(section) ? section : 'A';
    this.headphones[s].cueMaster = Boolean(on);
    return this.headphones[s].cueMaster;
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
    this.insert.sendLevel = unit(v, this.insert.sendLevel);
    return this.insert.sendLevel;
  }
  setBpm(bpm) {
    return this.beatFx?.setMeasuredBpm?.(bpm) ?? this.beatFx?.bpm;
  }
  setLinkCue(held, deckId) {
    if (held) this.linkCue.press(deckId);
    else this.linkCue.release();
    return this.linkCue.toJSON();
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
    if (!ch) return 0;
    return this.masterLevel * ch.faderGain * ch.trimGain;
  }

  gainForChannel(i) {
    if (typeof i === 'number' && this.channels[i]) {
      const ch = this.channels[i];
      const xf = this.crossfaderGains();
      let xg = 1;
      if (ch.crossfaderAssign === 'A') xg = xf.a;
      else if (ch.crossfaderAssign === 'B') xg = xf.b;
      return ch.faderGain * ch.trimGain * xg;
    }
    return 0;
  }

  headphoneGains() {
    const s = this.headphones.A;
    const mix = s.mix;
    const lvl = s.level;
    const cue = Math.sqrt(1 - mix) * lvl;
    const master = Math.sqrt(mix) * lvl;
    return { cue, master };
  }

  monitorGains() {
    const hg = this.headphoneGains();
    // cue path sums channel cue contributions + headphone cue
    let cueExtra = 0;
    for (const ch of this.channels) {
      if (ch.cueA || ch.cueB) cueExtra += 0.25;
    }
    return { cue: hg.cue + (this.channels.some((c) => c.cueA) ? 0.7 : 0), master: hg.master };
  }

  monoSplitGains() {
    const active = this.monoSplitActive;
    return {
      active,
      left: { cueA: this.headphones.A.level, cueB: 0 },
      right: {
        cueA: 0,
        cueB: this.headphones.B.level,
        master: this.headphones.A.monoSplit || this.headphones.B.monoSplit ? this.headphones.A.level : 0,
      },
    };
  }

  cueMasterSend(section) {
    const s = HEADPHONE_SECTIONS.includes(section) ? section : 'A';
    return this.headphones[s].cueMaster ? 1 : 0;
  }

  cueSend(section) {
    // Position of cue/master blend is the mix value when any channel is cued on that side; else 0.
    const s = HEADPHONE_SECTIONS.includes(section) ? section : null;
    if (!s) return 0;
    const cued = this.channels.some((ch) => (s === 'A' ? ch.cueA : ch.cueB));
    return cued ? this.headphones[s].mix : 0;
  }

  colorFxParameters(channelIndex) {
    if (channelIndex == null || channelIndex === true) return null;
    const ch = this.channels[channelIndex];
    if (!ch) return null;
    return soundColorParameters(this.colorFxType, ch.colorFx, this.colorFxParameter);
  }

  beatFxSendGain(channelIndex) {
    const r = beatFxRouting(this.beatFx?.channel);
    if (!r) return 0;
    if (typeof channelIndex === 'number') {
      if (r.channelIndex === channelIndex) return 1;
      if (r.side === 'A' || r.side === 'B') {
        return this.channels[channelIndex]?.crossfaderAssign === r.side ? 1 : 0;
      }
      return 0;
    }
    return 0;
  }

  beatFxDryGain(channelIndex) {
    if (!this.beatFx?.active) return 1;
    if (this.beatFxSendGain(channelIndex) > 0) return Math.SQRT1_2;
    return 1;
  }

  beatFxChannelIndicator(channelIndex) {
    return this.beatFxSendGain(channelIndex) > 0 ? 'on' : 'off';
  }

  beatFxTapsChannel(channelIndex) {
    return this.beatFxSendGain(channelIndex) > 0;
  }

  insertSendGain(channelIndex) {
    if (!this.insert.engaged) {
      // still reports configured level for matching channel when checking?
    }
    if (typeof channelIndex !== 'number') return this.insert.sendLevel;
    const want = this.insert.sendChannel;
    const name = `CH${channelIndex + 1}`;
    if (want === name) return this.insert.sendLevel;
    return 0;
  }

  insertReplacesChannel(channelIndex) {
    if (!this.insert.engaged) return false;
    const want = this.insert.sendChannel;
    return want === `CH${channelIndex + 1}`;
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
      masterOutput: { attenuationDb: this.masterAttenuationDb, format: this.masterFormat },
      boothLevel: this.boothLevel,
      boothEq: { ...this.boothEq },
      boothOutput: {
        attenuationDb: this.boothAttenuationDb,
        format: this.boothFormat,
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
