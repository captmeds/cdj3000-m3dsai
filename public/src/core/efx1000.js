// Copyright (c) 2026 M3DS AI. All rights reserved. See LICENSE.
/**
 * EFX-1000 performance effector, the unit's model. Clean-room M3DS code written from
 * the owner's manual (DRB1368, English pages 6-27) only: every number below carries
 * the page it comes from. The DSP lives in audio/worklet/efx1000-processor.js; this
 * file is the panel's brain — selections, the BPM counter (AUTO / MIDI / TAP), the
 * RHYTHM recorder, the levers, the jog break with its 8-second memory, the global
 * switches and the MIDI implementation (p24-26). It is pure and clock-injected, so
 * the unit tests drive it without a browser.
 */
export const BEAT_EFFECTS = ['DELAY', 'ECHO', 'PITCH ECHO', 'TRANS', 'FLANGER', 'FILTER', 'PHASER']; // p17 item 16
export const JOG_EFFECTS = ['JET', 'WAH', 'PHASE SHIFTER', 'RING', 'ZIP', 'HUMANIZER', 'VOCODER']; // p18 item 40
export const BEATS = [1 / 8, 1 / 4, 1 / 2, 3 / 4, 1, 2, 4, 8]; // p17 item 20
export const BEAT_LABELS = ['1/8', '1/4', '1/2', '3/4', '1/1', '2/1', '4/1', '8/1'];
export const BPM_MODES = ['AUTO', 'MIDI', 'TAP']; // p17 item 23 / p20
export const BANDS = ['LOW', 'MID', 'HI']; // p17 item 19
export const LEVER = ['OFF', 'ON', 'LOCK']; // p17 item 18, p18 item 38
export const SIGNAL_FLOWS = ['BEAT>JOG', 'JOG>BEAT']; // p16 item 2
export const FOOT_SW = ['BEAT', 'JOG', 'BOTH']; // p16 item 3
export const METER_MODES = ['IN/OUT MONO', 'INPUT STEREO', 'OUTPUT STEREO']; // p16 item 5-6
export const MIDI_MODES = ['TRANSMIT', 'RECEIVE', 'OFF']; // p16 item 4
/** Fader effect (p19 digital link): which DJM-A9 fader drives it, and what it drives. */
export const FADER_SOURCES = ['SEND CH', 'CROSSFADER'];
export const FADER_TARGETS = ['JOG BREAK', 'DEPTH', 'MIX'];
/** Below this fader position the JOG BREAK target engages the jog effect. */
export const FADER_JOG_ENGAGE = 0.98;
export const VOCODER_CHORDS = ['MIN', 'Minor7', '7', 'Major', 'Major7', 'Sus4', 'Add9']; // p14
export const CHORD_INTERVALS = { MIN: [0, 3, 7], Minor7: [0, 3, 7, 10], 7: [0, 4, 7, 10], Major: [0, 4, 7], Major7: [0, 4, 7, 11], Sus4: [0, 5, 7], Add9: [0, 4, 7, 14] };
/** Effect time ranges in ms (p15, p25). FLANGER/FILTER/PHASER run 10-32000 internally. */
export const TIME_RANGE = { DELAY: [1, 16000], ECHO: [1, 16000], 'PITCH ECHO': [1, 16000], TRANS: [10, 16000], FLANGER: [10, 32000], FILTER: [10, 32000], PHASER: [10, 32000] };
export const AUTO_BPM_RANGE = [70, 180]; // p20
export const MIDI_CLOCK_RANGE = [40, 250]; // p23
export const TAP_MAX_INTERVAL_MS = 2000; // p17 item 24
export const RHYTHM_MAX_TAPS = 8; // p21
export const JOG_MIN = 0; export const JOG_MAX = 2160; export const JOG_CENTER = 1080; // p25
export const JOG_MEMORY_MS = 8000; // p18 item 34
export const DEFAULT_BPM = 120; export const DEFAULT_TIME_MS = 500; // p17 items 11-12
export const INPUT_LEVEL_MAX_DB = 9; export const OUT_LEVEL_MAX_DB = 6; // p16 item 1, p17 item 10
export const CC = { BEAT_SELECT: 12, TIME: 13, JOG: 16, RHYTHM_TIME: 17, ONOFF: 64, FREQ: 66, RHYTHM_NO: 67, MODE: 69, BEAT_CHAR: 80, BEAT_MIX: 81, JOG_CHAR: 82, JOG_MIX: 83, BEAT_DEPTH: 91, JOG_DEPTH: 92 }; // p24-25

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const finite = (v, d) => (Number.isFinite(Number(v)) ? Number(v) : d);
/** Knob 0..1 to dB: 0 is -inf, `unity` is 0 dB, 1 is `maxDb`. */
export function knobDb(v, maxDb, unity = 0.75) {
  if (v <= 0) return -Infinity;
  return v >= unity ? ((v - unity) / (1 - unity)) * maxDb : 40 * Math.log10(v / unity);
}
export const knobGain = (v, maxDb, unity) => { const db = knobDb(v, maxDb, unity); return db === -Infinity ? 0 : 10 ** (db / 20); };
/** Fold a tempo into a counting range by octaves (what a beat counter reads). */
export function foldBpm(bpm, [lo, hi]) {
  let b = Number(bpm); if (!(b > 0) || !Number.isFinite(b)) return null;
  while (b < lo) b *= 2; while (b > hi) b /= 2; return b >= lo ? b : null;
}
export const beatTimeMs = (bpm, beat) => (60000 / bpm) * beat; // p20: 120 BPM, 1/1 = 500 ms

