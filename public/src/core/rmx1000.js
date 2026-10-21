// Copyright (c) 2026 M3DS AI. All rights reserved. See LICENSE.
/**
 * RMX-1000 remix station, the unit's model. Clean-room M3DS code written from the
 * operating instructions (English pages 5-25) only; every rule below names its page.
 * The sound lives in audio/worklet/rmx1000-processor.js; this file is the panel's
 * brain: levels, BPM (AUTO / TAP, NUDGE, QUANTIZE), FX SOURCE, SCENE FX, ISOLATE FX,
 * X-PAD FX (internal sounds, BANK samples, ROLL, HOLD, OVERDUB), RELEASE FX, the
 * SETTING switch and the MIDI assignment map (p21-23). Pure and clock-injected, so
 * the unit tests drive it without a browser.
 */
export const SCENE_BUILD_UP = ['BPF ECHO', 'ECHO', 'NOISE', 'SPIRAL UP', 'REVERB UP']; // p11, p15 (upper arc)
export const SCENE_BREAK_DOWN = ['HPF ECHO', 'LPF ECHO', 'CRUSH ECHO', 'SPIRAL DOWN', 'REVERB DOWN']; // p15-16 (lower arc)
export const SCENE_FX = [...SCENE_BUILD_UP, ...SCENE_BREAK_DOWN]; // MIDI Note 020-029 in this order (p22)
export const ISOLATE_FX = ['ISOLATOR', 'CUT/ADD', 'TRANS/ROLL', 'GATE/DRIVE']; // p12, p16-17; Note 007-010
export const XPAD_SOUNDS = ['ROLL', 'KICK', 'SNARE', 'CLAP', 'HI HAT']; // p12, p17; Note 012-016
export const XPAD_BEATS = [1 / 8, 1 / 4, 1 / 2, 1, 2]; // p13 figure: X-PAD positions
export const XPAD_BEAT_LABELS = ['1/8', '1/4', '1/2', '1/1', '2/1'];
export const RELEASE_FX = ['VINYL BRAKE', 'ECHO', 'BACK SPIN']; // p14, p17; Note 030-032
export const SETTINGS_MODES = ['DEFAULT', 'USER']; // p14; Note 033-034
export const CONNECTIONS = ['SEND/RETURN', 'MASTER']; // p10 rear switch (-10 dB / +4 dB)
export const BPM_MODES = ['AUTO', 'TAP']; // p10-11
export const AUTO_BPM_RANGE = [70, 180]; // p11
export const TAP_BPM_RANGE = [40, 250]; // M3DS: the manual prints no TAP limits
export const TAP_RESET_MS = 2000; // M3DS: a pause this long starts a new tap count
export const BANKS = 4; export const SLOTS = 4; export const BANK_MAX_S = 16; // p13: 4 BANK x 4 SLOT, 16 s per BANK
export const OVERDUB_BEATS = 4; // p13: four beats recorded and looped
export const NUDGE_STEP_MS = 5; export const NUDGE_RATE_MS_PER_S = 40; // M3DS amounts for p11's NUDGE
export const LEVEL_MAX_DB = 12; // M3DS: INPUT / OUTPUT LEVEL, unity at the centre
export const CONNECTION_DB = 11.8; // +4 dBu vs -10 dBV (p10, p25)
export const DEFAULT_BPM = 120;
/** FX LOOP patch on the DJM-A9's SEND/RETURN (browser extra): which units, in which order. */
export const FX_LOOPS = ['EFX>RMX', 'RMX>EFX', 'RMX', 'EFX'];
/** MIDI assignment map (p22-23): button Notes and control CCs. */
export const NOTE = {
  QUANTIZE: 0, AUTO: 1, TAP: 2, NUDGE_MINUS: 3, NUDGE_PLUS: 4, INPUT: 5, XPAD_SRC: 6,
  ISOLATE: 7, BANK: 11, SOUND: 12, OVERDUB: 17, HOLD: 18, PAD_TOUCH: 19, SCENE: 20, RELEASE: 30, SETTING: 33,
  OD_COMBO: 35, HOLD_COMBO: 41,
};
export const CC = { OUTPUT_LEVEL: 0, LOW: 1, MID: 2, HI: 3, XPAD_LEVEL: 4, PITCH: 5, PAD_POS: 6, SCENE: 7, SUB1: 8, SUB2: 9, RELEASE_LEVER: 10 };
/** Which buttons follow the MIDI button type setting ("1" in the map) - the rest are fixed. */
const FOLLOWS_TYPE = new Set([NOTE.QUANTIZE, NOTE.AUTO, NOTE.INPUT, NOTE.XPAD_SRC, 7, 8, 9, 10, ...SCENE_FX.map((_, i) => NOTE.SCENE + i)]);

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const finite = (v, d) => (Number.isFinite(Number(v)) ? Number(v) : d);
/** Knob 0..1 to gain: 0 = silent, 0.5 = unity, 1 = +maxDb (M3DS law). */
export function levelGain(v, maxDb = LEVEL_MAX_DB) {
  if (v <= 0) return 0;
  const db = v >= 0.5 ? ((v - 0.5) / 0.5) * maxDb : 40 * Math.log10(v / 0.5);
  return 10 ** (db / 20);
}
export function foldBpm(bpm, [lo, hi]) {
  let b = Number(bpm); if (!(b > 0) || !Number.isFinite(b)) return null;
  while (b < lo) b *= 2; while (b > hi) b /= 2; return b >= lo ? b : null;
}
/** X-PAD position 0..1 to its beat zone (p13). */
export const padZone = (pos) => clamp(Math.floor(clamp(pos, 0, 1) * XPAD_BEATS.length), 0, XPAD_BEATS.length - 1);
/** ISOLATE control 0..1 to a signed amount -1..1 around the centre detent (p12). */
export const bandAmount = (v) => { const s = (clamp(v, 0, 1) - 0.5) * 2; return Math.abs(s) < 0.02 ? 0 : s; };

