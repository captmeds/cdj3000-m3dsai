// Copyright (c) 2026 M3DS AI. All rights reserved. See LICENSE.
/**
 * EFX-1000 sound (clean-room M3DS DSP, written from the manual's effect pages 12-15
 * only; see src/core/efx1000.js for the panel). One stereo processor:
 *
 *   in -> INPUT LEVEL -> [BEAT EFFECTS] -> [DIGITAL JOG BREAK] -> EFFECT OUT LEV -> out
 *   (SIGNAL FLOW swaps the two sections; BYPASS sends the input straight out.)
 *
 * BEAT EFFECTS split the input into LOW / MID / HI with complementary filters (the
 * three bands always sum back to the input exactly) and process only the lit bands.
 * Time-based effects follow the effect time; cyclic ones (TRANS, FLANGER, FILTER,
 * PHASER) take their cycle phase from a beat anchor the host sends, so a synced cycle
 * starts on the deck's beat. RHYTHM mode retriggers each cycle on the recorded taps.
 * The crossover frequencies, curves and reverb are M3DS choices: the manual prints
 * what each dial does, not the circuit.
 *
 * The class is exported so node tests can render it offline; registerProcessor only
 * runs inside an AudioWorkletGlobalScope.
 */
const TAU = Math.PI * 2;
const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const XOVER_LOW = 250; const XOVER_HIGH = 2500;
const VOWELS = [[800, 1150], [400, 1600], [350, 2300], [450, 800], [325, 700]]; // A E I O U
const VOC_BANDS = [180, 300, 500, 800, 1300, 2100, 3400, 5500];

class Biquad {
  constructor() { this.b0 = 1; this.b1 = 0; this.b2 = 0; this.a1 = 0; this.a2 = 0; this.z1 = 0; this.z2 = 0; }
  set(type, f, q, sr) {
    const w = TAU * clamp(f, 10, sr * 0.45) / sr; const c = Math.cos(w); const al = Math.sin(w) / (2 * q);
    let b0; let b1; let b2; const a0 = 1 + al;
    if (type === 'lp') { b0 = (1 - c) / 2; b1 = 1 - c; b2 = b0; } else if (type === 'hp') { b0 = (1 + c) / 2; b1 = -(1 + c); b2 = b0; } else { b0 = al; b1 = 0; b2 = -al; } // bp
    this.b0 = b0 / a0; this.b1 = b1 / a0; this.b2 = b2 / a0; this.a1 = (-2 * c) / a0; this.a2 = (1 - al) / a0;
  }
  run(x) { const y = this.b0 * x + this.z1; this.z1 = this.b1 * x - this.a1 * y + this.z2; this.z2 = this.b2 * x - this.a2 * y; return y; }
}
class Ring {
  constructor(n) { this.buf = new Float32Array(n); this.n = n; this.w = 0; }
  write(x) { this.buf[this.w] = x; this.w = (this.w + 1) % this.n; }
  /** Read `d` samples back (fractional, linear). */
  read(d) {
    d = clamp(d, 1, this.n - 2); let p = this.w - d; while (p < 0) p += this.n;
    const i = Math.floor(p); const f = p - i; const a = this.buf[i]; const b = this.buf[(i + 1) % this.n];
    return a + (b - a) * f;
  }
}
/** Two-head rotating-delay pitch shifter. */
class Shifter {
  constructor(sr) { this.r = new Ring(Math.ceil(sr * 0.2)); this.win = sr * 0.06; this.ph = 0; }
  run(x, ratio) {
    this.r.write(x);
    this.ph = (this.ph + (1 - ratio) / this.win + 1) % 1;
    const p2 = (this.ph + 0.5) % 1;
    const g1 = Math.sin(Math.PI * this.ph); const g2 = Math.sin(Math.PI * p2);
    return this.r.read(1 + this.ph * this.win) * g1 + this.r.read(1 + p2 * this.win) * g2;
  }
}
class Reverb {
  constructor(sr) {
    const k = sr / 44100;
    this.combs = [1116, 1188, 1277, 1356].map((n) => ({ r: new Ring(Math.round(n * k) + 2), d: Math.round(n * k), lp: 0 }));
    this.aps = [556, 441].map((n) => ({ r: new Ring(Math.round(n * k) + 2), d: Math.round(n * k) }));
  }
  run(x) {
    let s = 0;
    for (const c of this.combs) { const y = c.r.read(c.d); c.lp = y * 0.7 + c.lp * 0.3; c.r.write(x * 0.25 + c.lp * 0.82); s += y; }
    for (const a of this.aps) { const b = a.r.read(a.d); const v = s + b * 0.5; a.r.write(v); s = b - v * 0.5; }
    return s * 0.5;
  }
}
/** First-order allpass chain (phaser / phase shifter). */
class Phaser {
  constructor() { this.z = new Float32Array(6); this.fb = 0; }
  run(x, fc, fb, sr) {
    const t = Math.tan(Math.PI * clamp(fc, 20, sr * 0.45) / sr); const a = (t - 1) / (t + 1);
    let v = x + this.fb * fb;
    for (let i = 0; i < 6; i += 1) { const y = a * v + this.z[i]; this.z[i] = v - a * y; v = y; }
    this.fb = v; return (x + v) * 0.5;
  }
}

