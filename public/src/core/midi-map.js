// Copyright (c) 2026 M3DS AI. All rights reserved. See LICENSE.
/**
 * MIDI controller mapping (browser extra). The CDJ-3000 and DJM-A9 *send* MIDI to
 * DJ software (DJM p57-58, CDJ p.71-72; see midi.js). This is the other way round:
 * a generic USB MIDI controller plugged into the computer drives the rig. A learn
 * screen binds any note or CC to an action; mappings are saved in the browser and
 * as a JSON file. Incoming messages never go to the MIDI output, so MIDI START/STOP
 * and the players' own MIDI messages are untouched.
 */
import { EQ_MIN_DB, EQ_MAX_DB, TRIM_MIN_DB, TRIM_MAX_DB } from './mixer.js';

export const MIDI_MAP_FORMAT = 'm3dsai-cdj3000-midi-map';
export const MIDI_MAP_VERSION = 1;

const knob = (v, lo, hi) => (v <= 64 ? lo + (v / 64) * (0 - lo) : (hi * (v - 64)) / 63); // centre detent = 0 dB
const rel = (v) => (v < 64 ? v : v - 128); // relative CC, two's complement (1 = +1, 127 = -1)

function deckActions(id, n) {
  const d = (rig) => rig.deck(id);
  const acts = [
    { id: `deck${id}.play`, label: `DECK ${n} PLAY/PAUSE`, kind: 'button', press: (rig) => d(rig).togglePlay() },
    { id: `deck${id}.cue`, label: `DECK ${n} CUE`, kind: 'button', press: (rig) => d(rig).cueDown(), release: (rig) => d(rig).cueUp() },
    { id: `deck${id}.sync`, label: `DECK ${n} BEAT SYNC`, kind: 'button', press: (rig) => rig.toggleSync(id) },
    { id: `deck${id}.tempo`, label: `DECK ${n} TEMPO`, kind: 'absolute', value: (rig, v) => d(rig).tempo.setSlider(1 - (v / 127) * 2) },
    { id: `deck${id}.jog`, label: `DECK ${n} JOG (relative CC)`, kind: 'relative', value: (rig, v) => d(rig).rotateJog(rel(v) / 128) },
    { id: `deck${id}.jogTouch`, label: `DECK ${n} JOG TOUCH`, kind: 'button', press: (rig) => d(rig).touchJog(), release: (rig) => d(rig).releaseJog() },
  ];
  for (let i = 0; i < 8; i += 1) {
    acts.push({ id: `deck${id}.hotcue${i + 1}`, label: `DECK ${n} HOT CUE ${'ABCDEFGH'[i]}`, kind: 'button', press: (rig) => d(rig).hotCueDown(i), release: (rig) => d(rig).hotCueUp() });
  }
  return acts;
}

function channelActions(index) {
  const c = (rig) => rig.mixer.channels[index];
  const n = index + 1;
  return [
    { id: `ch${n}.fader`, label: `CH${n} FADER`, kind: 'absolute', value: (rig, v) => c(rig).setFader(v / 127) },
    { id: `ch${n}.trim`, label: `CH${n} TRIM`, kind: 'absolute', value: (rig, v) => c(rig).setTrimDb(knob(v, TRIM_MIN_DB, TRIM_MAX_DB)) },
    { id: `ch${n}.hi`, label: `CH${n} EQ HI`, kind: 'absolute', value: (rig, v) => c(rig).setEq('high', knob(v, EQ_MIN_DB, EQ_MAX_DB)) },
    { id: `ch${n}.mid`, label: `CH${n} EQ MID`, kind: 'absolute', value: (rig, v) => c(rig).setEq('mid', knob(v, EQ_MIN_DB, EQ_MAX_DB)) },
    { id: `ch${n}.low`, label: `CH${n} EQ LOW`, kind: 'absolute', value: (rig, v) => c(rig).setEq('low', knob(v, EQ_MIN_DB, EQ_MAX_DB)) },
    { id: `ch${n}.cueA`, label: `CH${n} CUE A`, kind: 'button', press: (rig) => c(rig).setCueFor('A', !c(rig).isCued('A')) },
  ];
}