export class Efx1000 {
  constructor({ now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now()) } = {}) {
    this.now = now; this.onMidi = null; this.powerOn();
  }

  /** Power-on state (p17-18): AUTO, 120 BPM / 500 ms flashing, DELAY, JET, all bands, hold off. */
  powerOn() {
    Object.assign(this, {
      bypass: false, inputLevel: 0.75, outLevel: 0.8, signalFlow: SIGNAL_FLOWS[0], footSw: 'BEAT', meterMode: 0,
      midiMode: 'OFF', txChannel: 1, rxChannel: 1, chSet: false, midiRunning: false, linkMode: false,
      beatMode: 'BPM', bpmMode: 'AUTO', bpm: DEFAULT_BPM, bpmMeasured: false, beatIndex: 4, timeMs: DEFAULT_TIME_MS, timeManual: false,
      beatEffect: 'DELAY', bands: { LOW: true, MID: true, HI: true }, beatLever: 'OFF', depth: 0.5, character: 0.5, mix: 0.5,
      taps: [], tapHeld: false, bpmModeHeld: false, rhythm: [], rhythmRec: true, rhythmLastTap: null,
      jogEffect: 'JET', jogLever: 'OFF', jogDepth: 0.5, jogCharacter: 0.5, jogMix: 0.5, jog: JOG_CENTER, jogTouched: false, hold: false,
      memHeld: false, memRec: null, memory: null, memPlay: null, footDown: false,
      // MIDI OUT/THRU (p23) as a software THRU to a chosen Web MIDI output (browser extra).
      midiThru: false, midiThruPort: '',
      // Fader effect (p19): a DJM fader drives the jog break, DEPTH or MIX. Off by default.
      faderFx: false, faderSource: 'SEND CH', faderTarget: 'JOG BREAK', faderJog: false, faderValue: null,
    });
  }

  // ------------------------------------------------------------- beat section
  get beatOn() { return !this.bypass && this.beatLever !== 'OFF'; }
  get jogOn() { return !this.bypass && (this.jogLever !== 'OFF' || this.faderJog); }
  get beat() { return this.beatIndex === null ? null : BEATS[this.beatIndex]; }
  get timeRange() { return TIME_RANGE[this.beatEffect]; }
  /** Overall rhythm length (sum of tap intervals), ms. */
  get rhythmLengthMs() { return this.rhythm.reduce((a, b) => a + b, 0); }

  selectBeatEffect(name) { if (BEAT_EFFECTS.includes(name)) { this.beatEffect = name; this.retime(); this.tx('pc'); } return this.beatEffect; }
  toggleBand(band) { if (BANDS.includes(band)) { this.bands[band] = !this.bands[band]; this.tx('freq'); } return this.bands[band]; }
  setLever(section, pos) {
    if (!LEVER.includes(pos)) return null;
    if (section === 'jog') { this.jogLever = pos; if (pos === 'OFF' && !this.hold) this.jog = JOG_CENTER; } else this.beatLever = pos;
    this.tx('onoff'); return pos;
  }
  setKnob(name, v) {
    const keys = ['depth', 'character', 'mix', 'jogDepth', 'jogCharacter', 'jogMix', 'inputLevel', 'outLevel'];
    if (!keys.includes(name)) return null;
    this[name] = clamp(finite(v, 0.5), 0, 1); this.tx(name); return this[name];
  }

  /** Recompute the effect time from BPM (or rhythm) and the lit beat. */
  retime() {
    const [lo, hi] = this.timeRange;
    if (this.beatMode === 'BPM' && this.beatIndex !== null && !this.timeManual) this.timeMs = clamp(beatTimeMs(this.bpm, this.beat), lo, hi);
    else this.timeMs = clamp(this.timeMs, lo, hi);
    return this.timeMs;
  }

  /** Beat select (p17 item 20, p20): one-touch multiple; TAP held sets BPM from the time. */
  selectBeat(index) {
    if (!(index >= 0 && index < BEATS.length)) return null;
    if (this.tapHeld && this.beatMode === 'BPM') { this.setBpm((60000 * BEATS[index]) / this.timeMs, 'TAP'); }
    this.beatIndex = index; this.timeManual = false; this.retime(); this.tx('beat'); return this.timeMs;
  }

  /** TIME/BPM dial (p17 item 22, p20, p23): time, BPM with TAP held (0.1 with BPM MODE too), MIDI channel in CH SET. */
  turnTime(steps) {
    const n = Math.round(finite(steps, 0)); if (!n) return null;
    if (this.chSet) {
      const key = this.midiMode === 'RECEIVE' ? 'rxChannel' : 'txChannel';
      this[key] = ((this[key] - 1 + n) % 16 + 16) % 16 + 1; return this[key];
    }
    if (this.tapHeld) return this.setBpm(this.bpm + n * (this.bpmModeHeld ? 0.1 : 1), 'TAP');
    const [lo, hi] = this.timeRange;
    const step = Math.max(1, Math.round(this.timeMs * 0.02));
    this.timeMs = clamp(Math.round(this.timeMs + n * step), lo, hi); this.timeManual = true;
    // The beat that matches the new time lights (p20), else none.
    const unit = this.beatMode === 'RHYTHM' && this.rhythmLengthMs ? this.rhythmLengthMs : 60000 / this.bpm;
    const i = BEATS.findIndex((b) => Math.abs(b * unit - this.timeMs) <= Math.max(1, this.timeMs * 0.01));
    this.beatIndex = i >= 0 ? i : null; this.tx('time'); return this.timeMs;
  }

  setBpm(bpm, mode = this.bpmMode) {
    const b = clamp(Math.round(finite(bpm, this.bpm) * 10) / 10, MIDI_CLOCK_RANGE[0], MIDI_CLOCK_RANGE[1]);
    this.bpm = b; this.bpmMode = mode; this.bpmMeasured = true;
    if (this.beatIndex === null) this.beatIndex = 4; this.timeManual = false; this.retime(); return b;
  }

  /** BPM MODE button (p17 item 23, p7): leaves RHYTHM; else steps AUTO > MIDI > TAP. */
  pressBpmMode() {
    if (this.beatMode === 'RHYTHM') { this.beatMode = 'BPM'; this.retime(); this.tx('mode'); return this.bpmMode; }
    this.bpmMode = BPM_MODES[(BPM_MODES.indexOf(this.bpmMode) + 1) % BPM_MODES.length]; this.taps = []; return this.bpmMode;
  }
  /** RHYTHM MODE (p18 item 26, p25 "rhythm mode set again" re-records). */
  pressRhythmMode() {
    if (this.beatMode === 'RHYTHM') return this.pressRec();
    this.beatMode = 'RHYTHM'; if (!this.rhythm.length) this.rhythmRec = true; this.tx('mode'); return this.beatMode;
  }
  /** Rhythm REC (p17 item 25): clears the rhythm for a new one. */
  pressRec() { this.rhythm = []; this.rhythmRec = true; this.rhythmLastTap = null; return true; }

  /** TAP/SHIFT (p17 item 24, p20-21). Returns the BPM (BPM mode) or tap count (RHYTHM). */
  tap(at = this.now()) {
    if (this.chSet && this.midiMode === 'RECEIVE') { this.chSet = false; return this.rxChannel; } // p23 RX confirm
    if (this.beatMode === 'RHYTHM') {
      if (!this.rhythmRec) { if (this.rhythm.length) return this.rhythm.length; this.pressRec(); } // a finished rhythm waits for REC (p21)
      const last = this.rhythmLastTap;
      if (last !== null && at - last <= TAP_MAX_INTERVAL_MS) {
        this.rhythm.push(at - last); this.beatIndex = 4; this.timeManual = false;
        this.tx('rhythm');
        if (this.rhythm.length >= RHYTHM_MAX_TAPS) this.rhythmRec = false;
      } else if (last !== null) { this.rhythmRec = false; return this.rhythm.length; }
      this.rhythmLastTap = this.rhythmRec ? at : null;
      return this.rhythm.length;
    }
    if (this.bpmMode !== 'TAP') { this.bpmMode = 'TAP'; this.taps = []; }
    if (this.taps.length && at - this.taps[this.taps.length - 1] > TAP_MAX_INTERVAL_MS) this.taps = [];
    this.taps.push(at); if (this.taps.length > 8) this.taps.shift();
    if (this.taps.length >= 2) {
      const span = (this.taps[this.taps.length - 1] - this.taps[0]) / (this.taps.length - 1);
      this.setBpm(60000 / span, 'TAP'); this.beatIndex = 4; this.retime(); this.tx('time');
    }
    return this.bpm;
  }
  /** Close the rhythm after the last tap's 2 s window (call from the frame). */
  closeRhythm(at = this.now()) {
    if (this.beatMode === 'RHYTHM' && this.rhythmRec && this.rhythmLastTap !== null && at - this.rhythmLastTap > TAP_MAX_INTERVAL_MS && this.rhythm.length) { this.rhythmRec = false; this.rhythmLastTap = null; }
  }

  /** AUTO counter feed (p20): the BPM of the sound reaching the input, 70-180. */
  feedAutoBpm(bpm) {
    if (this.bpmMode !== 'AUTO') return null;
    const b = bpm === null || bpm === undefined ? null : foldBpm(bpm, AUTO_BPM_RANGE);
    if (b === null) { this.bpmMeasured = false; return null; }
    if (Math.abs(b - this.bpm) >= 0.05 || !this.bpmMeasured) { this.bpm = Math.round(b * 10) / 10; this.bpmMeasured = true; this.retime(); }
    return this.bpm;
  }
  /** MIDI counter feed (p20, p23): timing clock, 40-250 BPM. */
  feedMidiClock(bpm) {
    if (this.bpmMode !== 'MIDI' || !(bpm >= MIDI_CLOCK_RANGE[0] && bpm <= MIDI_CLOCK_RANGE[1])) return null;
    this.bpm = Math.round(bpm * 10) / 10; this.bpmMeasured = true; this.retime(); return this.bpm;
  }

  /** Rhythm pattern for the DSP: event offsets in ms in a loop of `lengthMs`, scaled by the beat. */
  rhythmPattern() {
    if (!this.rhythm.length) return null;
    const k = this.beat || 1; let t = 0; const events = [0];
    for (const d of this.rhythm.slice(0, -1)) { t += d * k; events.push(t); }
    return { events, lengthMs: this.rhythmLengthMs * k };
  }

  // ------------------------------------------------------------ jog break
  selectJogEffect(name) { if (JOG_EFFECTS.includes(name)) { this.jogEffect = name; this.tx('pc'); } return this.jogEffect; }
  touchJog() { this.jogTouched = true; }
  /** Jog dial (p25): 0..2160, centre 1080. M held records (p18 item 34). */
  turnJog(delta, at = this.now()) {
    if (this.memPlay) return this.jog;
    this.jog = clamp(this.jog + finite(delta, 0), JOG_MIN, JOG_MAX); this.jogTouched = true;
    if (this.memHeld) {
      if (!this.memRec) this.memRec = { start: at, points: [] };
      if (at - this.memRec.start <= JOG_MEMORY_MS) this.memRec.points.push([at - this.memRec.start, this.jog]);
      else this.finishMemory();
    }
    this.tx('jog'); return this.jog;
  }
  /** Hand off the dial: back to normal unless HOLD (p18 item 37). */
  releaseJog() { this.jogTouched = false; if (!this.hold) { this.jog = JOG_CENTER; this.tx('jog'); } }
  toggleHold() { this.hold = !this.hold; if (!this.hold && !this.jogTouched && !this.memPlay) this.jog = JOG_CENTER; return this.hold; }
  memoryDown() { if (this.memPlay) return false; this.memHeld = true; this.memRec = null; return true; }
  memoryUp() { this.memHeld = false; this.finishMemory(); }
  finishMemory() {
    if (this.memRec && this.memRec.points.length) this.memory = this.memRec.points.slice(); // overwrites (p22)
    this.memRec = null; this.memHeld = false;
  }
  get hasMemory() { return Boolean(this.memory && this.memory.length); }
  playSingle(at = this.now()) { if (!this.hasMemory) return false; this.memPlay = { loop: false, start: at }; return true; }
  toggleLoop(at = this.now()) {
    if (this.memPlay && this.memPlay.loop) { this.memPlay = null; this.jog = this.hold ? this.jog : JOG_CENTER; return false; }
    if (!this.hasMemory) return false; this.memPlay = { loop: true, start: at }; return true;
  }
  /** Frame clock: memory playback and rhythm closing. */
  tick(at = this.now()) {
    this.closeRhythm(at);
    if (!this.memPlay) return;
    const len = this.memory[this.memory.length - 1][0] + 1;
    let t = at - this.memPlay.start;
    if (t > len) { if (!this.memPlay.loop) { this.memPlay = null; this.jog = JOG_CENTER; return; } t %= len; }
    let pos = this.memory[0][1];
    for (const [pt, v] of this.memory) { if (pt <= t) pos = v; else break; }
    this.jog = pos;
  }

  // ---------------------------------------------- fader effect (p19) + THRU (p23)
  setFaderFx(on) { this.faderFx = Boolean(on); if (!this.faderFx) this.releaseFader(); return this.faderFx; }
  setFaderSource(v) { if (FADER_SOURCES.includes(v)) this.faderSource = v; return this.faderSource; }
  setFaderTarget(v) { if (FADER_TARGETS.includes(v) && v !== this.faderTarget) { this.releaseFader(); this.faderTarget = v; } return this.faderTarget; }
  releaseFader() { if (this.faderJog) { this.faderJog = false; if (this.jogLever === 'OFF' && !this.hold) this.jog = JOG_CENTER; } this.faderValue = null; }
  /**
   * The DJM-A9 fader position (0 = closed, 1 = open) while the fader effect is on. JOG
   * BREAK: pulling the fader down performs the digital jog break (p19) - the further
   * down, the further the break turns (clockwise), and fully up releases it. DEPTH /
   * MIX: the fader sets that beat-effect knob. Returns what it set, or null.
   */
  faderInput(v) {
    if (!this.faderFx || v === null || v === undefined || !Number.isFinite(Number(v))) { this.releaseFader(); return null; }
    const f = clamp(Number(v), 0, 1);
    if (this.faderValue !== null && Math.abs(f - this.faderValue) < 1e-4) return f;
    this.faderValue = f;
    if (this.faderTarget === 'DEPTH') return this.setKnob('depth', f);
    if (this.faderTarget === 'MIX') return this.setKnob('mix', f);
    const engaged = f < FADER_JOG_ENGAGE;
    if (engaged) { this.faderJog = true; if (!this.memPlay) { this.jog = clamp(JOG_CENTER + (1 - f) * (JOG_MAX - JOG_CENTER), JOG_MIN, JOG_MAX); this.tx('jog'); } }
    else this.releaseFader();
    return this.jog;
  }
  setMidiThru(on) { this.midiThru = Boolean(on); return this.midiThru; }
  setMidiThruPort(name) { this.midiThruPort = String(name || '').slice(0, 120); return this.midiThruPort; }
  /** THRU passes what came in unchanged (p23) when on and a port is chosen. */
  get thruActive() { return this.midiThru && Boolean(this.midiThruPort); }

  // ------------------------------------------------------------- globals
  toggleBypass() { this.bypass = !this.bypass; return this.bypass; }
  setSignalFlow(f) { if (SIGNAL_FLOWS.includes(f)) { this.signalFlow = f; this.tx('pc'); } return this.signalFlow; }
  setFootSw(f) { if (FOOT_SW.includes(f)) this.footSw = f; return this.footSw; }
  pressMeterMode() { this.meterMode = (this.meterMode + 1) % METER_MODES.length; return METER_MODES[this.meterMode]; }
  toggleLinkMode() { this.linkMode = !this.linkMode; return this.linkMode; }
  /** Foot switch (p16 item 3, p19): momentary ON/OFF of the chosen section(s). */
  foot(down) {
    this.footDown = Boolean(down);
    const pos = down ? 'ON' : 'OFF';
    if (this.footSw !== 'JOG' && this.beatLever !== 'LOCK') this.beatLever = pos;
    if (this.footSw !== 'BEAT' && this.jogLever !== 'LOCK') this.jogLever = pos;
    this.tx('onoff');
  }
  setMidiMode(m) { if (MIDI_MODES.includes(m)) { this.midiMode = m; this.chSet = false; } return this.midiMode; }
  /** MIDI START/CH SET (p16 item 8, p23): press = start/stop (TRANSMIT); hold = channel set; press in set = store. */
  midiStartPress() {
    if (this.chSet) { this.chSet = false; return 'STORED'; }
    if (this.midiMode !== 'TRANSMIT') return null;
    this.midiRunning = !this.midiRunning; this.emit([this.midiRunning ? 0xfa : 0xfc]); return this.midiRunning ? 'START' : 'STOP';
  }
  midiChSetHold() { if (this.midiMode === 'OFF') return false; this.chSet = true; return true; }

  // ------------------------------------------------------------ MIDI (p24-26)
  emit(bytes) { if (this.onMidi) this.onMidi(bytes); }
  programNumber() {
    return (this.signalFlow === 'JOG>BEAT' ? 64 : 0) | ((BEAT_EFFECTS.indexOf(this.beatEffect) + 1) << 3) | (JOG_EFFECTS.indexOf(this.jogEffect) + 1);
  }
  messages(kind) {
    const s = 0xb0 | (this.txChannel - 1); const v7 = (x) => clamp(Math.round(x * 127), 0, 127);
    const w14 = (cc, v) => { const n = clamp(Math.round(v), 0, 16383); return [[s, cc, n >> 7], [s, cc + 32, n & 127]]; };
    const time = () => (['FLANGER', 'FILTER', 'PHASER'].includes(this.beatEffect) ? this.timeMs / 2 : this.timeMs);
    switch (kind) {
      case 'pc': return [[0xc0 | (this.txChannel - 1), this.programNumber()]];
      case 'onoff': return [[s, CC.ONOFF, (this.jogOn ? 1 : 0) | (this.beatOn ? 2 : 0)]];
      case 'freq': return [[s, CC.FREQ, (this.bands.LOW ? 1 : 0) | (this.bands.MID ? 2 : 0) | (this.bands.HI ? 4 : 0)]];
      case 'beat': return w14(CC.BEAT_SELECT, time());
      case 'time': return w14(CC.TIME, time());
      case 'jog': return w14(CC.JOG, this.jog);
      case 'mode': return [[s, CC.MODE, this.beatMode === 'RHYTHM' ? 2 : 1]];
      case 'rhythm': return [[s, CC.RHYTHM_NO, this.rhythm.length], ...w14(CC.RHYTHM_TIME, this.rhythm[this.rhythm.length - 1] || 0)];
      case 'depth': return [[s, CC.BEAT_DEPTH, v7(this.depth)]];
      case 'character': return [[s, CC.BEAT_CHAR, v7(this.character)]];
      case 'mix': return [[s, CC.BEAT_MIX, v7(this.mix)]];
      case 'jogDepth': return [[s, CC.JOG_DEPTH, v7(this.jogDepth)]];
      case 'jogCharacter': return [[s, CC.JOG_CHAR, v7(this.jogCharacter)]];
      case 'jogMix': return [[s, CC.JOG_MIX, v7(this.jogMix)]];
      default: return [];
    }
  }
  tx(kind) { if (this.midiMode !== 'TRANSMIT' || !this.onMidi) return; for (const m of this.messages(kind)) this.emit(m); }
  /** METER MODE/MIDI SNAP held in TRANSMIT (p16 item 5, p26): every control at once. */
  snapshot() {
    if (this.midiMode !== 'TRANSMIT') return 0;
    let n = 0; for (const k of ['pc', 'onoff', 'freq', 'mode', 'time', 'jog', 'depth', 'character', 'mix', 'jogDepth', 'jogCharacter', 'jogMix']) for (const m of this.messages(k)) { this.emit(m); n += 1; }
    return n;
  }
  /** RECEIVE (p23-26): channel-matched CC and program change; returns true when used. */
  receive(data) {
    if (this.midiMode !== 'RECEIVE' || !data || data.length < 2) return false;
    const status = data[0] & 0xf0; if ((data[0] & 0x0f) !== this.rxChannel - 1) return false;
    if (status === 0xc0) {
      const p = data[1]; const b = (p >> 3) & 7; const j = p & 7;
      this.signalFlow = p & 64 ? 'JOG>BEAT' : 'BEAT>JOG';
      if (b) this.beatEffect = BEAT_EFFECTS[b - 1]; if (j) this.jogEffect = JOG_EFFECTS[j - 1]; this.retime(); return true;
    }
    if (status !== 0xb0 || data.length < 3) return false;
    const [, cc, v] = data; this.rxMsb = this.rxMsb || {};
    const n = (x) => x / 127;
    if ([CC.BEAT_SELECT, CC.TIME, CC.JOG, CC.RHYTHM_TIME].includes(cc)) { this.rxMsb[cc] = v; return true; }
    const msbFor = cc - 32;
    if ([CC.BEAT_SELECT, CC.TIME, CC.JOG, CC.RHYTHM_TIME].includes(msbFor)) {
      const val = ((this.rxMsb[msbFor] || 0) << 7) | v;
      if (msbFor === CC.JOG) this.jog = clamp(val, JOG_MIN, JOG_MAX);
      else if (msbFor === CC.RHYTHM_TIME) { if (this.beatMode === 'RHYTHM' && val >= 1 && val <= 2000) { this.rhythm[(this.rxRhythmNo || this.rhythm.length + 1) - 1] = val; this.rhythmRec = false; } }
      else { const [lo, hi] = this.timeRange; const ms = ['FLANGER', 'FILTER', 'PHASER'].includes(this.beatEffect) ? val * 2 : val; this.timeMs = clamp(ms, lo, hi); this.timeManual = true; if (msbFor === CC.BEAT_SELECT) this.resync = true; }
      return true;
    }
    switch (cc) {
      case CC.ONOFF: this.jogLever = v & 1 ? 'LOCK' : 'OFF'; this.beatLever = v & 2 ? 'LOCK' : 'OFF'; return true;
      case CC.FREQ: this.bands = { LOW: Boolean(v & 1), MID: Boolean(v & 2), HI: Boolean(v & 4) }; return true;
      case CC.RHYTHM_NO: if (v >= 1 && v <= 8) { this.rxRhythmNo = v; this.rhythm.length = Math.min(this.rhythm.length, v); } return true;
      case CC.MODE: if (v === 2) { if (this.beatMode === 'RHYTHM') this.pressRec(); this.beatMode = 'RHYTHM'; } else if (v === 1) this.beatMode = 'BPM'; return true;
      case CC.BEAT_DEPTH: this.depth = n(v); return true;
      case CC.BEAT_CHAR: this.character = n(v); return true;
      case CC.BEAT_MIX: this.mix = n(v); return true;
      case CC.JOG_DEPTH: this.jogDepth = n(v); return true;
      case CC.JOG_CHAR: this.jogCharacter = n(v); return true;
      case CC.JOG_MIX: this.jogMix = n(v); return true;
      default: return false;
    }
  }

  // --------------------------------------------------------- DSP parameters
  /** Everything the processor needs, as plain numbers. */
  params() {
    const outOn = this.beatOn || this.jogOn; // p19: EFFECT OUT LEV acts only with an effect ON
    const chordIndex = Math.min(VOCODER_CHORDS.length - 1, Math.floor(this.jogCharacter * VOCODER_CHORDS.length));
    return {
      bypass: this.bypass, inGain: knobGain(this.inputLevel, INPUT_LEVEL_MAX_DB, 0.75), outGain: outOn ? knobGain(this.outLevel, OUT_LEVEL_MAX_DB, 0.8) : 1,
      flow: this.signalFlow === 'JOG>BEAT' ? 1 : 0,
      beat: {
        on: this.beatOn, type: BEAT_EFFECTS.indexOf(this.beatEffect), timeMs: this.timeMs, depth: this.depth, character: this.character, mix: this.mix,
        low: this.bands.LOW, mid: this.bands.MID, hi: this.bands.HI, rhythm: this.beatMode === 'RHYTHM' ? this.rhythmPattern() : null,
      },
      jog: {
        on: this.jogOn, type: JOG_EFFECTS.indexOf(this.jogEffect), pos: (this.jog - JOG_CENTER) / JOG_CENTER, depth: this.jogDepth, character: this.jogCharacter, mix: this.jogMix,
        chord: CHORD_INTERVALS[VOCODER_CHORDS[chordIndex]],
      },
    };
  }
  get chordName() { return VOCODER_CHORDS[Math.min(VOCODER_CHORDS.length - 1, Math.floor(this.jogCharacter * VOCODER_CHORDS.length))]; }

  // ----------------------------------------------------------- MY SETTINGS
  static SETTING_KEYS = ['inputLevel', 'outLevel', 'signalFlow', 'footSw', 'meterMode', 'midiMode', 'txChannel', 'rxChannel', 'linkMode', 'bpmMode', 'beatEffect', 'beatIndex', 'depth', 'character', 'mix', 'jogEffect', 'jogDepth', 'jogCharacter', 'jogMix', 'hold', 'midiThru', 'midiThruPort', 'faderFx', 'faderSource', 'faderTarget'];
  settingsSnapshot() {
    const out = {}; for (const k of Efx1000.SETTING_KEYS) out[k] = this[k];
    out.bands = { ...this.bands }; if (this.bpmMode === 'TAP') out.bpm = this.bpm; return out;
  }
  /** Re-validates every value; returns false (nothing applied) for a damaged snapshot. */
  static validSettings(s) {
    if (!s || typeof s !== 'object' || Array.isArray(s)) return false;
    const unit = (v) => v === undefined || (typeof v === 'number' && v >= 0 && v <= 1);
    const one = (list) => (v) => v === undefined || list.includes(v);
    const ch = (v) => v === undefined || (Number.isInteger(v) && v >= 1 && v <= 16);
    const checks = {
      inputLevel: unit, outLevel: unit, depth: unit, character: unit, mix: unit, jogDepth: unit, jogCharacter: unit, jogMix: unit,
      signalFlow: one(SIGNAL_FLOWS), footSw: one(FOOT_SW), midiMode: one(MIDI_MODES), bpmMode: one(BPM_MODES), beatEffect: one(BEAT_EFFECTS), jogEffect: one(JOG_EFFECTS),
      meterMode: (v) => v === undefined || [0, 1, 2].includes(v), txChannel: ch, rxChannel: ch, linkMode: (v) => v === undefined || typeof v === 'boolean', hold: (v) => v === undefined || typeof v === 'boolean',
      beatIndex: (v) => v === undefined || v === null || (Number.isInteger(v) && v >= 0 && v < BEATS.length),
      bpm: (v) => v === undefined || (typeof v === 'number' && v >= MIDI_CLOCK_RANGE[0] && v <= MIDI_CLOCK_RANGE[1]),
      bands: (v) => v === undefined || (v && typeof v === 'object' && BANDS.every((b) => typeof v[b] === 'boolean')),
      midiThru: (v) => v === undefined || typeof v === 'boolean', faderFx: (v) => v === undefined || typeof v === 'boolean',
      midiThruPort: (v) => v === undefined || (typeof v === 'string' && v.length <= 120), faderSource: one(FADER_SOURCES), faderTarget: one(FADER_TARGETS),
    };
    for (const k of Object.keys(s)) if (!checks[k] || !checks[k](s[k])) return false;
    return true;
  }
  applySettings(s) {
    if (!Efx1000.validSettings(s)) return false;
    for (const k of Efx1000.SETTING_KEYS) if (s[k] !== undefined) this[k] = s[k];
    if (s.bands) this.bands = { ...s.bands }; if (s.bpm !== undefined) this.bpm = s.bpm;
    this.timeManual = false; this.retime(); return true;
  }

  state() {
    return {
      bypass: this.bypass, beatMode: this.beatMode, bpmMode: this.bpmMode, bpm: this.bpm, bpmMeasured: this.bpmMeasured, timeMs: this.timeMs, beat: this.beatIndex === null ? null : BEAT_LABELS[this.beatIndex],
      beatEffect: this.beatEffect, bands: { ...this.bands }, beatLever: this.beatLever, rhythm: this.rhythm.slice(), rhythmRec: this.rhythmRec,
      jogEffect: this.jogEffect, jogLever: this.jogLever, jog: this.jog, hold: this.hold, hasMemory: this.hasMemory, memPlay: this.memPlay ? (this.memPlay.loop ? 'LOOP' : 'SINGLE') : null,
      signalFlow: this.signalFlow, footSw: this.footSw, meterMode: METER_MODES[this.meterMode], midiMode: this.midiMode, txChannel: this.txChannel, rxChannel: this.rxChannel, linkMode: this.linkMode,
      midiThru: this.midiThru, midiThruPort: this.midiThruPort, faderFx: this.faderFx, faderSource: this.faderSource, faderTarget: this.faderTarget, faderJog: this.faderJog,
    };
  }
}

/**
 * The fader position the fader effect follows (0 closed .. 1 open), read off the DJM-A9:
 * SEND CH = the channel fader of the channel on the MULTI I/O SEND CH switch (CF.A /
 * CF.B = the crossfader opened towards that side); CROSSFADER = the crossfader, left
 * closed to right open. MASTER on the send has no channel fader: null (no drive).
 */
export function faderPosition(mixer, source) {
  if (!mixer) return null;
  const xf = (Math.min(1, Math.max(-1, Number(mixer.crossfader) || 0)) + 1) / 2;
  if (source === 'CROSSFADER') return xf;
  const send = mixer.insert && mixer.insert.sendChannel;
  const m = /^CH([1-4])$/.exec(send || '');
  if (m) { const ch = mixer.channels && mixer.channels[Number(m[1]) - 1]; return ch ? Number(ch.fader) : null; }
  if (send === 'CF.A') return 1 - xf;
  if (send === 'CF.B') return xf;
  return null;
}