class Channel {
  constructor(sr) {
    this.sr = sr; this.lpLow = new Biquad(); this.lpHigh = new Biquad();
    this.lpLow.set('lp', XOVER_LOW, 0.7071, sr); this.lpHigh.set('lp', XOVER_HIGH, 0.7071, sr);
    this.delay = new Ring(Math.ceil(sr * 16.5)); this.fbLp = 0; this.fbHp = 0; this.fbPrev = 0;
    this.shift = new Shifter(sr); this.flange = new Ring(Math.ceil(sr * 0.05)); this.filt = new Biquad(); this.phaser = new Phaser();
    this.jet = new Ring(Math.ceil(sr * 0.05)); this.wah = new Biquad(); this.jogPhase = new Phaser(); this.zip = new Shifter(sr); this.zipLp = new Biquad();
    this.f1 = new Biquad(); this.f2 = new Biquad(); this.rev = new Reverb(sr); this.ringPh = 0;
    this.vocA = VOC_BANDS.map(() => new Biquad()); this.vocC = VOC_BANDS.map(() => new Biquad()); this.env = new Float32Array(VOC_BANDS.length);
    VOC_BANDS.forEach((f, i) => { this.vocA[i].set('bp', f, 6, sr); this.vocC[i].set('bp', f, 6, sr); });
    this.transG = 1;
  }
}

export class Efx1000Dsp {
  constructor(sampleRate) {
    this.sr = sampleRate; this.ch = [new Channel(sampleRate), new Channel(sampleRate)];
    this.p = null; this.anchor = 0; this.g = { beat: 0, jog: 0, bypass: 0, out: 1, beatWet: 0 }; this.pos = 0; this.sawPh = new Float64Array(8);
    this.meter = { inL: 0, inR: 0, outL: 0, outR: 0 }; this.n = 0;
    this.setParams({ bypass: false, inGain: 1, outGain: 1, flow: 0, beat: { on: false, type: 0, timeMs: 500, depth: 0.5, character: 0.5, mix: 0.5, low: true, mid: true, hi: true, rhythm: null }, jog: { on: false, type: 0, pos: 0, depth: 0.5, character: 0.5, mix: 0.5, chord: [0, 4, 7] } });
  }
  setParams(p) { this.p = p; }
  setAnchor(t) { this.anchor = t; }

  /** Cycle phase 0..1 for a period (s) at time t; RHYTHM retriggers on each tap. */
  phaseAt(t, periodS, rhythm) {
    if (rhythm && rhythm.lengthMs > 0) {
      const L = rhythm.lengthMs / 1000; let u = (t - this.anchor) % L; if (u < 0) u += L; u *= 1000;
      const ev = rhythm.events; let i = 0; while (i + 1 < ev.length && ev[i + 1] <= u) i += 1;
      const next = i + 1 < ev.length ? ev[i + 1] : rhythm.lengthMs; return (u - ev[i]) / Math.max(1, next - ev[i]);
    }
    let ph = (t - this.anchor) / Math.max(0.001, periodS); ph -= Math.floor(ph); return ph;
  }

