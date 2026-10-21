// Copyright (c) 2026 M3DS AI. All rights reserved. See LICENSE.
/**
 * RMX-1000 sound (clean-room M3DS DSP, written from the operating instructions'
 * effect pages 11-17 only; src/core/rmx1000.js is the panel). One stereo processor:
 *
 *   in -> INPUT LEVEL -+-> (FX SOURCE INPUT) --+-> ISOLATE FX -> SCENE FX -> RELEASE FX -+-> OUTPUT LEVEL -> out
 *   X-PAD FX sounds ---+-> (FX SOURCE X-PAD) --+                                          |
 *   whatever FX SOURCE leaves out goes straight to the output ----------------------------+
 *   SCENE FX NOISE is added whatever FX SOURCE says (p14).
 *
 * The X-PAD's ROLL replaces the input with a loop sampled from it (balance = X-PAD
 * LEVEL, p12). Beat-timed parts (echo times, X-PAD repeats, TRANS/ROLL cycles, the
 * OVERDUB loop) read the BPM, and with QUANTIZE on they lock to the beat anchor the
 * host sends (plus NUDGE). Filters, curves, the reverb and the drum sounds are M3DS
 * choices: the manual prints what each control does, not the circuit.
 *
 * The class is exported so node tests can render it offline; registerProcessor only
 * runs inside an AudioWorkletGlobalScope.
 */
const TAU = Math.PI * 2;
const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const XOVER_LOW = 250; const XOVER_HIGH = 2500; const KICK_HZ = 120;
const ECHO_BEATS = [1 / 4, 1 / 2, 3 / 4, 1, 3 / 2, 2]; // SUB PARAMETER 1 positions (centre = 1 beat)
const BAND_DIVS = [1, 1 / 2, 1 / 4, 1 / 8]; // TRANS / ROLL: further from the centre = shorter

class Biquad {
  constructor() { this.b0 = 1; this.b1 = 0; this.b2 = 0; this.a1 = 0; this.a2 = 0; this.z1 = 0; this.z2 = 0; }
  set(type, f, q, sr) {
    const w = TAU * clamp(f, 10, sr * 0.45) / sr; const c = Math.cos(w); const al = Math.sin(w) / (2 * q);
    let b0; let b1; let b2; const a0 = 1 + al;
    if (type === 'lp') { b0 = (1 - c) / 2; b1 = 1 - c; b2 = b0; } else if (type === 'hp') { b0 = (1 + c) / 2; b1 = -(1 + c); b2 = b0; } else { b0 = al; b1 = 0; b2 = -al; }
    this.b0 = b0 / a0; this.b1 = b1 / a0; this.b2 = b2 / a0; this.a1 = (-2 * c) / a0; this.a2 = (1 - al) / a0; return this;
  }
  run(x) { const y = this.b0 * x + this.z1; this.z1 = this.b1 * x - this.a1 * y + this.z2; this.z2 = this.b2 * x - this.a2 * y; return y; }
}
/** Ring buffer addressed by an absolute sample counter. */
class Tape {
  constructor(n) { this.buf = new Float32Array(n); this.n = n; this.w = 0; }
  write(x) { this.buf[this.w % this.n] = x; this.w += 1; }
  /** The sample at absolute position p (fractional, linear), if still on the tape. */
  at(p) {
    if (p > this.w - 1) p = this.w - 1; if (p < this.w - this.n + 2) p = this.w - this.n + 2; if (p < 0) return 0;
    const i = Math.floor(p); const f = p - i; const a = this.buf[i % this.n]; const b = this.buf[(i + 1) % this.n];
    return a + (b - a) * f;
  }
  back(d) { return this.at(this.w - 1 - d); }
}
class Shifter {
  constructor(sr) { this.t = new Tape(Math.ceil(sr * 0.2)); this.win = sr * 0.05; this.ph = 0; }
  run(x, ratio) {
    this.t.write(x); this.ph = (this.ph + (1 - ratio) / this.win + 1) % 1; const p2 = (this.ph + 0.5) % 1;
    return this.t.back(1 + this.ph * this.win) * Math.sin(Math.PI * this.ph) + this.t.back(1 + p2 * this.win) * Math.sin(Math.PI * p2);
  }
}
class Reverb {
  constructor(sr) {
    const k = sr / 44100;
    this.combs = [1116, 1188, 1277, 1356, 1422, 1491].map((n) => ({ t: new Tape(Math.round(n * k) + 4), d: Math.round(n * k), lp: 0 }));
    this.aps = [556, 441, 341].map((n) => ({ t: new Tape(Math.round(n * k) + 4), d: Math.round(n * k) }));
  }
  run(x, fb) {
    let s = 0;
    for (const c of this.combs) { const y = c.t.back(c.d); c.lp = y * 0.6 + c.lp * 0.4; c.t.write(x * 0.2 + c.lp * fb); s += y; }
    for (const a of this.aps) { const b = a.t.back(a.d); const v = s + b * 0.5; a.t.write(v); s = b - v * 0.5; }
    return s * 0.35;
  }
}

