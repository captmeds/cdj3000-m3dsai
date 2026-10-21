// Portions (c) Dinkum, MIT, see THIRD-PARTY-NOTICES.md. Other parts Copyright (c) 2026 M3DS AI. All rights reserved. See LICENSE.
import { clamp } from './units.js';

/**
 * BEAT FX and SOUND COLOR FX — the effect sections of the DJM-A9.
 *
 * Every list, range and parameter name here is taken from the DJM-A9
 * Instruction Manual (AlphaTheta/Pioneer DJ), cited per entry as `manual pNN`
 * with the section it came from. Nothing is carried over from the DJM-900NXS2
 * lists the model used to hold: the A9 has no JET, no SLIP ROLL, no VINYL BRAKE
 * and no PITCH.
 *
 * The manual's effect tables print the role of every knob, and the range of the
 * TIME and BEAT rows. They print no figure at all for the rest: no cut-off, no
 * feedback, no duty, no X-PAD travel, no corners for the FX FREQUENCY split. A
 * figure the manual does not print is marked `model's figure` with the reason
 * it was chosen, and it is never presented as the manual's, so the tests can
 * hold both kinds and the difference stays visible.
 */

/**
 * BEAT FX selector positions in the order the switch is printed — manual p52-56,
 * "Beat FX types and settings". Fourteen types, each with its own row.
 */
export const BEAT_FX_TYPES = [
  'DELAY',
  'ECHO',
  'PING PONG',
  'SPIRAL',
  'HELIX',
  'REVERB',
  'FLANGER',
  'PHASER',
  'FILTER',
  'TRIPLET FILTER',
  'TRANS',
  'ROLL',
  'TRIPLET ROLL',
  'MOBIUS',
];

// The beat ladders the manual prints (p81, p82). The BEAT buttons step the
// ladder of whichever effect is selected, so the beat list belongs to the type
// and not to the section. Each ladder is the exact list from MY SETTINGS; the
// range the same effect's BEAT row prints in the effect table (p52-56) is the
// first and last entry of the list, which `BEAT_FX_SPECS[type].beatRange`
// carries and a test checks against it.
//
// DELAY, ECHO, PING PONG, SPIRAL — "1/16 to 16 beats" (p52-53), list p81.
const QUARTER_LADDER = [1 / 16, 1 / 8, 1 / 4, 1 / 3, 1 / 2, 2 / 3, 3 / 4, 1, 2, 4, 8, 16];
// HELIX, TRANS, ROLL — "1/16 to 16 beats" (p53, p55), list p81.
const STRAIGHT_LADDER = [1 / 16, 1 / 8, 1 / 4, 1 / 2, 1, 2, 4, 8, 16];
// FLANGER, PHASER, FILTER — "1/16 to 64 beats" (p54), list p81.
const LONG_LADDER = [1 / 16, 1 / 8, 1 / 4, 1 / 2, 1, 2, 4, 8, 16, 32, 64];
// TRIPLET FILTER, TRIPLET ROLL — "1/12 to 12/3 beats" (p55, p56), list p82.
const TRIPLET_LADDER = [1 / 12, 1 / 6, 1 / 3, 2 / 3, 4 / 3, 8 / 3, 12 / 3];
// MOBIUS — "1/16 to 64 beats/-64 to -1/16 beats" (p56), list p82. The negative
// half is the oscillator falling rather than rising.
const MOBIUS_LADDER = [
  ...LONG_LADDER,
  -64, -32, -16, -8, -4, -2, -1, -1 / 2, -1 / 4, -1 / 8, -1 / 16,
];

/**
 * Beat/parameter values each effect steps through — manual p81-82, MY SETTINGS
 * "BEAT" setting values. REVERB's list is a reverberation level in percent, not
 * a beat fraction (manual p53).
 */
export const BEAT_FX_BEATS = {
  DELAY: QUARTER_LADDER,
  ECHO: QUARTER_LADDER,
  'PING PONG': QUARTER_LADDER,
  SPIRAL: QUARTER_LADDER,
  HELIX: STRAIGHT_LADDER,
  TRANS: STRAIGHT_LADDER,
  ROLL: STRAIGHT_LADDER,
  REVERB: [1, 10, 20, 30, 40, 50, 60, 70, 80, 90, 100],
  FLANGER: LONG_LADDER,
  PHASER: LONG_LADDER,
  FILTER: LONG_LADDER,
  'TRIPLET FILTER': TRIPLET_LADDER,
  'TRIPLET ROLL': TRIPLET_LADDER,
  MOBIUS: MOBIUS_LADDER,
};

/**
 * The value each effect is left on by the factory settings (the `*` in the
 * manual's lists, p81-82). The A9 remembers the beat per effect — that is what
 * STORE/LOAD BEAT FX SETTING saves (manual p79) — so switching effect restores
 * that effect's own beat rather than resetting to a shared one.
 */
export const BEAT_FX_DEFAULT_BEATS = {
  DELAY: 1,
  ECHO: 1,
  'PING PONG': 1,
  SPIRAL: 1,
  HELIX: 1,
  TRANS: 1,
  ROLL: 1,
  REVERB: 50,
  FLANGER: 4,
  PHASER: 4,
  FILTER: 4,
  'TRIPLET FILTER': 4 / 3,
  'TRIPLET ROLL': 1 / 3,
  MOBIUS: 4,
};

/**
 * The beat list the section boots on: DELAY is the first position of the
 * selector and 1/1 its factory beat (manual p52, p81).
 */
export const BEAT_FX_FRACTIONS = BEAT_FX_BEATS.DELAY;

/**
 * Per-effect parameter mapping — manual p52-56, the "BEAT FX types and
 * settings" table, one row per effect. Every field is one line of that table:
 *
 * - `description` — the Description cell.
 * - `time` — the TIME row, the range the TIME knob (and the X-PAD, p47 item 3)
 *   moves in: milliseconds, or a reverberation level in percent for REVERB.
 *   MOBIUS's range is signed, so its oscillator can fall as well as rise (p56).
 * - `beatRange` — the BEAT row, the range the BEAT buttons step through.
 *   REVERB's is a level in percent, MOBIUS's is signed.
 * - `beats` — whether that row is a beat fraction or a level.
 * - `levelDepth` — the LEVEL/DEPTH row in the manual's own words.
 * - `levelDepthRole` — the same row as a machine-readable role, so the audio
 *   rack and the tests act on it rather than matching prose. The roles are
 *   `balance`, `balance-and-feedback`, `balance-and-duty`, `overlay-ratio`,
 *   `effect-level` and `oscillator-volume`.
 * - `xpad` — the X-PAD row, what a slide on the pad moves.
 */