  beat(c, x, k, t) {
    const b = this.p.beat; const sr = this.sr; const C = this.ch[c];
    const low = C.lpLow.run(x); const hi = x - C.lpHigh.run(x); const mid = x - low - hi;
    const sel = (b.low ? low : 0) + (b.mid ? mid : 0) + (b.hi ? hi : 0); const rest = x - sel;
    const on = this.g.beat; const T = (b.timeMs / 1000) * sr;
    const m = b.mix; const wetG = Math.min(1, 2 * m); const dryG = Math.min(1, 2 * (1 - m));
    if (b.type <= 2) { // DELAY, ECHO, PITCH ECHO
      const echo = b.type >= 1; const send = sel * (echo ? (b.on ? 1 : 0) : on);
      let wet;
      if (b.rhythm && b.rhythm.events.length > 1) {
        const ev = b.rhythm.events; const taps = b.type === 2 ? Math.min(4, ev.length - 1) : ev.length - 1; wet = 0;
        for (let i = 1; i <= taps; i += 1) wet += C.delay.read((ev[i] / 1000) * sr) * (1 - (i - 1) / (taps + 1));
        wet *= b.depth * 1.4; if (b.type === 2) wet = C.shift.run(wet, 2 ** ((b.character - 0.5) * 2));
        C.delay.write(send);
      } else {
        wet = C.delay.read(T);
        if (b.type === 2) wet = C.shift.run(wet, 2 ** ((b.character - 0.5) * 2)); // CHARACTER = pitch, +-1 octave
        let fb = b.depth * 0.97; if (echo && !b.on && b.depth > 0.97) fb = 1; // hold delay (p12)
        let f = wet * fb;
        if (b.type !== 2) { // CHARACTER = feedback filter: left = darker, right = thinner
          const ch = b.character;
          if (ch < 0.5) { const a = Math.exp(-TAU * (500 * 2 ** ((ch / 0.5) * 5.3)) / sr); C.fbLp = f * (1 - a) + C.fbLp * a; f = C.fbLp; }
          else if (ch > 0.5) { const a = Math.exp(-TAU * (20 * 2 ** (((ch - 0.5) / 0.5) * 7.2)) / sr); C.fbHp = f * (1 - a) + C.fbHp * a; f -= C.fbHp; }
        }
        C.delay.write(send + f);
      }
      // MIX (p18 item 29): original and delay sound levels. ECHO's tail outlives the lever (p12).
      return x * (1 - on * (1 - dryG)) + wet * wetG * (echo ? 1 : on);
    }
    // Cyclic effects share the beat phase; R is offset by CHARACTER for TRANS.
    let y;
    if (b.type === 3) { // TRANS: cut the latter part of each interval
      let ph = this.phaseAt(t, b.timeMs / 1000, b.rhythm); if (c === 1) ph = (ph + (b.character - 0.5) * 0.5 + 1) % 1;
      const cutFrom = 0.5 - (b.depth - 0.5) * 0.4; const target = ph >= cutFrom ? 0 : 1;
      C.transG += (target - C.transG) * (1 - Math.exp(-1 / (0.002 * sr))); y = sel * C.transG;
    } else {
      const ph = this.phaseAt(t, b.timeMs / 1000, b.rhythm); const tri = ph < 0.5 ? ph * 2 : 2 - ph * 2;
      if (b.type === 4) { // FLANGER
        const d = (0.3 + tri * (1 + b.character * 9)) / 1000 * sr; const v = C.flange.read(d);
        C.flange.write(sel + v * b.depth * 0.9); y = (sel + v) * 0.6;
      } else if (b.type === 5) { // FILTER: CHARACTER = cutoff, DEPTH = resonance
        if ((k & 15) === 0) C.filt.set('lp', (80 + b.character * 1500) * 2 ** ((1 - tri) * 5), 0.7 + b.depth * 10, sr);
        y = C.filt.run(sel);
      } else { // PHASER
        y = C.phaser.run(sel, 200 * 2 ** (tri * (2 + b.character * 4)), b.depth * 0.85, sr);
      }
    }
    // MIX: ORIGINAL side = untouched, EFFECT side = the processed bands plus the rest.
    const fx = y + rest; const out = x + (fx - x) * wetG;
    return x + (out - x) * on;
  }

