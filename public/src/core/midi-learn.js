// Copyright (c) 2026 M3DS AI. All rights reserved. See LICENSE.
/**
 * MIDI MAP mode (browser extra), the way Ableton Live does it: switch map mode on,
 * click a control on screen, move a control on the hardware, done. This module is
 * the model and has no DOM: the page hands it a `resolve(target)` that returns the
 * control's handle (see `midiHandle` in ui/controls.js):
 *   button  { kind:'button', press(), release() }
 *   knob / fader { kind, norm (0..1), setNorm(n) }
 *   rotary / jog { kind, nudge(steps), press?(), release?() }
 *
 * Bindings are kept per input device (by its name), saved in browser storage, and
 * exported/imported as a JSON file (and carried in the MY SETTINGS file).
 *
 * The message type decides the behaviour:
 *  - note on/off: a button (note on = press, note off = release; the control itself
 *    is momentary like CUE or toggles like PLAY, as on the hardware);
 *  - CC: an absolute knob or fader, unless the values show a relative encoder
 *    (1/127 two's complement, or 63/65 offset-64), which then steps;
 *  - pitch bend: a 14-bit absolute fader (good for TEMPO).
 * Absolute knobs and faders use soft takeover: the on-screen value does not move
 * until the hardware passes through it, so nothing jumps.
 */

export const MIDI_LEARN_FORMAT = 'm3dsai-cdj3000-midi-learn';
export const MIDI_LEARN_VERSION = 1;
export const TAKEOVER_WINDOW = 0.04;

/** Raw bytes to { type, channel 1-16, number, value, key, label }, or null. */
export function parseMidi(data) {
  if (!data || data.length < 2) return null;
  const status = data[0] & 0xf0; const channel = (data[0] & 0x0f) + 1;
  if (status === 0x90 || status === 0x80) {
    const velocity = data[2] ?? 0;
    return { type: 'note', channel, number: data[1], value: velocity, on: status === 0x90 && velocity > 0, key: `note:${channel}:${data[1]}`, label: `NOTE ${data[1]} ch${channel}` };
  }
  if (status === 0xb0) return { type: 'cc', channel, number: data[1], value: data[2] ?? 0, key: `cc:${channel}:${data[1]}`, label: `CC ${data[1]} ch${channel}` };
  if (status === 0xe0) { const v = ((data[2] ?? 0) << 7) | data[1]; return { type: 'pb', channel, number: 0, value: v, key: `pb:${channel}`, label: `PB ch${channel}` }; }
  return null;
}

/** A relative encoder's step from one CC value: 1..31 up / 97..127 down (two's
 *  complement), or around 64 (offset-64, 63/65). 0 and 64 are no movement. */
export function relativeDelta(value) {
  if (value === 0 || value === 64) return 0;
  if (value <= 31) return value;
  if (value >= 97) return value - 128;
  return value - 64;
}

const REL_2C = (v) => (v >= 1 && v <= 15) || (v >= 113 && v <= 127);
const REL_64 = (v) => (v >= 57 && v <= 71 && v !== 64);

/**
 * Relative or absolute from the first few CC values after a binding. An absolute
 * knob walks (…, 40, 41, 42); an encoder repeats the same few values (1, 1, 127 or
 * 65, 65, 63). Returns 'relative', 'absolute' or null while undecided.
 */
export function detectCcMode(values) {
  if (values.length < 2) return null;
  for (let i = 1; i < values.length; i += 1) {
    const a = values[i - 1]; const b = values[i];
    if (a === b && (REL_2C(a) || REL_64(a))) return 'relative';
    if ((a === 1 && b === 127) || (a === 127 && b === 1) || (a === 63 && b === 65) || (a === 65 && b === 63)) return 'relative';
    if (a !== b && !(REL_2C(a) && REL_2C(b)) && !(REL_64(a) && REL_64(b))) return 'absolute';
  }
  return values.length >= 4 ? 'absolute' : null;
}

const isPlain = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const KEY_RE = /^(note:([1-9]|1[0-6]):(\d|[1-9]\d|1[01]\d|12[0-7])|cc:([1-9]|1[0-6]):(\d|[1-9]\d|1[01]\d|12[0-7])|pb:([1-9]|1[0-6]))$/;

function cleanBinding(b) {
  if (!isPlain(b) || typeof b.target !== 'string' || b.target.length > 200) return null;
  const num = (v, d) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : d);
  const mode = ['button', 'absolute', 'relative', 'auto'].includes(b.mode) ? b.mode : 'auto';
  return { target: b.target, mode, min: num(b.min, 0), max: num(b.max, 1), invert: Boolean(b.invert) };
}

