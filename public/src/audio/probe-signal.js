// Copyright (c) 2026 M3DS AI. All rights reserved. See LICENSE.
// Self-test signals for AudioEngine.renderProbe (offline worklet render): a steady tone
// and a click on every beat. These are measuring signals, never listed or loaded as tracks.
const TAU = Math.PI * 2;

export function renderToneTrack({ sampleRate = 44100, seconds = 4, frequency = 220, amplitude = 0.5 } = {}) {
  const n = Math.ceil(sampleRate * seconds);
  const a = new Float32Array(n);
  const step = (TAU * frequency) / sampleRate;
  for (let i = 0; i < n; i++) a[i] = amplitude * Math.sin(step * i);
  return { channels: [a, a.slice()], sampleRate, duration: seconds, bpm: 120, name: 'PROBE TONE', artist: 'PROBE', key: '--', keySemitone: 0 };
}

/** Decaying 1 kHz burst on each beat over a quiet 110 Hz bed. */
export function renderBeatProbe({ sampleRate = 44100, bpm = 128, bars = 8 } = {}) {
  const beat = (60 / bpm) * sampleRate;
  const n = Math.ceil(beat * 4 * bars);
  const a = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const t = (i % beat) / sampleRate;
    a[i] = 0.1 * Math.sin((TAU * 110 * i) / sampleRate) + 0.6 * Math.exp(-t * 40) * Math.sin(TAU * 1000 * t);
  }
  return { channels: [a, a.slice()], sampleRate, duration: n / sampleRate, bpm, name: 'PROBE', artist: 'PROBE', key: '--', keySemitone: 0 };
}