export const BEAT_FX_SPECS = {
  DELAY: {
    description: 'Outputs a delay sound once according to the beat.',
    time: { min: 1, max: 4000, unit: 'ms' },
    beatRange: { min: 1 / 16, max: 16 },
    levelDepth: 'balance between the original sound and the effect sound',
    levelDepthRole: 'balance',
    xpad: 'delay time',
    beats: 'fraction',
  },
  ECHO: {
    description: 'Outputs a delay sound several times while attenuating it according to the beat.',
    time: { min: 1, max: 4000, unit: 'ms' },
    beatRange: { min: 1 / 16, max: 16 },
    levelDepth: 'balance between the original sound and the effect sound',
    levelDepthRole: 'balance',
    xpad: 'delay time',
    beats: 'fraction',
  },
  'PING PONG': {
    description: 'Outputs a delay sound with different delay times for the left and right several times while attenuating it according to the beat, producing a stereo-like effect.',
    time: { min: 10, max: 4000, unit: 'ms' },
    beatRange: { min: 1 / 16, max: 16 },
    levelDepth: 'balance between the original sound and the effect sound',
    levelDepthRole: 'balance',
    xpad: 'delay time',
    beats: 'fraction',
  },
  SPIRAL: {
    description: 'Adds reverberation to the input sound.',
    time: { min: 10, max: 4000, unit: 'ms' },
    beatRange: { min: 1 / 16, max: 16 },
    levelDepth: 'balance between the original sound and the effect sound, and feedback',
    levelDepthRole: 'balance-and-feedback',
    xpad: 'delay time',
    beats: 'fraction',
  },
  HELIX: {
    description: 'Records the input sound, and outputs the recorded sound repeatedly according to the specified beat fraction.',
    time: { min: 10, max: 4000, unit: 'ms' },
    beatRange: { min: 1 / 16, max: 16 },
    levelDepth: 'ratio of sound overlay; all the way clockwise fixes the output sound',
    levelDepthRole: 'overlay-ratio',
    xpad: 'effect time',
    beats: 'fraction',
  },
  REVERB: {
    description: 'Adds reverberation to the input sound.',
    time: { min: 1, max: 100, unit: 'percent' },
    beatRange: { min: 1, max: 100, unit: 'percent' },
    levelDepth: 'balance between the original sound and the effect sound',
    levelDepthRole: 'balance',
    xpad: 'cut-off frequency for the filter',
    beats: 'level',
  },
  FLANGER: {
    description: 'Adds a cyclic flanger effect according to the beat.',
    time: { min: 10, max: 32000, unit: 'ms' },
    beatRange: { min: 1 / 16, max: 64 },
    levelDepth: 'effect level',
    levelDepthRole: 'effect-level',
    xpad: 'moving cycle of the effect',
    beats: 'fraction',
  },
  PHASER: {
    description: 'Adds a cyclic phaser effect according to the beat.',
    time: { min: 10, max: 32000, unit: 'ms' },
    beatRange: { min: 1 / 16, max: 64 },
    levelDepth: 'effect level',
    levelDepthRole: 'effect-level',
    xpad: 'moving cycle of the effect',
    beats: 'fraction',
  },
  FILTER: {
    description: 'Changes the cut-off frequency cyclically for the filter according to the beat.',
    time: { min: 10, max: 32000, unit: 'ms' },
    beatRange: { min: 1 / 16, max: 64 },
    levelDepth: 'effect level',
    levelDepthRole: 'effect-level',
    xpad: 'moving cycle of the effect',
    beats: 'fraction',
  },
  'TRIPLET FILTER': {
    description: 'Changes the cut-off frequency cyclically for the filter according to the beat (based on 3 beats).',
    time: { min: 10, max: 32000, unit: 'ms' },
    beatRange: { min: 1 / 12, max: 12 / 3 },
    levelDepth: 'effect level',
    levelDepthRole: 'effect-level',
    xpad: 'moving cycle of the effect',
    beats: 'fraction',
  },
  TRANS: {
    description: 'Cuts the sound cyclically according to the beat.',
    time: { min: 10, max: 16000, unit: 'ms' },
    beatRange: { min: 1 / 16, max: 16 },
    levelDepth: 'balance between the original sound and the effect sound, and duty',
    levelDepthRole: 'balance-and-duty',
    xpad: 'cut cycle',
    beats: 'fraction',
  },
  ROLL: {
    description: 'Records the input sound when the ON/OFF button is pressed, and outputs the recorded sound repeatedly according to the specified beat fraction.',
    time: { min: 10, max: 4000, unit: 'ms' },
    beatRange: { min: 1 / 16, max: 16 },
    levelDepth: 'balance between the original sound and the effect sound',
    levelDepthRole: 'balance',
    xpad: 'effect time',
    beats: 'fraction',
  },
  'TRIPLET ROLL': {
    description: 'Records the input sound when the ON/OFF button is pressed, and outputs the recorded sound repeatedly according to the specified beat fraction (based on 3 beats).',
    time: { min: 10, max: 4000, unit: 'ms' },
    beatRange: { min: 1 / 12, max: 12 / 3 },
    levelDepth: 'balance between the original sound and the effect sound',
    levelDepthRole: 'balance',
    xpad: 'effect time',
    beats: 'fraction',
  },
  MOBIUS: {
    description: 'Changes the frequency of the sounding oscillator to keep rising or falling in time with the beat.',
    time: { min: 10, max: 32000, unit: 'ms', signed: true },
    beatRange: { min: -64, max: 64, signed: true },
    levelDepth: 'volume of the oscillator',
    levelDepthRole: 'oscillator-volume',
    xpad: 'waveform of the oscillator',
    beats: 'fraction',
  },
};

/**
 * The effects whose LEVEL/DEPTH moves the dry path against the wet one, read
 * from the manual's own row for each effect (p52-56): a balance is what the
 * manual calls DELAY, ECHO, PING PONG, SPIRAL, REVERB, TRANS, ROLL and TRIPLET
 * ROLL. FLANGER, PHASER, FILTER and TRIPLET FILTER are "effect level", HELIX is
 * a "ratio of sound overlay" and MOBIUS is the "volume of the oscillator", so
 * for those the original sound stays at full and LEVEL/DEPTH scales the effect
 * instead. The rack reads this list rather than keeping one of its own, so a
 * unit cannot drift from the row it claims to implement.
 */
export const BEAT_FX_BALANCE_TYPES = BEAT_FX_TYPES.filter(
  (type) => BEAT_FX_SPECS[type].levelDepthRole.startsWith('balance'),
);

/**
 * LEVEL/DEPTH as a balance (X7 tuning): an equal-power crossfade, so the middle of the
 * knob is not a level dip the way a linear crossfade is (-6 dB at 12 o'clock). The
 * manual prints the role (p48 item 12) and no law; this is the model's approximation.
 */
export function beatFxBalanceGains(mix) {
  const m = Math.max(0, Math.min(1, Number(mix) || 0));
  return { dry: Math.cos((m * Math.PI) / 2), wet: Math.sin((m * Math.PI) / 2) };
}

/**
 * TRANS's LEVEL/DEPTH is "Balance between the original sound and the effect
 * sound, and duty" (manual p55) — the duty is the second job of that knob. The
 * manual prints no duty figures, so this is the model's law: the duty is the
 * fraction of the cut cycle the sound is left open, from the whole cycle at the
 * counterclockwise end, where the manual says the original sound comes out
 * (p48 item 12), down to a tenth of it at the clockwise end.
 */
export const TRANS_DUTY_RANGE = { min: 0.1, max: 1 };

export function transDuty(level) {
  const value = clamp(level, 0, 1);
  return TRANS_DUTY_RANGE.max - (TRANS_DUTY_RANGE.max - TRANS_DUTY_RANGE.min) * value;
}

