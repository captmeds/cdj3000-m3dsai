// Portions (c) Dinkum, MIT, see THIRD-PARTY-NOTICES.md. Other parts Copyright (c) 2026 M3DS AI. All rights reserved. See LICENSE.
import { assertLive } from './guard.js';
import { clamp, dbToGain } from './units.js';
import { BEAT_FX_BALANCE_TYPES, BeatFx, beatFxRouting, SOUND_COLOR_FX, soundColorParameters , beatFxBalanceGains } from './fx.js';

/**
 * The mixer: four channels, a crossfader, two headphone monitor sections and the
 * beat effect section. The model holds every control value and the gain maths
 * behind them so the audio engine only has to apply numbers, and the tests can
 * assert the maths.
 *
 * DJM-A9 conventions modelled here, with the manual page each one comes from:
 *  - TRIM is a clean gain in dB and the channel level meter reads before the
 *    fader (manual p25 items 2-3).
 *  - 3-band EQ/ISO: HI, MID and LOW each run -26 dB to +6 dB (manual p25 item 4,
 *    and the channel equalizer characteristic on p90). The EQ CURVE switch picks
 *    the isolator or the equalizer function (manual p26 item 12); the manual
 *    states one characteristic for both, so both positions apply the same law.
 *  - The CH FADER switch has three channel fader curves and the CROSSFADER
 *    switch three crossfader curves (manual p26 items 16-17, p27).
 *  - SOUND COLOR FX is one effect for all four channels, selected with the
 *    SOUND COLOR FX buttons, adjusted per channel with the COLOR knob and
 *    globally with the PARAMETER knob (manual p38-39).
 *  - Two headphone monitor sections: HEADPHONES A and B, each with its own cue
 *    buttons, MIX knob, LEVEL knob and MONO SPLIT setting (manual p25 items 6-7,
 *    p31-32), plus the CUE A MASTER / CUE B MASTER switch that puts the master
 *    monitor signal into that section's cue bus. The manual's part-name lists on
 *    p31-32 never print those two buttons — the block diagram on p93 is the only
 *    place they are named, in its CUE mixing block — so that is the citation.
 *  - The booth output has a 2-band BOOTH EQ (HI, LOW) next to the BOOTH LEVEL
 *    knob, -12 dB to +6 dB per band (manual p33, p90).
 *  - Both outputs have their MIXER SETTINGS switches: attenuation in 3 dB steps
 *    to -12 dB, a mono or stereo method, and the booth's mute-when-the-
 *    microphone-is-on setting (manual p76-77).
 *  - The MIC section: two inputs with LEVEL, a two band EQ, TALKOVER with its
 *    MODE and LEVEL, three MIC FX with a PARAMETER knob, MIC REVERB with its own
 *    parameter, MIC LOW CUT, MIC ECHO BEATS, the MIC button with push-to-talk and
 *    MIC 1's phantom switch (manual p34-35, p78, p80).
 *  - The input selector switch picks the channel's input source from the seven
 *    positions the manual prints (manual p24 item 1, p25 item 1). A browser has
 *    the deck's own audio and no other input, so the one position the rig feeds
 *    carries sound and every other position leaves the channel silent.
 *  - CROSSFADER ASSIGN (A, THRU, B) is one selector switch per channel, in the
 *    manual's printed order (manual p25 item 10), and it is what decides whether
 *    the crossfader reaches that channel at all — the rig's two decks are patched
 *    A and B, and a THRU channel ignores the crossfader.
 *  - Every indicator's behaviour is the manual's, held as data (MIXER_LAMP_LAWS):
 *    which lamps light steadily and which blink while their control is on, from
 *    p25 item 8 through p59 item 1, so the page draws the unit's own lights.
 *  - SOUND COLOR FX has an off position as well as the six types: pressing the
 *    button of the running effect again turns the section off (manual p39).
 *  - The controls the manual prints that a page cannot have — every terminal and
 *    jack, the digital outs, the Bluetooth receiver, the USB ports, MIDI
 *    START/STOP and the PC/Mac Setting Utility — are listed with their page and
 *    their reason (MIXER_HELD_CONTROLS) rather than drawn as dead controls.
 *  - MULTI I/O's insert method is a send from whichever channel the SEND CH switch
 *    picks plus a return into the master sum, with the manual's automatic
 *    switch-off rules (manual p42-45).
 *  - BEAT FX is a send/return around the path the CH SELECT button picks — one of
 *    the four channels, the microphone, or the master sum — so its send taps that
 *    path before the channel fader and its return joins the master sum past the
 *    channel's own cue tap (manual p47 item 10, p56 footnotes 1-2).
 *  - LINK CUE is the mixer half of the deck's TOUCH CUE: while the button is held
 *    the monitored player's waveform publishes a point to the headphones without
 *    moving the transport (manual p31, CDJ-3000 manual p.48).
 *  - The cue bus taps the channel post-EQ and pre-fader, so a faded-down channel
 *    can be cued up, and each MIX knob blends cue against master.
 */
export const EQ_MAX_DB = 6;
export const EQ_MIN_DB = -26;
// The manual describes the TRIM knob and prints no range for it (p25 item 3,
// p27). +9 dB is the mixer's habit, not a documented figure, and the bottom of
// the travel is the model's own too: -26 dB is what the panel used to take from
// the EQ/ISO knobs' printed range, which the manual does not print for TRIM.
export const TRIM_MAX_DB = 9;
export const TRIM_MIN_DB = -26;

export const BOOTH_EQ_MAX_DB = 6;
export const BOOTH_EQ_MIN_DB = -12;

/** The EQ CURVE switch: isolator or equalizer (manual p26 item 12). */
export const EQ_CURVES = ['ISOLATOR', 'EQUALIZER'];

/** CH FADER switch, left to right (manual p26 item 16). */
export const FADER_CURVES = ['steep-top', 'gradual', 'steep-bottom'];

/**
 * What each CH FADER position does, in the manual's own words (p26 item 16). The
 * hardware prints the three shapes as glyphs beside the switch; the panel prints
 * these instead, so the switch reads the same on screen as it does in the manual.
 */
export const FADER_CURVE_LABELS = {
  'steep-top': 'steep at the top',
  gradual: 'gradual',
  'steep-bottom': 'steep from the bottom',
};

/**
 * CROSSFADER switch, left to right (manual p26-27 item 17). Its three names are
 * already the manual's own words — "steeply increases the volume of the [B] side",
 * "the intermediate setting", "gradually raises the volume" — so the panel prints
 * them as they are.
 */
export const CROSSFADER_CURVES = ['steep', 'intermediate', 'gradual'];

/**
 * CROSSFADER ASSIGN (A, THRU, B) selector switch, in the order the manual prints
 * the three positions (manual p25 item 10): [A] assigns the channel to the left
 * side, [THRU] bypasses the crossfader, [B] assigns it to the right side.
 */
export const CROSSFADER_ASSIGN = ['A', 'THRU', 'B'];

/**
 * Input selector switch positions, in the order the manual prints them (manual
 * p24 item 1, p25 item 1): a PC/Mac or mobile device over Bluetooth, a PC/Mac on
 * the USB ports, a multi player on the DIGITAL CH IN terminals, a line-level
 * device on the LINE terminals, a turntable on the PHONO terminals, the effect
 * sound of a device on the RETURN terminals, and the effect sound of a device on
 * the mobile device connection terminal.
 */
export const INPUT_SOURCES = ['Bluetooth', 'USB A, B', 'DIGITAL', 'LINE', 'PHONO', 'RETURN', 'USB'];

/**
 * The one position of the switch with a real signal in this rig. A browser has
 * the deck's own audio and no turntable, no Bluetooth receiver, no line device and
 * no external unit on the RETURN terminals, so every other position selects the
 * terminal the manual names and leaves the channel silent — which is what the
 * hardware does with nothing plugged into it. The deck is a multi player, so it is
 * patched to the DIGITAL position.
 */
export const RIG_INPUT_SOURCE = 'DIGITAL';

/** The two headphone monitor sections (manual p31-33). */
export const HEADPHONE_SECTIONS = ['A', 'B'];

/**
 * MIXER SETTINGS → MASTER OUT: ATT. (manual p76) and BOOTH OUT: ATT. (p77).
 * Both are the same list of values with 0 dB as the factory setting.
 */
export const OUTPUT_ATTENUATION_DB = [0, -3, -6, -9, -12];

/** MASTER OUT and BOOTH OUT MONO/STEREO, factory STEREO on both (p76, p77). */
export const OUTPUT_FORMATS = ['STEREO', 'MONO'];