export const MIDI_MAP_ACTIONS = [
  ...deckActions('A', 1), ...deckActions('B', 2),
  ...[0, 1, 2, 3].flatMap(channelActions),
  { id: 'mixer.crossfader', label: 'CROSSFADER', kind: 'absolute', value: (rig, v) => rig.mixer.setCrossfader((v / 127) * 2 - 1) },
  { id: 'mixer.master', label: 'MASTER LEVEL', kind: 'absolute', value: (rig, v) => rig.mixer.setMasterLevel(v / 127) },
  { id: 'fx.onOff', label: 'BEAT FX ON/OFF', kind: 'button', press: (rig) => rig.mixer.beatFx.toggle() },
  // EFX-1000 (src/core/efx1000.js): the rig's effects unit, when it is patched in (rig.efx).
  ...efxActions(),
  // RMX-1000 (src/core/rmx1000.js): the remix station on the same FX LOOP (rig.rmx).
  ...rmxActions(),
];

function efxActions() {
  const u = (rig) => rig.efx;
  const act = (id, label, kind, fn) => ({ id: `efx.${id}`, label: `EFX ${label}`, kind, ...fn });
  const lever = (section) => ({ press: (rig) => { const e = u(rig); if (e) e.setLever(section, (section === 'beat' ? e.beatLever : e.jogLever) === 'OFF' ? 'LOCK' : 'OFF'); } });
  const knobAct = (key) => ({ value: (rig, v) => { const e = u(rig); if (e) e.setKnob(key, v / 127); } });
  return [
    act('beatOn', 'BEAT EFFECTS ON/LOCK', 'button', lever('beat')),
    act('jogOn', 'DIGITAL JOG ON/LOCK', 'button', lever('jog')),
    act('tap', 'TAP', 'button', { press: (rig) => { const e = u(rig); if (e) { e.tap(); e.tapHeld = true; } }, release: (rig) => { const e = u(rig); if (e) e.tapHeld = false; } }),
    act('time', 'TIME (relative CC)', 'relative', { value: (rig, v) => { const e = u(rig); if (e) e.turnTime(rel(v)); } }),
    act('jog', 'JOG (relative CC)', 'relative', { value: (rig, v) => { const e = u(rig); if (e) e.turnJog(rel(v) * 24); } }),
    act('depth', 'BEAT DEPTH', 'absolute', knobAct('depth')), act('character', 'BEAT CHARACTER', 'absolute', knobAct('character')), act('mix', 'BEAT MIX', 'absolute', knobAct('mix')),
    act('jogDepth', 'JOG DEPTH', 'absolute', knobAct('jogDepth')), act('jogCharacter', 'JOG CHARACTER', 'absolute', knobAct('jogCharacter')), act('jogMix', 'JOG MIX', 'absolute', knobAct('jogMix')),
    act('bypass', 'BYPASS', 'button', { press: (rig) => { const e = u(rig); if (e) e.toggleBypass(); } }),
  ];
}