/**
 * The DC offset that turns a sawtooth into a gate that is open for `duty` of
 * each cycle: the saw crosses zero once a cycle and the offset moves where.
 * This is the model's arithmetic, not the manual's — the manual prints the duty
 * as a role and no figures (p55).
 */
export function transGateOffset(level) {
  return 2 * transDuty(level) - 1;
}

/**
 * SPIRAL's LEVEL/DEPTH is "Balance between the original sound and the effect
 * sound, and feedback" (manual p53). The manual prints no feedback figure, so
 * the range is the model's: a single repeat at the counterclockwise end, a long
 * tail at the clockwise end.
 */
export const SPIRAL_FEEDBACK_RANGE = { min: 0.1, max: 0.85 };

export function spiralFeedback(level) {
  const value = clamp(level, 0, 1);
  return SPIRAL_FEEDBACK_RANGE.min + (SPIRAL_FEEDBACK_RANGE.max - SPIRAL_FEEDBACK_RANGE.min) * value;
}

/**
 * HELIX's LEVEL/DEPTH is the "ratio of sound overlay", and the manual's own note
 * on that row (p53) is that the knob changes the attenuation rate and that all
 * the way clockwise fixes the output sound. No figures are printed, so the
 * model's law is a repeat that decays at the counterclockwise end and holds at
 * the clockwise end; the overlay ratio itself is the wet gain the rack already
 * takes from the same knob.
 */
export const HELIX_OVERLAY_RANGE = { min: 0.2, max: 0.98 };

export function helixOverlayFeedback(level) {
  const value = clamp(level, 0, 1);
  return HELIX_OVERLAY_RANGE.min + (HELIX_OVERLAY_RANGE.max - HELIX_OVERLAY_RANGE.min) * value;
}

/**
 * MOBIUS's LEVEL/DEPTH is the "volume of the oscillator" (manual p56). The
 * manual prints no figure, so the model's law opens the oscillator from a
 * whisper to a half-gain layer beside the original sound.
 */
export const MOBIUS_LEVEL_RANGE = { min: 0.1, max: 0.6 };

export function mobiusOscillatorLevel(level) {
  const value = clamp(level, 0, 1);
  return MOBIUS_LEVEL_RANGE.min + (MOBIUS_LEVEL_RANGE.max - MOBIUS_LEVEL_RANGE.min) * value;
}

/**
 * The X-PAD slide (manual p47 item 3): touching the pad turns the effect on and
 * a slide "adjust[s] the time/quantitative parameter for the effect". The manual
 * prints what each effect's slide moves and no travel for the slide itself, so
 * the travel is the model's: half the effect time at the left edge of the pad,
 * one and a half at the right edge, and the middle of the pad on the beat's own
 * value.
 */
export const XPAD_TIME_SPAN = { min: 0.5, max: 1.5 };

/**
 * REVERB's X-PAD is the "Cut-off frequency for the filter" (manual p53). The
 * manual prints no corner for it, so the range is the model's: a dull tail at
 * the left edge of the pad to an open one at the right.
 */
export const REVERB_XPAD_CUTOFF_HZ = { min: 300, max: 15300 };

export function xpadFilterCutoffHz(position) {
  const value = clamp(position, 0, 1);
  return REVERB_XPAD_CUTOFF_HZ.min + (REVERB_XPAD_CUTOFF_HZ.max - REVERB_XPAD_CUTOFF_HZ.min) * value;
}

/**
 * MOBIUS's X-PAD is the "Waveform of the oscillator" (manual p56). The manual
 * does not list the waveforms, so this list is the model's: the four a browser's
 * oscillator can be, in rising order of edge.
 */
export const MOBIUS_XPAD_WAVEFORMS = ['sine', 'triangle', 'sawtooth', 'square'];

export function xpadWaveform(position) {
  const value = clamp(position, 0, 1);
  const index = Math.min(MOBIUS_XPAD_WAVEFORMS.length - 1, Math.floor(value * MOBIUS_XPAD_WAVEFORMS.length));
  return MOBIUS_XPAD_WAVEFORMS[index];
}

/**
 * CH SELECT buttons — manual p47 item 10, "Selects a channel to apply a Beat FX
 * to", with the six buttons printed 1, 2, 3, 4, MIC, MASTER. The manual prints
 * the function and no factory position, so MASTER as the boot position is the
 * model's choice.
 */
export const CHANNEL_BEAT_FX = ['CH1', 'CH2', 'CH3', 'CH4', 'MIC', 'MASTER'];

/**
 * The four CH SELECT positions that address one channel, in order (manual p47
 * item 10). Footnote 1 on p56 is scoped to these four; MASTER and MIC are not
 * channels of the mixer's own strip.
 */
export const BEAT_FX_CHANNEL_SELECTS = ['CH1', 'CH2', 'CH3', 'CH4'];

/**
 * CH SELECT's crossfader sides (manual p47 item 10; MIDI chart R26 prints 1, 2, 3, 4,
 * MIC, CF.A, CF.B, MST): the effect is applied to every channel the CROSS FADER ASSIGN
 * switch puts on that side, tapped the way a single channel is (p56 footnotes 1-2).
 */
export const BEAT_FX_CROSSFADER_SELECTS = ['CF.A', 'CF.B'];

/** Every CH SELECT position the section accepts. */
export const BEAT_FX_SELECTS = [...CHANNEL_BEAT_FX, ...BEAT_FX_CROSSFADER_SELECTS];

/**
 * Where the effect's send taps, per kind of CH SELECT position (manual p47 item
 * 10 and the two footnotes printed under the effect table on p56, verbatim):
 *
 *   1 "If the [CH SELECT] button is set to [1] to [4], you can't monitor the
 *     effect sound, even if you press the [CUE A] or [CUE B] button for the
 *     relevant channel."
 *   2 "Only the effect sound remains if you set the channel fader to the [0]
 *     position to cut the input sound."
 *
 * Read together the two footnotes fix the effect as a send/return around the
 * selected path, not an insert across the master sum:
 *
 *  - Footnote 2 says the effect still has sound with the fader at [0], so the
 *    send taps the channel *before* its fader. A tap after the fader would carry
 *    nothing there and the effect would be cut along with the input sound.
 *  - Footnote 1 says the channel's CUE A / CUE B cannot monitor the effect, and
 *    the cue bus is post-EQ and pre-fader (manual p25 items 6-7) — the same node
 *    the send taps. The cue therefore hears the channel and never the effect,
 *    whose return joins the master sum on the far side of that tap.
 *
 * A channel position is the case both footnotes describe: the send leaves that
 * channel after its EQ/ISO and SOUND COLOR FX and before its fader.
 */
export const BEAT_FX_TAP = {
  /** The selected channel's own path: post-EQ, post SOUND COLOR FX, pre-fader. */
  CHANNEL: 'channel-post-eq-pre-fader',
  /** The master sum, which is already past every channel fader and the crossfader. */
  MASTER: 'master-sum',
  /** The microphone's own path: past its LEVEL, low cut, EQ, MIC FX and reverb (p34-35). */
  MIC: 'mic-post-fx',
};

/**
 * Where the effect's return joins: the master sum, which is what the master
 * output, the booth feed and the cue's master monitor (CUE A MASTER / CUE B
 * MASTER, manual p32) all carry. The manual prints the return's destination and
 * no return level, so the graph feeds it at unity.
 */
export const BEAT_FX_RETURN = 'master-sum';