/** BOOTH OUT: MUTE WHEN MIC ON, factory OFF (manual p77). */
export const BOOTH_MUTE_WHEN_MIC = ['OFF', 'ON'];

// ------------------------------------------------------- the manual's lamps

/**
 * What every indicator on the unit does while the control it belongs to is on,
 * control by control, with the manual's own sentence. It is data in the model
 * rather than a class in the stylesheet so the printed behaviour can be asserted
 * without a browser.
 *
 * `on` is the lamp's state while the control is on, `second` its other state and
 * `secondWhat` what that second state means. Only four controls have two: the two
 * Beat FX indicators light on the selected path and blink while the effect is
 * applied (p25 item 8, p35 item 8, p47 item 1), the MULTI I/O USB indicator lights
 * for a compatible device and blinks for an incompatible one (p44 item 6), and the
 * Bluetooth indicator lights when connected and blinks while it waits (p59 item 1).
 */
export const MIXER_LAMP_LAWS = {
  'channel.beatFx': {
    page: 25,
    item: 8,
    on: 'lit',
    second: 'blink',
    secondWhat: 'the effect is applied to this channel',
    printed: 'Lights up on the channel selected with the [CH SELECT] button.',
  },
  'master.clip': {
    page: 26,
    item: 14,
    on: 'lit',
    printed: 'Lights up when excessive volume is output from the [MASTER 1] or [MASTER 2] terminals.',
  },
  'mic.talkover': {
    page: 34,
    item: 3,
    on: 'lit',
    printed: 'Turns microphone talkover on and off. The button lights up when it’s turned on.',
  },
  'mic.fx': {
    page: 35,
    item: 4,
    on: 'lit',
    printed: 'Select an effect to apply to the microphone sound. The selected button lights up.',
  },
  'mic.reverb': {
    page: 35,
    item: 6,
    on: 'lit',
    printed: 'Turns the microphone reverb on and off. The button lights up when it’s turned on.',
  },
  'mic.beatFx': {
    page: 35,
    item: 8,
    on: 'lit',
    second: 'blink',
    secondWhat: 'Beat FX is applied to the microphone sound',
    printed: 'Lights up when the [CH SELECT] button in the Beat FX section is set to [MIC], and blinks when Beat FX is applied to the microphone sound.',
  },
  'mic.button': {
    page: 35,
    item: 9,
    on: 'lit',
    printed: 'Turn the microphone on and off. The button lights up when it’s turned on.',
  },
  'mic.phantom': {
    page: 35,
    item: 10,
    on: 'lit',
    printed: 'The button lights up when it’s turned on and DC+48 V phantom power is supplied to the XLR plug of the [MIC 1] terminal.',
  },
  'colorFx.centerLock': {
    page: 38,
    item: 1,
    on: 'lit',
    printed: 'Lights up when the [CENTER LOCK] switch is set to [ON].',
  },
  'colorFx.button': {
    page: 38,
    item: 3,
    on: 'blink',
    printed: 'Selects a Sound Color FX. The selected button blinks.',
  },
  'multiIo.usbIndicator': {
    page: 44,
    item: 6,
    on: 'lit',
    second: 'blink',
    secondWhat: 'an incompatible mobile device is connected',
    printed: 'Lights up when a compatible mobile device is connected, and blinks when an incompatible mobile device is connected.',
  },
  'insert.button': {
    page: 44,
    item: 4,
    on: 'blink',
    printed: 'Turns the Insert method on and off. The button blinks when it’s turned on.',
  },
  'beatFx.indicator': {
    page: 47,
    item: 1,
    on: 'lit',
    second: 'blink',
    secondWhat: 'Beat FX is being applied',
    printed: 'The Beat FX indicator of the channel selected with the [CH SELECT] button lights up, and blinks when Beat FX is being applied.',
  },
  'beatFx.quantize': {
    page: 47,
    item: 6,
    on: 'lit',
    printed: 'Press to turn Quantize on and off. The button lights up when it’s turned on.',
  },
  'beatFx.fxFrequency': {
    page: 47,
    item: 8,
    on: 'lit',
    printed: 'Selects the range ([LOW]/[MID]/[HI]) to apply Beat FX to. The selected button lights up.',
  },
  'beatFx.chSelect': {
    page: 47,
    item: 10,
    on: 'lit',
    printed: 'Selects a channel to apply a Beat FX to. The selected button lights up.',
  },
  'beatFx.onOff': {
    page: 47,
    item: 13,
    on: 'blink',
    printed: 'Turns Beat FX on and off. The button blinks when it’s turned on.',
  },
  'usb.connectionIndicator': {
    page: 57,
    item: 2,
    on: 'blink',
    second: 'blink',
    secondWhat: 'a PC/Mac without the dedicated software is connected, which blinks slowly',
    printed: 'Blinks when a PC/Mac is connected, and slowly blinks when a PC/Mac without the dedicated software installed is connected.',
  },
  'midi.onOff': {
    page: 58,
    item: 3,
    on: 'lit',
    printed: 'Turns MIDI on and off. The button lights up when it’s turned on.',
  },
  'midi.startStop': {
    page: 58,
    item: 4,
    on: 'lit',
    printed: 'The button lights up after the start message is sent, and turns off after the stop message is sent.',
  },
  'bluetooth.pairing': {
    page: 59,
    item: 1,
    on: 'lit',
    second: 'blink',
    secondWhat: 'the unit is waiting to pair or to connect',
    printed: 'Blinks: The unit is waiting to pair (blinks at regular intervals) or to connect (blinks twice repeatedly). Lights up: The unit is connected with a Bluetooth device.',
  },
};

/**
 * What one of those lamps does while its control is on: 'lit' or 'blink'. The
 * panel reads this instead of hard-coding a class, so the manual's own behaviour
 * is what the page draws. An unknown control lights steadily, which is the unit's
 * habit for the switches the manual gives no lamp sentence to.
 */
export function lampStyle(control, { second = false } = {}) {
  const law = MIXER_LAMP_LAWS[control];
  if (!law) return 'lit';
  return second && law.second ? law.second : law.on;
}

// --------------------------------------------- the controls a page cannot have

/**
 * The controls the manual prints that this rig cannot emulate, each with the page
 * it is printed on and why. They are data for the same reason the lamp laws are:
 * the panel prints the reason instead of inventing a control, and the held
 * rows can be asserted. `section` groups them the way the top panel does (manual
 * p9) so the panel can name the ones that sit beside the controls it draws.
 *
 * A browser tab is the PC/Mac the manual's USB section talks about, it has no
 * second audio output, no turntable, no Bluetooth audio receiver and no hardware
 * that can be plugged into a jack, so every terminal and every lamp that reports
 * on one is a control this rig does not have.
 */