export function validateMidiLearn(text) {
  let data;
  try { data = typeof text === 'string' ? JSON.parse(text) : text; } catch { return { ok: false, error: 'NOT A MIDI MAP FILE (not valid JSON)' }; }
  if (!isPlain(data) || data.format !== MIDI_LEARN_FORMAT) return { ok: false, error: 'NOT A MIDI MAP FILE (unknown format)' };
  if (data.version !== MIDI_LEARN_VERSION) return { ok: false, error: `UNSUPPORTED MIDI MAP VERSION (${String(data.version)})` };
  if (!isPlain(data.devices)) return { ok: false, error: 'MIDI MAP FILE IS DAMAGED' };
  const devices = {};
  for (const [name, map] of Object.entries(data.devices)) {
    if (name.length > 120 || !isPlain(map)) return { ok: false, error: 'MIDI MAP FILE IS DAMAGED (device)' };
    devices[name] = {};
    for (const [key, b] of Object.entries(map)) {
      const clean = cleanBinding(b);
      if (!KEY_RE.test(key) || !clean) return { ok: false, error: `MIDI MAP FILE IS DAMAGED (${String(key).slice(0, 20)})` };
      devices[name][key] = clean;
    }
  }
  return { ok: true, devices };
}

export function keyLabel(key) {
  const [type, ch, n] = key.split(':');
  if (type === 'note') return `NOTE ${n} ch${ch}`;
  if (type === 'cc') return `CC ${n} ch${ch}`;
  return `PB ch${ch}`;
}

export class MidiLearn {
  /**
   * @param {{ resolve:(target:string)=>object|null, store?:{read,write}, kindOf?:(target)=>string }} options
   */
  constructor({ resolve, store = null } = {}) {
    this.resolve = resolve || (() => null);
    this.store = store;
    this.devices = this.readStore() || {};
    this.active = false;     // map mode on
    this.selected = null;    // target waiting for a message
    this.onChange = null;
    this.lastDevice = null;
    this.runtime = new Map(); // `${device}|${key}` -> { values:[], caught, lastSet }
  }

  readStore() { try { const raw = this.store && this.store.read('devices'); const v = raw ? validateMidiLearn({ format: MIDI_LEARN_FORMAT, version: MIDI_LEARN_VERSION, devices: raw }) : null; return v && v.ok ? v.devices : null; } catch { return null; } }
  save() { try { if (this.store) this.store.write('devices', this.devices); } catch {} if (this.onChange) this.onChange(); }

  setActive(on) { this.active = Boolean(on); if (!this.active) this.selected = null; if (this.onChange) this.onChange(); return this.active; }
  select(target) { this.selected = target || null; if (this.onChange) this.onChange(); return this.selected; }

  deviceMap(device) { const name = device || 'ANY'; if (!this.devices[name]) this.devices[name] = {}; return this.devices[name]; }

  /** Every binding to a target, across devices: [{ device, key, binding }]. */
  bindingsFor(target) {
    const out = [];
    for (const [device, map] of Object.entries(this.devices)) for (const [key, binding] of Object.entries(map)) if (binding.target === target) out.push({ device, key, binding });
    return out;
  }

  labelFor(target) { const b = this.bindingsFor(target); return b.length ? b.map((x) => keyLabel(x.key)).join(', ') : ''; }

  bind(device, key, target, mode) {
    const map = this.deviceMap(device);
    for (const [k, b] of Object.entries(map)) if (b.target === target) delete map[k];
    map[key] = { target, mode, min: 0, max: 1, invert: false };
    this.runtime.delete(`${device || 'ANY'}|${key}`);
    this.save();
    return map[key];
  }

  /** Clear a target's bindings (all devices). */
  clear(target) {
    let n = 0;
    for (const map of Object.values(this.devices)) for (const [k, b] of Object.entries(map)) if (b.target === target) { delete map[k]; n += 1; }
    this.save(); return n;
  }

  clearDevice(device) { delete this.devices[device || 'ANY']; this.save(); }

  /** Per-mapping options: { min, max, invert, mode }. */
  setOptions(target, options) {
    for (const { binding } of this.bindingsFor(target)) {
      if ('min' in options) binding.min = Math.max(0, Math.min(1, Number(options.min) || 0));
      if ('max' in options) binding.max = Math.max(0, Math.min(1, Number(options.max)));
      if ('invert' in options) binding.invert = Boolean(options.invert);
      if (options.mode && ['absolute', 'relative', 'auto'].includes(options.mode) && binding.mode !== 'button') binding.mode = options.mode;
    }
    this.save();
  }