/**
 * The routing of one CH SELECT position, as the footnotes on p56 describe it.
 *
 *  - `channelIndex` — the channel the send taps (0-3), or null when the position
 *    is MASTER or MIC.
 *  - `tap` — what the send taps, from BEAT_FX_TAP.
 *  - `returnTo` — where the return joins, from BEAT_FX_RETURN.
 *  - `tapPreFader` — footnote 2's law: true where the send sits ahead of the
 *    fader, so the effect survives the fader at [0] and the original sound is
 *    what the fader cuts.
 *  - `cueHearsEffect` — footnote 1's law: false for [1] to [4], which is the
 *    case the footnote prints. MASTER is the one position where the cue does
 *    hear the effect, because the footnote is scoped to [1] to [4] and the cue's
 *    master monitor send leaves the master past the return (manual p32). MIC has
 *    no CUE button of its own, so the footnote has nothing to apply to it.
 */
export function beatFxRouting(channel = 'MASTER') {
  const selected = BEAT_FX_SELECTS.includes(channel) ? channel : 'MASTER';
  const index = BEAT_FX_CHANNEL_SELECTS.indexOf(selected);
  const channelIndex = index === -1 ? null : index;
  if (BEAT_FX_CROSSFADER_SELECTS.includes(selected)) {
    return {
      channel: selected,
      channelIndex: null,
      side: selected === 'CF.A' ? 'A' : 'B',
      tap: BEAT_FX_TAP.CHANNEL,
      returnTo: BEAT_FX_RETURN,
      tapPreFader: true,
      cueHearsEffect: false,
    };
  }
  return {
    side: null,
    channel: selected,
    channelIndex,
    tap: channelIndex === null
      ? (selected === 'MIC' ? BEAT_FX_TAP.MIC : BEAT_FX_TAP.MASTER)
      : BEAT_FX_TAP.CHANNEL,
    returnTo: BEAT_FX_RETURN,
    tapPreFader: channelIndex !== null,
    cueHearsEffect: selected === 'MASTER',
  };
}

/**
 * FX FREQUENCY (LOW, MID, HI) — manual p48 item 8, "Selects the range
 * ([LOW]/[MID]/[HI]) to apply Beat FX to". Each button is an independent
 * ON/OFF and the factory setting is ON for all three (manual p81-82, FX
 * FREQUENCY HI/MID/LOW "OFF, ON*").
 */
export const FX_FREQUENCY_BANDS = ['LOW', 'MID', 'HI'];

/**
 * Where the three FX FREQUENCY bands part. The manual prints the buttons and
 * what they select (p48 item 8) and no corner for the split, so these three
 * corners are the model's figures, chosen where a DJ mixer's tone bands usually
 * part. `BeatFxRack` reads them.
 */
export const FX_FREQUENCY_SPLIT_HZ = { low: 250, mid: 1000, high: 4000 };

/**
 * The two BPM measuring methods shown on the screen (manual p48 item 7):
 * AUTO measures the BPM of the input sound automatically, TAP sets it by hand
 * with the TAP button. AUTO is set automatically when the unit is turned on.
 */
export const BPM_MODES = ['AUTO', 'TAP'];

/**
 * BEAT FX QUANTIZE (manual p79, MY SETTINGS): OFF or ON, factory ON. It is its own
 * menu item and is not part of STORE/LOAD BEAT FX SETTING, which carries the beat
 * and the FX FREQUENCY of every effect.
 */
export const BEAT_FX_QUANTIZE_DEFAULT = true;

/**
 * FX FREQUENCY HI, MID and LOW (manual p81, p82): each OFF or ON, factory ON for
 * every effect. The three are stored with the beats by STORE BEAT FX SETTING.
 */
export const FX_FREQUENCY_DEFAULT = true;

/**
 * The AUTO measuring range (manual p48 item 7): "AUTO measures the BPM of the
 * input sound automatically over a measuring range of 70 to 180". A value
 * outside the window cannot be measured, which is what makes the BPM value
 * blink on the screen (manual p49).
 */
export const AUTO_BPM_RANGE = { min: 70, max: 180 };

/**
 * QUANTIZE (manual p47 item 6, p49). The button turns it on and off, and the
 * screen prints three states for it: "Lights up in red: QUANTIZE is turned on",
 * "Lights up in gray: QUANTIZE is turned on but the unit isn't receiving the
 * GRID information", "Not displayed: QUANTIZE is turned off" — the three
 * `BeatFx.quantizeState` carries. What the grid buys is timing: the effect is
 * applied in time with the beat, so while the unit is receiving GRID information
 * the effect's moving units start on the beat instead of free-running.
 *
 * `beatPhase` is how far into its current beat the player feeding the grid is,
 * 0..1 — the deck's own phase reading (CDJ-3000 manual p.22, `Deck.phase`) — and
 * `bpm` is the tempo the section is timed against, the same BPM `effectSeconds`
 * uses (manual p48 item 7). The result is the seconds from now to the next beat:
 * the offset a moving unit is started with so its cycle begins on the grid.
 *
 * Without the grid — QUANTIZE off, or on with nothing arriving, which the manual
 * lists as the player being off air, scratching or playing in reverse (p49) —
 * the offset is 0: the unit starts now and free-runs, which is what the gray
 * screen state means.
 */
export function quantizeOffsetSeconds(beatPhase, { bpm = null, quantizeGrid = true } = {}) {
  if (!quantizeGrid) return 0;
  const beat = 60 / Number(bpm);
  if (!Number.isFinite(beat) || beat <= 0) return 0;
  const phase = ((Number(beatPhase) % 1) + 1) % 1;
  // Already on the beat: starting now is starting on the grid, so there is
  // nothing to wait for. One millisecond of a 120 BPM beat is a phase of 0.002.
  if (phase < QUANTIZE_PHASE_EPSILON) return 0;
  return beat * (1 - phase);
}

/** How close to the beat counts as on it: the model's figure, a millisecond at 120 BPM. */
const QUANTIZE_PHASE_EPSILON = 0.002;

/** How many taps the BPM average keeps (manual p51: more than two taps). */
const TAP_WINDOW = 8;

export class BeatFx {
  constructor({ bpm = 120 } = {}) {
    // The BPM is whichever source the AUTO/TAP button selects. `measuredBpm` is
    // the auto-measured input tempo, `tappedBpm` the value the TAP button set.
    this.bpmMode = 'AUTO';
    this.measuredBpm = bpm;
    this.tappedBpm = bpm;
    this.autoMeasured = false; // true once AUTO has measured a value in range
    this.taps = [];
    this.type = 'DELAY';
    // The beat is remembered per effect, which is what the manual's MY SETTINGS
    // table stores per effect (p81-82).
    this.beatsByType = { ...BEAT_FX_DEFAULT_BEATS };
    // TIME knob override: null means the effect time follows the beat, a number
    // is the millisecond value the knob was left on (manual p48 item 11, p52-56).
    this.timeMillis = null;
    // QUANTIZE / UTILITY button (manual p47 item 5) and its MY SETTINGS factory
    // value ON (p79). The screen shows red, gray or nothing (p49).
    this.quantize = BEAT_FX_QUANTIZE_DEFAULT;
    this.quantizeGrid = true; // whether grid information is arriving (p49)
    this.level = 0.5;   // LEVEL/DEPTH knob
    // The X-PAD's quantitative parameter, the DEPTH knob. The manual prints the
    // X-PAD's target per effect (p52-56) and no travel for the slide, so this
    // amount is the model's: it is what the rack scales the moving units' sweep
    // with. LEVEL/DEPTH's own jobs are separate — see `mix` and the rack.
    this.depth = 0.5;
    this.active = false;
    this.channel = 'MASTER';
    this.crossfaderBpm = null; // when the tap/auto source is the crossfader
    this.frequencyBands = { low: FX_FREQUENCY_DEFAULT, mid: FX_FREQUENCY_DEFAULT, hi: FX_FREQUENCY_DEFAULT };
    // STORE BEAT FX SETTING (manual p81, p82) writes this and LOAD STORED BEAT FX
    // SETTING (p79) reads it; nothing has been stored on a fresh unit, so LOAD
    // calls up the factory values until STORE runs.
    this.storedSetting = null;
    this.xpadTouched = false;
    this.xpadPosition = 0.5;
  }

