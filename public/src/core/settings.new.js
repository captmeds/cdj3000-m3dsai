/**
 * Mixer / MY SETTINGS / utility model for the DJM-style settings menus.
 *
 * Original M3DS work for DJPRO3000. Behaviour matches the prior public API
 * as recorded by tests/fixtures/s5/record-settings.mjs (golden + digests).
 *
 * Copyright (c) 2026 M3DS AI
 * SPDX-License-Identifier: MIT
 */
import { clamp, dbToGain } from './units.js';
import { memoryStore } from './media.js';

export const UTILITY_MENUS = ['MIXER SETTINGS', 'MY SETTINGS', 'GENERAL SETTINGS', 'SOUND CHECK'];
export const AUTO_STANDBY_SETTINGS = ['OFF', 'ON'];
export const POWER_MANAGEMENT_SECONDS = 20 * 60;
export const AUTO_STANDBY_SECONDS = POWER_MANAGEMENT_SECONDS;
export const STANDBY_DIM_SECONDS = 60;
export const STANDBY_INPUT_GATE = 0.02;
export const LOCKS = ['LOCKED', 'UNLOCKED'];
export const MIDI_CHANNEL_RANGE = { min: 1, max: 16, step: 1 };
export const MIDI_BUTTON_TYPE_OPTIONS = ['TOGGLE', 'TRIGGER'];
export const BALANCE_MIN = -128;
export const BALANCE_MAX = 127;
export const MASTER_PEAK_LIMITERS = ['OFF', '21dB', '18dB', '15dB', '12dB'];
export const DIGITAL_REFERENCE_LEVELS_DBFS = [-30, -27, -24, -21, -18, -15, -12, -9, -6];
export const DIGITAL_REFERENCE_DEFAULT_DBFS = -21;
export const DIGITAL_SAMPLING_RATES_KHZ = [44.1, 48, 88.2, 96];
export const DIGITAL_PEAK_LIMITER = ['OFF', 'ON'];
export const DIGITAL_FORMATS = ['MONO', 'STEREO'];
export const MIC_PEAK_LIMITERS = ['0dB', '3dB', '6dB', '9dB', '12dB', '15dB', '18dB', '21dB', 'OFF'];
export const MIC_TO_BOOTH_ATT_DB = [-Infinity, -18, -15, -12, -9, -6, -3, 0];
export const MIC_TO_REC_OUT_EXCLUDE_MIC = ['OFF', 'ON'];
export const MONO_SPLIT_SETTINGS = ['STEREO', 'MONO SPLIT', 'NONE'];
export const BRIGHTNESS_DISPLAY = [1, 2, 3, 4, 5, 'WHITE'];
export const BRIGHTNESS_DISPLAY_DEFAULT = 5;
export const BRIGHTNESS_INDICATOR = [1, 2, 3];
export const BRIGHTNESS_INDICATOR_DEFAULT = 3;
export const DISPLAY_BRIGHTNESS_LEVELS = { 1: 0.4, 2: 0.55, 3: 0.7, 4: 0.85, 5: 1, WHITE: 1 };
export const INDICATOR_BRIGHTNESS_LEVELS = { 1: 0.45, 2: 0.7, 3: 1 };
export const WIFI_ON_OFF = ['OFF', 'ON'];
export const CONNECT_BY_PASSWORD = ['SELECT SSID', 'MANUAL'];
/** Browser pages have no Wi-Fi radio, WPS control, or LAN identity to expose. */
export const WIRELESS_LAN_REASON =
  'this page cannot talk to a wireless radio, run WPS, or show a device IP/MAC — the browser owns the network stack, so these utility rows stay non-emulable';
export const SOUND_CHECK_SOURCES = ['NOISE', 'SINE'];
export const SOUND_CHECK_STEREO = ['L', 'L+R', 'R'];
export const SOUND_CHECK_OUTPUTS = ['MASTER', 'BOOTH', 'MASTER + BOOTH'];
export const SOUND_CHECK_OUTPUT_DEFAULT = 'MASTER';
export const SOUND_CHECK_FREQUENCIES_HZ = [20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000];
export const SOUND_CHECK_FREQUENCY_HZ = 1000;
export const SOUND_CHECK_VOLUME_STEPS = 8;
export const SOUND_CHECK_VOLUME_DEFAULT = 1 / SOUND_CHECK_VOLUME_STEPS;
export const SETTINGS_STORE_KEYS = { owner: 'ownerSetting', mySettings: 'mySettings' };