export const MIXER_HELD_CONTROLS = [
  // Front and top panel (manual p10, p22).
  { name: 'PHONES A terminals', section: 'headphones', page: 31, reason: 'a jack: the browser has one output and no headphone socket to report' },
  { name: 'PHONES B terminals', section: 'headphones', page: 10, reason: 'a jack on the front panel: there is no second headphone output to route to' },
  { name: 'A, B (USB) ports', section: 'usb', page: 57, reason: 'a jack for a PC/Mac: the page is the PC/Mac, and Web Audio has no USB audio device to open' },
  { name: 'USB connection indicator', section: 'usb', page: 57, reason: 'reports a PC/Mac on those ports, and nothing can be plugged into a page' },
  { name: 'MIDI START/STOP button', section: 'midi', page: 58, reason: 'sends Start and Stop on a MIDI port; Web MIDI is permission-gated and this page opens none, so nothing could be sent' },
  { name: 'Mobile device connection terminal', section: 'multiIo', page: 44, reason: 'a jack for a mobile device running an FX app; no device can be plugged into a page' },
  { name: 'USB connection indicator (MULTI I/O)', section: 'multiIo', page: 44, reason: 'reports a mobile device on that terminal, and nothing can be plugged into a page' },
  { name: 'BLUETOOTH PAIRING button', section: 'bluetooth', page: 59, reason: 'Web Bluetooth carries GATT data, not audio, and cannot feed a Web Audio graph' },
  { name: 'Wireless antenna', section: 'bluetooth', page: 62, reason: 'a physical part of the rear panel, and this rig has no wireless link to raise it for' },
  // Rear panel (manual p10-12).
  { name: 'RETURN terminals', section: 'rear', page: 10, reason: 'a jack pair: the rig has no external effects unit to return from, so the loop is silent' },
  { name: 'SEND terminals', section: 'rear', page: 11, reason: 'a jack pair: nothing outside the page can be sent to' },
  { name: 'PHONO terminals', section: 'rear', page: 11, reason: 'a jack pair for a turntable, which the input selector switch selects and this rig does not have' },
  { name: 'LINE terminals', section: 'rear', page: 11, reason: 'a jack pair for a line-level device, which the input selector switch selects and this rig does not have' },
  { name: 'DIGITAL CH IN terminals', section: 'rear', page: 11, reason: 'a jack pair for a multi player; the deck is emulated in the page rather than patched into it' },
  { name: 'MIC 1 / MIC 2 terminals', section: 'rear', page: 11, reason: 'jacks: a browser can open a microphone only through getUserMedia, which the MIC button asks for' },
  { name: 'MASTER 1 / MASTER 2 terminals', section: 'rear', page: 11, reason: 'a balanced XLR and an RCA output pair; the page has one output' },
  { name: 'BOOTH terminals', section: 'rear', page: 11, reason: 'a TRS output pair; the page has one output, so the booth feed is switchable onto it instead' },
  { name: 'REC OUT terminals', section: 'rear', page: 11, reason: 'an RCA recording output; the page has one output' },
  { name: 'DIGITAL MASTER OUT terminal', section: 'rear', page: 11, reason: 'an SPDIF coaxial output; the page has one output' },
  { name: 'LINK terminal', section: 'rear', page: 11, reason: 'a 100BASE-TX LAN port for PRO DJ LINK; the decks are in the same page and share state directly' },
  { name: 'AC IN and the power button', section: 'rear', page: 10, reason: 'the page shell owns power; the unit is on whenever the tab is' },
  // Software (manual p13-19).
  { name: 'Setting Utility', section: 'software', page: 15, reason: 'a PC/Mac application that installs an audio driver; a page cannot install one, and its MIXER INPUT/MIXER OUTPUT tabs describe a computer that is not there' },
];

/** The held controls of one section, or of every section when none is named. */
export function mixerHeldControls(section = null) {
  if (!section) return MIXER_HELD_CONTROLS;
  const sections = Array.isArray(section) ? section : [section];
  return MIXER_HELD_CONTROLS.filter((row) => sections.includes(row.section));
}

// ------------------------------------------------------------------ microphone

/** The MIC section's two inputs, MIC 1 and MIC 2 (manual p34). */
export const MIC_INPUTS = ['mic1', 'mic2'];

/**
 * MIC EQ (HI, LOW), -12 dB to +12 dB per band (manual p34, p90). The published
 * characteristic puts HI at 10 kHz and LOW at 100 Hz (p90).
 */
export const MIC_EQ_MIN_DB = -12;
export const MIC_EQ_MAX_DB = 12;

/** The three MIC FX buttons, in the order they are printed (manual p35). */
export const MIC_FX_TYPES = ['ECHO', 'PITCH', 'MEGAPHONE'];

/** TALKOVER MODE (manual p80), factory ADVANCED. */
export const TALKOVER_MODES = ['ADVANCED', 'NORMAL'];

/**
 * TALKOVER LEVEL (manual p80): -∞, -24 dB, -18 dB, -12 dB, -6 dB, factory -18 dB.
 * -∞ is a position of the switch rather than a number, so it is held as
 * -Infinity and its gain is zero.
 */
export const TALKOVER_LEVELS_DB = [-Infinity, -24, -18, -12, -6];
export const TALKOVER_DEFAULT_DB = -18;

/** MIC ECHO BEATS (manual p80): 1/8 to 8 beats, factory 1. */
export const MIC_ECHO_BEATS = [1 / 8, 1 / 4, 1 / 2, 3 / 4, 1, 2, 4, 8];

/** MIC LOW CUT (manual p80): OFF and ON, factory ON (for MC). */
export const MIC_LOW_CUT_OPTIONS = ['OFF', 'ON'];

/**
 * MIC LOW CUT corner. The manual documents the switch without a frequency
 * (p80); 100 Hz is the model's figure, matching the LOW band of the published
 * microphone equaliser characteristic (p90).
 */
export const MIC_LOW_CUT_HZ = 100;

/** MIC PHANTOM LOCK (manual p78), factory LOCKED. */
export const PHANTOM_LOCKS = ['LOCKED', 'UNLOCKED'];

// ------------------------------------------------------------------- multi I/O

/**
 * INSERT SOURCE switch (manual p44 item 1): which terminal the insert method takes
 * its effect sound from — the RETURN terminals, or the mobile device connection
 * terminal.
 */
export const INSERT_SOURCES = ['RETURN', 'USB'];

/**
 * SEND CH switch (manual p44 item 2, p45): the channel, crossfader side or bus the
 * MULTI I/O effect is added to. The manual's automatic switch-off rules name
 * channels 1 to 4, CF.A and CF.B, and MASTER.
 */
export const SEND_CHANNELS = ['CH1', 'CH2', 'CH3', 'CH4', 'CF.A', 'CF.B', 'MASTER'];

/**
 * SEND LEVEL (manual p44 item 3) adjusts the send level; the manual documents the
 * knob without a range and without a factory position, so the model uses the 0..1
 * travel every other level control in the rig uses and starts it at centre.
 */
export const SEND_LEVEL_DEFAULT = 0.5;

/**
 * The input level above which the microphone counts as "sound is input to the
 * microphone" and talkover ducks the other channels (manual p34). Only a live
 * capture can measure this; the model's own gate is `TALKOVER_GATE`.
 */
export const TALKOVER_GATE = 0.02;

/**
 * How much of the crossfader travel the cut occupies, per curve. The manual
 * describes the three shapes rather than their transfer functions, so these are
 * the model's numbers: `steep` holds both channels open and cuts hard at the
 * ends, `gradual` hands the level from one side to the other across the whole
 * travel, `intermediate` sits between the two.
 */
const CROSSFADER_CURVE_WIDTHS = { steep: 0.15, intermediate: 0.5, gradual: 1 };

export class MixerChannel {
  constructor({ index = 0, name = '' } = {}) {
    this.index = index;
    this.name = name || `CH${index + 1}`;
    this.trimDb = 0;
    this.eq = { high: 0, mid: 0, low: 0 };
    this.fader = 1;             // 1 = fader fully up (0 dB), 0 = bottom
    this.faderCurve = 'gradual';
    // One CUE button per headphone section (manual p25 items 6-7, p32 items 6-7).
    this.cueA = false;
    this.cueB = false;
    this.crossfaderAssign = 'THRU';
    this.colorFx = 0;           // centre-detented COLOR knob, -1..1
    this.source = `CH${index + 1}`;  // the label of what is patched to the channel
    this.inputSource = RIG_INPUT_SOURCE; // the input selector switch's position
    this.trimGain = 1;
    this.eqGains = { high: 1, mid: 1, low: 1 };
    this.faderGain = 1;
    this.recompute();
  }

  recompute() {
    this.trimGain = dbToGain(this.trimDb);
    this.eqGains = {
      high: dbToGain(this.eq.high),
      mid: dbToGain(this.eq.mid),
      low: dbToGain(this.eq.low),
    };
    this.faderGain = MixerChannel.faderGainFor(this.fader, this.faderCurve);
    return this;
  }

  /**
   * Channel fader law. The switch offers three shapes (manual p26 item 16):
   * a gradual rise, a rise that only arrives near the top, and a rise that is
   * steep from the bottom and then flattens. The exponents are the model's
   * choice; the shapes are the manual's.
   */
  static faderGainFor(value, curve = 'gradual') {
    const v = clamp(value, 0, 1);
    if (curve === 'steep-top') return Math.pow(v, 3.2);
    if (curve === 'steep-bottom') return 1 - Math.pow(1 - v, 3);
    return v;
  }

  setTrimDb(db) {
    this.trimDb = clamp(db, TRIM_MIN_DB, TRIM_MAX_DB);
    return this.recompute().trimDb;
  }

  setEq(band, db) {
    if (!(band in this.eq)) return null;
    this.eq[band] = clamp(db, EQ_MIN_DB, EQ_MAX_DB);
    return this.recompute().eq[band];
  }

  setFader(value) {
    this.fader = clamp(value, 0, 1);
    return this.recompute().fader;
  }

  setFaderCurve(curve) {
    if (FADER_CURVES.includes(curve)) this.faderCurve = curve;
    return this.recompute().faderCurve;
  }

  /** HEADPHONES A is the default monitor, so `cue` reads the A button. */
  get cue() {
    return this.cueA;
  }

  setCue(on) {
    return this.setCueFor('A', on);
  }