/** The internal sounds (p17), drawn by M3DS: short mono buffers at the context rate. */
export function drumKit(sr) {
  const make = (sec, fn) => { const n = Math.round(sec * sr); const b = new Float32Array(n); let seed = 1234567; const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x3fffffff - 1; }; for (let i = 0; i < n; i += 1) b[i] = fn(i / sr, rnd); return b; };
  let kp = 0; const kick = make(0.42, (t) => { const f = 48 + 110 * Math.exp(-t * 28); kp += f / sr; return Math.sin(TAU * kp) * Math.exp(-t * 7.5) * 0.95; });
  const sbp = new Biquad().set('bp', 1900, 0.8, sr); let sp = 0;
  const snare = make(0.28, (t, r) => { sp += 185 / sr; return (Math.sin(TAU * sp) * Math.exp(-t * 30) * 0.5 + sbp.run(r()) * Math.exp(-t * 14) * 1.4) * 0.7; });
  const cbp = new Biquad().set('bp', 1200, 1.4, sr);
  const clap = make(0.32, (t, r) => { const bursts = [0, 0.011, 0.022, 0.034]; let e = 0; for (const b of bursts) if (t >= b) e = Math.max(e, Math.exp(-(t - b) * (b === 0.034 ? 11 : 140))); return cbp.run(r()) * e * 2.2; });
  const hhp = new Biquad().set('hp', 7500, 0.7, sr);
  const hat = make(0.1, (t, r) => hhp.run(r()) * Math.exp(-t * 45) * 0.7);
  return [null, kick, snare, clap, hat];
}

class Chan {
  constructor(sr) {
    this.lpLow = new Biquad().set('lp', XOVER_LOW, 0.7071, sr); this.lpHigh = new Biquad().set('lp', XOVER_HIGH, 0.7071, sr);
    this.kick = new Biquad().set('lp', KICK_HZ, 0.7071, sr); this.cutHp = new Biquad(); this.cutLp = new Biquad();
    this.add = [new Tape(sr), new Tape(sr), new Tape(sr)];
    this.roll = [new Tape(sr * 3), new Tape(sr * 3), new Tape(sr * 3)]; this.env = new Float32Array(3); this.transG = new Float32Array(3).fill(1);
    this.echo = new Tape(sr * 5); this.echoLp = 0; this.echoHp = 0; this.f1 = new Biquad(); this.f2 = new Biquad(); this.crushHold = 0; this.crushN = 0;
    this.spiral = new Shifter(sr); this.rev = new Reverb(sr); this.post = new Biquad(); this.noiseBp = new Biquad();
    this.input = new Tape(sr * 4); this.relTape = new Tape(sr * 7); this.relEcho = new Tape(sr * 5);
  }
}