export const SETTINGS_ITEMS = [
  { key: 'mixer.balance', menu: 'MIXER SETTINGS', group: 'BALANCE', label: 'BALANCE', page: 76, kind: 'range', range: { min: BALANCE_MIN, max: BALANCE_MAX, step: 1 }, factory: 0, note: 'spans L128 through centre 0 to R127; the X-PAD can nudge it (manual p76)' },
  { key: 'mixer.master.peakLimiter', menu: 'MIXER SETTINGS', group: 'MASTER OUT', label: 'PEAK LIMITER', page: 76, kind: 'enum', options: MASTER_PEAK_LIMITERS, factory: '21dB', applied: false, note: 'master peak limiter threshold choices from the mixer utility (p76)' },
  { key: 'mixer.master.att', menu: 'MIXER SETTINGS', group: 'MASTER OUT', label: 'ATT.', page: 76, kind: 'enum', options: [0, -3, -6, -9, -12], factory: 0 },
  { key: 'mixer.master.format', menu: 'MIXER SETTINGS', group: 'MASTER OUT', label: 'MONO/STEREO', page: 76, kind: 'enum', options: ['STEREO', 'MONO'], factory: 'STEREO' },
  { key: 'digital.reference', menu: 'MIXER SETTINGS', group: 'DIGITAL MASTER OUT', label: 'REFERENCE LEVEL', page: 76, kind: 'enum', options: DIGITAL_REFERENCE_LEVELS_DBFS, factory: DIGITAL_REFERENCE_DEFAULT_DBFS, note: 'digital master reference level in dBFS (p76)' },
  { key: 'digital.samplingRate', menu: 'MIXER SETTINGS', group: 'DIGITAL MASTER OUT', label: 'SAMPLING RATE', page: 76, kind: 'enum', options: DIGITAL_SAMPLING_RATES_KHZ, factory: 96, emulable: false, reason: 'a browser AudioContext cannot pick its hardware sample rate; the OS and output device decide, and the graph is resampled, so the rig only reports the rate it is actually running' },
  { key: 'digital.peakLimiter', menu: 'MIXER SETTINGS', group: 'DIGITAL MASTER OUT', label: 'PEAK LIMITER', page: 77, kind: 'enum', options: DIGITAL_PEAK_LIMITER, factory: 'ON' },
  { key: 'digital.format', menu: 'MIXER SETTINGS', group: 'DIGITAL MASTER OUT', label: 'MONO/STEREO', page: 77, kind: 'enum', options: DIGITAL_FORMATS, factory: 'STEREO' },
  { key: 'booth.att', menu: 'MIXER SETTINGS', group: 'BOOTH OUT', label: 'ATT.', page: 77, kind: 'enum', options: [0, -3, -6, -9, -12], factory: 0 },
  { key: 'booth.format', menu: 'MIXER SETTINGS', group: 'BOOTH OUT', label: 'MONO/STEREO', page: 77, kind: 'enum', options: ['STEREO', 'MONO'], factory: 'STEREO' },
  { key: 'booth.muteWhenMicOn', menu: 'MIXER SETTINGS', group: 'BOOTH OUT', label: 'MUTE WHEN MIC ON', page: 77, kind: 'enum', options: ['OFF', 'ON'], factory: 'OFF' },
  { key: 'mic.toMasterPeakLimiter', menu: 'MIXER SETTINGS', group: 'MIC', label: 'MIC TO MASTER PEAK LIMITER', page: 77, kind: 'enum', options: MIC_PEAK_LIMITERS, factory: 'OFF', applied: false, note: 'limits how hard the mic can hit the master bus (p77)' },
  { key: 'mic.toBoothAtt', menu: 'MIXER SETTINGS', group: 'MIC', label: 'MIC TO BOOTH ATT.', page: 77, kind: 'enum', options: MIC_TO_BOOTH_ATT_DB, factory: 0, applied: false, note: 'mic level into the booth path, including a full mute (-inf) step (p77)' },
  { key: 'mic.toBoothPeakLimiter', menu: 'MIXER SETTINGS', group: 'MIC', label: 'MIC TO BOOTH PEAK LIMITER', page: 78, kind: 'enum', options: MIC_PEAK_LIMITERS, factory: 'OFF', applied: false, note: 'peak limiter on the mic-to-booth send (p78)' },
  { key: 'mic.toRecOutExcludeMic', menu: 'MIXER SETTINGS', group: 'MIC', label: 'MIC TO REC OUT EXCLUDE MIC', page: 78, kind: 'enum', options: MIC_TO_REC_OUT_EXCLUDE_MIC, factory: 'OFF', applied: false, note: 'when on, the record output leaves the mic out of the mix (p78)' },
  { key: 'mic.phantomLock', menu: 'MIXER SETTINGS', group: 'MIC', label: 'MIC PHANTOM LOCK', page: 78, kind: 'enum', options: LOCKS, factory: 'LOCKED' },
  { key: 'proDjLink', menu: 'MIXER SETTINGS', group: 'EXTRA', label: 'PRO DJ LINK: TABS (extra)', page: 13, kind: 'enum', options: ['OFF', 'ON'], factory: 'OFF', note: 'extra toggle for Pro DJ Link tab behaviour in this web rig (manual mentions link on p13)' },
  { key: 'proDjLinkRemote', menu: 'MIXER SETTINGS', group: 'EXTRA', label: 'PRO DJ LINK: OTHER DEVICES (extra)', page: 13, kind: 'action', note: 'opens the other-devices Pro DJ Link view (extra row)' },
  { key: 'midiMapping', menu: 'MIXER SETTINGS', group: 'EXTRA', label: 'MIDI CONTROLLER MAPPING (extra)', page: 57, kind: 'action', note: 'opens MIDI controller mapping (extra row, manual MIDI chapter)' },
  { key: 'phonesOutput', menu: 'MIXER SETTINGS', group: 'EXTRA', label: 'HEADPHONES OUTPUT DEVICE (extra)', page: 31, kind: 'action', note: 'chooses the browser headphones output device (extra row)' },
  { key: 'efxLink', menu: 'MIXER SETTINGS', group: 'EXTRA', label: 'EFX-1000 MIDI THRU / FADER FX (extra)', page: 31, kind: 'action', note: 'EFX-1000 MIDI thru / fader FX link (extra row)' },
  { key: 'faderStart', menu: 'MIXER SETTINGS', group: 'EXTRA', label: 'FADER START (not in manual)', page: 77, kind: 'enum', options: ['OFF', 'ON'], factory: 'OFF', note: 'starts/stops a deck from the channel fader; not listed in the A9 utility manual' },
  { key: 'crossfaderStart', menu: 'MIXER SETTINGS', group: 'EXTRA', label: 'CROSSFADER START (not in manual)', page: 77, kind: 'enum', options: ['OFF', 'ON'], factory: 'OFF', note: 'starts/stops from the crossfader; not listed in the A9 utility manual' },
  { key: 'autoStandby', menu: 'MIXER SETTINGS', group: '', label: 'POWER MANAGEMENT', page: 77, kind: 'enum', options: AUTO_STANDBY_SETTINGS, factory: 'ON', note: 'auto-standby after idle; dims then sleeps on the hardware timer (p77)' },
  { key: 'lock', menu: 'MIXER SETTINGS', group: '', label: 'LOCK', page: 78, kind: 'enum', options: LOCKS, factory: 'UNLOCKED', note: 'when LOCKED, MIXER SETTINGS values cannot be changed (p78)' },
  { key: 'owner.save', menu: 'MIXER SETTINGS', group: 'OWNER SETTING', label: 'SAVE', page: 78, kind: 'action', note: 'stores the current owner setting snapshot (p78)' },
  { key: 'owner.load', menu: 'MIXER SETTINGS', group: 'OWNER SETTING', label: 'LOAD', page: 78, kind: 'action', note: 'reloads the saved owner setting snapshot (p78)' },
  { key: 'my.load', menu: 'MY SETTINGS', group: '', label: 'MY SETTINGS LOAD', page: 79, kind: 'action', note: 'loads the personal MY SETTINGS block (p79)' },
  { key: 'my.save', menu: 'MY SETTINGS', group: '', label: 'MY SETTINGS SAVE', page: 79, kind: 'action', note: 'saves the personal MY SETTINGS block (p79)' },
  { key: 'my.saveFile', menu: 'MY SETTINGS', group: '', label: 'SAVE TO FILE (extra)', page: 85, kind: 'action', note: 'export MY SETTINGS to a file (extra)' },
  { key: 'my.loadFile', menu: 'MY SETTINGS', group: '', label: 'LOAD FROM FILE (extra)', page: 86, kind: 'action', note: 'import MY SETTINGS from a file (extra)' },
  { key: 'my.loadBeatFxSetting', menu: 'MY SETTINGS', group: '', label: 'LOAD STORED BEAT FX SETTING', page: 79, kind: 'action', note: 'loads a stored Beat FX bank (p79)' },
  { key: 'my.storeBeatFxSetting', menu: 'MY SETTINGS', group: '', label: 'STORE BEAT FX SETTING', page: 79, kind: 'action', note: 'stores the current Beat FX bank (p79)' },
  { key: 'my.headphonesA', menu: 'MY SETTINGS', group: 'HEADPHONES A', label: 'MONO SPLIT', page: 79, kind: 'enum', options: MONO_SPLIT_SETTINGS, factory: 'STEREO' },
  { key: 'my.headphonesB', menu: 'MY SETTINGS', group: 'HEADPHONES B', label: 'MONO SPLIT', page: 79, kind: 'enum', options: MONO_SPLIT_SETTINGS, factory: 'NONE' },
  { key: 'my.beatFxQuantize', menu: 'MY SETTINGS', group: '', label: 'BEAT FX QUANTIZE', page: 79, kind: 'enum', options: ['OFF', 'ON'], factory: 'ON' },
  { key: 'my.micLowCut', menu: 'MY SETTINGS', group: '', label: 'MIC LOW CUT', page: 80, kind: 'enum', options: ['OFF', 'ON'], factory: 'ON', note: 'high-pass filter on the mic input (p80)' },
  { key: 'my.micEchoBeats', menu: 'MY SETTINGS', group: '', label: 'MIC ECHO BEATS', page: 80, kind: 'enum', options: [0.125, 0.25, 0.5, 0.75, 1, 2, 4, 8], factory: 1 },
  { key: 'my.talkoverMode', menu: 'MY SETTINGS', group: 'TALKOVER', label: 'MODE', page: 80, kind: 'enum', options: ['ADVANCED', 'NORMAL'], factory: 'ADVANCED' },
  { key: 'my.talkoverLevel', menu: 'MY SETTINGS', group: 'TALKOVER', label: 'LEVEL', page: 80, kind: 'enum', options: [-Infinity, -24, -18, -12, -6], factory: -18 },
  { key: 'my.midiChannel', menu: 'MY SETTINGS', group: 'MIDI', label: 'CH', page: 80, kind: 'range', range: MIDI_CHANNEL_RANGE, factory: 1 },
  { key: 'my.midiButtonType', menu: 'MY SETTINGS', group: 'MIDI', label: 'BUTTON TYPE', page: 80, kind: 'enum', options: MIDI_BUTTON_TYPE_OPTIONS, factory: 'TOGGLE' },
  { key: 'my.brightnessDisplay', menu: 'MY SETTINGS', group: 'BRIGHTNESS', label: 'DISPLAY', page: 81, kind: 'enum', options: BRIGHTNESS_DISPLAY, factory: BRIGHTNESS_DISPLAY_DEFAULT },
  { key: 'my.brightnessIndicator', menu: 'MY SETTINGS', group: 'BRIGHTNESS', label: 'INDICATOR', page: 81, kind: 'enum', options: BRIGHTNESS_INDICATOR, factory: BRIGHTNESS_INDICATOR_DEFAULT },
  { key: 'general.wifi', menu: 'GENERAL SETTINGS', group: 'Wi-Fi', label: 'Wi-Fi ON/OFF', page: 83, kind: 'enum', options: WIFI_ON_OFF, factory: 'OFF', emulable: false, reason: WIRELESS_LAN_REASON },
  { key: 'general.wps', menu: 'GENERAL SETTINGS', group: 'Wi-Fi', label: 'CONNECT BY WPS', page: 83, kind: 'action', emulable: false, reason: WIRELESS_LAN_REASON },
  { key: 'general.password', menu: 'GENERAL SETTINGS', group: 'Wi-Fi', label: 'CONNECT BY PASSWORD', page: 83, kind: 'enum', options: CONNECT_BY_PASSWORD, factory: 'SELECT SSID', emulable: false, reason: WIRELESS_LAN_REASON },
  { key: 'general.wifiInformation', menu: 'GENERAL SETTINGS', group: 'Wi-Fi', label: 'INFORMATION', page: 83, kind: 'display', emulable: false, reason: WIRELESS_LAN_REASON },
  { key: 'general.lanInformation', menu: 'GENERAL SETTINGS', group: 'LAN', label: 'INFORMATION', page: 83, kind: 'display', emulable: false, reason: WIRELESS_LAN_REASON },
  { key: 'soundCheck.source', menu: 'SOUND CHECK', group: '', label: 'SOURCE', page: 84, kind: 'enum', options: SOUND_CHECK_SOURCES, factory: 'NOISE' },
  { key: 'soundCheck.stereo', menu: 'SOUND CHECK', group: '', label: 'STEREO', page: 84, kind: 'enum', options: SOUND_CHECK_STEREO, factory: 'L+R' },
  { key: 'soundCheck.volume', menu: 'SOUND CHECK', group: '', label: 'VOLUME', page: 84, kind: 'range', range: { min: 0, max: 1, step: SOUND_CHECK_VOLUME_DEFAULT }, factory: SOUND_CHECK_VOLUME_DEFAULT },
  { key: 'soundCheck.output', menu: 'SOUND CHECK', group: '', label: 'OUTPUT', page: 84, kind: 'enum', options: SOUND_CHECK_OUTPUTS, factory: SOUND_CHECK_OUTPUT_DEFAULT },
];