  /** CUE A sends the channel to PHONES A, CUE B to PHONES B (manual p32). */
  setCueFor(section, on) {
    const key = `cue${String(section).toUpperCase()}`;
    if (!(key in this)) return null;
    this[key] = Boolean(on);
    return this[key];
  }

  isCued(section) {
    return section === 'B' ? this.cueB : this.cueA;
  }

  setCrossfaderAssign(assign) {
    if (CROSSFADER_ASSIGN.includes(assign)) this.crossfaderAssign = assign;
    return this.crossfaderAssign;
  }

  setColorFx(value) {
    this.colorFx = clamp(value, -1, 1);
    return this.colorFx;
  }

  /**
   * Input selector switch (manual p24 item 1, p25 item 1). The switch is a step
   * switch over the seven printed positions, so an unknown name is refused rather
   * than stored.
   */
  setInputSource(name) {
    const wanted = String(name).toLowerCase();
    const named = INPUT_SOURCES.find((candidate) => candidate.toLowerCase() === wanted);
    if (named) this.inputSource = named;
    return this.inputSource;
  }

  /**
   * What the selected position leaves on the channel. Only the position the rig
   * feeds carries the deck's audio; every other position is a terminal this rig
   * does not have, so the channel is silent (manual p24, p25).
   */
  get inputSourceGain() {
    return this.inputSource === RIG_INPUT_SOURCE ? 1 : 0;
  }

  /** Everything the audio engine needs for this channel, as plain numbers. */
  get gainChain() {
    return {
      trim: this.trimGain,
      eq: this.eqGains,
      fader: this.faderGain,
      colorFx: this.colorFx,
      source: this.inputSourceGain,
    };
  }
}

/**
 * The MIC section: two inputs sharing one control set (manual p34, p35, p80).
 *
 * MIC 1 is the XLR input with phantom power and MIC 2 the jack input, each with
 * its own LEVEL knob and neither with a documented range (p34). The shared
 * controls are the two band EQ (p34), TALKOVER with its MODE and LEVEL from My
 * Settings (p80), the three MIC FX with their PARAMETER knob, the MIC REVERB
 * with its own parameter, MIC LOW CUT, MIC ECHO BEATS, the MIC button with its
 * push-to-talk behaviour, and MIC 1's phantom switch behind MIC PHANTOM LOCK
 * (p35, p78).
 *
 * A browser has no microphone until the user grants one, so the section also
 * carries what the capture knows: `capture` says whether a stream is live and
 * `signal` is the input level it measured. Without a capture the section is the
 * model alone — the controls still work and talkover ducks from them — and the
 * panel reports why the capture is missing.
 */
export class MicSection {
  constructor() {
    // LEVEL (1, 2): the manual documents the knobs without a range (p34), so the
    // model uses the 0..1 travel every other level control in the rig uses.
    this.levels = { mic1: 0.7, mic2: 0.7 };
    this.eq = { high: 0, low: 0 };
    this.eqGains = { high: 1, low: 1 };
    this.talkover = false;
    this.talkoverMode = 'ADVANCED';        // p80 factory
    this.talkoverLevelDb = TALKOVER_DEFAULT_DB; // p80 factory
    this.fx = null;                        // null is off; ECHO, PITCH or MEGAPHONE (p35)
    this.fxParameter = 0.5;                // MIC FX PARAMETER, no documented range (p35)
    this.reverb = false;
    this.reverbParameter = 0.5;            // MIC REVERB PARAMETER, no documented range
    this.lowCut = true;                    // p80 factory ON (for MC)
    this.echoBeats = 1;                    // p80 factory 1
    this.micOn = false;                    // MIC button
    this.pushToTalk = false;               // MIC button held down (p35)
    this.phantom = false;                  // MIC 1 PHANTOM, held down (p35)
    this.phantomLock = 'LOCKED';           // p78 factory
    this.capture = false;                  // true while a getUserMedia stream is live
    this.signal = 0;                       // input level measured from the capture
    this.captureState = 'idle';            // idle | live | denied | unavailable
    this.captureReason = '';
  }

  /** The MIC button is on, by either the switch or push-to-talk (manual p35). */
  get on() {
    return this.micOn || this.pushToTalk;
  }

  setMicOn(on) {
    this.micOn = Boolean(on);
    return this.micOn;
  }

  toggleMic() {
    this.micOn = !this.micOn;
    return this.micOn;
  }

  /** Push-to-talk: the microphone is on only while the button is held (p35). */
  setPushToTalk(on) {
    this.pushToTalk = Boolean(on);
    return this.pushToTalk;
  }

  /** The two LEVEL knobs, as the gain pair the audio engine applies. */
  inputGains() {
    return {
      mic1: this.on ? this.levels.mic1 : 0,
      mic2: this.on ? this.levels.mic2 : 0,
    };
  }

  setLevel(input, value) {
    const key = String(input).toLowerCase();
    if (!(key in this.levels)) return null;
    this.levels[key] = clamp(value, 0, 1);
    return this.levels[key];
  }

  /** MIC EQ (HI, LOW): -12 dB to +12 dB per band (manual p34, p90). */
  setEq(band, db) {
    if (!(band in this.eq)) return null;
    this.eq[band] = clamp(db, MIC_EQ_MIN_DB, MIC_EQ_MAX_DB);
    this.eqGains[band] = dbToGain(this.eq[band]);
    return this.eq[band];
  }

  /** TALKOVER button (manual p34). */
  setTalkover(on) {
    this.talkover = Boolean(on);
    return this.talkover;
  }

  /**
   * TALKOVER MODE (manual p80): ADVANCED attenuates only the mid range of the
   * other channels, NORMAL attenuates the whole of them.
   */
  setTalkoverMode(mode) {
    const named = String(mode).toUpperCase();
    if (TALKOVER_MODES.includes(named)) this.talkoverMode = named;
    return this.talkoverMode;
  }

  /** TALKOVER LEVEL (manual p80): the switch's value list, -∞ included. */
  setTalkoverLevelDb(db) {
    this.talkoverLevelDb = nearestValue(TALKOVER_LEVELS_DB, db, this.talkoverLevelDb);
    return this.talkoverLevelDb;
  }

  /** The duck the talkover applies to everything other than the microphone. */
  get ducking() {
    if (!this.talkover || !this.on) return false;
    // "While sound is input to the microphone" (manual p34). With a live capture
    // that is the measured level; without one the model has no input to measure,
    // so the duck follows the control state instead of pretending to hear.
    if (this.capture) return this.signal > TALKOVER_GATE;
    return true;
  }

  get duckDb() {
    return this.ducking ? this.talkoverLevelDb : 0;
  }

  get duckGain() {
    return dbToGain(this.duckDb);
  }

  /** MIC FX buttons: ECHO, PITCH or MEGAPHONE, or null for off (manual p35). */
  setFx(type) {
    if (type === null || type === undefined || type === 'OFF') {
      this.fx = null;
      return this.fx;
    }
    const named = String(type).toUpperCase();
    if (MIC_FX_TYPES.includes(named)) this.fx = named;
    return this.fx;
  }

  setFxParameter(value) {
    this.fxParameter = clamp(value, 0, 1);
    return this.fxParameter;
  }

  setReverb(on) {
    this.reverb = Boolean(on);
    return this.reverb;
  }

  setReverbParameter(value) {
    this.reverbParameter = clamp(value, 0, 1);
    return this.reverbParameter;
  }

  setLowCut(on) {
    this.lowCut = Boolean(on);
    return this.lowCut;
  }

  /** MIC ECHO BEATS (manual p80): one of the eight listed beat values. */
  setEchoBeats(beats) {
    const value = Number(beats);
    if (MIC_ECHO_BEATS.includes(value)) this.echoBeats = value;
    return this.echoBeats;
  }

  cycleEchoBeats(direction = 1) {
    const index = MIC_ECHO_BEATS.indexOf(this.echoBeats);
    this.echoBeats = MIC_ECHO_BEATS[(index + direction + MIC_ECHO_BEATS.length) % MIC_ECHO_BEATS.length];
    return this.echoBeats;
  }

  /**
   * MIC 1 PHANTOM ON/OFF (manual p35, p78): it lights while DC +48 V is supplied,
   * and it does not light when the function is locked by MIC PHANTOM LOCK.
   */
  setPhantom(on) {
    if (!on) {
      this.phantom = false;
      return this.phantom;
    }
    if (this.phantomLock === 'LOCKED') return this.phantom;
    this.phantom = true;
    return this.phantom;
  }