  exportFile() { return { format: MIDI_LEARN_FORMAT, version: MIDI_LEARN_VERSION, devices: JSON.parse(JSON.stringify(this.devices)) }; }
  importFile(text) { const v = validateMidiLearn(text); if (v.ok) { this.devices = v.devices; this.runtime.clear(); this.save(); } return v; }

  /**
   * One incoming message from `device`. Returns { learned } / { target } when it did
   * something, or null so the caller can fall back to the classic mapping.
   */
  handle(data, device = 'ANY') {
    const msg = parseMidi(data);
    if (!msg) return null;
    const name = device || 'ANY';
    this.lastDevice = name;
    if (this.active && this.selected) {
      if (msg.type === 'note' && !msg.on) return { ignored: true };
      const handle = this.resolve(this.selected);
      const kind = handle ? handle.kind : null;
      let mode = 'absolute';
      if (msg.type === 'note') mode = 'button';
      else if (msg.type === 'cc' && (kind === 'jog' || kind === 'rotary')) mode = 'relative';
      else if (msg.type === 'cc' && kind === 'button') mode = 'button';
      else if (msg.type === 'cc') mode = 'auto';
      const target = this.selected;
      const binding = this.bind(name, msg.key, target, mode);
      if (mode === 'auto') this.state(name, msg.key).values.push(msg.value);
      this.selected = null;
      if (this.onChange) this.onChange();
      return { learned: target, key: msg.key, label: msg.label, mode: binding.mode };
    }
    const map = this.devices[name] || {};
    const binding = map[msg.key] || (this.devices.ANY && this.devices.ANY[msg.key]);
    if (!binding) return null;
    const handle = this.resolve(binding.target);
    if (!handle) return null;
    this.drive(name, msg, binding, handle);
    return { target: binding.target, key: msg.key };
  }

  state(device, key) {
    const id = `${device}|${key}`;
    if (!this.runtime.has(id)) this.runtime.set(id, { values: [], caught: false, lastSet: null });
    return this.runtime.get(id);
  }

  drive(device, msg, binding, handle) {
    const st = this.state(device, msg.key);
    const range = (n) => { const x = binding.invert ? 1 - n : n; return binding.min + x * (binding.max - binding.min); };
    // Buttons.
    if (binding.mode === 'button' || (handle.kind === 'button')) {
      const on = msg.type === 'note' ? msg.on : msg.value >= 64;
      if (on) { if (handle.press) handle.press(); } else if (handle.release) handle.release();
      return;
    }
    if (msg.type === 'note') { // a note on a knob/fader/jog: touch (jog) or nothing
      if (msg.on) { if (handle.press) handle.press(); } else if (handle.release) handle.release();
      return;
    }
    let mode = binding.mode;
    if (mode === 'auto' && msg.type === 'cc') {
      st.values.push(msg.value);
      if (st.values.length > 6) st.values.shift();
      const found = detectCcMode(st.values);
      if (found) { binding.mode = found; mode = found; this.save(); } else mode = 'absolute';
    }
    if (mode === 'relative' && msg.type === 'cc') {
      let delta = relativeDelta(msg.value);
      if (binding.invert) delta = -delta;
      if (!delta) return;
      if (typeof handle.nudge === 'function') handle.nudge(delta);
      else if (typeof handle.setNorm === 'function') handle.setNorm(Math.max(0, Math.min(1, handle.norm + delta / 127)));
      return;
    }
    // Absolute (CC 0..127 or pitch bend 0..16383).
    const raw = msg.type === 'pb' ? msg.value / 16383 : msg.value / 127;
    const want = range(raw);
    if (typeof handle.setNorm !== 'function') {
      if (typeof handle.nudge === 'function' && st.lastRaw != null) handle.nudge(Math.round((raw - st.lastRaw) * 127));
      st.lastRaw = raw; return;
    }
    // Soft takeover: wait until the hardware reaches (or crosses) the on-screen value.
    const current = handle.norm;
    if (st.caught && st.lastSet != null && Math.abs(current - st.lastSet) > 0.005) st.caught = false; // moved on screen since
    if (!st.caught) {
      const prev = st.lastWant;
      const crossed = prev != null && (prev - current) * (want - current) <= 0;
      if (Math.abs(want - current) <= TAKEOVER_WINDOW || crossed) st.caught = true;
    }
    st.lastWant = want;
    if (!st.caught) return;
    handle.setNorm(want);
    st.lastSet = handle.norm;
  }
}