  /** The BPM the effect is timed against, from whichever measuring method is on. */
  get bpm() {
    return this.bpmMode === 'TAP' ? this.tappedBpm : this.measuredBpm;
  }

  set bpm(value) {
    this.setMeasuredBpm(value);
  }

  /**
   * The input tempo the unit measured (manual p48 item 7). AUTO only measures
   * 70 to 180 BPM, so a value outside that window is not a measurement: the
   * screen blinks (p49) and the last measurable value keeps the effect in time.
   */
  setMeasuredBpm(bpm) {
    const value = Number(bpm);
    if (!Number.isFinite(value)) return this.measuredBpm;
    this.autoMeasured = value >= AUTO_BPM_RANGE.min && value <= AUTO_BPM_RANGE.max;
    if (this.autoMeasured) this.measuredBpm = value;
    return this.measuredBpm;
  }

  /** AUTO/TAP button (manual p48 item 7). */
  /** AUTO has no input sound to measure (manual p49): keep the last value and blink. */
  setUnmeasured() {
    this.autoMeasured = false;
    return this.measuredBpm;
  }

  setBpmMode(mode) {
    const named = String(mode).toUpperCase();
    if (BPM_MODES.includes(named)) this.bpmMode = named;
    return this.bpmMode;
  }

  toggleBpmMode() {
    return this.setBpmMode(this.bpmMode === 'AUTO' ? 'TAP' : 'AUTO');
  }

  get tapCount() {
    return this.taps.length;
  }

  /**
   * TAP button (manual p51 item 1). Tapping more than twice sets the BPM from
   * the average interval between the taps and puts the beat fraction on 1/1, so
   * one beat becomes the effect time. The deck's own `TapTempo` in
   * `src/core/beatgrid.js` takes the median interval to shrug off a stray tap;
   * the A9's manual names the average, so the mixer uses the mean.
   */
  tapTempo(timeSeconds) {
    const now = Number(timeSeconds);
    if (!Number.isFinite(now)) return null;
    const last = this.taps[this.taps.length - 1];
    // A tap that arrives more than two beats after the last one starts a new
    // measurement rather than averaging across the pause.
    if (last !== undefined && now - last > (60 / AUTO_BPM_RANGE.min) * 2) this.taps = [];
    this.taps.push(now);
    if (this.taps.length > TAP_WINDOW + 1) this.taps.shift();
    if (this.taps.length < 3) return null;
    const intervals = [];
    for (let i = 1; i < this.taps.length; i += 1) intervals.push(this.taps[i] - this.taps[i - 1]);
    const average = intervals.reduce((total, interval) => total + interval, 0) / intervals.length;
    if (!(average > 0)) return null;
    return this.setTappedBpm(60 / average);
  }

  /**
   * Setting the BPM with the TIME knob (manual p51): "You can also set the BPM
   * manually by turning the [TIME] knob while pressing the [TAP] button." The
   * knob's time is then the length of one beat, so the BPM is 60 / time. The
   * manual prints the 70 to 180 window for AUTO only (p48 item 7); holding a
   * manual value to the same window is the model's rule, and it is the rule the
   * TAP button already follows, so the two manual methods cannot disagree.
   */
  setBpmFromTimeKnob(ms) {
    const value = Number(ms);
    if (!Number.isFinite(value) || value <= 0) return null;
    return this.setTappedBpm(60000 / value);
  }

  /**
   * Turning the [TIME] knob, or pressing the [BEAT] buttons, while the [TAP]
   * button is held sets the BPM in increments of 0.1 (manual p51). The rounding
   * is the manual's increment, and it keeps a run of nudges from drifting on
   * binary fractions.
   */
  nudgeBpm(steps = 1) {
    const step = Number(steps);
    if (!Number.isFinite(step)) return null;
    return this.setTappedBpm(Math.round((this.tappedBpm + step * 0.1) * 10) / 10);
  }

  /**
   * The TAP method's own setter, shared by the TAP button, the TIME knob and the
   * nudges: a manual BPM switches the method to TAP and puts the beat fraction
   * on 1/1, because the manual's rule is that one beat becomes the effect time
   * (p51). The triplet effects have no 1/1 in their ladder, so they keep the
   * beat they were left on.
   */
  setTappedBpm(bpm) {
    const value = Number(bpm);
    if (!Number.isFinite(value)) return null;
    if (value < AUTO_BPM_RANGE.min || value > AUTO_BPM_RANGE.max) return null;
    this.tappedBpm = value;
    this.bpmMode = 'TAP';
    if (this.fractions.includes(1)) this.beatsByType[this.type] = 1;
    return value;
  }

  clearTaps() {
    this.taps = [];
  }

  /**
   * TIME knob (manual p48 item 11, p52-56): sets the effect time directly. Each
   * effect prints its own range, so the value is clamped into that range, and
   * MOBIUS's range is signed so its oscillator can run either way (p56). REVERB's
   * "TIME" is a reverberation level in percent rather than a time (p53), so there
   * the knob moves the same parameter the BEAT buttons do.
   */
  setTimeMillis(ms) {
    const spec = this.spec?.time;
    const value = Number(ms);
    if (!spec || !Number.isFinite(value)) return this.timeMillis;
    if (spec.unit === 'percent') {
      this.timeMillis = null;
      this.beatsByType[this.type] = clamp(Math.round(value), spec.min, spec.max);
      return this.beatsByType[this.type];
    }
    const magnitude = clamp(Math.abs(value), spec.min, spec.max);
    this.timeMillis = spec.signed === true && value < 0 ? -magnitude : magnitude;
    return this.timeMillis;
  }

  /**
   * What the TIME knob reads: milliseconds, or REVERB's reverberation level in
   * percent (manual p53). With no TIME value set it is the beat's own time.
   */
  get timeValue() {
    if (this.spec?.time.unit === 'percent') return this.fraction;
    return this.timeMillis === null ? this.effectMillis : this.timeMillis;
  }

  /** Hand the effect time back to the beat fraction. */
  clearTime() {
    this.timeMillis = null;
    return this.timeMillis;
  }

  get timeSeconds() {
    return this.timeMillis === null ? null : this.timeMillis / 1000;
  }