  setPhantomLock(lock) {
    const named = String(lock).toUpperCase();
    if (PHANTOM_LOCKS.includes(named)) this.phantomLock = named;
    if (this.phantomLock === 'LOCKED') this.phantom = false;
    return this.phantomLock;
  }

  /** What the capture reports back: whether it is live and what it measured. */
  setCapture(state, reason = '') {
    this.capture = state === 'live';
    this.captureState = state;
    this.captureReason = reason;
    if (!this.capture) this.signal = 0;
    return this.captureState;
  }

  setSignal(level) {
    this.signal = clamp(level, 0, 1);
    return this.signal;
  }

  toJSON() {
    return {
      on: this.on,
      micOn: this.micOn,
      pushToTalk: this.pushToTalk,
      levels: { ...this.levels },
      eq: { ...this.eq },
      talkover: this.talkover,
      talkoverMode: this.talkoverMode,
      talkoverLevelDb: this.talkoverLevelDb,
      ducking: this.ducking,
      fx: this.fx,
      fxParameter: this.fxParameter,
      reverb: this.reverb,
      reverbParameter: this.reverbParameter,
      lowCut: this.lowCut,
      echoBeats: this.echoBeats,
      phantom: this.phantom,
      phantomLock: this.phantomLock,
      capture: this.captureState,
      captureReason: this.captureReason,
      signal: this.signal,
    };
  }
}

/** Snap a value onto the nearest position of a switch's printed value list. */
function nearestValue(list, value, fallback = list[0]) {
  const numeric = Number(value);
  if (Number.isNaN(numeric)) return fallback;
  if (!Number.isFinite(numeric)) return list.find((candidate) => !Number.isFinite(candidate)) ?? fallback;
  const finite = list.filter(Number.isFinite);
  return finite.reduce((best, candidate) => (
    Math.abs(candidate - numeric) < Math.abs(best - numeric) ? candidate : best
  ), finite[0]);
}

/**
 * LINK CUE (manual p31) — the button in the headphones section that outputs the
 * LINK MONITOR sound, and the mixer half of the CDJ-3000's TOUCH CUE (CDJ-3000
 * manual p.48): with a Touch Cue compatible mixer on the network and its LINK CUE
 * held, touching the player's overall waveform monitors that point in the
 * headphones without affecting the output sound.
 *
 * The button is momentary, so the model holds whether it is held and which player
 * it is monitoring. The deck calls that Touch Cue makes happen here rather than in
 * a panel, so a panel binds a model call and the deck stays behind the model: the
 * deck panel's condition is `armedFor(deck.id)`, and while that holds, a touch on
 * the waveform calls `touchCueAt(deck, seconds)` and the release calls
 * `releaseTouchCue(deck)`.
 */
export class LinkCue {
  constructor() {
    this.held = false;
    this.deckId = null;      // the player whose LINK MONITOR the button monitors
    this.monitoring = null;  // the point the finger is on, null when none
  }

  /** Name the player the button monitors. */
  arm(deckId) {
    if (deckId !== null && deckId !== undefined) this.deckId = String(deckId);
    return this.deckId;
  }

  /** LINK CUE pressed: the monitor runs while the button is held (manual p31). */
  press(deckId) {
    this.arm(deckId);
    this.held = true;
    return this.held;
  }

  /** LINK CUE released: the monitor stops. */
  release() {
    this.held = false;
    this.monitoring = null;
    return this.held;
  }

  /** The condition a deck panel monitors before it calls Touch Cue (CDJ p.48). */
  armedFor(deckId) {
    return this.held && this.deckId !== null && String(deckId) === this.deckId;
  }

  /**
   * TOUCH CUE (CDJ-3000 manual p.48): publish a point on the playing track to the
   * headphones without moving the transport. It fires only while LINK CUE is held
   * on this player, which is the hardware's own condition.
   */
  touchCueAt(deck, seconds) {
    if (!deck || !this.armedFor(deck.id) || typeof deck.touchCueAt !== 'function') return null;
    this.monitoring = deck.touchCueAt(seconds);
    return this.monitoring;
  }

  /** The finger leaves the waveform: the monitor stops. */
  releaseTouchCue(deck) {
    this.monitoring = null;
    if (!deck || typeof deck.releaseTouchCue !== 'function') return null;
    return deck.releaseTouchCue();
  }

  toJSON() {
    return { held: this.held, deckId: this.deckId, monitoring: this.monitoring };
  }
}

export class Mixer {
  constructor(channels = 4) { assertLive('mixer');
    this.channels = [];
    for (let i = 0; i < channels; i += 1) this.channels.push(new MixerChannel({ index: i }));
    this.crossfader = 0;              // -1 = full A, 1 = full B
    // Fader start / crossfader start: an extra, NOT in the DJM-A9 or CDJ-3000 manuals
    // (owner request). Off by default; the rig acts on it (Rig.updateFaderStart).
    this.faderStart = false;
    this.crossfaderStart = false;
    this.crossfaderCurve = 'gradual';
    this.eqCurve = 'ISOLATOR';
    this.masterLevel = 0.8;
    this.boothLevel = 0.8;
    this.boothEq = { high: 0, low: 0 };
    this.boothEqGains = { high: 1, low: 1 };
    // MIXER SETTINGS for the two outputs (manual p76, p77): attenuation in 3 dB
    // steps from -12 dB to 0 dB, a mono or stereo output method, and the booth's
    // mute-when-the-microphone-is-on switch. All three are factory-set to the
    // unattenuated, stereo, not-muted position.
    this.masterAttenuationDb = 0;
    this.masterMono = false;
    this.boothAttenuationDb = 0;
    this.boothMono = false;
    this.boothMuteWhenMicOn = false;
    // The microphone section (manual p34-35, p80). Its audio path lives in
    // `src/audio/effects.js` and its capture in `src/audio/mic.js`.
    this.mic = new MicSection();
    // SOUND COLOR FX: one type for the whole mixer plus the shared PARAMETER
    // knob, with the per-channel COLOR knob living on the channel (manual p38-39).
    // `colorFxEnabled` is the button's own state: the manual's p39 step 3 says
    // "Press the [SOUND COLOR FX] button of the effect you're using again to turn
    // the effect off", so the section has an off position on top of the six types.
    this.colorFxType = 'FILTER';
    this.colorFxEnabled = true;
    this.colorFxParameter = 0.5;
    this.centerLock = false;
    this.headphones = {
      A: { mix: 0, level: 0.7, monoSplit: false, cueMaster: false },
      B: { mix: 0, level: 0.7, monoSplit: false, cueMaster: false },
    };
    this.peakHold = false;
    this.beatFx = new BeatFx();
    // MULTI I/O's insert method (manual p42-45): the INSERT button, the INSERT
    // SOURCE switch, the SEND CH switch and the SEND LEVEL knob. The INSERT button
    // is off by factory setting, so the loop contributes nothing until it is
    // pressed.
    this.insert = {
      engaged: false,
      source: INSERT_SOURCES[0],
      sendChannel: SEND_CHANNELS[0],
      sendLevel: SEND_LEVEL_DEFAULT,
    };
    // LINK CUE and the deck-side Touch Cue it arms (manual p31, CDJ manual p.48).
    this.linkCue = new LinkCue();
    this.masterMeter = { left: 0, right: 0 };
    this.channelMeters = this.channels.map(() => 0);
  }

  get channelFadersUp() {
    return this.channels.filter((channel) => channel.fader > 0.02).length;
  }

  /**
   * Crossfader gain pair. The CROSSFADER switch picks one of three curves
   * (manual p26-27 item 17): the steep setting raises the far side's volume
   * sharply and cuts the near side off at the ends, the gradual setting hands
   * the level over across the whole travel, and the intermediate setting sits
   * between them.
   */
  crossfaderGains() {
    const pos = (clamp(this.crossfader, -1, 1) + 1) / 2; // 0 = A, 1 = B
    const width = CROSSFADER_CURVE_WIDTHS[this.crossfaderCurve] ?? CROSSFADER_CURVE_WIDTHS.gradual;
    const falling = (value) => {
      const edge = 1 - width;
      if (value <= edge) return 1;
      return clamp(1 - (value - edge) / width, 0, 1);
    };
    return { a: falling(pos), b: falling(1 - pos) };
  }

  /** Crossfader contribution for a channel, honouring its assign switch. */
  gainForChannel(index) {
    const channel = this.channels[index];
    if (!channel) return 0;
    const { a, b } = this.crossfaderGains();
    if (channel.crossfaderAssign === 'A') return a;
    if (channel.crossfaderAssign === 'B') return b;
    return 1; // THRU
  }