  jog(c, z, k) {
    const j = this.p.jog; const sr = this.sr; const C = this.ch[c]; const on = this.g.jog;
    if (on <= 0) return z;
    const p = this.pos; const a = Math.min(1, Math.abs(p) * 3); const u = (p + 1) / 2; let e;
    switch (j.type) {
      case 0: { const v = C.jet.read((1 + u * 9) / 1000 * sr); C.jet.write(z + v * j.depth * 0.95); e = (z + v) * 0.6; break; } // JET
      case 1: if ((k & 15) === 0) C.wah.set('lp', 250 * 2 ** (u * 6), 1 + j.depth * 10, sr); e = C.wah.run(z); break; // WAH
      case 2: e = C.jogPhase.run(z, 150 * 2 ** (u * 6), j.depth * 0.9, sr); break; // PHASE SHIFTER
      case 3: { C.ringPh = (C.ringPh + (30 * 2 ** (u * 7)) / sr) % 1; e = z * (1 - j.depth + j.depth * Math.sin(TAU * C.ringPh)); break; } // RING
      case 4: { const r = p >= 0 ? 2 ** p : 2 ** (p * 3); if ((k & 15) === 0) C.zipLp.set('lp', 18000, 0.7 + j.depth * 6, sr); e = C.zipLp.run(C.zip.run(z, r)); break; } // ZIP
      case 5: { // HUMANIZER: two formants swept A-E-I-O-U
        const f = u * (VOWELS.length - 1); const i = Math.min(VOWELS.length - 2, Math.floor(f)); const fr = f - i;
        if ((k & 15) === 0) { const q = 3 + j.depth * 14; C.f1.set('bp', VOWELS[i][0] + (VOWELS[i + 1][0] - VOWELS[i][0]) * fr, q, sr); C.f2.set('bp', VOWELS[i][1] + (VOWELS[i + 1][1] - VOWELS[i][1]) * fr, q, sr); }
        e = (C.f1.run(z) + C.f2.run(z)) * 2.5; break;
      }
      default: { // VOCODER: input envelopes shape an internal chord (replaces the input)
        const car = this.carrier[c]; e = 0;
        for (let i = 0; i < VOC_BANDS.length; i += 1) { const v = Math.abs(C.vocA[i].run(z)); C.env[i] += (v - C.env[i]) * (v > C.env[i] ? 0.01 : 0.002); e += C.vocC[i].run(car) * C.env[i]; }
        e *= 12; break;
      }
    }
    const wet = j.type === 6 ? e : z + (e - z) * a; // VOCODER replaces; others follow the dial (p8)
    const rv = j.type === 6 ? 0 : C.rev.run(wet) * j.character * a;
    const m = j.mix; const wetG = Math.min(1, 2 * m); const dryG = Math.min(1, 2 * (1 - m));
    // MIX (p18 item 30): VOCODER mixes its sound with the original; the others blend effect+reverb in.
    const mixed = j.type === 6 ? z * dryG + e * wetG : z + (wet + rv - z) * wetG;
    return z + (mixed - z) * on;
  }