  /** QUANTIZE/UTILITY (WAKE UP) button (manual p47 item 5, factory ON on p79). */
  setQuantize(on) {
    this.quantize = Boolean(on);
    return this.quantize;
  }

  /**
   * Whether the unit is receiving grid information from the players (manual
   * p49). The engine sets this from the selected player's playback status, and
   * while it is true the rack's moving units are started on the beat
   * (`quantizeOffsetSeconds`); while it is false they free-run and the screen
   * shows the gray state.
   */
  setQuantizeGrid(on) {
    this.quantizeGrid = Boolean(on);
    return this.quantizeGrid;
  }

  /** The screen's QUANTIZE element: red, gray, or not displayed (manual p49). */
  get quantizeState() {
    if (!this.quantize) return 'off';
    return this.quantizeGrid ? 'locked' : 'unavailable';
  }

  /** The BPM readout blinks when AUTO cannot measure the input (manual p49). */
  get bpmBlinking() {
    return this.bpmMode === 'AUTO' && !this.autoMeasured;
  }

  /**
   * A channel's Beat FX indicator (manual p25, p35): it lights on the channel
   * the CH SELECT button picked and blinks while Beat FX is applied to it.
   */
  indicator(channel = this.channel) {
    if (this.channel !== channel) return 'off';
    return this.mix > 0 ? 'blink' : 'on';
  }

  get spec() {
    return BEAT_FX_SPECS[this.type];
  }

  /** The beat/parameter list the BEAT buttons step for the selected effect. */
  get fractions() {
    return BEAT_FX_BEATS[this.type];
  }

  get fraction() {
    return this.beatsByType[this.type];
  }

  /** What LEVEL/DEPTH does for the selected effect (manual p52-56). */
  get levelDepthRole() {
    return this.spec ? this.spec.levelDepthRole : null;
  }

  /**
   * Effect time in seconds — one beat fraction at the measured BPM. REVERB's
   * BEAT row is a reverberation level in percent rather than a beat (manual
   * p53), so it has no beat-derived time and this reads 0: REVERB's own path is
   * a reverb whose length is fixed, and its parameter is the level the TIME knob
   * and the BEAT buttons carry. The TIME knob overrides the beat with a
   * millisecond value of its own for every effect that has a time (manual p48
   * item 11, p52-56), and MOBIUS keeps the sign, which is what makes its
   * oscillator fall.
   */
  get effectSeconds() {
    if (this.timeMillis !== null) return this.timeMillis / 1000;
    if (this.spec?.beats === 'level') return 0;
    return (60 / this.bpm) * this.fraction;
  }

  get effectMillis() {
    return this.effectSeconds * 1000;
  }

  /** MOBIUS runs its cycle in both directions; the sign of the beat sets which. */
  get direction() {
    return this.effectSeconds < 0 ? -1 : 1;
  }

  cycleFraction(direction = 1) {
    const list = this.fractions;
    const index = list.indexOf(this.fraction);
    const next = list[(index + direction + list.length) % list.length];
    this.beatsByType[this.type] = next;
    // The BEAT buttons re-derive the effect time, so a TIME knob value no longer
    // applies (manual p48 items 4 and 11 both write the same time).
    this.clearTime();
    return next;
  }

  setFraction(fraction) {
    if (this.fractions.includes(fraction)) this.beatsByType[this.type] = fraction;
    this.clearTime();
    return this.fraction;
  }

  cycleType(direction = 1) {
    const index = BEAT_FX_TYPES.indexOf(this.type);
    this.type = BEAT_FX_TYPES[(index + direction + BEAT_FX_TYPES.length) % BEAT_FX_TYPES.length];
    // Each effect prints its own TIME range, so the previous effect's value is
    // not a value for this one (manual p52-56).
    this.clearTime();
    return this.type;
  }

  /**
   * CH SELECT (manual p47 item 10): which path the effect is applied to — one of
   * the four channels, the microphone, or the master sum. The effect itself is a
   * send/return around that path, so this picks the send and not an insert;
   * `beatFxRouting` holds what each position means (manual p56 footnotes 1-2).
   */
  setChannel(channel) {
    if (!BEAT_FX_SELECTS.includes(channel)) return this.channel;
    this.channel = channel;
    return this.channel;
  }

  /** FX FREQUENCY button: turn one band of the effect path on or off. */
  setFrequencyBand(band, on) {
    const key = String(band).toLowerCase();
    if (!FX_FREQUENCY_BANDS.some((name) => name.toLowerCase() === key)) return null;
    this.frequencyBands[key] = Boolean(on);
    return this.frequencyBands[key];
  }

  toggleFrequencyBand(band) {
    const key = String(band).toLowerCase();
    if (!FX_FREQUENCY_BANDS.some((name) => name.toLowerCase() === key)) return null;
    return this.setFrequencyBand(key, !this.frequencyBands[key]);
  }

  /** True while every band is open, i.e. the effect is unfiltered. */
  get fullBandwidth() {
    return FX_FREQUENCY_BANDS.every((band) => this.frequencyBands[band.toLowerCase()]);
  }

  /**
   * The factory state of the section: the beat each effect is left on and the
   * three FX FREQUENCY bands open, with BEAT FX QUANTIZE on (manual p79, p81,
   * p82). LOAD STORED BEAT FX SETTING calls this up while nothing has been stored.
   */
  get factorySetting() {
    return {
      beats: { ...BEAT_FX_DEFAULT_BEATS },
      bands: Object.fromEntries(FX_FREQUENCY_BANDS.map((band) => [band.toLowerCase(), FX_FREQUENCY_DEFAULT])),
      quantize: BEAT_FX_QUANTIZE_DEFAULT,
    };
  }

  /** Which setting the section is running: the stored one, or the factory one. */
  get settingSource() {
    return this.storedSetting ? 'stored' : 'factory';
  }

  /**
   * STORE BEAT FX SETTING (manual p81, p82): captures the beat and the FX
   * FREQUENCY of every effect as one stored setting, which is what LOAD STORED
   * BEAT FX SETTING calls up.
   */
  storeSetting() {
    this.storedSetting = {
      beats: { ...this.beatsByType },
      bands: { ...this.frequencyBands },
    };
    return this.storedSetting;
  }

  /**
   * LOAD STORED BEAT FX SETTING (manual p79): hands the section the stored beats
   * and bands, or the factory ones when nothing has been stored. The loaded beat
   * owns the effect time again, so a TIME knob value does not survive it. BEAT FX
   * QUANTIZE is left where it is: the manual lists it as its own MY SETTINGS item
   * (p79) rather than as part of the stored Beat FX setting.
   */
  loadSetting() {
    const setting = this.storedSetting || this.factorySetting;
    this.beatsByType = { ...setting.beats };
    this.frequencyBands = { ...setting.bands };
    this.clearTime();
    return setting;
  }

  /**
   * LEVEL/DEPTH knob (manual p48 item 12). Turning it all the way
   * counterclockwise outputs the original sound, which is why a level of 0
   * leaves the dry path alone whatever the effect's role is.
   */
  setLevel(level) {
    this.level = clamp(level, 0, 1);
    return this.level;
  }

  /** The X-PAD's quantitative parameter, the DEPTH knob (manual p47 item 3). */
  setDepth(depth) {
    this.depth = clamp(depth, 0, 1);
    return this.depth;
  }