  setCrossfader(value) {
    this.crossfader = clamp(value, -1, 1);
    return this.crossfader;
  }

  /** Accepts a curve name or its position in CROSSFADER_CURVES (0..2). */
  setCrossfaderCurve(curve) {
    const named = typeof curve === 'number' ? CROSSFADER_CURVES[curve] : curve;
    if (CROSSFADER_CURVES.includes(named)) this.crossfaderCurve = named;
    return this.crossfaderCurve;
  }

  /** The CH FADER switch is one switch for all four channels (manual p26). */
  setFaderCurve(curve) {
    if (!FADER_CURVES.includes(curve)) return this.channels[0]?.faderCurve ?? null;
    for (const channel of this.channels) channel.setFaderCurve(curve);
    return curve;
  }

  /** EQ CURVE switch: which function the EQ/ISO knobs adjust (manual p26). */
  setEqCurve(curve) {
    const named = String(curve).toUpperCase();
    if (EQ_CURVES.includes(named)) this.eqCurve = named;
    return this.eqCurve;
  }

  setMasterLevel(value) {
    this.masterLevel = clamp(value, 0, 1);
    return this.masterLevel;
  }

  setBoothLevel(value) {
    this.boothLevel = clamp(value, 0, 1);
    return this.boothLevel;
  }

  /** BOOTH EQ (HI, LOW): -12 dB to +6 dB per band (manual p33, p90). */
  setBoothEq(band, db) {
    if (!(band in this.boothEq)) return null;
    this.boothEq[band] = clamp(db, BOOTH_EQ_MIN_DB, BOOTH_EQ_MAX_DB);
    this.boothEqGains[band] = dbToGain(this.boothEq[band]);
    return this.boothEq[band];
  }

  /**
   * MASTER OUT: ATT. (manual p76). The menu offers -12 dB, -9 dB, -6 dB, -3 dB
   * and 0 dB with 0 dB as the factory setting, so the value snaps to the nearest
   * of those positions rather than taking any number.
   */
  setMasterAttenuationDb(db) {
    this.masterAttenuationDb = nearestValue(OUTPUT_ATTENUATION_DB, db, this.masterAttenuationDb);
    return this.masterAttenuationDb;
  }

  get masterAttenuationGain() {
    return dbToGain(this.masterAttenuationDb);
  }

  /** MASTER OUT: MONO/STEREO (manual p76), factory STEREO. */
  setMasterMono(on) {
    this.masterMono = Boolean(on);
    return this.masterMono;
  }

  setMasterFormat(format) {
    const named = String(format).toUpperCase();
    if (OUTPUT_FORMATS.includes(named)) this.masterMono = named === 'MONO';
    return this.masterMono ? 'MONO' : 'STEREO';
  }

  /** What the master output leaves the mixer at: LEVEL and ATT. together. */
  get masterOutputGain() {
    return this.masterLevel * this.masterAttenuationGain;
  }

  /** BOOTH OUT: ATT. (manual p77), the same value list as the master. */
  setBoothAttenuationDb(db) {
    this.boothAttenuationDb = nearestValue(OUTPUT_ATTENUATION_DB, db, this.boothAttenuationDb);
    return this.boothAttenuationDb;
  }

  get boothAttenuationGain() {
    return dbToGain(this.boothAttenuationDb);
  }

  /** BOOTH OUT: MONO/STEREO (manual p77), factory STEREO. */
  setBoothMono(on) {
    this.boothMono = Boolean(on);
    return this.boothMono;
  }

  setBoothFormat(format) {
    const named = String(format).toUpperCase();
    if (OUTPUT_FORMATS.includes(named)) this.boothMono = named === 'MONO';
    return this.boothMono ? 'MONO' : 'STEREO';
  }

  /** BOOTH OUT: MUTE WHEN MIC ON (manual p77), factory OFF. */
  setBoothMuteWhenMicOn(on) {
    this.boothMuteWhenMicOn = Boolean(on);
    return this.boothMuteWhenMicOn;
  }

  /** The booth is muted while the switch is on and the microphone is on (p77). */
  get boothMuted() {
    return this.boothMuteWhenMicOn && this.mic.on;
  }

  /**
   * What reaches the booth LEVEL node: the level and the mute. The graph applies
   * ATT. one node along, so this must not include it or the attenuation is
   * counted twice (manual p33, p77).
   */
  get boothGainLevel() {
    return this.boothLevel * (this.boothMuted ? 0 : 1);
  }

  /** What the booth output leaves the mixer at: LEVEL, ATT. and the mute. */
  get boothOutputGain() {
    return this.boothLevel * this.boothAttenuationGain * (this.boothMuted ? 0 : 1);
  }

  /**
   * SOUND COLOR FX selection: one effect for CH 1 to CH 4 (manual p39).
   * `parameter` is the shared PARAMETER knob, `channel.colorFx` the channel's
   * own COLOR knob. Selecting a type switches the effect on, because that is what
   * pressing one of the buttons does on the unit.
   */
  setColorFxType(type) {
    if (SOUND_COLOR_FX.includes(type)) {
      this.colorFxType = type;
      this.colorFxEnabled = true;
    }
    return this.colorFxType;
  }

  /**
   * A press of one of the six buttons (manual p39): pressing the button of the
   * effect that is running turns the effect off, and pressing any other button
   * switches to it. Returns the selection the panel lights, or null for off.
   */
  toggleColorFxType(type) {
    const named = String(type).toUpperCase();
    if (!SOUND_COLOR_FX.includes(named)) return this.colorFxEnabled ? this.colorFxType : null;
    if (this.colorFxEnabled && this.colorFxType === named) {
      this.colorFxEnabled = false;
      return null;
    }
    this.colorFxType = named;
    this.colorFxEnabled = true;
    return this.colorFxType;
  }

  cycleColorFxType(direction = 1) {
    const index = SOUND_COLOR_FX.indexOf(this.colorFxType);
    this.colorFxType = SOUND_COLOR_FX[(index + direction + SOUND_COLOR_FX.length) % SOUND_COLOR_FX.length];
    this.colorFxEnabled = true;
    return this.colorFxType;
  }

  setColorFxParameter(value) {
    this.colorFxParameter = clamp(value, 0, 1);
    return this.colorFxParameter;
  }

  /** CENTER LOCK switch (manual p38 items 1-2): the knob catches at centre. */
  setCenterLock(on) {
    this.centerLock = Boolean(on);
    return this.centerLock;
  }

  /**
   * The parameters of one channel's COLOR knob with the shared PARAMETER knob.
   * While the section is off the channel passes through untouched (manual p39):
   * the COLOR knob sits where the DJ left it and none of the six effects applies.
   *
   * NOTE for the audio side: `src/audio/engine.js` reads `mixer.colorFxType` and
   * the channel's own knob straight into `SoundColorFx.setParameters`, so it has
   * to carry this bypass itself while `colorFxEnabled` is false — the model cannot
   * reach the node, and an unknown type there falls through to SPACE.
   */
  colorFxParameters(index) {
    const channel = this.channels[index];
    if (!channel) return null;
    if (!this.colorFxEnabled) return { mode: 'bypass', amount: 0 };
    const value = this.centerLock && Math.abs(channel.colorFx) < 0.06 ? 0 : channel.colorFx;
    return soundColorParameters(this.colorFxType, value, this.colorFxParameter);
  }

  setHeadphoneMix(section, value) {
    const phones = this.headphones[String(section).toUpperCase()];
    if (!phones) return null;
    phones.mix = clamp(value, 0, 1);
    return phones.mix;
  }

  setHeadphoneLevel(section, value) {
    const phones = this.headphones[String(section).toUpperCase()];
    if (!phones) return null;
    phones.level = clamp(value, 0, 1);
    return phones.level;
  }

  /** MONO SPLIT: cue to the left channel, master to the right (manual p31). */
  setMonoSplit(section, on) {
    const phones = this.headphones[String(section).toUpperCase()];
    if (!phones) return null;
    phones.monoSplit = Boolean(on);
    return phones.monoSplit;
  }

  /** CUE A MASTER / CUE B MASTER: puts the master into that section's cue bus. */
  setCueMaster(section, on) {
    const phones = this.headphones[String(section).toUpperCase()];
    if (!phones) return null;
    phones.cueMaster = Boolean(on);
    return phones.cueMaster;
  }