export function settingsItem(key) {
  return SETTINGS_ITEMS.find((i) => i.key === key) ?? null;
}

export function settingsMenuItems(menu) {
  return SETTINGS_ITEMS.filter((i) => i.menu === menu);
}

export function isValueItem(item) {
  return item.kind === 'enum' || item.kind === 'range';
}

export function factorySettings() {
  const o = {};
  for (const it of SETTINGS_ITEMS) {
    if (isValueItem(it) && 'factory' in it) o[it.key] = it.factory;
  }
  return o;
}

export function snapToItem(item, value, fallback = item?.factory) {
  if (!item) return null;
  if (item.kind === 'range') {
    const n = Number(value);
    if (Number.isNaN(n)) return fallback;
    const { min, max, step = 1 } = item.range;
    const snapped = min + Math.round((n - min) / step) * step;
    return clamp(snapped, min, max);
  }
  if (item.kind === 'enum') {
    const opts = item.options ?? [];
    if (opts.some((o) => o === value)) return value;
    if (typeof value === 'string') {
      const hit = opts.find((o) => typeof o === 'string' && o.toLowerCase() === value.toLowerCase());
      if (hit !== undefined) return hit;
    }
    const n = Number(value);
    if (Number.isNaN(n)) return fallback;
    if (!Number.isFinite(n)) {
      const nonFinite = opts.find((o) => typeof o === 'number' && !Number.isFinite(o));
      if (nonFinite !== undefined) return nonFinite;
      const nonNum = opts.find((o) => typeof o !== 'number');
      if (nonNum !== undefined) return nonNum;
      return fallback;
    }
    let best;
    let bestDist = Infinity;
    for (const o of opts) {
      if (typeof o !== 'number' || !Number.isFinite(o)) continue;
      const d = Math.abs(o - n);
      if (d < bestDist) {
        bestDist = d;
        best = o;
      }
    }
    return best;
  }
  return value;
}