export class Rmx1000Dsp {
  constructor(sampleRate) {
    this.sr = sampleRate; this.ch = [new Chan(sampleRate), new Chan(sampleRate)]; this.kit = drumKit(sampleRate); this.banks = [null, null, null, null]; this.bankRates = Array(4).fill(sampleRate);
    this.anchor = 0; this.n = 0; this.t = 0; this.voices = []; this.seed = 22222;
    this.g = { scene: 0, iso: 0, rel: 0, out: 1, roll: 0 }; this.sceneType = -1; this.tail = 0; this.isoType = -1;
    this.pad = { on: false, next: 0, beat: 0, sound: -1 }; this.roll = { on: false, start: 0, len: 1 };
    this.band = [{ mode: 0, start: 0 }, { mode: 0, start: 0 }, { mode: 0, start: 0 }];
    this.od = { state: 'OFF', start: 0, events: [], muted: new Set(), last: 0 };
    this.rel = { on: false, head: 0, rate: 1, since: 0 };
    this.meter = { inL: 0, inR: 0, outL: 0, outR: 0 };
    this.setParams({ inGain: 1, outGain: 1, fxInput: true, fxXpad: true, quantize: false, bpm: 120, nudgeMs: 0, user: false, scene: { type: -1, amt: 0, s1: 0.5, s2: 0.5 }, iso: { type: -1, low: 0, mid: 0, hi: 0 }, xpad: { sound: 0, active: false, beat: 1, level: 0.7, pitch: 0, bank: 0, overdub: 'OFF' }, release: { type: 0, lever: 0 } });
  }
  setParams(p) { this.p = p; }
  setAnchor(t) { this.anchor = t; }
  setBank(b, slots, rate = this.sr) { if (b >= 1 && b <= 4) { this.banks[b - 1] = slots; this.bankRates[b - 1] = Number.isFinite(rate) && rate >= 8000 && rate <= 384000 ? rate : this.sr; } }
  get beatS() { return 60 / clamp(this.p.bpm || 120, 20, 300); }
  /** Grid origin: the deck's beat with QUANTIZE, plus NUDGE. */
  get origin() { return this.anchor + (this.p.nudgeMs || 0) / 1000; }
  /** The next grid line of `div` beats at or after t (QUANTIZE on), else t itself. */
  nextGrid(t, div) { if (!this.p.quantize) return t; const L = div * this.beatS; return this.origin + Math.ceil((t - this.origin - 1e-6) / L) * L; }
  lastGrid(t, div) { if (!this.p.quantize) return t; const L = div * this.beatS; return this.origin + Math.floor((t - this.origin + 1e-6) / L) * L; }

  soundBuf(i) {
    const bank = this.p.xpad.bank; const b = bank ? this.banks[bank - 1] : null;
    return (b && b[i - 1]) || this.kit[i];
  }
  /** One-shot voice; `when` delays it inside the block (seconds from now). */
  hit(i, when = 0, record = true) {
    const buf = this.soundBuf(i); if (!buf) return;
    if (this.voices.length > 24) this.voices.shift();
    for (const v of this.voices) if (v.sound === i && v.pos >= 0) v.choke = true; // a re-hit chokes the ringing one
    this.voices.push({ buf, pos: -Math.max(0, Math.round(when * this.sr)), rate: 2 ** ((this.p.xpad.pitch || 0) / 12) * (this.banks[this.p.xpad.bank - 1]?.[i - 1] ? this.bankRates[this.p.xpad.bank - 1] / this.sr : 1), sound: i, g: 1, choke: false });
    if (record) this.odRecord(i, this.t + when);
  }
  odRecord(i, at) {
    const od = this.od; if (od.state === 'STANDBY') { od.state = 'PLAY'; od.start = this.lastGrid(at, 1 / 4); od.last = 0; }
    if (od.state !== 'PLAY') return;
    const L = 4 * this.beatS; let off = ((at - od.start) % L + L) % L;
    if (this.p.quantize) off = (Math.round(off / (this.beatS / 4)) * (this.beatS / 4)) % L; // 1/16 notes
    od.events.push({ sound: i, beat: off / this.beatS, born: at });
  }
  event(e) {
    if (e.type === 'hit') this.hit(e.sound, 0); // one-shots sound at once, whatever QUANTIZE says (p11)
    else if (e.type === 'odArm') { this.od = { state: 'STANDBY', start: 0, events: [], muted: new Set(), last: 0 }; }
    else if (e.type === 'odStart') { if (this.od.state === 'STANDBY') { this.od.state = 'PLAY'; this.od.start = this.lastGrid(this.t, 1 / 4); this.od.last = 0; } }
    else if (e.type === 'odStop') { this.od = { state: 'OFF', start: 0, events: [], muted: new Set(), last: 0 }; }
    else if (e.type === 'odDelete') { this.od.events = this.od.events.filter((v) => v.sound !== e.sound); }
    else if (e.type === 'odMute') { if (e.on) this.od.muted.add(e.sound); else this.od.muted.delete(e.sound); }
    else if (e.type === 'bank') this.setBank(e.bank, e.slots, e.sampleRate);
  }