  process(inL, inR, outL, outR, frames, t0) {
    const P = this.p; const sr = this.sr; const sm = 1 - Math.exp(-1 / (0.005 * sr));
    const pTarget = P.jog.pos; const chord = P.jog.chord;
    // Idle fast path: both levers off and settled, no echo tail to ring out, no bypass
    // fade — the unit is a wire with INPUT LEVEL (EFFECT OUT LEV only acts with an effect on, p19).
    const g0 = this.g;
    if (!P.beat.on && !P.jog.on && !P.bypass && g0.beat < 1e-4 && g0.jog < 1e-4 && g0.bypass < 1e-4 && P.beat.type !== 1 && P.beat.type !== 2 && Math.abs(g0.out - 1) < 1e-4) {
      const R = inR || inL;
      for (let k = 0; k < frames; k += 1) {
        const l = inL[k] * P.inGain; const r = R[k] * P.inGain; outL[k] = l; outR[k] = r;
        if (Math.abs(l) > this.meter.inL) this.meter.inL = Math.abs(l); if (Math.abs(r) > this.meter.inR) this.meter.inR = Math.abs(r);
      }
      this.meter.outL = Math.max(this.meter.outL, this.meter.inL); this.meter.outR = Math.max(this.meter.outR, this.meter.inR);
      return;
    }
    for (let k = 0; k < frames; k += 1) {
      const t = t0 + k / sr; const g = this.g;
      g.beat += ((P.beat.on ? 1 : 0) - g.beat) * sm; g.jog += ((P.jog.on ? 1 : 0) - g.jog) * sm;
      g.bypass += ((P.bypass ? 1 : 0) - g.bypass) * sm; g.out += (P.outGain - g.out) * sm;
      this.pos += (pTarget - this.pos) * (1 - Math.exp(-1 / (0.02 * sr)));
      if (P.jog.type === 6 && P.jog.on) { // the internal chord, one saw per voice
        const f0 = 55 * 2 ** ((this.pos + 1) * 2); let s = 0; const voices = chord.length;
        for (let v = 0; v < voices; v += 1) { const lvl = v === 0 ? 1 : P.jog.depth; this.sawPh[v] = (this.sawPh[v] + (f0 * 2 ** (chord[v] / 12)) / sr) % 1; s += (this.sawPh[v] * 2 - 1) * lvl; }
        this.carrier = [s, s];
      } else this.carrier = [0, 0];
      for (let c = 0; c < 2; c += 1) {
        const raw = c === 0 ? inL[k] : (inR || inL)[k]; let x = raw * P.inGain;
        if (c === 0) this.meter.inL = Math.max(this.meter.inL, Math.abs(x)); else this.meter.inR = Math.max(this.meter.inR, Math.abs(x));
        if (P.flow === 0) x = this.jog(c, this.beat(c, x, k, t), k); else x = this.beat(c, this.jog(c, x, k), k, t);
        let y = x * g.out; y = y * (1 - g.bypass) + raw * g.bypass;
        if (!(y > -4 && y < 4)) y = 0; // never let a runaway reach the mixer
        if (c === 0) { outL[k] = y; this.meter.outL = Math.max(this.meter.outL, Math.abs(y)); } else { outR[k] = y; this.meter.outR = Math.max(this.meter.outR, Math.abs(y)); }
      }
    }
  }
  takeMeter() { const m = { ...this.meter }; this.meter = { inL: 0, inR: 0, outL: 0, outR: 0 }; return m; }
}

if (typeof registerProcessor === 'function') {
  class Efx1000Processor extends AudioWorkletProcessor {
    constructor() {
      super(); this.dsp = new Efx1000Dsp(sampleRate); this.blocks = 0;
      this.port.onmessage = (e) => { const d = e.data || {}; if (d.type === 'params') this.dsp.setParams(d.params); else if (d.type === 'anchor') this.dsp.setAnchor(d.time); };
    }
    process(inputs, outputs) {
      const input = inputs[0] || []; const out = outputs[0]; const n = out[0].length;
      const silent = new Float32Array(n);
      this.dsp.process(input[0] || silent, input[1] || input[0] || silent, out[0], out[1] || out[0], n, currentTime);
      this.blocks += 1; if (this.blocks % 16 === 0) this.port.postMessage({ type: 'meter', meter: this.dsp.takeMeter() });
      return true;
    }
  }
  registerProcessor('efx1000', Efx1000Processor);
}