const NEGATIVE_INFINITY = '-INF';

function encodeSetting(value) {
  if (typeof value === 'number' && !Number.isFinite(value)) return NEGATIVE_INFINITY;
  return value;
}

function decodeSetting(value) {
  if (value === NEGATIVE_INFINITY) return -Infinity;
  return value;
}

function encodeMap(values) {
  const o = {};
  for (const [k, v] of Object.entries(values)) o[k] = encodeSetting(v);
  return o;
}

function decodeMap(values) {
  if (!values || typeof values !== 'object') return null;
  const o = {};
  for (const [k, v] of Object.entries(values)) o[k] = decodeSetting(v);
  return o;
}

function phonesSide(key) {
  if (key === 'my.headphonesA') return 'A';
  if (key === 'my.headphonesB') return 'B';
  return null;
}

const BINDINGS = {
  'mixer.master.att': {
    read: (m) => m.masterAttenuationDb,
    write: (m, v) => m.setMasterAttenuationDb(v),
  },
  'mixer.master.format': {
    read: (m) => (m.masterMono ? 'MONO' : 'STEREO'),
    write: (m, v) => m.setMasterFormat(v),
  },
  'booth.att': {
    read: (m) => m.boothAttenuationDb,
    write: (m, v) => m.setBoothAttenuationDb(v),
  },
  'booth.format': {
    read: (m) => (m.boothMono ? 'MONO' : 'STEREO'),
    write: (m, v) => m.setBoothFormat(v),
  },
  'booth.muteWhenMicOn': {
    read: (m) => (m.boothMuteWhenMicOn ? 'ON' : 'OFF'),
    write: (m, v) => m.setBoothMuteWhenMicOn(v === 'ON'),
  },
  'mic.phantomLock': {
    read: (m) => m.mic.phantomLock,
    write: (m, v) => m.mic.setPhantomLock(v),
  },
  proDjLink: {
    read: (m) => (m.proDjLinkOn ? 'ON' : 'OFF'),
    write: (m, v) => {
      m.proDjLinkOn = v === 'ON';
      m.onProDjLink?.(m.proDjLinkOn);
    },
  },
  faderStart: {
    read: (m) => (m.faderStart ? 'ON' : 'OFF'),
    write: (m, v) => {
      m.faderStart = v === 'ON';
    },
  },
  crossfaderStart: {
    read: (m) => (m.crossfaderStart ? 'ON' : 'OFF'),
    write: (m, v) => {
      m.crossfaderStart = v === 'ON';
    },
  },
  'my.headphonesA': {
    read: (m) => (m.headphones.A.monoSplit ? 'MONO SPLIT' : 'STEREO'),
    write: (m, v) => m.setMonoSplit('A', v === 'MONO SPLIT'),
  },
  'my.headphonesB': {
    read: (m) => (m.headphones.B.monoSplit ? 'MONO SPLIT' : 'STEREO'),
    write: (m, v) => m.setMonoSplit('B', v === 'MONO SPLIT'),
  },
  'my.beatFxQuantize': {
    read: (m) => (m.beatFx.quantize ? 'ON' : 'OFF'),
    write: (m, v) => m.beatFx.setQuantize(v === 'ON'),
  },
  'my.micLowCut': {
    read: (m) => (m.mic.lowCut ? 'ON' : 'OFF'),
    write: (m, v) => m.mic.setLowCut(v === 'ON'),
  },
  'my.micEchoBeats': {
    read: (m) => m.mic.echoBeats,
    write: (m, v) => m.mic.setEchoBeats(v),
  },
  'my.talkoverMode': {
    read: (m) => m.mic.talkoverMode,
    write: (m, v) => m.mic.setTalkoverMode(v),
  },
  'my.talkoverLevel': {
    read: (m) => m.mic.talkoverLevelDb,
    write: (m, v) => m.mic.setTalkoverLevelDb(v),
  },
};

