// Copyright (c) 2026 M3DS AI. All rights reserved. See LICENSE.
// Synthesised demo tracks (no sample files shipped): a deterministic house groove at
// an exact BPM with phrase structure, so loops, sync, hot cues and mixing all have
// musical material on first load. Also a steady probe tone for measurement tests.
import { clamp } from '../../public/src/core/units.js';

const TWO_PI = Math.PI * 2;
const MINOR_PENTA = [0, 3, 5, 7, 10];

// xorshift32 PRNG → [0,1)
function rng(seed) {
  let x = (seed * 2654435761) >>> 0 || 1;
  return () => {
    x ^= x << 13; x >>>= 0;
    x ^= x >>> 17;
    x ^= x << 5; x >>>= 0;
    return x / 4294967296;
  };
}

const hz = (semis) => 440 * 2 ** (semis / 12);

// Each voice writes into `buf` from sample `at`.
function kick(buf, sr, at, amp) {
  const n = Math.floor(0.3 * sr);
  let phase = 0;
  for (let i = 0; i < n && at + i < buf.length; i++) {
    const t = i / sr;
    phase += (TWO_PI * (45 + 110 * Math.exp(-t * 30))) / sr;
    buf[at + i] += amp * Math.sin(phase) * Math.exp(-t * 11);
  }
}

function clap(buf, sr, at, amp, rnd) {
  const n = Math.floor(0.18 * sr);
  let band = 0, prev = 0;
  for (let i = 0; i < n && at + i < buf.length; i++) {
    const t = i / sr;
    const w = rnd() - 0.5;
    band = 0.6 * band + (w - prev); // crude band-pass
    prev = w;
    const env = Math.exp(-t * 28) * (t < 0.02 ? 0.6 + 0.4 * Math.cos(t * 900) : 1);
    buf[at + i] += amp * band * env;
  }
}

function hat(buf, sr, at, amp, rnd, long) {
  const n = Math.floor((long ? 0.2 : 0.045) * sr);
  let last = 0;
  for (let i = 0; i < n && at + i < buf.length; i++) {
    const w = rnd() * 2 - 1;
    buf[at + i] += amp * (w - last) * 0.5 * Math.exp((-i / sr) * (long ? 14 : 80));
    last = w;
  }
}

function tone(buf, sr, at, dur, f, amp, bright) {
  const n = Math.floor(dur * sr);
  for (let i = 0; i < n && at + i < buf.length; i++) {
    const t = i / sr;
    const env = Math.min(1, t * 150) * Math.exp(-t * (bright ? 2.5 : 4));
    let s = Math.sin(TWO_PI * f * t);
    if (bright) s += 0.5 * Math.sin(TWO_PI * 2 * f * t) + 0.25 * Math.sin(TWO_PI * 3.01 * f * t);
    buf[at + i] += amp * env * s;
  }
}

function section(bar, bars) {
  const q = bar / bars;
  if (q < 0.25) return 'intro';
  if (q < 0.5) return 'groove';
  if (q < 0.75) return 'drop';
  if (q < 0.875) return 'breakdown';
  return 'outro';
}

/** { channels:[L,R], sampleRate, duration, bpm, name, artist, key, keySemitone } */
export function renderDemoTrack({ sampleRate = 44100, bpm = 128, bars = 32, seed = 1, name = 'DEMO TRACK', artist = 'DJPRO3000', keySemitone = 0 } = {}) {
  const spb = 60 / bpm;
  const duration = bars * 4 * spb;
  const total = Math.ceil(duration * sampleRate);
  const L = new Float32Array(total);
  const R = new Float32Array(total);
  const rnd = rng(seed);
  const pos = (sec) => Math.round(sec * sampleRate);
  for (let b = 0; b < bars; b++) {
    const part = section(b, bars);
    const drums = part !== 'breakdown';
    const withBass = part === 'groove' || part === 'drop' || part === 'outro';
    const withChords = part === 'drop' || part === 'outro' || part === 'breakdown';
    for (let q = 0; q < 4; q++) {
      const t = (b * 4 + q) * spb;
      if (drums) {
        const k = part === 'drop' ? 0.85 : 0.68;
        kick(L, sampleRate, pos(t), k);
        kick(R, sampleRate, pos(t), k);
        if (q % 2 === 1) { clap(L, sampleRate, pos(t), 0.4, rnd); clap(R, sampleRate, pos(t + 0.004), 0.4, rnd); }
        const off = pos(t + spb / 2);
        hat(q % 2 ? L : R, sampleRate, off, 0.2, rnd, q === 3);
        hat(q % 2 ? R : L, sampleRate, off, 0.12, rnd, false);
      }
      if (withBass) {
        const note = MINOR_PENTA[Math.floor(rnd() * MINOR_PENTA.length)] - 24 + keySemitone;
        tone(L, sampleRate, pos(t + spb / 2), spb * 0.45, hz(note), 0.3, false);
        tone(R, sampleRate, pos(t + spb / 2), spb * 0.45, hz(note), 0.3, false);
      }
      if (withChords && q === 0) {
        for (const iv of [0, 3, 7]) tone(R, sampleRate, pos(t), spb * 3.5, hz(keySemitone - 12 + iv), 0.09, true);
        tone(L, sampleRate, pos(t), spb * 3.5, hz(keySemitone - 12 + 10), 0.07, true);
      }
    }
  }
  for (let i = 0; i < total; i++) { L[i] = clamp(0.75 * L[i], -1, 1); R[i] = clamp(0.75 * R[i], -1, 1); }
  return { channels: [L, R], sampleRate, duration, bpm, name, artist, key: ['8A', '9A', '10A', '11A'][seed % 4], keySemitone };
}

/** Constant sine for pitch/latency measurement. */
export function renderToneTrack({ sampleRate = 44100, seconds = 4, frequency = 220, amplitude = 0.5 } = {}) {
  const n = Math.ceil(sampleRate * seconds);
  const ch = new Float32Array(n);
  const w = (TWO_PI * frequency) / sampleRate;
  for (let i = 0; i < n; i++) ch[i] = amplitude * Math.sin(w * i);
  return { channels: [ch, ch.slice()], sampleRate, duration: seconds, bpm: 120, name: 'PROBE TONE', artist: 'PROBE', key: '--', keySemitone: 0 };
}

/** Boot tracks: 128 and 126 BPM. */
export function demoLibrary() {
  return [
    { label: 'A — 128 BPM', bpm: 128, seed: 1, name: 'SUN LOOP', artist: 'DEMO DECK', keySemitone: 0 },
    { label: 'B — 126 BPM', bpm: 126, seed: 4, name: 'DEEP ROOM', artist: 'DEMO DECK', keySemitone: 3 },
  ];
}