  /** Block-rate X-PAD scheduling: pad repeats and the OVERDUB loop. */
  schedule(t0, dur) {
    const x = this.p.xpad; const pad = this.pad; const beatS = this.beatS;
    const drum = x.active && x.sound > 0;
    if (drum && (!pad.on || pad.beat !== x.beat || pad.sound !== x.sound)) { pad.next = this.nextGrid(t0, x.beat); pad.on = true; pad.beat = x.beat; pad.sound = x.sound; }
    if (!drum) pad.on = false;
    if (pad.on) { let guard = 0; while (pad.next < t0 + dur && guard++ < 64) { this.hit(x.sound, Math.max(0, pad.next - t0)); pad.next += x.beat * beatS; } }
    const od = this.od;
    if (od.state === 'PLAY' && od.events.length) {
      const L = 4 * beatS;
      for (const e of od.events) {
        const base = od.start + e.beat * beatS; const occ = base + Math.ceil((t0 - base - 1e-9) / L) * L; // next pass at or after t0
        if (occ >= t0 + dur || Math.abs(occ - (e.last ?? -1)) < 1e-4) continue;
        e.last = occ;
        if (Math.abs(occ - e.born) < beatS / 4) continue; // it sounded as it was played
        if (!od.muted.has(e.sound)) this.hit(e.sound, Math.max(0, occ - t0), false);
      }
    }
  }

  isolate(c, x, t) {
    const P = this.p.iso; const C = this.ch[c]; const sr = this.sr; const type = this.isoType;
    if (type < 0) return x;
    const amt = [P.low, P.mid, P.hi];
    if (type === 1) { // CUT/ADD (p16): CUT works on the bass drum / the rest; ADD adds 1/8-beat delays per band
      const kick = C.kick.run(x); let rest = x - kick; let y;
      const low = C.lpLow.run(x); const hi = x - C.lpHigh.run(x); const mid = x - low - hi; const bands = [low, mid, hi];
      const kickG = amt[0] < 0 ? 1 + amt[0] : 1;
      if (amt[1] < 0) { if ((this.n & 31) === 0) C.cutHp.set('hp', 20 * 2 ** (-amt[1] * 9), 0.7071, sr); rest = C.cutHp.run(rest); }
      if (amt[2] < 0) { if ((this.n & 31) === 0) C.cutLp.set('lp', 20000 * 2 ** (amt[2] * 7.6), 0.7071, sr); rest = C.cutLp.run(rest); }
      y = kick * kickG + rest;
      const d = (this.beatS / 8) * sr;
      for (let i = 0; i < 3; i += 1) { const tap = C.add[i].back(d); C.add[i].write(bands[i] + tap * 0.35); if (amt[i] > 0) y += tap * amt[i] * 1.2; }
      return y;
    }
    const low = C.lpLow.run(x); const hi = x - C.lpHigh.run(x); const mid = x - low - hi; const bands = [low, mid, hi]; let y = 0;
    for (let i = 0; i < 3; i += 1) {
      const b = bands[i]; const s = amt[i];
      if (type === 0) { y += b * (s < 0 ? 1 + s : 1 + s); continue; } // ISOLATOR: kill .. 0 dB .. +6 dB
      if (type === 2) { // TRANS (ccw) / ROLL (cw), beat-synced with QUANTIZE (p11, p17)
        C.roll[i].write(b); const B = this.band[i];
        if (s === 0) { y += b; continue; }
        const div = BAND_DIVS[Math.min(3, Math.floor(Math.abs(s) * 4))] * this.beatS;
        if (s < 0) { let ph = (t - (this.p.quantize ? this.origin : B.start)) / div; ph -= Math.floor(ph); const target = ph < 0.5 ? 1 : 1 - Math.min(1, Math.abs(s) * 3); C.transG[i] += (target - C.transG[i]) * 0.02; y += b * C.transG[i]; continue; }
        const len = Math.max(64, Math.round(div * sr)); const since = (C.roll[i].w - 1) - B.startW;
        y += since < len ? b : C.roll[i].at(B.startW + (since % len)); continue;
      }
      // GATE (ccw): below the threshold is cut / DRIVE (cw): distortion (p17)
      const e = Math.abs(b); C.env[i] += (e - C.env[i]) * (e > C.env[i] ? 0.02 : 0.0008);
      if (s < 0) { const thr = 10 ** ((-60 + Math.abs(s) * 50) / 20); y += C.env[i] > thr ? b : b * 0.02; }
      else if (s > 0) { const k = 1 + s * 24; y += Math.tanh(b * k) * (0.35 / Math.tanh(k * 0.35)); }
      else y += b;
    }
    return y;
  }