export function settingsBinding(key) {
  return BINDINGS[key] ?? null;
}

const MY_KEYS = SETTINGS_ITEMS.filter((i) => i.menu === 'MY SETTINGS' && isValueItem(i)).map((i) => i.key);
const OWNER_KEYS = Object.keys(factorySettings());

export class MixerSettings {
  constructor({ store, mixer, midi, standbySeconds, dimSeconds } = {}) {
    this.store = store ?? memoryStore?.() ?? { read() { return null; }, write() {} };
    this.mixer = mixer;
    this.midi = midi ?? null;
    this.values = { ...factorySettings() };
    this.menu = 'MIXER SETTINGS';
    this.selected = 'mixer.balance';
    const sec = standbySeconds === undefined ? AUTO_STANDBY_SECONDS : standbySeconds;
    this.standby = {
      enabled: true,
      seconds: sec,
      dimSeconds: dimSeconds ?? STANDBY_DIM_SECONDS,
      idle: 0,
      state: 'on',
    };
    this.soundCheck = { running: false, frequencyIndex: 5 };
    this.ownerSaved = null;
    this.mySettingsSaved = null;
    const saved = this.readStore(SETTINGS_STORE_KEYS.owner);
    if (saved) this.#applyDecoded(saved, { toMixer: true });
    if (midi) this.attachMidi(midi);
  }

