// Copyright (c) 2026 M3DS AI. All rights reserved. See LICENSE.
/**
 * DJPRO3000 units and display formats. (c) 2026 M3DS AI.
 * Clean-room M3DS AI module (S1): written from the displays the CDJ-3000 / DJM-A9
 * manuals describe and from recorded behaviour (tests/fixtures/units-golden.json),
 * not from earlier code. Non-finite input is treated as 0 by every formatter.
 */
export const SECONDS_PER_MINUTE = 60;
/** Time display modes the player's TIME MODE button cycles through. */
export const TIME_MODES = ['REMAIN', 'ELAPSED'];

const finite = (n) => (Number.isFinite(n) ? n : 0);
const two = (n) => String(n).padStart(2, '0');

/** Keep a value inside [lo, hi]; hi wins if the range is inverted. NaN passes through. */
export const clamp = (value, lo, hi) => Math.min(hi, Math.max(lo, value));

export const bpmToBeatSeconds = (bpm) => SECONDS_PER_MINUTE / bpm;
export const beatsToSeconds = (beats, bpm) => (beats * SECONDS_PER_MINUTE) / bpm;
export const secondsToBeats = (seconds, bpm) => (seconds * bpm) / SECONDS_PER_MINUTE;

/** Decibels to linear gain; -Infinity dB is silence. */
export const dbToGain = (db) => (db === -Infinity ? 0 : 10 ** (db / 20));
/** Linear gain to decibels, floored at -120 dB for silence and below. */
export const gainToDb = (gain) => (gain > 0 ? Math.max(-120, 20 * Math.log10(gain)) : Number.isNaN(gain) ? NaN : -120);

export const semitonesToRatio = (semitones) => 2 ** (semitones / 12);

/** Round to the nearest multiple of `step` (no-op for a step of 0 or less). */
export function snapToStep(value, step) {
  if (!(step > 0)) return value;
  const snapped = Math.round(value / step) * step;
  return Number(snapped.toFixed(12)) || 0;
}

/** Elapsed position, M:SS.t; tenths are cut, not rounded, the way the counter ticks. */
export function formatPosition(seconds) {
  const tenths = Math.floor(Math.max(0, finite(seconds)) * 10 + 1e-9);
  const whole = Math.floor(tenths / 10);
  return `${Math.floor(whole / 60)}:${two(whole % 60)}.${tenths % 10}`;
}

/** Remaining time, -M:SS; any part of a second still to play counts as a full second. */
export function formatRemaining(seconds) {
  const whole = Math.ceil(Math.max(0, finite(seconds)) - 1e-9);
  return `-${Math.floor(whole / 60)}:${two(whole % 60)}`;
}

/** The time readout for a TIME MODE: REMAIN shows the remaining form, ELAPSED the position. */
export const formatTime = (seconds, mode = 'REMAIN') => (mode === 'ELAPSED' ? formatPosition(seconds) : formatRemaining(seconds));

/** MM:SS.mmm with milliseconds cut. */
export function formatClock(seconds) {
  const ms = Math.floor(Math.max(0, finite(seconds)) * 1000 + 1e-6);
  const whole = Math.floor(ms / 1000);
  return `${two(Math.floor(whole / 60))}:${two(whole % 60)}.${String(ms % 1000).padStart(3, '0')}`;
}

/** Tempo as a signed percent with two decimals: +0.00%, -3.20%. */
export const formatTempoPercent = (percent) => { const p = finite(percent); return `${p < 0 ? '-' : '+'}${Math.abs(p).toFixed(2)}%`; };
export const formatBpm = (bpm) => finite(bpm).toFixed(2);
export const formatSeconds = (seconds, places = 3) => finite(seconds).toFixed(places);