  scene(c, x, t) {
    const S = this.p.scene; const type = this.sceneType; const C = this.ch[c]; const sr = this.sr; const g = this.g.scene;
    if (type < 0 || (g < 1e-4 && this.tail <= 0)) return x;
    const amt = S.amt; const beatS = this.beatS; const echoT = ECHO_BEATS[Math.min(5, Math.floor(S.s1 * 6))] * beatS * sr;
    const lfo = Math.sin(TAU * ((t - this.origin) / (beatS * 8))); const mod = S.s2;
    const e = Math.min(1, amt * 8) * g; // the echo send fades in from the very start of the control
    let wet; let dry = x; let send;
    switch (type) {
      case 0: { // BPF ECHO: the band-passed input over the original, through the echo
        if ((this.n & 15) === 0) C.f1.set('bp', 150 * 2 ** (amt * 6 + lfo * mod * 1.2), 2.2, sr);
        const bp = C.f1.run(x); send = (x + bp * 1.5) * e; dry = x + bp * e * 0.8; break;
      }
      case 1: send = x * e; dry = x * (1 - amt * 0.6 * g); break; // ECHO: SCENE FX = balance
      case 2: send = 0; break; // NOISE: added below
      case 3: case 8: { // SPIRAL UP / DOWN: the delay time shortens with the control; repeats pitch up / down
        send = x * e; dry = x * (1 - amt * 0.4 * g); break;
      }
      case 4: case 9: { // REVERB UP / DOWN: reverb degree; SUB 2 = output HPF / LPF
        const r = C.rev.run(x * g, 0.7 + S.s1 * 0.27); let y = x * (1 - amt * 0.3 * g) + r * amt * 2.4;
        if ((this.n & 15) === 0) { if (type === 4) C.post.set('hp', 20 * 2 ** (mod * 9), 0.7071, sr); else C.post.set('lp', 20000 * 2 ** (-mod * 7.6), 0.7071, sr); }
        const f = C.post.run(y); return y + (f - y) * g;
      }
      case 5: { if ((this.n & 15) === 0) C.f1.set('hp', 20 * 2 ** clamp(amt * 9 + lfo * mod * 1.5, 0, 9.5), 0.9, sr); const f = C.f1.run(x); dry = x + (f - x) * g; send = f * e; break; } // HPF ECHO
      case 6: { if ((this.n & 15) === 0) C.f1.set('lp', 20000 * 2 ** -clamp(amt * 7.6 + lfo * mod * 1.5, 0, 8), 0.9, sr); const f = C.f1.run(x); dry = x + (f - x) * g; send = f * e; break; } // LPF ECHO
      default: { // CRUSH ECHO
        const bits = 16 - amt * 13; const q = 2 ** bits; const hold = 1 + Math.floor(amt * 20);
        if (C.crushN++ % hold === 0) C.crushHold = Math.round(x * q) / q;
        if ((this.n & 15) === 0) C.f2.set('lp', 12000 * 2 ** (lfo * mod), 0.8, sr);
        const f = C.f2.run(C.crushHold); dry = x + (f - x) * g; send = f * e; break;
      }
    }
    if (type === 3 || type === 8) {
      const ratio = 2 ** (((type === 3 ? 1 : -1) * (1 + S.s2 * 6)) / 12);
      const spiralT = echoT * (1 - amt * 0.85);
      wet = C.echo.back(Math.max(32, spiralT)); C.echo.write(send + C.spiral.run(wet, ratio) * (0.55 + amt * 0.35));
      return dry + wet;
    }
    if (type === 2) { // NOISE (p15): filtered white noise through the echo; SUB 1 = volume, SUB 2 = modulation
      this.seed = (this.seed * 1103515245 + 12345) & 0x7fffffff; const w = this.seed / 0x3fffffff - 1;
      if ((this.n & 15) === 0) C.noiseBp.set('bp', 120 * 2 ** (amt * 7 + lfo * mod * 1.5), 1.6, sr);
      const nz = C.noiseBp.run(w) * S.s1 * 0.5 * Math.min(1, amt * 8) * g; send = nz;
      wet = C.echo.back(beatS * sr); C.echo.write(send + wet * 0.5); return x + nz + wet * 0.6;
    }
    wet = C.echo.back(echoT); let fb = wet * 0.6;
    if (type === 1) { // ECHO: SUB 2 = the echo's filter (left darker, right thinner)
      if (mod < 0.48) { const a = Math.exp(-TAU * (300 * 2 ** ((mod / 0.48) * 6)) / sr); C.echoLp = fb * (1 - a) + C.echoLp * a; fb = C.echoLp; }
      else if (mod > 0.52) { const a = Math.exp(-TAU * (20 * 2 ** (((mod - 0.52) / 0.48) * 7.5)) / sr); C.echoHp = fb * (1 - a) + C.echoHp * a; fb -= C.echoHp; }
      wet = fb / 0.6;
    }
    C.echo.write(send + fb);
    return dry + wet * 0.75;
  }