function rmxActions() {
  const u = (rig) => rig.rmx;
  const act = (id, label, kind, fn) => ({ id: `rmx.${id}`, label: `RMX ${label}`, kind, ...fn });
  const knobAct = (key) => ({ value: (rig, v) => { const r = u(rig); if (r) r.setKnob(key, v / 127); } });
  const press = (fn) => ({ press: (rig) => { const r = u(rig); if (r) fn(r); } });
  return [
    act('sceneLevel', 'SCENE FX', 'absolute', knobAct('sceneLevel')), act('sub1', 'SUB PARAMETER 1', 'absolute', knobAct('sub1')), act('sub2', 'SUB PARAMETER 2', 'absolute', knobAct('sub2')),
    act('low', 'ISOLATE LOW', 'absolute', knobAct('low')), act('mid', 'ISOLATE MID', 'absolute', knobAct('mid')), act('hi', 'ISOLATE HI', 'absolute', knobAct('hi')),
    act('xpadLevel', 'X-PAD LEVEL', 'absolute', knobAct('xpadLevel')), act('pitch', 'PITCH', 'absolute', knobAct('pitch')),
    act('release', 'RELEASE FX LEVER', 'absolute', { value: (rig, v) => { const r = u(rig); if (r) r.setRelease(v / 127); } }),
    act('pad', 'X-PAD (position, 0 = release)', 'absolute', { value: (rig, v) => { const r = u(rig); if (!r) return; if (v === 0) r.releasePad(); else if (r.padTouch) r.movePad(v / 127); else r.touchPad(v / 127); } }),
    act('quantize', 'QUANTIZE', 'button', press((r) => r.toggleQuantize())),
    act('tap', 'TAP', 'button', { press: (rig) => { const r = u(rig); if (r) r.tapDown(); }, release: (rig) => { const r = u(rig); if (r) r.tapUp(); } }),
    act('kick', 'KICK', 'button', press((r) => r.pressSound('KICK'))), act('snare', 'SNARE', 'button', press((r) => r.pressSound('SNARE'))),
    act('clap', 'CLAP', 'button', press((r) => r.pressSound('CLAP'))), act('hihat', 'HI HAT', 'button', press((r) => r.pressSound('HI HAT'))),
    act('roll', 'ROLL', 'button', press((r) => r.pressSound('ROLL'))),
    act('hold', 'HOLD', 'button', { press: (rig) => { const r = u(rig); if (r) r.holdDown(); }, release: (rig) => { const r = u(rig); if (r) r.holdUp(); } }),
    act('overdub', 'OVERDUB', 'button', { press: (rig) => { const r = u(rig); if (r) r.overdubDown(); }, release: (rig) => { const r = u(rig); if (r) r.overdubUp(); } }),
  ];
}

const ACTION_BY_ID = new Map(MIDI_MAP_ACTIONS.map((a) => [a.id, a]));
export const midiActionById = (id) => ACTION_BY_ID.get(id) || null;

/** `note:1:60` / `cc:1:7` — MIDI channel 1-16. */
export function messageKey(data) {
  if (!data || data.length < 2) return null;
  const status = data[0] & 0xf0; const channel = (data[0] & 0x0f) + 1;
  if (status === 0x90 || status === 0x80) return `note:${channel}:${data[1]}`;
  if (status === 0xb0) return `cc:${channel}:${data[1]}`;
  return null;
}

/**
 * A sensible default for a generic controller: deck 1 on MIDI channel 1, deck 2 on
 * channel 2, the same layout on each — notes 0 PLAY, 1 CUE, 2 SYNC, 3 JOG TOUCH,
 * 4-11 HOT CUE A-H; CC 7 channel fader, CC 1 TEMPO, CC 16 JOG (relative), CC 17-19
 * EQ HI/MID/LOW, CC 20 TRIM — plus CC 8 on channel 1 for the crossfader, CC 9 master.
 */
export function defaultMidiMap() {
  const map = {};
  [['A', 1, 1], ['B', 2, 2]].forEach(([id, ch, n]) => {
    map[`note:${ch}:0`] = `deck${id}.play`; map[`note:${ch}:1`] = `deck${id}.cue`; map[`note:${ch}:2`] = `deck${id}.sync`; map[`note:${ch}:3`] = `deck${id}.jogTouch`;
    for (let i = 0; i < 8; i += 1) map[`note:${ch}:${4 + i}`] = `deck${id}.hotcue${i + 1}`;
    map[`cc:${ch}:7`] = `ch${n}.fader`; map[`cc:${ch}:1`] = `deck${id}.tempo`; map[`cc:${ch}:16`] = `deck${id}.jog`;
    map[`cc:${ch}:17`] = `ch${n}.hi`; map[`cc:${ch}:18`] = `ch${n}.mid`; map[`cc:${ch}:19`] = `ch${n}.low`; map[`cc:${ch}:20`] = `ch${n}.trim`;
  });
  map['cc:1:8'] = 'mixer.crossfader'; map['cc:1:9'] = 'mixer.master';
  return map;
}