  /** X-PAD: touch turns the effect on, release turns it off (manual p47 item 3). */
  touchXpad() {
    this.xpadTouched = true;
    return this.xpadTouched;
  }

  releaseXpad() {
    this.xpadTouched = false;
    return this.xpadTouched;
  }

  /** X-PAD slide: 0..1 across the pad, driving the selected effect's parameter. */
  setXpad(position) {
    this.xpadPosition = clamp(position, 0, 1);
    return this.xpadPosition;
  }

  /** What the X-PAD is moving for the selected effect (manual p52-56). */
  get xpadTarget() {
    return this.spec ? this.spec.xpad : null;
  }

  /**
   * True for the effects whose X-PAD moves the effect time rather than a tone:
   * the manual's rows for delay time, effect time, moving cycle and cut cycle
   * (p52-56) are the same parameter the TIME knob writes.
   */
  get xpadMovesTime() {
    return this.xpadTarget === 'delay time'
      || this.xpadTarget === 'effect time'
      || this.xpadTarget === 'moving cycle of the effect'
      || this.xpadTarget === 'cut cycle';
  }

  /**
   * A slide on the X-PAD runs the effect time shorter to the left and longer to
   * the right, which is the same parameter the TIME knob moves (manual p47 item
   * 3, p52-56). The travel is the model's (XPAD_TIME_SPAN) — the manual prints
   * the target of the slide and no range. Effects whose X-PAD moves a tone or a
   * waveform keep their beat.
   */
  get xpadEffectSeconds() {
    if (!this.xpadTouched || !this.xpadMovesTime) return this.effectSeconds;
    return this.effectSeconds * (XPAD_TIME_SPAN.min + this.xpadPosition * (XPAD_TIME_SPAN.max - XPAD_TIME_SPAN.min));
  }

  toggle() {
    this.active = !this.active;
    return this.active;
  }

  /**
   * How much of the effect the return carries, from LEVEL/DEPTH and the ON/OFF
   * state (manual p48 items 12-13). The original sound is not in here: in a
   * send/return it is the channel's own path, and LEVEL/DEPTH's balance job on it
   * is `Mixer.beatFxBalance` (manual p52-56).
   */
  get mix() {
    return this.active || this.xpadTouched ? this.level : 0;
  }

  /**
   * ROLL / TRIPLET ROLL / HELIX capture length, in seconds of audio. The
   * recorded slice is one beat fraction long, so a negative MOBIUS cycle has no
   * length and reports the magnitude. A level-typed effect records nothing.
   */
  get captureSeconds() {
    return Math.abs(this.effectSeconds);
  }
}

/**
 * SOUND COLOR FX — one effect for the whole mixer, selected with the SOUND
 * COLOR FX buttons, adjusted per channel with the COLOR knob and globally with
 * the PARAMETER knob (manual p38). The COLOR knob is centre-detented:
 * anti-clockwise and clockwise are the two directions of the selected effect
 * and dead centre is fully bypassed. With CENTER LOCK on, the knob catches at
 * the centre position (manual p38 items 1-2). The manual gives the knob's two
 * directions and prints nothing about the centre itself, so "dead centre is the
 * bypass" is the model's reading of the detent.
 *
 * Six types, in the order the buttons are printed — manual p40-41,
 * "Sound Color FX types and settings".
 */
export const SOUND_COLOR_FX = ['SPACE', 'DUB ECHO', 'SWEEP', 'NOISE', 'CRUSH', 'FILTER'];

/**
 * The manual's Sound Color FX table (p40-41) as data: what each effect is, what
 * the COLOR knob does in each direction and what the PARAMETER knob is. The
 * strings are the manual's own rows. NOISE is the one effect whose table also
 * gives the channel's EQ/ISO (HI, MID, LOW) knobs a role, "Noise quality".
 */
export const SOUND_COLOR_FX_SPECS = {
  SPACE: {
    description: 'Adds reverberation.',
    colorCcw: 'adds reverberation to the middle frequency range and low frequency range',
    colorCw: 'adds reverberation to the middle frequency range and high frequency range',
    parameter: 'Feedback',
  },
  'DUB ECHO': {
    description: 'Adds reverberating echo by outputting the sounds slightly delayed from the original sound several times and attenuating them.',
    colorCcw: 'adds reverberating echo to the middle frequency range',
    colorCw: 'adds reverberating echo to the high frequency range',
    parameter: 'Feedback',
  },
  SWEEP: {
    description: 'Adds a notch filter effect or a bandpass filter effect.',
    colorCcw: 'gradually increases the bandwidth of the notch filter',
    colorCw: 'gradually narrows the bandwidth of the bandpass filter',
    parameter: 'Center frequency of the filter',
  },
  NOISE: {
    description: 'Outputs filtered white noise mixed with the sound of the channel.',
    colorCcw: 'lowers the cut-off frequency for the filter which passes white noise through',
    colorCw: 'raises the cut-off frequency for the filter which passes white noise through',
    parameter: 'Volume of the noise',
    eqIso: 'Noise quality',
  },
  CRUSH: {
    description: 'Outputs a \u2018crushed\u2019 version of the original sound.',
    colorCcw: 'outputs the crush sound',
    colorCw: 'passes the crush sound through the high-pass filter',
    parameter: 'Crush effect',
  },
  FILTER: {
    description: 'Outputs filtered sound.',
    colorCcw: 'lowers the cut-off frequency of the low-pass filter',
    colorCw: 'raises the cut-off frequency of the high-pass filter',
    parameter: 'Resonance',
  },
};

/**
 * The numeric laws of the six Sound Color FX. The manual's table (p40-41)
 * prints each knob's role and no figure at all — no cut-off, no bandwidth, no
 * delay time, no bit depth, no feedback ceiling — so every number below is the
 * model's, chosen to sit in the range the role describes. They live here so the
 * tests can hold them; `SoundColorFx` in `src/audio/effects.js` reads them.
 */
export const SOUND_COLOR_FX_RANGES = {
  // The low-pass corner falls and the high-pass corner rises across the audible
  // band; PARAMETER is the resonance, which Web Audio reads in dB for those two
  // modes, so the knob arrives as 1 dB to 6 dB. Model's figures.
  // X7 tuning: the low-pass stops at 40 Hz (the sub still rumbles at the end stop,
  // as on the DJM) and the high-pass at 12 kHz; the resonant stage of the 4-pole
  // filter runs from a flat Butterworth (2.3 dB) to a 10 dB peak. Model's figures.
  FILTER: { cutoffHz: { min: 20, max: 20000 }, lowpassMinHz: 40, highpassMaxHz: 12000, resonanceDb: { min: 2.3, max: 10 } },
  // A crusher's usual bit depth, and a high-pass corner that clears the low end
  // as the knob goes clockwise. Model's figures.
  CRUSH: { bits: { min: 2, max: 16 }, highpassHz: { min: 200, max: 6200 } },
  // A band of white noise around 1.2 kHz, four octaves either way on the COLOR
  // knob. Model's figures.
  NOISE: { centerHz: 1200, octaves: 4 },
  // The centre frequency's travel and the bandwidth of the two modes: the notch
  // widens counter-clockwise, the band-pass narrows clockwise. Model's figures.
  SWEEP: {
    centerHz: { min: 120, max: 12120 },
    q: { notch: { min: 0.7, max: 4.7 }, bandpass: { min: 0.7, max: 12.7 } },
  },
  // The delay time the COLOR knob moves, the tone each direction puts the echo
  // in, and the feedback ceiling PARAMETER reaches. Model's figures.
  'DUB ECHO': { seconds: { min: 0.125, max: 1.125 }, toneHz: { mid: 1200, high: 6000 }, feedbackMax: 0.95 },
  // The tone of the tail in each direction and the feedback ceiling. Model's
  // figures.
  SPACE: { toneHz: { low: 400, high: 4000 }, feedbackMax: 0.6 },
};

