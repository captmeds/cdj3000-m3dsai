// Portions (c) Dinkum, MIT, see THIRD-PARTY-NOTICES.md. Other parts Copyright (c) 2026 M3DS AI. All rights reserved. See LICENSE.
import { clamp } from '../core/units.js';

/**
 * Procedural demo tracks.
 *
 * A deck with nothing loaded is useless, and shipping audio files would mean
 * carrying megabytes of sample data with unclear provenance. These tracks are
 * synthesised instead: deterministic drum machine, bassline and chord stabs at a
 * known BPM, with real phrasing (intro, groove, drop, breakdown, outro), so loop,
 * sync, hot cue and mixing behaviour can all be exercised on load.
 */

function mulberry32(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const SCALE = [0, 2, 3, 5, 7, 8, 10]; // natural minor

function noteToHz(semitonesFromA4) {
  return 440 * Math.pow(2, semitonesFromA4 / 12);
}

/** One kick: pitch-swept sine with a fast amplitude decay. */
function addKick(data, sampleRate, start, gain) {
  const length = Math.round(0.28 * sampleRate);
  for (let i = 0; i < length && start + i < data.length; i += 1) {
    const t = i / sampleRate;
    const frequency = 130 * Math.exp(-t * 26) + 42;
    const envelope = Math.exp(-t * 13);
    data[start + i] += Math.sin(2 * Math.PI * frequency * t) * envelope * gain;
  }
}

/** One snare/clap: noise burst with a body tone. */
function addSnare(data, sampleRate, start, gain, random) {
  const length = Math.round(0.22 * sampleRate);
  let low = 0;
  for (let i = 0; i < length && start + i < data.length; i += 1) {
    const t = i / sampleRate;
    const envelope = Math.exp(-t * 24);
    const noise = random() * 2 - 1;
    low += 0.35 * (noise - low);
    data[start + i] += (low * 0.8 + Math.sin(2 * Math.PI * 190 * t) * 0.35) * envelope * gain;
  }
}

/** One closed hi-hat: short, bright noise. */
function addHat(data, sampleRate, start, gain, random, open = false) {
  const length = Math.round((open ? 0.22 : 0.05) * sampleRate);
  let previous = 0;
  for (let i = 0; i < length && start + i < data.length; i += 1) {
    const t = i / sampleRate;
    const envelope = Math.exp(-t * (open ? 16 : 70));
    const noise = random() * 2 - 1;
    const highpassed = noise - previous * 0.9;
    previous = noise;
    data[start + i] += highpassed * envelope * gain;
  }
}

/** A bass or chord note: detuned saw pair through a decaying envelope. */
function addNote(data, sampleRate, start, seconds, frequency, gain) {
  const length = Math.round(seconds * sampleRate);
  for (let i = 0; i < length && start + i < data.length; i += 1) {
    const t = i / sampleRate;
    const attack = Math.min(1, t / 0.005);
    const envelope = attack * Math.exp(-t * 3.2);
    const saw = (phase) => 2 * (phase - Math.floor(phase + 0.5));
    const value = saw(t * frequency) * 0.5 + saw(t * frequency * 1.005) * 0.5;
    data[start + i] += value * envelope * gain;
  }
}

/**
 * Render one demo track into an AudioBuffer-compatible shape:
 * `{ channels: Float32Array[], sampleRate, duration, bpm }`.
 */
export function renderDemoTrack({
  sampleRate = 44100,
  bpm = 128,
  bars = 32,
  seed = 1,
  name = 'DEMO TRACK',
  artist = 'DJPRO3000',
  keySemitone = 0,
} = {}) {
  const beat = 60 / bpm;
  const bar = beat * 4;
  const duration = bars * bar;
  const length = Math.ceil(duration * sampleRate);
  const left = new Float32Array(length);
  const right = new Float32Array(length);
  const random = mulberry32(seed);

  const structure = (index) => {
    // 32 bars: 8 intro, 8 groove, 8 drop, 4 breakdown, 4 outro.
    if (index < 8) return 'intro';
    if (index < 16) return 'groove';
    if (index < 24) return 'drop';
    if (index < 28) return 'breakdown';
    return 'outro';
  };

  let bassSemitone = -24 + SCALE[0];
  for (let barIndex = 0; barIndex < bars; barIndex += 1) {
    const section = structure(barIndex);
    const start = barIndex * bar;
    const drums = section !== 'breakdown';
    const bass = section === 'groove' || section === 'drop' || section === 'outro';
    const chords = section === 'drop' || section === 'outro';

    for (let beatIndex = 0; beatIndex < 4; beatIndex += 1) {
      const at = start + beatIndex * beat;
      if (drums) {
        addKick(left, sampleRate, Math.round(at * sampleRate), section === 'drop' ? 0.9 : 0.7);
        if (beatIndex === 1 || beatIndex === 3) {
          addSnare(left, sampleRate, Math.round(at * sampleRate), 0.45, random);
          addSnare(right, sampleRate, Math.round(at * sampleRate), 0.45, random);
        }
        // Off-beat hats.
        addHat(left, sampleRate, Math.round((at + beat / 2) * sampleRate), 0.18, random, beatIndex === 3);
        addHat(right, sampleRate, Math.round((at + beat / 2) * sampleRate), 0.18, random, beatIndex === 3);
        if (section === 'drop') {
          addHat(right, sampleRate, Math.round(at * sampleRate), 0.08, random);
        }
      }
      if (bass && beatIndex % 2 === 0) {
        const step = Math.floor(random() * SCALE.length);
        bassSemitone = -24 + SCALE[step];
        addNote(left, sampleRate, Math.round(at * sampleRate), beat * 1.6, noteToHz(bassSemitone), 0.35);
      }
      if (chords && beatIndex === 0) {
        for (const interval of [0, 7, 12]) {
          addNote(right, sampleRate, Math.round(at * sampleRate), beat * 3.6, noteToHz(-12 + keySemitone + interval), 0.12);
        }
      }
    }
  }

  // A touch of stereo width and a hard safety scale.
  for (let i = 0; i < length; i += 1) {
    left[i] = clamp(left[i] * 0.75, -1, 1);
    right[i] = clamp(right[i] * 0.75, -1, 1);
  }

  return {
    channels: [left, right],
    sampleRate,
    duration,
    bpm,
    name,
    artist,
    key: ['8A', '9A', '10A', '11A'][seed % 4],
    keySemitone,
  };
}

/**
 * A steady tone, used as a measurement signal: any window of it is the same
 * material, so the pitch of the output can be read from its zero-crossing rate.
 */
export function renderToneTrack({ sampleRate = 44100, seconds = 4, frequency = 220, amplitude = 0.5 } = {}) {
  const length = Math.ceil(seconds * sampleRate);
  const left = new Float32Array(length);
  const right = new Float32Array(length);
  for (let i = 0; i < length; i += 1) {
    const value = amplitude * Math.sin((2 * Math.PI * frequency * i) / sampleRate);
    left[i] = value;
    right[i] = value;
  }
  return {
    channels: [left, right],
    sampleRate,
    duration: seconds,
    bpm: 120,
    name: 'PROBE TONE',
    artist: 'PROBE',
    key: '--',
    keySemitone: 0,
  };
}

/** The two tracks the rig boots with: a pair that sits two BPM apart. */
export function demoLibrary() {
  return [
    {
      label: 'A — 128 BPM',
      bpm: 128,
      seed: 1,
      name: 'SUN LOOP',
      artist: 'DEMO DECK',
      keySemitone: 0,
    },
    {
      label: 'B — 126 BPM',
      bpm: 126,
      seed: 4,
      name: 'DEEP ROOM',
      artist: 'DEMO DECK',
      keySemitone: 3,
    },
  ];
}