export function validateMidiMap(text) {
  let data;
  try { data = typeof text === 'string' ? JSON.parse(text) : text; } catch { return { ok: false, error: 'NOT A MIDI MAPPING FILE (not valid JSON)' }; }
  if (!data || data.format !== MIDI_MAP_FORMAT) return { ok: false, error: 'NOT A MIDI MAPPING FILE (unknown format)' };
  if (data.version !== MIDI_MAP_VERSION) return { ok: false, error: `UNSUPPORTED MIDI MAPPING VERSION (${String(data.version)})` };
  if (!data.map || typeof data.map !== 'object' || Array.isArray(data.map)) return { ok: false, error: 'MIDI MAPPING FILE IS DAMAGED' };
  for (const [key, action] of Object.entries(data.map)) {
    if (!/^(note|cc):([1-9]|1[0-6]):(\d|[1-9]\d|1[01]\d|12[0-7])$/.test(key) || !ACTION_BY_ID.has(action)) return { ok: false, error: `MIDI MAPPING FILE IS DAMAGED (${String(key).slice(0, 20)})` };
  }
  return { ok: true, map: { ...data.map } };
}

export class MidiMapper {
  constructor(rig, { store = null } = {}) {
    this.rig = rig;
    this.store = store;
    this.learning = null;
    this.onLearn = null;
    this.last = null;
    const saved = this.readStore();
    this.map = saved || defaultMidiMap();
  }

  readStore() {
    try { const raw = this.store && this.store.read('map'); const v = raw ? validateMidiMap({ format: MIDI_MAP_FORMAT, version: MIDI_MAP_VERSION, map: raw }) : null; return v && v.ok ? v.map : null; } catch { return null; }
  }

  save() { try { if (this.store) this.store.write('map', this.map); } catch {} return this.map; }

  /** Arm learn for an action: the next note/CC received is bound to it. */
  learn(actionId) { this.learning = ACTION_BY_ID.has(actionId) ? actionId : null; return this.learning; }

  bind(key, actionId) {
    for (const [k, a] of Object.entries(this.map)) if (a === actionId || k === key) delete this.map[k];
    this.map[key] = actionId; this.save(); return this.map;
  }

  unbind(actionId) { for (const [k, a] of Object.entries(this.map)) if (a === actionId) delete this.map[k]; this.save(); return this.map; }

  keyFor(actionId) { return Object.keys(this.map).find((k) => this.map[k] === actionId) || null; }

  reset() { this.map = defaultMidiMap(); this.save(); return this.map; }

  exportFile() { return { format: MIDI_MAP_FORMAT, version: MIDI_MAP_VERSION, map: { ...this.map } }; }

  importFile(text) { const v = validateMidiMap(text); if (v.ok) { this.map = v.map; this.save(); } return v; }

  /** A raw MIDI message (Uint8Array). Returns what it did. */
  handle(data) {
    const key = messageKey(data);
    if (!key) return null;
    const status = data[0] & 0xf0; const value = data[2] ?? 0;
    const pressed = status === 0x90 && value > 0;
    const released = status === 0x80 || (status === 0x90 && value === 0);
    this.last = key;
    if (this.learning) {
      if (released) return null; // learn on the press / the moving knob
      const action = this.learning; this.learning = null; this.bind(key, action);
      if (this.onLearn) this.onLearn(action, key);
      return { learned: action, key };
    }
    let action = ACTION_BY_ID.get(this.map[key]);
    // UTILITY > MIDI CHANNEL (CDJ-3000 p.76): a deck set to another channel answers the
    // default layout on that channel (deck 1 normally ch 1, deck 2 ch 2).
    if (!action && this.rig && Array.isArray(this.rig.decks)) {
      const [type, ch, num] = key.split(':');
      this.rig.decks.forEach((deck, i) => {
        if (action || String(deck.midiChannel || '') !== ch) return;
        const hit = ACTION_BY_ID.get(this.map[`${type}:${i + 1}:${num}`]);
        if (hit && hit.id.startsWith(`deck${deck.id}.`)) action = hit;
      });
    }
    if (!action) return null;
    if (action.kind === 'button') {
      if (status === 0xb0) { if (value > 0) action.press(this.rig); else if (action.release) action.release(this.rig); }
      else if (pressed) action.press(this.rig); else if (released && action.release) action.release(this.rig);
    } else action.value(this.rig, value);
    return { action: action.id, value };
  }
}