  #applyDecoded(saved, { toMixer } = {}) {
    const decoded = decodeMap(saved);
    if (!decoded) return null;
    for (const [k, v] of Object.entries(decoded)) {
      const item = settingsItem(k);
      if (!item || !isValueItem(item)) continue;
      const snapped = snapToItem(item, v, this.values[k]);
      this.values[k] = snapped;
      if (toMixer) this.#writeValue(k, snapped);
    }
    return decoded;
  }

  #writeValue(key, value) {
    if (phonesSide(key) && value === 'NONE') {
      const b = settingsBinding(key);
      b?.read(this.mixer);
      return;
    }
    if (key === 'my.midiChannel' || key === 'my.midiButtonType') {
      const mi = this.midiItem(key);
      mi?.write(value);
      return;
    }
    if (key === 'autoStandby') {
      this.standby.enabled = value === 'ON';
    }
    const b = settingsBinding(key);
    if (b && this.mixer) b.write(this.mixer, value);
  }

  #readValue(key) {
    if (phonesSide(key) && this.values[key] === 'NONE') return 'NONE';
    if (key === 'my.midiChannel' || key === 'my.midiButtonType') {
      const mi = this.midiItem(key);
      if (mi) return mi.read();
      return this.values[key];
    }
    const b = settingsBinding(key);
    if (b && this.mixer) return b.read(this.mixer);
    return this.values[key];
  }

  midiItem(key) {
    if (!this.midi) return null;
    if (key === 'my.midiChannel') {
      return {
        read: () => this.midi.channel,
        write: (v) => {
          if (typeof this.midi.setChannel === 'function') this.midi.setChannel(v);
          else this.midi.channel = v;
          return this.midi.channel;
        },
      };
    }
    if (key === 'my.midiButtonType') {
      return {
        read: () => this.midi.buttonType,
        write: (v) => {
          if (typeof this.midi.setButtonType === 'function') this.midi.setButtonType(v);
          else this.midi.buttonType = v;
          return this.midi.buttonType;
        },
      };
    }
    return null;
  }

  attachMidi(midi) {
    this.midi = midi;
    return midi?.toJSON?.() ?? null;
  }

  get(key) {
    const item = settingsItem(key);
    if (!item || !isValueItem(item)) return null;
    return this.#readValue(key);
  }

  set(key, value) {
    const item = settingsItem(key);
    if (!item || !isValueItem(item)) return null;
    if (item.emulable === false) return this.values[key];
    if (this.locked && key !== 'lock') return this.values[key];
    const snapped = snapToItem(item, value, this.values[key]);
    if (snapped === undefined) return this.values[key];
    this.values[key] = snapped;
    this.#writeValue(key, snapped);
    if (phonesSide(key) && snapped === 'NONE') return 'NONE';
    if (key === 'my.midiChannel' || key === 'my.midiButtonType') {
      return this.#readValue(key);
    }
    const b = settingsBinding(key);
    if (b && this.mixer) return b.read(this.mixer);
    return snapped;
  }

  step(key, direction = 1) {
    const item = settingsItem(key);
    if (!item || !isValueItem(item)) return null;
    if (typeof key !== 'string') return null;
    if (item.emulable === false) return this.values[key];
    if (this.locked && key !== 'lock') return this.values[key];
    const d = Number(direction);
    if (!Number.isFinite(d) || d === 0) return this.get(key) ?? this.values[key];
    if (item.kind === 'range') {
      const live = this.get(key);
      if (!Number.isFinite(Number(live))) {
        this.#writeValue(key, this.values[key]);
        return this.values[key];
      }
      return this.set(key, Number(live) + d * (item.range.step ?? 1));
    }
    const opts = item.options ?? [];
    const live = this.get(key);
    if (!opts.includes(live)) {
      this.#writeValue(key, this.values[key]);
      return this.values[key];
    }
    let idx = opts.indexOf(live);
    if (idx < 0) idx = 0;
    const next = opts[((idx + Math.trunc(d)) % opts.length + opts.length) % opts.length];
    return this.set(key, next);
  }

  get items() {
    return settingsMenuItems(this.menu);
  }

  menuPage(menu) {
    const items = settingsMenuItems(menu ?? this.menu);
    if (!menu) return null;
    if (!items.length) return null;
    return items[0].page ?? null;
  }

  get selectedItem() {
    return this.items.find((i) => i.key === this.selected) ?? settingsItem(this.selected) ?? null;
  }

  selectMenu(menu) {
    if (!UTILITY_MENUS.includes(menu)) return this.menu;
    this.menu = menu;
    const items = this.items;
    if (items.length) this.selected = items[0].key;
    return this.menu;
  }

  selectItem(key) {
    if (!this.items.some((i) => i.key === key)) return this.selected;
    this.selected = key;
    return this.selected;
  }

  stepSelection(direction = 1) {
    const items = this.items;
    if (!items.length) return this.selected;
    let idx = items.findIndex((i) => i.key === this.selected);
    if (idx < 0) idx = 0;
    const d = Number(direction);
    const step = Number.isFinite(d) ? Math.trunc(d) : 0;
    idx = ((idx + step) % items.length + items.length) % items.length;
    this.selected = items[idx].key;
    return this.selected;
  }

  get lock() {
    return this.values.lock;
  }

  get locked() {
    return this.values.lock === 'LOCKED';
  }

  toggleSoundCheck() {
    this.soundCheck.running = !this.soundCheck.running;
    return this.soundCheck.running;
  }

  setSoundCheckRunning(on) {
    this.soundCheck.running = !!on;
    return this.soundCheck.running;
  }

  get soundCheckFrequencyHz() {
    const idx = this.soundCheck.frequencyIndex;
    if (!Number.isFinite(idx)) return SOUND_CHECK_FREQUENCY_HZ;
    return SOUND_CHECK_FREQUENCIES_HZ[idx] ?? SOUND_CHECK_FREQUENCY_HZ;
  }

  setSoundCheckXpad(position) {
    const p = Number(position);
    if (Number.isNaN(p)) {
      this.soundCheck.frequencyIndex = NaN;
      return this.soundCheckFrequencyHz;
    }
    const clamped = clamp(p, 0, 1);
    const idx = Math.round(clamped * (SOUND_CHECK_FREQUENCIES_HZ.length - 1));
    this.soundCheck.frequencyIndex = idx;
    return this.soundCheckFrequencyHz;
  }

  get soundCheckXpadPosition() {
    const idx = this.soundCheck.frequencyIndex;
    if (!Number.isFinite(idx)) return NaN;
    return idx / (SOUND_CHECK_FREQUENCIES_HZ.length - 1);
  }

  setSoundCheckFrequency(hz) {
    const n = Number(hz);
    if (!Number.isFinite(n)) return this.soundCheckFrequencyHz;
    const idx = SOUND_CHECK_FREQUENCIES_HZ.indexOf(n);
    if (idx < 0) return this.soundCheckFrequencyHz;
    this.soundCheck.frequencyIndex = idx;
    return this.soundCheckFrequencyHz;
  }

  get soundCheckVolumeGain() {
    return this.values['soundCheck.volume'];
  }

  soundCheckChannels() {
    const s = this.values['soundCheck.stereo'];
    return {
      left: s === 'R' ? 0 : 1,
      right: s === 'L' ? 0 : 1,
    };
  }

  soundCheckSends() {
    const o = this.values['soundCheck.output'];
    return {
      master: o === 'BOOTH' ? 0 : 1,
      booth: o === 'MASTER' ? 0 : 1,
    };
  }

  balanceGains() {
    const v = Number(this.values['mixer.balance']) || 0;
    return {
      left: v > 0 ? 1 - v / 128 : 1,
      right: v < 0 ? 1 - (-v) / 128 : 1,
    };
  }

  get digitalReferenceGain() {
    const db = Number(this.values['digital.reference']);
    return dbToGain(db - DIGITAL_REFERENCE_DEFAULT_DBFS);
  }

  get digitalMasterMono() {
    return this.values['digital.format'] === 'MONO';
  }

  get digitalLimiterOn() {
    return this.values['digital.peakLimiter'] === 'ON';
  }

  get displayBrightness() {
    return DISPLAY_BRIGHTNESS_LEVELS[this.values['my.brightnessDisplay']] ?? 1;
  }

  get displayWhite() {
    return this.values['my.brightnessDisplay'] === 'WHITE';
  }

  get indicatorBrightness() {
    return INDICATOR_BRIGHTNESS_LEVELS[this.values['my.brightnessIndicator']] ?? 1;
  }

  advance(dt, { input } = {}) {
    if (!this.standby.enabled) return this.standby.state;
    if (input !== undefined && Number(input) > STANDBY_INPUT_GATE) {
      this.standby.idle = 0;
      this.standby.state = 'on';
      return this.standby.state;
    }
    const d = Number(dt);
    if (d > 0) this.standby.idle += d;
    const { seconds, dimSeconds, idle } = this.standby;
    if (idle >= seconds) this.standby.state = 'off';
    else if (idle >= dimSeconds) this.standby.state = 'dim';
    else this.standby.state = 'on';
    return this.standby.state;
  }

  noteActivity() {
    return this.wake();
  }

  wake() {
    this.standby.idle = 0;
    this.standby.state = 'on';
    return this.standby.state;
  }

  get standbyState() {
    return this.standby.state;
  }

  get dimmed() {
    return this.standby.state === 'dim';
  }

  get asleep() {
    return this.standby.state === 'off';
  }

  get standbySecondsLeft() {
    return Math.max(0, this.standby.seconds - this.standby.idle);
  }

  syncFrom(mixer = this.mixer) {
    const m = mixer ?? this.mixer;
    for (const key of Object.keys(this.values)) {
      if (phonesSide(key) && this.values[key] === 'NONE') continue;
      const b = settingsBinding(key);
      if (b && m) this.values[key] = b.read(m);
      else if (key === 'my.midiChannel' || key === 'my.midiButtonType') {
        const mi = this.midiItem(key);
        if (mi) this.values[key] = mi.read();
      }
    }
    return this.values;
  }

  applyTo(mixer = this.mixer, { skipNone } = {}) {
    const m = mixer ?? this.mixer;
    for (const [key, value] of Object.entries(this.values)) {
      if (skipNone && value === 'NONE') continue;
      if (phonesSide(key) && value === 'NONE') continue;
      const b = settingsBinding(key);
      if (b && m) b.write(m, value);
      else if ((key === 'my.midiChannel' || key === 'my.midiButtonType') && this.midi) {
        this.midiItem(key)?.write(value);
      } else if (key === 'autoStandby') {
        this.standby.enabled = value === 'ON';
      }
    }
    return this.values;
  }

  snapshot(menus) {
    const allow = menus == null
      ? new Set(['MIXER SETTINGS', 'MY SETTINGS'])
      : new Set(menus);
    const o = {};
    for (const [k, v] of Object.entries(this.values)) {
      const item = settingsItem(k);
      if (!item) continue;
      if (!allow.has(item.menu)) continue;
      o[k] = v;
    }
    return o;
  }

  applySnapshot(saved) {
    if (saved == null || typeof saved !== 'object') return null;
    for (const [k, v] of Object.entries(saved)) {
      const item = settingsItem(k);
      if (!item || !isValueItem(item)) continue;
      if (item.emulable === false) continue;
      this.values[k] = snapToItem(item, v, this.values[k]);
      if (k === 'autoStandby') this.standby.enabled = this.values[k] === 'ON';
    }
    return this.values;
  }

  setStore(store) {
    this.store = store ?? {};
    return this.store;
  }

  readStore(key) {
    try {
      return this.store?.read?.(key) ?? null;
    } catch {
      return null;
    }
  }

  writeStore(key, value) {
    try {
      this.store?.write?.(key, value);
    } catch { /* ignore */ }
    return value;
  }

  saveOwnerSetting() {
    this.syncFrom();
    const snap = encodeMap(this.snapshot());
    this.ownerSaved = { ...this.snapshot() };
    this.writeStore(SETTINGS_STORE_KEYS.owner, snap);
    return this.ownerSaved;
  }

  loadOwnerSetting() {
    const src = this.readStore(SETTINGS_STORE_KEYS.owner);
    if (src == null) return null;
    if (typeof src !== 'object') return src;
    const decoded = decodeMap(src);
    this.#applyDecoded(decoded, { toMixer: true });
    this.ownerSaved = decoded;
    return this.ownerSaved;
  }

  saveMySettings() {
    this.syncFrom();
    const snap = {};
    for (const k of MY_KEYS) snap[k] = this.values[k];
    this.mySettingsSaved = { ...snap };
    this.writeStore(SETTINGS_STORE_KEYS.mySettings, encodeMap(snap));
    return this.mySettingsSaved;
  }

  loadMySettings() {
    const src = this.readStore(SETTINGS_STORE_KEYS.mySettings);
    if (src == null) return null;
    if (typeof src !== 'object') return src;
    const decoded = decodeMap(src);
    this.#applyDecoded(decoded, { toMixer: true });
    this.mySettingsSaved = decoded;
    return this.mySettingsSaved;
  }

  factoryReset() {
    this.values = { ...factorySettings() };
    this.ownerSaved = null;
    this.mySettingsSaved = null;
    this.writeStore(SETTINGS_STORE_KEYS.owner, null);
    this.writeStore(SETTINGS_STORE_KEYS.mySettings, null);
    this.menu = 'MIXER SETTINGS';
    this.selected = 'mixer.balance';
    this.soundCheck = { running: false, frequencyIndex: 5 };
    this.wake();
    this.standby.enabled = this.values.autoStandby === 'ON';
    this.applyTo(this.mixer);
    return this.values;
  }

  reset() {
    this.values = { ...factorySettings() };
    this.menu = 'MIXER SETTINGS';
    this.selected = 'mixer.balance';
    this.soundCheck = { running: false, frequencyIndex: 5 };
    this.wake();
    this.standby.enabled = this.values.autoStandby === 'ON';
    return this.values;
  }

  toJSON() {
    const v = Number(this.values['mixer.balance']) || 0;
    const midi = {
      channel: this.midi ? this.midi.channel : this.values['my.midiChannel'],
      buttonType: this.midi ? this.midi.buttonType : this.values['my.midiButtonType'],
      section: !!this.midi,
    };
    return {
      menu: this.menu,
      selected: this.selected,
      lock: this.lock,
      locked: this.locked,
      standby: { ...this.standby },
      soundCheck: {
        running: this.soundCheck.running,
        frequencyHz: this.soundCheckFrequencyHz,
        source: this.values['soundCheck.source'],
        stereo: this.values['soundCheck.stereo'],
        output: this.values['soundCheck.output'],
        volume: this.values['soundCheck.volume'],
      },
      balance: {
        value: v,
        left: v > 0 ? 1 - v / 128 : 1,
        right: v < 0 ? 1 - (-v) / 128 : 1,
      },
      digitalMasterOut: {
        referenceDb: this.values['digital.reference'],
        referenceGain: this.digitalReferenceGain,
        samplingRateKhz: this.values['digital.samplingRate'],
        samplingRateEmulable: false,
        peakLimiter: this.values['digital.peakLimiter'],
        format: this.values['digital.format'],
      },
      brightness: {
        display: this.values['my.brightnessDisplay'],
        displayLevel: this.displayBrightness,
        indicator: this.values['my.brightnessIndicator'],
        indicatorLevel: this.indicatorBrightness,
      },
      midi,
      values: { ...this.values },
    };
  }
}