  /**
   * The send that lets the master monitor signal into one section's cue bus.
   * The manual's part-name lists on p31-32 never print the two buttons; the block
   * diagram on p93 is where CUE A MASTER and CUE B MASTER are named, in the CUE
   * mixing block that feeds the headphone sections. The button is a switch on the
   * master feed, so the send is 1 or 0; the section's MIX and LEVEL knobs still
   * scale whatever reaches its bus, which is why the engine puts this gain in
   * front of `cueGainA`/`cueGainB`.
   */
  cueMasterSend(section) {
    const phones = this.headphones[String(section).toUpperCase()];
    if (!phones) return 0;
    return phones.cueMaster ? 1 : 0;
  }

  /** True while either section is splitting the headphones (manual p31). */
  get monoSplitActive() {
    return HEADPHONE_SECTIONS.some((section) => this.headphones[section].monoSplit);
  }

  /**
   * MONO SPLIT routing (manual p31): with the button lit the channel with the
   * CUE button pressed goes to the left channel of the headphones and the master
   * sound to the right. This rig has one browser output for both sections, so
   * section A's cue bus takes the left channel and section B's the right, and
   * the master monitor joins the right — one ear cue, the other master.
   *
   * The gains are zero when no section is splitting, which is the engine's
   * signal to use the summed path instead.
   */
  monoSplitGains() {
    const { A, B } = this.headphones;
    if (!this.monoSplitActive) {
      return { active: false, left: { cueA: 0, cueB: 0 }, right: { cueA: 0, cueB: 0, master: 0 } };
    }
    // The master side belongs to whichever section is splitting; with both lit
    // it takes A's LEVEL, since the two sections share the one output.
    const masterLevel = A.monoSplit ? A.level : B.level;
    return {
      active: true,
      left: { cueA: A.level, cueB: 0 },
      right: { cueA: 0, cueB: B.level, master: masterLevel },
    };
  }

  /**
   * MIC ECHO BEATS (manual p80) at the effect BPM: the microphone echo is that
   * many beats of the tempo the Beat FX section is measuring.
   */
  get micEchoSeconds() {
    return this.mic.echoBeats * (60 / this.beatFx.bpm);
  }

  /**
   * MIX knob law for one headphone section: an equal-power blend between that
   * section's cue bus and the master, scaled by that section's LEVEL knob.
   */
  headphoneGains(section = 'A') {
    const phones = this.headphones[String(section).toUpperCase()];
    if (!phones) return { cue: 0, master: 0 };
    const mix = clamp(phones.mix, 0, 1);
    return {
      cue: Math.cos(mix * Math.PI * 0.5) * phones.level,
      master: Math.sin(mix * Math.PI * 0.5) * phones.level,
    };
  }

  /**
   * What a browser's single output hears: both headphone sections summed, as
   * there is no second output to route them to.
   */
  monitorGains() {
    return HEADPHONE_SECTIONS.reduce((total, section) => {
      const gains = this.headphoneGains(section);
      return { cue: total.cue + gains.cue, master: total.master + gains.master };
    }, { cue: 0, master: 0 });
  }

  /** Cue bus send for a channel in one section: post-EQ, pre-fader. */
  cueSend(index, section = 'A') {
    const channel = this.channels[index];
    if (!channel) return 0;
    return channel.isCued(section) ? 1 : 0;
  }

  /**
   * Master level of one channel with every stage applied. `cueBus` is true for
   * the headphone path, which ignores the fader and the crossfader — and with
   * them LEVEL/DEPTH's balance on the original sound (`beatFxDryGain`), because
   * that sits after the fader and the cue bus taps before it (manual p25 items
   * 6-7, p52-56). The effect's own sound is not in here: it reaches the master
   * through the return, not through the channel.
   */
  channelLevel(index, { cueBus = false, section = 'A' } = {}) {
    const channel = this.channels[index];
    if (!channel) return 0;
    const eqMean = (channel.eqGains.high + channel.eqGains.mid + channel.eqGains.low) / 3;
    // The input selector switch sits ahead of everything else on the channel, so
    // a position with nothing plugged in silences both the master path and the
    // cue (manual p24, p25).
    const pre = channel.trimGain * eqMean * channel.inputSourceGain;
    if (cueBus) return this.cueSend(index, section) * pre;
    // MULTI I/O's insert method replaces the sound of the channel it is added to
    // with whatever the RETURN terminals carry (manual p42).
    if (this.insertReplacesChannel(index)) return 0;
    return pre * channel.faderGain * this.beatFxDryGain(index) * this.gainForChannel(index) * this.masterLevel;
  }

  /**
   * The master deck's tempo, as the AUTO measuring method sees it (manual p48):
   * the input sound of the rig is the deck's analysed tempo, so this is the
   * measurement rather than the setting. The TAP button's value is held
   * separately and wins while the section is in TAP mode.
   */
  setBpm(bpm) {
    this.beatFx.setMeasuredBpm(bpm);
    return this.beatFx.measuredBpm;
  }

  // ---------------------------------------------------------------- multi I/O

  /**
   * INSERT button (manual p44 item 4): turns the insert method on and off, and
   * blinks while it is on. The switch is what the panel drives; `insertOn` is what
   * the graph reads, and the manual's automatic switch-off rules can take that
   * away from it (p45).
   */
  setInsert(on) {
    this.insert.engaged = Boolean(on);
    return this.insert.engaged;
  }

  toggleInsert() {
    return this.setInsert(!this.insert.engaged);
  }

  /** INSERT SOURCE switch (manual p44 item 1): RETURN or the mobile device terminal. */
  setInsertSource(source) {
    const named = String(source).toUpperCase();
    if (INSERT_SOURCES.includes(named)) this.insert.source = named;
    return this.insert.source;
  }

  /** SEND CH switch (manual p44 item 2): the channel, side or bus the effect is added to. */
  setInsertSendChannel(channel) {
    const named = String(channel).toUpperCase();
    if (SEND_CHANNELS.includes(named)) this.insert.sendChannel = named;
    return this.insert.sendChannel;
  }

  /** SEND LEVEL knob (manual p44 item 3); the manual prints no range for it. */
  setInsertSendLevel(value) {
    this.insert.sendLevel = clamp(value, 0, 1);
    return this.insert.sendLevel;
  }

  /**
   * The manual's automatic switch-off (p45): MULTI I/O turns itself off when the
   * SEND CH selection points at a channel that is itself playing the RETURN
   * terminals, at a crossfader side whose channels are, or at a master sound that
   * any channel is feeding from them — the effect sound would be sent back into
   * its own input.
   */
  get insertAutoOff() {
    const returning = (channel) => channel.inputSource === 'RETURN';
    const selection = this.insert.sendChannel;
    if (selection.startsWith('CH')) {
      const target = this.channels[Number(selection.slice(2)) - 1];
      return target ? returning(target) : false;
    }
    if (selection === 'CF.A' || selection === 'CF.B') {
      const side = selection.slice(3);
      return this.channels.some((channel) => channel.crossfaderAssign === side && returning(channel));
    }
    if (selection === 'MASTER') return this.channels.some(returning);
    return false;
  }

  /** True while the insert method is on and the manual's rules leave it on. */
  get insertOn() {
    return this.insert.engaged && !this.insertAutoOff;
  }

  /**
   * The send one channel carries to the SEND terminals. The switch can pick a
   * channel, a crossfader side or the master sound, so a side position carries the
   * channels assigned to that side as the crossfader leaves them and MASTER
   * carries all four (manual p44 item 2, p45). The manual does not print where the
   * tap sits: the send leaves the channel after its fader, before the crossfader
   * and before the insert's own replacement, so it carries the sound the external
   * unit is meant to process.
   */
  insertSendGain(index) {
    const channel = this.channels[index];
    if (!channel || !this.insertOn) return 0;
    const level = this.insert.sendLevel;
    const selection = this.insert.sendChannel;
    if (selection === `CH${index + 1}`) return level;
    if (selection === 'MASTER') return level;
    const { a, b } = this.crossfaderGains();
    if (selection === 'CF.A' && channel.crossfaderAssign === 'A') return level * a;
    if (selection === 'CF.B' && channel.crossfaderAssign === 'B') return level * b;
    return 0;
  }

  /**
   * What the RETURN terminals hand back into the master sum. The return level is
   * the external unit's own output, and the unit has no control for it (manual
   * p44), so its gain is what the loop is worth: one while the insert is on and
   * zero while nothing is inserted. A browser has no unit on those terminals, so
   * the feed itself is silence.
   */
  get insertReturnGain() {
    return this.insertOn ? 1 : 0;
  }