/** The channel EQ/ISO knobs' travel, -26 dB to +6 dB (manual p25, p90). */
export const CHANNEL_EQ_DB = { min: -26, max: 6 };

/**
 * How far a full EQ/ISO tilt moves the noise band — the model's figure (p41):
 * the two knobs' whole -26 to +6 dB swing is two octaves either way. The corner
 * is a law and not a claim about a filter: Web Audio holds a biquad's frequency
 * under Nyquist whatever it is handed.
 */
const NOISE_EQ_TILT_OCTAVES = 2;

/**
 * NOISE's third knob role: the manual's table gives the channel's EQ/ISO (HI,
 * MID, LOW) knobs "Noise quality" (p41), so they shape the noise the effect
 * generates and not only the channel sound that feeds it. The manual prints no
 * figures for it, so the model's law is: HI against LOW tilts the noise band's
 * corner by up to two octaves either way across the knobs' own -26 to +6 dB
 * travel (p25, p90), and MID scales the band's Q. With the knobs centred — or
 * with no EQ handed in at all — both terms are neutral, so the noise is the
 * plain band-pass it is without them.
 */
export function noiseQuality(cutoffHz, eq = {}) {
  const high = clamp(eq.high ?? 0, CHANNEL_EQ_DB.min, CHANNEL_EQ_DB.max);
  const low = clamp(eq.low ?? 0, CHANNEL_EQ_DB.min, CHANNEL_EQ_DB.max);
  const mid = clamp(eq.mid ?? 0, CHANNEL_EQ_DB.min, CHANNEL_EQ_DB.max);
  const span = CHANNEL_EQ_DB.max - CHANNEL_EQ_DB.min;
  return {
    cutoffHz: cutoffHz * Math.pow(2, ((high - low) / span) * NOISE_EQ_TILT_OCTAVES),
    q: Math.pow(2, mid / 16),
  };
}

/**
 * The COLOR and PARAMETER mapping of each Sound Color FX, as the manual
 * describes it (p40-41). `parameter` is the shared PARAMETER knob, 0..1, and
 * `value` is the channel's centre-detented COLOR knob, -1..1. `eq` is the
 * channel's EQ/ISO (HI, MID, LOW) in dB, which the manual gives NOISE as a
 * third role; it is optional because only that effect has one.
 *
 * Every figure the mapping works with is in SOUND_COLOR_FX_RANGES above, so the
 * law and its numbers are in one place the tests can read.
 */
/** A frequency `amount` (0..1) of the way from `from` to `to`, in equal octaves. */
function logSweep(from, to, amount) {
  return from * Math.pow(to / from, amount);
}

export function soundColorParameters(type, value, parameter = 0.5, eq = {}) {
  const amount = clamp(Math.abs(value), 0, 1);
  const direction = value === 0 ? 0 : Math.sign(value);
  const knob = clamp(parameter, 0, 1);
  switch (type) {
    case 'FILTER': {
      const { cutoffHz, resonanceDb } = SOUND_COLOR_FX_RANGES.FILTER;
      // CCW lowers the cut-off frequency of a low-pass filter, CW raises the
      // cut-off frequency of a high-pass filter; PARAMETER is the resonance.
      // The corner moves in octaves, not in hertz: the audible band is ten octaves
      // and a linear sweep spends the bottom six of them (20 Hz to 1.3 kHz, where
      // the kick and the bass line live) in the first 6% of the knob's travel.
      return {
        mode: direction >= 0 ? 'highpass' : 'lowpass',
        amount,
        cutoffHz: direction >= 0
          ? logSweep(cutoffHz.min, SOUND_COLOR_FX_RANGES.FILTER.highpassMaxHz, amount)
          : logSweep(cutoffHz.max, SOUND_COLOR_FX_RANGES.FILTER.lowpassMinHz, amount),
        resonance: knob,
        resonanceDb: resonanceDb.min + knob * (resonanceDb.max - resonanceDb.min),
      };
    }
    case 'CRUSH': {
      const { bits, highpassHz } = SOUND_COLOR_FX_RANGES.CRUSH;
      // CCW outputs the crushed sound, CW passes the crushed sound through a
      // high-pass filter; PARAMETER is the crush effect.
      return {
        mode: 'bits',
        amount,
        bits: Math.max(bits.min, Math.round(bits.max - knob * (bits.max - bits.min))),
        highpassHz: direction > 0 ? highpassHz.min + amount * (highpassHz.max - highpassHz.min) : 20,
      };
    }
    case 'NOISE': {
      const { centerHz, octaves } = SOUND_COLOR_FX_RANGES.NOISE;
      // CCW lowers and CW raises the cut-off frequency of the filter the white
      // noise passes through; PARAMETER is the volume of the noise. The
      // channel's EQ/ISO knobs are the noise's quality (p41).
      const cutoff = centerHz * Math.pow(2, value * octaves);
      const quality = noiseQuality(cutoff, eq);
      return {
        mode: 'noise',
        amount,
        cutoffHz: quality.cutoffHz,
        noiseQ: quality.q,
        volume: knob,
      };
    }
    case 'SWEEP': {
      const { centerHz, q } = SOUND_COLOR_FX_RANGES.SWEEP;
      // CCW widens the notch filter, CW narrows the band-pass filter; PARAMETER
      // is the centre frequency of the filter.
      return {
        mode: direction >= 0 ? 'bandpass' : 'notch',
        amount,
        // In octaves, for the same reason as the FILTER's corner.
        centerHz: logSweep(centerHz.min, centerHz.max, knob),
        q: direction >= 0
          ? q.bandpass.min + amount * (q.bandpass.max - q.bandpass.min)
          : q.notch.min + (1 - amount) * (q.notch.max - q.notch.min),
      };
    }
    case 'DUB ECHO': {
      const { seconds, toneHz, feedbackMax } = SOUND_COLOR_FX_RANGES['DUB ECHO'];
      // CCW adds the echo to the middle range, CW to the high range;
      // PARAMETER is the feedback.
      return {
        mode: 'delay',
        amount,
        feedback: knob * feedbackMax,
        seconds: seconds.min + amount * (seconds.max - seconds.min),
        toneHz: direction >= 0 ? toneHz.high : toneHz.mid,
      };
    }
    case 'SPACE':
    default: {
      const { toneHz, feedbackMax } = SOUND_COLOR_FX_RANGES.SPACE;
      // CCW adds the reverb to the middle and low ranges, CW to the middle and
      // high ranges; PARAMETER is the feedback.
      return {
        mode: 'reverb',
        amount,
        wet: amount,
        feedback: knob * feedbackMax,
        toneHz: direction >= 0 ? toneHz.high : toneHz.low,
      };
    }
  }
}