  release(c, x, t) {
    const R = this.p.release; const C = this.ch[c]; const L = this.g.rel; const sr = this.sr;
    C.relTape.write(x);
    if (R.type === 1) { const e = C.relEcho.back(this.beatS * sr); C.relEcho.write(x * (1 - L) * Math.min(1, L * 20) + e * (0.45 + 0.45 * L)); return x * (1 - L) + e; } // ECHO
    if (!this.rel.on) return x;
    const y = C.relTape.at(this.rel.head) * this.rel.gain;
    const w = Math.min(1, L * 3); return x * (1 - w) + y * w;
  }

  process(inL, inR, outL, outR, frames, t0) {
    const P = this.p; const sr = this.sr; const sm = 1 - Math.exp(-1 / (0.006 * sr)); const dur = frames / sr;
    const X = P.xpad; const R = inR || inL;
    // ROLL on the X-PAD (p13): from the touch (or the grid line before it) the input loops at the pad's beat.
    const rollOn = X.active && X.sound === 0;
    if (rollOn && (!this.roll.on || this.roll.beat !== X.beat)) { const start = this.lastGrid(t0, X.beat); this.roll = { on: true, beat: X.beat, startN: this.n - Math.round((t0 - start) * sr), len: Math.max(64, Math.round(X.beat * this.beatS * sr)) }; }
    if (!rollOn && this.g.roll < 1e-4) this.roll.on = false;
    // ISOLATE TRANS/ROLL: a band's roll records from the moment it leaves the centre (p17).
    if (P.iso.type === 2) [P.iso.low, P.iso.mid, P.iso.hi].forEach((s, i) => { const mode = s > 0 ? 1 : s < 0 ? -1 : 0; const B = this.band[i]; if (mode !== B.mode) { B.mode = mode; B.start = mode > 0 && P.quantize ? this.lastGrid(t0, 1 / 4) : t0; B.startW = Math.max(0, this.ch[0].roll[i].w - Math.round((t0 - B.start) * sr)); } });
    if (P.scene.type !== this.sceneType && P.scene.type >= 0) this.sceneType = P.scene.type;
    this.isoType = P.iso.type;
    // RELEASE FX lever: VINYL BRAKE / BACK SPIN play the recent sound back from the moment it was pulled (p17).
    const lever = P.release.lever;
    if (P.release.type !== 1) {
      if (lever > 0 && !this.rel.on) this.rel = { on: true, head: this.ch[0].relTape.w - 1, rate: P.release.type === 2 ? -3.2 : 1, gain: 1, type: P.release.type };
      else if (lever === 0 && this.g.rel < 1e-3) this.rel.on = false;
    } else this.rel.on = false;
    this.schedule(t0, dur);
    const sceneActive = P.scene.type >= 0 && P.scene.amt > 0.004;
    if (lever > 0) this.relTail = 5 * sr; else if (this.relTail > 0) this.relTail -= frames;
    if (sceneActive) this.tail = 5 * sr; else if (this.tail > 0) this.tail -= frames;
    const idle = !sceneActive && this.tail <= 0 && this.g.scene < 1e-4 && P.iso.type < 0 && !rollOn && this.g.roll < 1e-4 && !this.voices.length && lever === 0 && this.g.rel < 1e-4 && !(this.relTail > 0) && !this.rel.on && Math.abs(this.g.out - P.outGain) < 1e-4;
    for (let k = 0; k < frames; k += 1) {
      const t = t0 + k / sr; const g = this.g;
      g.scene += ((sceneActive ? 1 : 0) - g.scene) * sm; g.rel += (lever - g.rel) * sm * 0.5; g.out += (P.outGain - g.out) * sm; g.roll += ((rollOn ? 1 : 0) - g.roll) * sm;
      if (this.rel.on) { // brake: slows to a stop (further = sooner); spin: fast reverse that eases off
        const rr = this.rel; const beat = this.beatS;
        if (rr.type === 2) { rr.rate += (-0.6 - rr.rate) * (1 / (sr * beat * 0.8)); rr.gain = Math.max(0, rr.gain - 1 / (sr * beat * 2.5)); }
        else { rr.rate = Math.max(0, rr.rate - 1 / (sr * beat * 2 * (1.08 - lever))); rr.gain = rr.rate > 0 ? 1 : Math.max(0, rr.gain - 1 / (sr * 0.05)); }
        rr.head += rr.rate;
      }
      let drums = 0;
      if (this.voices.length) for (let v = this.voices.length - 1; v >= 0; v -= 1) { const vo = this.voices[v]; if (vo.pos >= 0) { const i = Math.floor(vo.pos); const f = vo.pos - i; const a = vo.buf[i] || 0; const b = vo.buf[i + 1] || 0; if (vo.choke) vo.g -= 1 / (this.sr * 0.004); drums += (a + (b - a) * f) * vo.g; vo.pos += vo.rate; if (vo.pos >= vo.buf.length - 1 || vo.g <= 0) this.voices.splice(v, 1); } else vo.pos += 1; }
      drums *= X.level;
      for (let c = 0; c < 2; c += 1) {
        const C = this.ch[c]; let x = (c === 0 ? inL[k] : R[k]) * P.inGain;
        if (c === 0) { if (Math.abs(x) > this.meter.inL) this.meter.inL = Math.abs(x); } else if (Math.abs(x) > this.meter.inR) this.meter.inR = Math.abs(x);
        C.input.write(x);
        if (g.roll > 1e-4 && this.roll.on) {
          const since = this.n - this.roll.startN; const rate = 2 ** ((X.pitch || 0) / 12);
          const pos = since < this.roll.len ? this.n : this.roll.startN + ((since * rate) % this.roll.len);
          const r = C.input.at(pos); const bal = X.level; x = x + ((x * (1 - bal) + r * bal) - x) * g.roll;
        }
        let y;
        if (idle) { y = x; C.relTape.write(x); }
        else {
          const src = (P.fxInput ? x : 0) + (P.fxXpad ? drums : 0);
          const direct = (P.fxInput ? 0 : x) + (P.fxXpad ? 0 : drums);
          let s = this.isolate(c, src, t); s = this.scene(c, s, t); s = this.release(c, s, t);
          y = s + direct;
        }
        if (idle && drums) y += drums;
        y *= g.out; if (!(y > -4 && y < 4)) y = 0;
        if (c === 0) { outL[k] = y; if (Math.abs(y) > this.meter.outL) this.meter.outL = Math.abs(y); } else { outR[k] = y; if (Math.abs(y) > this.meter.outR) this.meter.outR = Math.abs(y); }
      }
      this.n += 1;
    }
    if (this.tail <= 0 && !sceneActive && this.g.scene < 1e-4) this.sceneType = -1;
    this.t = t0 + dur;
  }
  takeMeter() { const m = { ...this.meter }; this.meter = { inL: 0, inR: 0, outL: 0, outR: 0 }; return m; }
}

if (typeof registerProcessor === 'function') {
  class Rmx1000Processor extends AudioWorkletProcessor {
    constructor() {
      super(); this.dsp = new Rmx1000Dsp(sampleRate); this.blocks = 0;
      this.port.onmessage = (e) => { const d = e.data || {}; if (d.type === 'params') this.dsp.setParams(d.params); else if (d.type === 'anchor') this.dsp.setAnchor(d.time); else if (d.type === 'events') for (const ev of d.events) this.dsp.event(ev); };
    }
    process(inputs, outputs) {
      const input = inputs[0] || []; const out = outputs[0]; const n = out[0].length; const silent = new Float32Array(n);
      this.dsp.t = currentTime;
      this.dsp.process(input[0] || silent, input[1] || input[0] || silent, out[0], out[1] || out[0], n, currentTime);
      this.blocks += 1; if (this.blocks % 16 === 0) this.port.postMessage({ type: 'meter', meter: this.dsp.takeMeter() });
      return true;
    }
  }
  registerProcessor('rmx1000', Rmx1000Processor);
}