export class Rmx1000 {
  constructor({ now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now()) } = {}) {
    this.now = now; this.onMidi = null; this.events = []; this.bankData = Array.from({ length: BANKS }, () => Array(SLOTS).fill(null));
    this.powerOn();
  }

  /** Power-on state (p8, p10-11): INPUT and X-PAD lit, AUTO BPM, nothing on. */
  powerOn() {
    Object.assign(this, {
      inputLevel: 0.5, outputLevel: 0.5, connection: 'SEND/RETURN', setting: 'DEFAULT',
      quantize: false, bpmMode: 'AUTO', bpm: DEFAULT_BPM, bpmMeasured: false, nudgeMs: 0, nudging: 0, nudgeAt: 0,
      taps: [], tapHeld: false, autoHeld: false, autoUsed: false, fine: false,
      fxInput: true, fxXpad: true,
      scene: null, sceneLevel: 0, sub1: 0.5, sub2: 0.5,
      isolate: null, low: 0.5, mid: 0.5, hi: 0.5,
      sound: 'ROLL', xpadLevel: 0.7, pitch: 0.5, padTouch: false, padPos: 0.5, hold: false, heldPos: null,
      bank: null, bankHeld: false, bankUsed: false, bankFlash: false,
      overdub: 'OFF', odHeld: false, odUsed: false, holdHeld: false, holdUsed: false, odMuted: [], odHas: [],
      releaseFx: 'VINYL BRAKE', release: 0,
      midiChannel: 1, midiButton: 'TOGGLE', midiOut: false, setup: null, fxLoop: 'EFX>RMX',
    });
  }

  // ------------------------------------------------------------- levels (p10)
  setKnob(name, v) {
    const keys = ['inputLevel', 'outputLevel', 'sceneLevel', 'sub1', 'sub2', 'low', 'mid', 'hi', 'xpadLevel', 'pitch'];
    if (!keys.includes(name)) return null;
    this[name] = clamp(finite(v, 0.5), 0, 1);
    const cc = { outputLevel: CC.OUTPUT_LEVEL, low: CC.LOW, mid: CC.MID, hi: CC.HI, xpadLevel: CC.XPAD_LEVEL, pitch: CC.PITCH, sceneLevel: CC.SCENE, sub1: CC.SUB1, sub2: CC.SUB2 }[name];
    if (cc !== undefined) this.cc(cc, this[name]);
    return this[name];
  }
  setFxLoop(v) { if (FX_LOOPS.includes(v)) this.fxLoop = v; return this.fxLoop; }
  setConnection(c) { if (CONNECTIONS.includes(c)) this.connection = c; return this.connection; }
  setSetting(s) { if (SETTINGS_MODES.includes(s) && s !== this.setting) { this.setting = s; this.switchTx(NOTE.SETTING, SETTINGS_MODES.indexOf(s), SETTINGS_MODES.length); } return this.setting; }

  // ------------------------------------------------- BPM / QUANTIZE (p10-11)
  toggleQuantize() { this.quantize = !this.quantize; this.btn(NOTE.QUANTIZE, this.quantize); return this.quantize; }
  /** AUTO button: AUTO <-> TAP (p11). Pressed while TAP is held it arms 0.1 steps instead. */
  autoDown() {
    if (this.setup) { this.setupCancel(); return 'CANCEL'; }
    this.autoHeld = true; this.autoUsed = false;
    if (this.tapHeld) { this.fine = true; this.autoUsed = true; return 'FINE'; }
    return null;
  }
  autoUp() {
    this.autoHeld = false; if (this.autoUsed) { this.autoUsed = false; return this.bpmMode; }
    this.bpmMode = this.bpmMode === 'AUTO' ? 'TAP' : 'AUTO'; this.taps = []; this.btn(NOTE.AUTO, this.bpmMode === 'AUTO');
    return this.bpmMode;
  }
  /** TAP (p11): quarter-note taps, at least 2; the average interval sets the BPM. */
  tapDown(at = this.now()) {
    if (this.setup) { this.setupEnter(); return 'ENTER'; }
    this.tapHeld = true; this.fine = false; this.trig(NOTE.TAP, true);
    if (this.bpmMode !== 'TAP') { this.bpmMode = 'TAP'; this.taps = []; this.btn(NOTE.AUTO, false); }
    if (this.taps.length && at - this.taps[this.taps.length - 1] > TAP_RESET_MS) this.taps = [];
    this.taps.push(at); if (this.taps.length > 8) this.taps.shift();
    if (this.taps.length >= 2) {
      const span = (this.taps[this.taps.length - 1] - this.taps[0]) / (this.taps.length - 1);
      this.setBpm(60000 / span);
    }
    return this.bpm;
  }
  tapUp() { this.tapHeld = false; this.fine = false; this.trig(NOTE.TAP, false); }
  setBpm(bpm) { this.bpm = clamp(Math.round(finite(bpm, this.bpm) * 10) / 10, TAP_BPM_RANGE[0], TAP_BPM_RANGE[1]); this.bpmMode = 'TAP'; this.bpmMeasured = true; return this.bpm; }
  /** AUTO measures the sound reaching the input, 70-180 BPM (p11); null = can't measure (flashes). */
  feedAutoBpm(bpm) {
    if (this.bpmMode !== 'AUTO') return null;
    const b = bpm === null || bpm === undefined ? null : foldBpm(bpm, AUTO_BPM_RANGE);
    if (b === null) { this.bpmMeasured = false; return null; }
    this.bpm = Math.round(b * 10) / 10; this.bpmMeasured = true; return this.bpm;
  }
  /**
   * NUDGE (+/-) (p11, p21): with TAP held it sets the BPM (1, or 0.1 with AUTO too);
   * with BANK held it changes the MIDI channel (p21); in the MIDI settings mode it picks
   * items; otherwise it moves the X-PAD FX timing, continuously while held.
   */
  nudgeDown(dir, at = this.now()) {
    const d = dir > 0 ? 1 : -1; this.trig(d > 0 ? NOTE.NUDGE_PLUS : NOTE.NUDGE_MINUS, true);
    if (this.setup) return this.setupNudge(d);
    if (this.bankHeld) { this.bankUsed = true; this.midiChannel = ((this.midiChannel - 1 + d) % 16 + 16) % 16 + 1; this.flash = `CH${this.midiChannel}`; return this.midiChannel; }
    if (this.tapHeld) { this.setBpm(this.bpm + d * (this.fine ? 0.1 : 1)); return this.bpm; }
    this.nudgeMs += d * NUDGE_STEP_MS; this.nudging = d; this.nudgeAt = at; return this.nudgeMs;
  }
  nudgeUp(dir) { this.nudging = 0; this.trig(dir > 0 ? NOTE.NUDGE_PLUS : NOTE.NUDGE_MINUS, false); }

  // ------------------------------------------------------- FX SOURCE (p14)
  toggleSource(which) {
    if (which === 'INPUT') { this.fxInput = !this.fxInput; this.btn(NOTE.INPUT, this.fxInput); return this.fxInput; }
    if (which === 'X-PAD') { this.fxXpad = !this.fxXpad; this.btn(NOTE.XPAD_SRC, this.fxXpad); return this.fxXpad; }
    return null;
  }

  // -------------------------------------------------------- SCENE FX (p11)
  /** A SCENE FX button selects its effect; pressing the selected one again turns it off. */
  pressScene(name) {
    if (!SCENE_FX.includes(name)) return this.scene;
    const prev = this.scene; this.scene = prev === name ? null : name;
    if (prev && prev !== name) this.btn(NOTE.SCENE + SCENE_FX.indexOf(prev), false);
    this.btn(NOTE.SCENE + SCENE_FX.indexOf(name), this.scene === name);
    return this.scene;
  }
  get sceneOn() { return this.scene !== null && this.sceneLevel > 0.004; }

  // ------------------------------------------------------- ISOLATE FX (p12)
  pressIsolate(name) {
    if (!ISOLATE_FX.includes(name)) return this.isolate;
    const prev = this.isolate; this.isolate = prev === name ? null : name;
    if (prev && prev !== name) this.btn(NOTE.ISOLATE + ISOLATE_FX.indexOf(prev), false);
    this.btn(NOTE.ISOLATE + ISOLATE_FX.indexOf(name), this.isolate === name);
    return this.isolate;
  }
  get isolateOn() { return this.isolate !== null && ['low', 'mid', 'hi'].some((b) => bandAmount(this[b]) !== 0); }

  // ---------------------------------------------------------- X-PAD FX (p12-13)
  /**
   * A sound button (ROLL / KICK / SNARE / CLAP / HI HAT). KICK..HI HAT sound at once,
   * whatever QUANTIZE says (p11), and become the X-PAD's sound; ROLL makes the X-PAD
   * sample the input (p13). With BANK held: load that BANK, or back to internal when
   * the lit one is pressed again (p13). With OVERDUB or HOLD held during an overdub:
   * delete / mute that sound in the recording (p13).
   */
  pressSound(name) {
    const i = XPAD_SOUNDS.indexOf(name); if (i < 0) return null;
    this.trig(NOTE.SOUND + i, true);
    if (this.bankHeld && i > 0) { this.bankUsed = true; this.bank = this.bank === i ? null : (this.bankLoadable(i) ? i : this.bank); return { bank: this.bank }; }
    if (this.odHeld && this.overdub !== 'OFF') { this.odUsed = true; this.trig(NOTE.OD_COMBO + i, true); this.odDelete(i); return { deleted: name }; }
    if (this.holdHeld && this.overdub !== 'OFF') { this.holdUsed = true; this.trig(NOTE.HOLD_COMBO + i, true); this.odMute(i); return { muted: name, on: this.odMuted.includes(i) }; }
    this.sound = name;
    if (i > 0) {
      this.events.push({ type: 'hit', sound: i });
      if (this.overdub === 'STANDBY') { this.overdub = 'PLAY'; this.events.push({ type: 'odStart' }); }
      if (this.overdub === 'PLAY' && !this.odHas.includes(i)) this.odHas.push(i);
    }
    return { sound: name };
  }
  releaseSound(name) { const i = XPAD_SOUNDS.indexOf(name); if (i >= 0) this.trig(NOTE.SOUND + i, false); }
  get soundIndex() { return XPAD_SOUNDS.indexOf(this.sound); }
  /** X-PAD touch / slide / release (p12-13). HOLD keeps the last position after release. */
  touchPad(pos) {
    if (this.odHeld && this.overdub !== 'OFF') { this.odUsed = true; this.trig(NOTE.OD_COMBO + 5, true); this.odDelete(this.soundIndex); return false; }
    if (this.holdHeld && this.overdub !== 'OFF') { this.holdUsed = true; this.trig(NOTE.HOLD_COMBO + 5, true); this.odMute(this.soundIndex); return false; }
    this.padTouch = true; this.padPos = clamp(finite(pos, 0.5), 0, 1); this.trig(NOTE.PAD_TOUCH, true); this.cc(CC.PAD_POS, this.padPos);
    if (this.soundIndex > 0) {
      if (this.overdub === 'STANDBY') { this.overdub = 'PLAY'; this.events.push({ type: 'odStart' }); }
      if (this.overdub === 'PLAY' && !this.odHas.includes(this.soundIndex)) this.odHas.push(this.soundIndex);
    }
    return true;
  }
  movePad(pos) { if (!this.padTouch) return false; this.padPos = clamp(finite(pos, 0.5), 0, 1); this.cc(CC.PAD_POS, this.padPos); return true; }
  releasePad() {
    if (!this.padTouch) return; this.padTouch = false; this.trig(NOTE.PAD_TOUCH, false);
    this.heldPos = this.hold ? this.padPos : null;
  }
  /** The pad's effect is live while touched, or held (p13). */
  get padActive() { return this.padTouch || (this.hold && this.heldPos !== null); }
  get padBeat() { return XPAD_BEATS[padZone(this.padTouch ? this.padPos : (this.heldPos ?? this.padPos))]; }

  /** HOLD (MUTE): a press toggles hold (p13); held, it is the MUTE modifier in OVERDUB. */
  holdDown() { this.holdHeld = true; this.holdUsed = false; }
  holdUp() {
    this.holdHeld = false; if (this.holdUsed) { this.holdUsed = false; return this.hold; }
    this.hold = !this.hold; if (!this.hold) this.heldPos = null; else if (this.padTouch) this.heldPos = this.padPos;
    this.btn(NOTE.HOLD, this.hold, true); return this.hold;
  }
  /** OVERDUB (DELETE): a press arms standby / stops and erases (p13); held, it is DELETE. */
  overdubDown() { this.odHeld = true; this.odUsed = false; }
  overdubUp() {
    this.odHeld = false; if (this.odUsed) { this.odUsed = false; return this.overdub; }
    if (this.overdub === 'OFF') { this.overdub = 'STANDBY'; this.events.push({ type: 'odArm' }); }
    else { this.overdub = 'OFF'; this.odMuted = []; this.odHas = []; this.events.push({ type: 'odStop' }); }
    this.btn(NOTE.OVERDUB, this.overdub !== 'OFF', true); return this.overdub;
  }
  odDelete(i) { if (i < 0) return; this.odHas = this.odHas.filter((s) => s !== i); this.odMuted = this.odMuted.filter((s) => s !== i); this.events.push({ type: 'odDelete', sound: i }); }
  odMute(i) { if (i < 0) return; const on = !this.odMuted.includes(i); this.odMuted = on ? [...this.odMuted, i] : this.odMuted.filter((s) => s !== i); this.events.push({ type: 'odMute', sound: i, on }); }

  /** BANK (p12-13, p21): held, BANK indicators flash for the BANKs that hold samples. */
  bankDown() { this.bankHeld = true; this.bankUsed = false; this.trig(NOTE.BANK, true); }
  bankUp() { this.bankHeld = false; this.trig(NOTE.BANK, false); this.flash = ''; }
  bankLoadable(b) { return Boolean(this.bankData[b - 1] && this.bankData[b - 1].some(Boolean)); }
  /**
   * Put samples in a BANK (the browser's stand-in for the SD card, p12-13): up to 4
   * mono Float32 slots; the BANK total is capped at 16 s. Returns the slots kept.
   */
  loadBank(b, slots, sampleRate = 48000) {
    if (!(b >= 1 && b <= BANKS)) return 0;
    let budget = BANK_MAX_S * sampleRate; const kept = Array(SLOTS).fill(null);
    (slots || []).slice(0, SLOTS).forEach((s, i) => {
      if (!s || !s.data || !s.data.length || budget <= 0) return;
      const data = s.data.length > budget ? s.data.subarray(0, budget) : s.data; budget -= data.length;
      kept[i] = { name: String(s.name || `SLOT${i + 1}`).slice(0, 40), data, sampleRate };
    });
    this.bankData[b - 1] = kept; this.events.push({ type: 'bank', bank: b, sampleRate, slots: kept.map((k) => (k ? k.data : null)) });
    return kept.filter(Boolean).length;
  }

  // ------------------------------------------------------- RELEASE FX (p14)
  setReleaseFx(name) { if (RELEASE_FX.includes(name) && name !== this.releaseFx) { this.releaseFx = name; this.switchTx(NOTE.RELEASE, RELEASE_FX.indexOf(name), RELEASE_FX.length); } return this.releaseFx; }
  /**
   * The lever, 0 (home) .. 1 (pulled fully towards you). Back home it turns the
   * effect off and also every SCENE FX, ISOLATE FX and X-PAD FX effect that was on (p8, p14).
   */
  setRelease(v) {
    const next = clamp(finite(v, 0), 0, 1); const was = this.release; this.release = next < 0.01 ? 0 : next;
    this.cc(CC.RELEASE_LEVER, this.release);
    if (was > 0 && this.release === 0) {
      if (this.scene) this.pressScene(this.scene);
      if (this.isolate) this.pressIsolate(this.isolate);
      this.padTouch = false; this.heldPos = null; if (this.hold) { this.hold = false; this.btn(NOTE.HOLD, false, true); }
    }
    return this.release;
  }

  /** Frame clock: held NUDGE keeps moving the timing (p11). */
  tick(at = this.now()) {
    if (this.nudging) { const dt = Math.min(0.25, (at - this.nudgeAt) / 1000); this.nudgeMs += this.nudging * NUDGE_RATE_MS_PER_S * dt; this.nudgeAt = at; }
    const beatMs = 60000 / this.bpm; this.nudgeMs = ((this.nudgeMs % beatMs) + beatMs * 1.5) % beatMs - beatMs / 2; // a beat's worth is a no-op
  }

  // ----------------------------------------------------- MIDI settings (p21)
  /** The power-on HOLD (MUTE) + TAP mode: NUDGE picks CH / btn, TAP enters/stores, AUTO cancels. */
  enterMidiSetup() { this.setup = { item: 'CH', editing: false, value: null }; return this.setup; }
  setupNudge(d) {
    const s = this.setup; if (!s) return null;
    if (!s.editing) { const items = ['CH', 'btn', 'out']; s.item = items[(items.indexOf(s.item) + d + items.length) % items.length]; return s.item; }
    if (s.item === 'CH') s.value = ((s.value - 1 + d) % 16 + 16) % 16 + 1;
    else if (s.item === 'btn') s.value = s.value === 'TOGGLE' ? 'TRIGGER' : 'TOGGLE';
    else s.value = !s.value;
    return s.value;
  }
  setupEnter() {
    const s = this.setup; if (!s) return null;
    if (!s.editing) { s.editing = true; s.value = s.item === 'CH' ? this.midiChannel : s.item === 'btn' ? this.midiButton : this.midiOut; return s.item; }
    if (s.item === 'CH') this.midiChannel = s.value; else if (s.item === 'btn') this.midiButton = s.value; else this.midiOut = s.value;
    s.editing = false; this.flash = 'SAVED'; return 'STORED';
  }
  setupCancel() { const s = this.setup; if (!s) return null; if (s.editing) { s.editing = false; return 'BACK'; } this.setup = null; return 'QUIT'; }
  /** The three-character text the BPM display shows in the settings mode (p21). */
  setupText() {
    const s = this.setup; if (!s) return '';
    if (!s.editing) return s.item === 'CH' ? 'CH' : s.item === 'btn' ? 'btn' : 'out';
    if (s.item === 'CH') return String(s.value); if (s.item === 'btn') return s.value === 'TOGGLE' ? 'tGL' : 'trG'; return s.value ? 'on' : 'oFF';
  }

  // ------------------------------------------------------------- MIDI OUT (p22-23)
  emit(bytes) { if (this.midiOut && this.onMidi) this.onMidi(bytes); }
  note(n, on) { this.emit([0x90 | (this.midiChannel - 1), n, on ? 127 : 0]); }
  cc(cc, v) { this.emit([0xb0 | (this.midiChannel - 1), cc, clamp(Math.round(v * 127), 0, 127)]); }
  /** Trigger-only buttons: ON on press, OFF on release. */
  trig(n, down) { this.note(n, down); }
  /**
   * State buttons: with button type TOGGLE (and the "Toggle only" ones) the Note follows
   * the state; with TRIGGER it is ON on the press and OFF straight after.
   */
  btn(n, state, toggleOnly = false) {
    if (toggleOnly || this.midiButton === 'TOGGLE' || !FOLLOWS_TYPE.has(n)) this.note(n, state);
    else { this.note(n, true); this.note(n, false); }
  }
  /** Slide switches: ON from the new position, OFF from the others (p23 note 1). */
  switchTx(base, index, count) { for (let i = 0; i < count; i += 1) this.note(base + i, i === index); }

  // --------------------------------------------------------- DSP parameters
  /** Everything the processor needs, as plain numbers; `drainEvents` hands over the one-shots. */
  params() {
    const pad = this.connection === 'MASTER' ? 10 ** (-CONNECTION_DB / 20) : 1;
    return {
      inGain: levelGain(this.inputLevel) * pad, outGain: levelGain(this.outputLevel) / pad,
      fxInput: this.fxInput, fxXpad: this.fxXpad, quantize: this.quantize, bpm: this.bpm, nudgeMs: this.nudgeMs, user: this.setting === 'USER',
      scene: { type: this.scene === null ? -1 : SCENE_FX.indexOf(this.scene), amt: this.scene === null ? 0 : this.sceneLevel, s1: this.sub1, s2: this.sub2 },
      iso: { type: this.isolate === null ? -1 : ISOLATE_FX.indexOf(this.isolate), low: bandAmount(this.low), mid: bandAmount(this.mid), hi: bandAmount(this.hi) },
      xpad: { sound: this.soundIndex, active: this.padActive, beat: this.padBeat, level: this.xpadLevel, pitch: (this.pitch - 0.5) * 24, bank: this.bank || 0, overdub: this.overdub },
      release: { type: RELEASE_FX.indexOf(this.releaseFx), lever: this.release },
    };
  }
  drainEvents() { const e = this.events; this.events = []; return e; }

  // ----------------------------------------------------------- MY SETTINGS
  static SETTING_KEYS = ['inputLevel', 'outputLevel', 'connection', 'setting', 'quantize', 'bpmMode', 'fxInput', 'fxXpad', 'sub1', 'sub2', 'xpadLevel', 'pitch', 'sound', 'releaseFx', 'midiChannel', 'midiButton', 'midiOut', 'fxLoop'];
  settingsSnapshot() {
    const out = {}; for (const k of Rmx1000.SETTING_KEYS) out[k] = this[k];
    if (this.bpmMode === 'TAP') out.bpm = this.bpm; return out;
  }
  /** Re-validates every value; a damaged snapshot applies nothing. */
  static validSettings(s) {
    if (!s || typeof s !== 'object' || Array.isArray(s)) return false;
    const unit = (v) => v === undefined || (typeof v === 'number' && v >= 0 && v <= 1);
    const one = (list) => (v) => v === undefined || list.includes(v);
    const bool = (v) => v === undefined || typeof v === 'boolean';
    const checks = {
      inputLevel: unit, outputLevel: unit, sub1: unit, sub2: unit, xpadLevel: unit, pitch: unit,
      connection: one(CONNECTIONS), setting: one(SETTINGS_MODES), bpmMode: one(BPM_MODES), sound: one(XPAD_SOUNDS), releaseFx: one(RELEASE_FX), midiButton: one(['TOGGLE', 'TRIGGER']), fxLoop: one(FX_LOOPS),
      quantize: bool, fxInput: bool, fxXpad: bool, midiOut: bool,
      midiChannel: (v) => v === undefined || (Number.isInteger(v) && v >= 1 && v <= 16),
      bpm: (v) => v === undefined || (typeof v === 'number' && v >= TAP_BPM_RANGE[0] && v <= TAP_BPM_RANGE[1]),
    };
    for (const k of Object.keys(s)) if (!checks[k] || !checks[k](s[k])) return false;
    return true;
  }
  applySettings(s) {
    if (!Rmx1000.validSettings(s)) return false;
    for (const k of Rmx1000.SETTING_KEYS) if (s[k] !== undefined) this[k] = s[k];
    if (s.bpm !== undefined) { this.bpm = s.bpm; this.bpmMeasured = true; }
    return true;
  }

  state() {
    return {
      bpmMode: this.bpmMode, bpm: this.bpm, bpmMeasured: this.bpmMeasured, quantize: this.quantize, nudgeMs: Math.round(this.nudgeMs * 10) / 10,
      fxInput: this.fxInput, fxXpad: this.fxXpad, scene: this.scene, sceneOn: this.sceneOn, isolate: this.isolate, isolateOn: this.isolateOn,
      sound: this.sound, padActive: this.padActive, padBeat: XPAD_BEAT_LABELS[XPAD_BEATS.indexOf(this.padBeat)], hold: this.hold, bank: this.bank,
      overdub: this.overdub, odMuted: this.odMuted.map((i) => XPAD_SOUNDS[i]), releaseFx: this.releaseFx, release: this.release,
      setting: this.setting, connection: this.connection, midiChannel: this.midiChannel, midiButton: this.midiButton, midiOut: this.midiOut, setup: this.setup ? this.setupText() : null,
    };
  }
}