  /**
   * The insert method replaces the original sound with the effect sound (manual
   * p42), so the channel the SEND CH switch picked stops reaching the master on
   * its own path: a channel position replaces that channel, a crossfader side
   * replaces the channels assigned to it, and MASTER replaces all four.
   */
  insertReplacesChannel(index) {
    const channel = this.channels[index];
    if (!channel || !this.insertOn) return false;
    const selection = this.insert.sendChannel;
    if (selection === `CH${index + 1}`) return true;
    if (selection === 'MASTER') return true;
    if (selection === 'CF.A') return channel.crossfaderAssign === 'A';
    if (selection === 'CF.B') return channel.crossfaderAssign === 'B';
    return false;
  }

  // ------------------------------------------------------------------ BEAT FX

  /**
   * BEAT FX is a send/return around the path the CH SELECT button picked, not an
   * insert across the master sum: `beatFxRouting` in src/core/fx.js holds the
   * reading of the manual's two footnotes (p56 footnotes 1-2, quoted there), and
   * what lives here is the gain each position opens. The engine wires one send
   * per position into the single rack's input and the rack's output back into the
   * master, so switching CH SELECT switches which tap is open and nothing is
   * rebuilt (manual p47 item 10).
   */

  /**
   * The send one channel carries to the effect's input: open on the channel the
   * CH SELECT button picked and closed on the other three (manual p47 item 10).
   * The send taps that channel after its EQ/ISO and SOUND COLOR FX and before its
   * fader, so the effect has sound with the fader at [0] (p56 footnote 2) and the
   * channel's cue bus, which taps the same node (p25 items 6-7), never hears the
   * effect's return (footnote 1). The manual prints no send level for the
   * section, so the tap is unity rather than a knob.
   */
  beatFxSendGain(index) {
    return this.beatFxTapsChannel(index) ? 1 : 0;
  }

  /**
   * True when CH SELECT applies the effect to this channel: its own position [1]-[4], or
   * a crossfader side (CF.A / CF.B) the channel's CROSS FADER ASSIGN puts it on (p47 item 10).
   */
  beatFxTapsChannel(index) {
    const routing = beatFxRouting(this.beatFx.channel);
    if (routing.channelIndex === index) return true;
    const channel = this.channels[index];
    return Boolean(routing.side && channel && channel.crossfaderAssign === routing.side);
  }

  /** A channel's Beat FX indicator (p25): lit when CH SELECT reaches it, blinking while applied. */
  beatFxChannelIndicator(index) {
    if (!this.beatFxTapsChannel(index)) return 'off';
    return this.beatFx.mix > 0 ? 'blink' : 'on';
  }

  /** The microphone's send: open while CH SELECT is on MIC (manual p47 item 10, p34-35). */
  get beatFxSendMic() {
    return this.beatFx.channel === 'MIC' ? 1 : 0;
  }

  /**
   * The master sum's send: open while CH SELECT is on MASTER (manual p47 item
   * 10). It taps the sum of the four channels, which is already past every
   * channel fader and the crossfader, so footnote 2's fader law has nothing to
   * act on here.
   */
  get beatFxSendMaster() {
    return this.beatFx.channel === 'MASTER' ? 1 : 0;
  }

  /**
   * What the return hands back into the master sum. The effect's LEVEL/DEPTH and
   * ON/OFF state are inside the unit, and the manual gives the section no return
   * level of its own (p44's SEND LEVEL belongs to MULTI I/O), so the return is
   * unity and the unit's own mix decides what is heard.
   */
  get beatFxReturnGain() {
    return 1;
  }

  /**
   * LEVEL/DEPTH's job on the original sound (manual p48 item 12, p52-56). For the
   * effects the manual calls a *balance* between the original sound and the
   * effect sound — DELAY, ECHO, PING PONG, SPIRAL, REVERB, TRANS, ROLL and
   * TRIPLET ROLL, which is BEAT_FX_BALANCE_TYPES — the knob turns the original
   * sound down as the effect comes up, so the path CH SELECT picked carries
   * (1 - LEVEL/DEPTH) into the master while the effect is on. For the rest the
   * manual gives the knob a job on the effect alone ("effect level", "ratio of
   * sound overlay", "volume of the oscillator"), so the original sound stays at
   * full and only the return moves.
   *
   * Which node carries it is the model's reading: the manual prints the knob's
   * role and no node. It has to be the channel's own path *after* its fader — the
   * cue bus taps before the fader (p25 items 6-7), so the cue keeps hearing the
   * channel rather than the balance, and the effect's send is ahead of the fader,
   * so at the fader's [0] the original sound is gone however the knob sits (p56
   * footnote 2).
   */
  beatFxDryGain(index) {
    return this.beatFxTapsChannel(index) ? this.beatFxBalance : 1;
  }

  /** The master sum's own balance gain while CH SELECT is on MASTER (manual p47 item 10). */
  get beatFxMasterDryGain() {
    return this.beatFx.channel === 'MASTER' ? this.beatFxBalance : 1;
  }

  /** The microphone path's own balance gain while CH SELECT is on MIC (manual p47 item 10). */
  get beatFxMicDryGain() {
    return this.beatFx.channel === 'MIC' ? this.beatFxBalance : 1;
  }

  /**
   * The balance itself: the original sound at full with the knob counterclockwise
   * and gone at the clockwise end (manual p48 item 12, p52-56). It is 1 whenever
   * the effect is off or the X-PAD is untouched, because the knob only has a
   * balance to apply while the unit is passing sound.
   */
  get beatFxBalance() {
    if (!BEAT_FX_BALANCE_TYPES.includes(this.beatFx.type)) return 1;
    return beatFxBalanceGains(this.beatFx.mix).dry;
  }

  // ----------------------------------------------------------------- LINK CUE

  /**
   * LINK CUE button (manual p31). `deckId` names the player it monitors; the deck
   * calls that follow are the model's, so a panel binds these rather than reaching
   * into a deck.
   */
  setLinkCue(on, deckId) {
    if (on) this.linkCue.press(deckId);
    else this.linkCue.release();
    return this.linkCue.held;
  }

  /** The condition a deck panel monitors before it calls Touch Cue (CDJ manual p.48). */
  linkCueArmedFor(deckId) {
    return this.linkCue.armedFor(deckId);
  }

  /** TOUCH CUE (CDJ-3000 manual p.48): monitor a point without moving the transport. */
  touchCueAt(deck, seconds) {
    return this.linkCue.touchCueAt(deck, seconds);
  }

  /** The finger leaves the waveform. */
  releaseTouchCue(deck) {
    return this.linkCue.releaseTouchCue(deck);
  }

  toJSON() {
    return {
      crossfader: this.crossfader,
      crossfaderCurve: this.crossfaderCurve,
      eqCurve: this.eqCurve,
      masterLevel: this.masterLevel,
      masterOutput: {
        attenuationDb: this.masterAttenuationDb,
        format: this.masterMono ? 'MONO' : 'STEREO',
      },
      boothLevel: this.boothLevel,
      boothEq: { ...this.boothEq },
      boothOutput: {
        attenuationDb: this.boothAttenuationDb,
        format: this.boothMono ? 'MONO' : 'STEREO',
        muteWhenMicOn: this.boothMuteWhenMicOn,
        muted: this.boothMuted,
      },
      colorFx: { type: this.colorFxType, parameter: this.colorFxParameter, centerLock: this.centerLock, on: this.colorFxEnabled },
      insert: {
        engaged: this.insert.engaged,
        source: this.insert.source,
        sendChannel: this.insert.sendChannel,
        sendLevel: this.insert.sendLevel,
        on: this.insertOn,
        autoOff: this.insertAutoOff,
      },
      linkCue: this.linkCue.toJSON(),
      beatFx: {
        type: this.beatFx.type,
        beat: this.beatFx.fraction,
        timeMillis: this.beatFx.timeMillis,
        bpm: this.beatFx.bpm,
        bpmMode: this.beatFx.bpmMode,
        quantize: this.beatFx.quantize,
        channel: this.beatFx.channel,
        level: this.beatFx.level,
        depth: this.beatFx.depth,
        active: this.beatFx.active,
        bands: { ...this.beatFx.frequencyBands },
      },
      mic: this.mic.toJSON(),
      headphones: {
        A: { ...this.headphones.A },
        B: { ...this.headphones.B },
      },
      channels: this.channels.map((channel) => ({
        trimDb: channel.trimDb,
        eq: { ...channel.eq },
        fader: channel.fader,
        cueA: channel.cueA,
        cueB: channel.cueB,
        assign: channel.crossfaderAssign,
        colorFx: channel.colorFx,
        inputSource: channel.inputSource,
      })),
    };
  }
}
