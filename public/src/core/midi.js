// Portions (c) Dinkum, MIT, see THIRD-PARTY-NOTICES.md. Other parts Copyright (c) 2026 M3DS AI. All rights reserved. See LICENSE.
import { clamp } from './units.js';

/**
 * MIDI — what the two units put on the wire, held as a model.
 *
 * Both units send MIDI over USB. The mixer: "if you connect a PC/Mac or mobile
 * device with MIDI software installed, to the unit via a USB cable, you can
 * control the DJ software via the unit" (DJM-A9 manual p57). The player: "if you
 * use a USB cable to connect a PC/Mac with MIDI or HID compatible software (DJ
 * application) installed, you can control the application from the unit"
 * (CDJ-3000 manual p71). Each unit carries its own channel — MIDI CH in the
 * mixer's MY SETTINGS (DJM-A9 manual p57, p80) and MIDI CHANNEL in the player's
 * [UTILITY] settings (CDJ-3000 manual p71, p76) — so one `MidiSettings` belongs
 * to one unit and the page builds one `MidiOut` per unit.
 *
 * The byte-level chart is not in either instruction manual: both point at it
 * ("For details on the unit's MIDI messages, visit the URL below.
 * pioneerdj.com/support/" — DJM-A9 p57, CDJ-3000 p71) and it is a separate
 * document per product, downloaded from AlphaTheta's support site:
 *
 *  - "DJM-A9 MIDI Message List" (six pages; the table runs p2 to p6). It has a
 *    Group column, a Part No. column and a UI name column, and every entry below
 *    cites its page, its Group and its Part No.
 *  - "CDJ-3000 MIDI Message List" (five pages; the table runs p3 to p5). It has a
 *    Part No. column and a UI name column and no Group column, and every entry
 *    below cites its page and its Part No.
 *
 * Nothing here is carried over from another unit's chart. The numbers are the
 * ones those two documents print; where a document prints a value but not what it
 * means, the entry carries an `unsourced` list naming exactly what is missing and
 * the reading this module takes, and MIDI_UNSOURCED repeats every one of them in
 * one place.
 *
 * The port is injected. Web MIDI (`navigator.requestMIDIAccess`) is the page's,
 * and `src/core` never touches a browser API — so `MidiOut` takes an object
 * shaped `{ send(data) }` and knows nothing about where the bytes go.
 */

/** MIDI CH / MIDI CHANNEL: 1* to 16 on both units (DJM-A9 p80, CDJ-3000 p76). */
export const MIDI_CHANNELS = Array.from({ length: 16 }, (_, index) => index + 1);
export const MIDI_CHANNEL_DEFAULT = 1;

/** MIDI BUTTON TYPE (DJM-A9 p80): TOGGLE* or TRIGGER. */
export const MIDI_BUTTON_TYPES = ['TOGGLE', 'TRIGGER'];
export const MIDI_BUTTON_TYPE_DEFAULT = 'TOGGLE';

export const MIDI_DATA_MAX = 0x7f;
export const MIDI_OFF = 0x00;
export const MIDI_ON = 0x7f;

/**
 * The status bytes the two charts use, from their own footnote *1 — "n : value
 * of channel No. / 9n : Note / Bn : Control Change (CC)" — plus the System Real
 * Time messages the DJM-A9's MIDI START/STOP button sends (manual p58).
 */
export const MIDI_STATUS = {
  NOTE_ON: 0x90,
  CONTROL_CHANGE: 0xb0,
  TIMING_CLOCK: 0xf8,
  START: 0xfa,
  STOP: 0xfc,
};

/**
 * What the mixer's MIDI BUTTON TYPE setting does to a button. The manual prints
 * the setting's two values and its factory value — "Sets the MIDI signal
 * transmission method. Setting values: TOGGLE*, TRIGGER" (p80) — and never says
 * what either method is, so this reading is the model's and is marked unsourced
 * on the entries it reaches.
 */
export const MIDI_BUTTON_LAWS = { TOGGLE: 'toggle', TRIGGER: 'trigger' };

/** A continuous control's value law when the entry names none. */
const POSITION = 'position';
/** The jog's speed, around the chart's 64 for stop. */
const SPEED = 'speed';
/** The rotary selector's signed count. */
const DELTA = 'delta';

const DJM_LIST = 'DJM-A9 MIDI Message List';
const CDJ_LIST = 'CDJ-3000 MIDI Message List';

/** The citation every entry carries: the document, its page and its row. */
const djm = (page, group, part) => `${DJM_LIST} p${page}, ${group} row ${part}`;
const cdj = (page, part) => `${CDJ_LIST} p${page}, row ${part}`;

/**
 * A knob or fader: Control Change, and the chart's Data 2 column is the whole
 * travel, printed as `00(Min) - 7F(Max)`. `model` names the range the control's
 * own value runs over when it is not already a 0..1 position; `law` overrides the
 * linear read for the two rows that have their own law (the jog, the selector).
 */
const knob = (page, group, part, label, number, extra = {}) => ({
  kind: 'control',
  signal: 'continuous',
  number,
  span: [0x00, MIDI_DATA_MAX],
  law: POSITION,
  group,
  part,
  label,
  source: djm(page, group, part),
  ...extra,
});

/**
 * A switch whose one message carries the position it was moved to: the chart
 * prints a data 2 byte per position under one Data 1 (CROSSFADER ASSIGN Bn 41
 * with 0, 40 and 7F, and the same shape for the two curve switches). A row the
 * chart prints as a Note rather than a Control Change passes `kind: 'note'`
 * (INSERT SOURCE, 9n 6F).
 */
const select = (page, group, part, label, number, positions, extra = {}) => ({
  kind: 'control',
  signal: 'select',
  number,
  positions,
  group,
  part,
  label,
  source: djm(page, group, part),
  ...extra,
});

/** A button whose data 2 is `00:OFF / 7F:ON`, sent as a Control Change (Bn). */
const ccButton = (page, group, part, label, number, extra = {}) => ({
  kind: 'control',
  signal: 'onoff',
  number,
  press: 'trigger/toggle',
  group,
  part,
  label,
  source: djm(page, group, part),
  ...extra,
});

/** The same, sent as a Note (9n). */
const noteButton = (page, group, part, label, number, extra = {}) => ({
  kind: 'note',
  signal: 'onoff',
  number,
  press: 'trigger/toggle',
  group,
  part,
  label,
  source: djm(page, group, part),
  ...extra,
});

/**
 * A one-of-N selection sent as one Note per position, the chart's rows marked
 * with footnote *2: "Previously selected: OFF / Newly selected: ON".
 */
const radio = (page, group, part, label, positions, extra = {}) => ({
  kind: 'note',
  signal: 'radio',
  positions,
  group,
  part,
  label,
  source: djm(page, group, part),
  ...extra,
});

/** A player knob, the jog or the jog's ring: Control Change (CDJ chart p3). */
const cdjKnob = (page, part, label, number, extra = {}) => ({
  kind: 'control',
  signal: 'continuous',
  number,
  span: [0x00, MIDI_DATA_MAX],
  law: POSITION,
  part,
  label,
  source: cdj(page, part),
  ...extra,
});

/**
 * A player button. The player has no MIDI BUTTON TYPE setting — its [UTILITY]
 * settings list MIDI CHANNEL and nothing about buttons (CDJ-3000 manual p76) —
 * and the chart prints `00:OFF / 7F:ON` for a press, so these follow the press.
 */
const cdjButton = (page, part, label, number, extra = {}) => ({
  kind: 'note',
  signal: 'onoff',
  number,
  press: 'momentary',
  part,
  label,
  source: cdj(page, part),
  ...extra,
});

/**
 * The DJM-A9's control set, one entry per row of the chart.
 *
 * The position names are the model's own where the model has a name for the
 * position (src/core/mixer.js INPUT_SOURCES, SEND_CHANNELS, CROSSFADER_ASSIGN,
 * EQ_CURVES, FADER_CURVES, CROSSFADER_CURVES, and src/core/fx.js
 * BEAT_FX_TYPES, CHANNEL_BEAT_FX), with the chart's printed name as an alias
 * where the two differ, so a panel can pass either. Where the chart prints a
 * position the model has not got (the two USB A and B ports the model holds as
 * one position, the MIC row of SEND CH, the crossfader sides of CH SELECT), the
 * chart's own name is the key and the model's name is the alias.
 */
export const DJM_A9_MIDI = {
  // --------------------------------------------------------------- microphone
  'mixer.mic.eq.hi': knob(2, 'MIC', 'L1', 'EQ HI', 0x1e, { model: { min: -12, max: 12, unit: 'db' } }),
  'mixer.mic.eq.low': knob(2, 'MIC', 'L2', 'EQ LOW', 0x1f, { model: { min: -12, max: 12, unit: 'db' } }),
  'mixer.mic.talkover': noteButton(2, 'MIC', 'L3', 'TALK OVER', 0x61),
  'mixer.mic.fx.ECHO': ccButton(2, 'MIC', 'L4', 'MIC FX ECHO', 0x61),
  'mixer.mic.fx.PITCH': ccButton(2, 'MIC', 'L5', 'MIC FX PITCH', 0x62),
  'mixer.mic.fx.MEGAPHONE': ccButton(2, 'MIC', 'L6', 'MIC FX MEGAPHONE', 0x63),
  'mixer.mic.fxParameter': knob(2, 'MIC', 'L7', 'MIC FX PARAMETER', 0x64),
  'mixer.mic.reverb': noteButton(2, 'MIC', 'L8', 'MIC REVERB', 0x60),
  'mixer.mic.reverbParameter': knob(2, 'MIC', 'L9', 'MIC REVERB PARAMETER', 0x65),
  'mixer.mic.on': noteButton(2, 'MIC', 'L10', 'MIC ON', 0x62),

  // ----------------------------------------------------------- sound color FX
  // The chart's rows are the six EFFECT buttons in its own order (SPACE, DUB
  // ECHO, CRUSH, SWEEP, NOISE, FILTER) and each carries its own number, so the
  // order does not matter to the mapping. The model's SOUND_COLOR_FX list is the
  // panel's order; the keys here are the model's own names.
  'mixer.colorFx.type.SPACE': noteButton(2, 'SOUND COLOR FX', 'L12', 'EFFECT SPACE', 0x55),
  'mixer.colorFx.type.DUB ECHO': noteButton(2, 'SOUND COLOR FX', 'L13', 'EFFECT DUB ECHO', 0x69),
  'mixer.colorFx.type.CRUSH': noteButton(2, 'SOUND COLOR FX', 'L14', 'EFFECT CRUSH', 0x6a),
  'mixer.colorFx.type.SWEEP': noteButton(2, 'SOUND COLOR FX', 'L15', 'EFFECT SWEEP', 0x6b),
  'mixer.colorFx.type.NOISE': noteButton(2, 'SOUND COLOR FX', 'L16', 'EFFECT NOISE', 0x56),
  'mixer.colorFx.type.FILTER': noteButton(2, 'SOUND COLOR FX', 'L17', 'EFFECT FILTER', 0x57),
  'mixer.colorFx.parameter': knob(2, 'SOUND COLOR FX', 'L18', 'PARAMETER', 0x6c),

  // ------------------------------------------------------------ headphones A
  'mixer.headphones.A.linkCue': noteButton(2, 'HEADPHONES A', 'L19', 'LINK CUE A', 0x0f),
  'mixer.headphones.A.monoSplit': noteButton(2, 'HEADPHONES A', 'L20', 'MONO/SPLIT', 0x21),
  'mixer.headphones.A.mix': knob(2, 'HEADPHONES A', 'L21', 'MIXING', 0x1b),
  'mixer.headphones.A.level': knob(2, 'HEADPHONES A', 'L22', 'LEVEL', 0x1a),

  // ------------------------------------------------------------------ CH1
  // INPUT SELECTOR's positions: the chart prints BLUETOOTH, A, B, DIGITAL, LINE,
  // PHONO, RETURN and USB as eight separate notes under one Part No. The model
  // holds one position for the two USB ports, `USB A, B` (src/core/mixer.js
  // INPUT_SOURCES, the manual's own switch position name, p24), so that position
  // takes the chart's A row and the B row is carried under the chart's own name.
  'mixer.ch1.inputSource': radio(2, 'CH1', 'C1', 'INPUT SELECTOR', {
    Bluetooth: 0x51, A: 0x35, B: 0x42, 'USB A, B': 0x35, DIGITAL: 0x32,
    LINE: 0x33, PHONO: 0x34, RETURN: 0x43, USB: 0x4a,
  }, {
    unsourced: ['The chart prints two positions, A and B, where the model holds one; `USB A, B` takes the A row.'],
  }),
  'mixer.ch1.trim': knob(2, 'CH1', 'C2', 'TRIM', 0x01, {
    model: { min: -26, max: 9, unit: 'db', sourced: false },
    unsourced: ['The manual documents TRIM without a range (p25), so the knob\'s travel is read against the mixer model\'s own -26 dB to +9 dB (src/core/mixer.js TRIM_MAX_DB).'],
  }),
  'mixer.ch1.eq.hi': knob(2, 'CH1', 'C3', 'HI', 0x02, { model: { min: -26, max: 6, unit: 'db' } }),
  'mixer.ch1.eq.mid': knob(2, 'CH1', 'C4', 'MID', 0x03, { model: { min: -26, max: 6, unit: 'db' } }),
  'mixer.ch1.eq.low': knob(2, 'CH1', 'C5', 'LOW', 0x04, { model: { min: -26, max: 6, unit: 'db' } }),
  'mixer.ch1.color': knob(2, 'CH1', 'C6', 'COLOR', 0x05, { model: { min: -1, max: 1, unit: 'detent' } }),
  'mixer.ch1.cueA': noteButton(2, 'CH1', 'C7', 'CUE A', 0x0a),
  'mixer.ch1.cueB': noteButton(2, 'CH1', 'C7', 'CUE B', 0x10),
  'mixer.ch1.fader': knob(2, 'CH1', 'C8', 'CH FADER', 0x11),
  'mixer.ch1.assign': select(2, 'CH1', 'C9', 'CROSSFADER ASSIGN', 0x41, { A: 0x00, THRU: 0x40, B: 0x7f }),

  // ------------------------------------------------------------------ CH2
  'mixer.ch2.inputSource': radio(3, 'CH2', 'C1', 'INPUT SELECTOR', {
    Bluetooth: 0x52, A: 0x39, B: 0x44, 'USB A, B': 0x39, DIGITAL: 0x36,
    LINE: 0x37, PHONO: 0x38, RETURN: 0x45, USB: 0x4b,
  }, {
    unsourced: ['The chart prints two positions, A and B, where the model holds one; `USB A, B` takes the A row.'],
  }),
  'mixer.ch2.trim': knob(3, 'CH2', 'C2', 'TRIM', 0x06, {
    model: { min: -26, max: 9, unit: 'db', sourced: false },
    unsourced: ['The manual documents TRIM without a range (p25), so the knob\'s travel is read against the mixer model\'s own -26 dB to +9 dB (src/core/mixer.js TRIM_MAX_DB).'],
  }),
  'mixer.ch2.eq.hi': knob(3, 'CH2', 'C3', 'HI', 0x07, { model: { min: -26, max: 6, unit: 'db' } }),
  'mixer.ch2.eq.mid': knob(3, 'CH2', 'C4', 'MID', 0x08, { model: { min: -26, max: 6, unit: 'db' } }),
  'mixer.ch2.eq.low': knob(3, 'CH2', 'C5', 'LOW', 0x09, { model: { min: -26, max: 6, unit: 'db' } }),
  'mixer.ch2.color': knob(3, 'CH2', 'C6', 'COLOR', 0x0a, { model: { min: -1, max: 1, unit: 'detent' } }),
  'mixer.ch2.cueA': noteButton(3, 'CH2', 'C7', 'CUE A', 0x0b),
  // CH2's CUE B and CH FADER rows are the chart's own anomaly: it prints CUE B as
  // a Control Change and CH FADER as a Note, and prints the button's Details and
  // MIDI Type cells on the fader's row, where CH1, CH3 and CH4 all print both CUE
  // buttons as Notes and the fader as a Control Change. Both the English and the
  // Japanese revision print it this way, so the entries hold what the chart
  // prints rather than the pattern it breaks.
  'mixer.ch2.cueB': ccButton(3, 'CH2', 'C7', 'CUE B', 0x11, {
    unsourced: ['The chart prints this row as Bn 11 where every other channel prints its CUE buttons as Notes, and prints the fader row below it as 9n 12 with the button cells (00:OFF / 7F:ON, Trigger/Toggle) beside it. The two status bytes read as a swap, and taking them as printed makes CH2 CUE B collide with CH1 CH FADER (Bn 11) on the same unit while the pattern reading collides with nothing. Held as printed, because the pattern would be a guess.'],
  }),
  'mixer.ch2.fader': noteButton(3, 'CH2', 'C8', 'CH FADER', 0x12, {
    unsourced: ['Printed as a Note with the button cells (00:OFF / 7F:ON, Trigger/Toggle), where CH1, CH3 and CH4 print the fader as a Control Change over its travel. As printed it collides with CH3 CUE B (9n 12) on the same unit; as the pattern reads it (Bn 12) it collides with nothing. Held as printed.'],
  }),
  'mixer.ch2.assign': select(3, 'CH2', 'C9', 'CROSSFADER ASSIGN', 0x42, { A: 0x00, THRU: 0x40, B: 0x7f }),

  // ------------------------------------------------------------------ CH3
  'mixer.ch3.inputSource': radio(3, 'CH3', 'C1', 'INPUT SELECTOR', {
    Bluetooth: 0x53, A: 0x3d, B: 0x46, 'USB A, B': 0x3d, DIGITAL: 0x3a,
    LINE: 0x3b, PHONO: 0x3c, RETURN: 0x47, USB: 0x4c,
  }, {
    unsourced: ['The chart prints two positions, A and B, where the model holds one; `USB A, B` takes the A row.'],
  }),
  'mixer.ch3.trim': knob(3, 'CH3', 'C2', 'TRIM', 0x0c, {
    model: { min: -26, max: 9, unit: 'db', sourced: false },
    unsourced: ['The manual documents TRIM without a range (p25), so the knob\'s travel is read against the mixer model\'s own -26 dB to +9 dB (src/core/mixer.js TRIM_MAX_DB).'],
  }),
  'mixer.ch3.eq.hi': knob(3, 'CH3', 'C3', 'HI', 0x0e, { model: { min: -26, max: 6, unit: 'db' } }),
  'mixer.ch3.eq.mid': knob(3, 'CH3', 'C4', 'MID', 0x0f, { model: { min: -26, max: 6, unit: 'db' } }),
  'mixer.ch3.eq.low': knob(3, 'CH3', 'C5', 'LOW', 0x15, { model: { min: -26, max: 6, unit: 'db' } }),
  'mixer.ch3.color': knob(3, 'CH3', 'C6', 'COLOR', 0x16, { model: { min: -1, max: 1, unit: 'detent' } }),
  'mixer.ch3.cueA': noteButton(3, 'CH3', 'C7', 'CUE A', 0x0c),
  'mixer.ch3.cueB': noteButton(3, 'CH3', 'C7', 'CUE B', 0x12),
  'mixer.ch3.fader': knob(3, 'CH3', 'C8', 'CH FADER', 0x13),
  'mixer.ch3.assign': select(3, 'CH3', 'C9', 'CROSSFADER ASSIGN', 0x43, { A: 0x00, THRU: 0x40, B: 0x7f }),

  // ------------------------------------------------------------------ CH4
  'mixer.ch4.inputSource': radio(4, 'CH4', 'C1', 'INPUT SELECTOR', {
    Bluetooth: 0x54, A: 0x41, B: 0x48, 'USB A, B': 0x41, DIGITAL: 0x3e,
    LINE: 0x3f, PHONO: 0x40, RETURN: 0x49, USB: 0x4d,
  }, {
    unsourced: ['The chart prints two positions, A and B, where the model holds one; `USB A, B` takes the A row.'],
  }),
  'mixer.ch4.trim': knob(4, 'CH4', 'C2', 'TRIM', 0x50, {
    model: { min: -26, max: 9, unit: 'db', sourced: false },
    unsourced: ['The manual documents TRIM without a range (p25), so the knob\'s travel is read against the mixer model\'s own -26 dB to +9 dB (src/core/mixer.js TRIM_MAX_DB).'],
  }),
  'mixer.ch4.eq.hi': knob(4, 'CH4', 'C3', 'HI', 0x51, { model: { min: -26, max: 6, unit: 'db' } }),
  // The chart prints CH4's MID knob as 5C where its LOW is 52 and its COLOR 53.
  // Printed that way in the English and the Japanese revision; held as printed.
  'mixer.ch4.eq.mid': knob(4, 'CH4', 'C4', 'MID', 0x5c, {
    model: { min: -26, max: 6, unit: 'db' },
    unsourced: ['Printed as 5C, out of the order the other three channels follow (CH1 03, CH2 08, CH3 0F); held as printed.'],
  }),
  'mixer.ch4.eq.low': knob(4, 'CH4', 'C5', 'LOW', 0x52, { model: { min: -26, max: 6, unit: 'db' } }),
  'mixer.ch4.color': knob(4, 'CH4', 'C6', 'COLOR', 0x53, { model: { min: -1, max: 1, unit: 'detent' } }),
  'mixer.ch4.cueA': noteButton(4, 'CH4', 'C7', 'CUE A', 0x0d),
  'mixer.ch4.cueB': noteButton(4, 'CH4', 'C7', 'CUE B', 0x13),
  'mixer.ch4.fader': knob(4, 'CH4', 'C8', 'CH FADER', 0x14),
  'mixer.ch4.assign': select(4, 'CH4', 'C9', 'CROSSFADER ASSIGN', 0x44, { A: 0x00, THRU: 0x40, B: 0x7f }),

  // --------------------------------------------- crossfader, master and booth
  'mixer.crossfader': knob(4, 'CROSSFADER', 'C10', 'CROSSFADER', 0x0b, { model: { min: -1, max: 1 } }),
  'mixer.master.level': knob(4, 'MASTER', 'R1', 'MASTER LEVEL', 0x18),
  'mixer.booth.eq.hi': knob(4, 'BOOTH MONITOR', 'R2', 'EQ HI', 0x6d, { model: { min: -12, max: 6, unit: 'db' } }),
  'mixer.booth.eq.low': knob(4, 'BOOTH MONITOR', 'R3', 'EQ LOW', 0x6e, { model: { min: -12, max: 6, unit: 'db' } }),
  'mixer.booth.level': knob(4, 'BOOTH MONITOR', 'R4', 'BOOTH LEVEL', 0x19),
  'mixer.cueMaster.A': noteButton(4, 'MASTER CUE', 'R5', 'CUE A', 0x0e),
  'mixer.cueMaster.B': noteButton(4, 'MASTER CUE', 'R6', 'CUE B', 0x14),

  // ------------------------------------------------------------ headphones B
  'mixer.headphones.B.linkCue': noteButton(4, 'HEADPHONES B', 'R7', 'LINK CUE', 0x15),
  // The chart prints HEADPHONES B's MONO/SPLIT as a Control Change (Bn 22) where
  // HEADPHONES A's is a Note (9n 21). Printed that way; held as printed.
  'mixer.headphones.B.monoSplit': ccButton(4, 'HEADPHONES B', 'R8', 'MONO/SPLIT', 0x22),
  'mixer.headphones.B.mix': knob(4, 'HEADPHONES B', 'R9', 'MIXING', 0x55),
  'mixer.headphones.B.level': knob(4, 'HEADPHONES B', 'R10', 'LEVEL', 0x56),

  // --------------------------------------------------------------- switches
  // EQ CURVE: the chart prints ISOLATOR and EQ, the model holds ISOLATOR and
  // EQUALIZER (src/core/mixer.js EQ_CURVES), so both names are keys.
  'mixer.eqCurve': select(4, 'EQ CURVE', 'R11', 'EQ CURVE', 0x21, { ISOLATOR: 0x00, EQ: 0x7f, EQUALIZER: 0x7f }),
  // The chart's three positions are LEFT, CENTER and RIGHT; the model's curve
  // lists are printed left to right in src/core/mixer.js (FADER_CURVES, manual
  // p26 item 16; CROSSFADER_CURVES, p26-27 item 17), so its names are keys too.
  'mixer.faderCurve': select(4, 'CH FADER', 'R12', 'CH FADER CURVE', 0x5e, {
    LEFT: 0x00, 'steep-top': 0x00, CENTER: 0x40, gradual: 0x40, RIGHT: 0x7f, 'steep-bottom': 0x7f,
  }),
  'mixer.crossfaderCurve': select(4, 'CROSSFADER', 'R13', 'CROSSFADER CURVE', 0x5f, {
    LEFT: 0x00, steep: 0x00, CENTER: 0x40, intermediate: 0x40, RIGHT: 0x7f, gradual: 0x7f,
  }),

  // --------------------------------------------------------------- multi I/O
  'mixer.insert.sendChannel': radio(5, 'MULTI I/O', 'R14', 'SEND CH', {
    CH1: 0x22, CH2: 0x23, CH3: 0x24, CH4: 0x25, MIC: 0x26,
    'CF.A': 0x27, 'CF.B': 0x28, MASTER: 0x29,
  }),
  'mixer.insert.source': select(5, 'MULTI I/O', 'R15', 'INSERT SOURCE', 0x6f, { RETURN: 0x00, USB: 0x7f }, { kind: 'note' }),
  'mixer.insert.sendLevel': knob(5, 'MULTI I/O', 'R16', 'SEND LEVEL', 0x71),
  // INSERT is one of the two rows whose MIDI Type column says Toggle on its own,
  // so the mixer's MIDI BUTTON TYPE setting does not reach it.
  'mixer.insert.engaged': ccButton(5, 'MULTI I/O', 'R17', 'INSERT', 0x40, { press: 'toggle' }),

  // --------------------------------------------------------------- beat FX
  // R18 is one Part No. with two rows: the pad's slide (Bn 74, the travel) and
  // the pad's touch (Bn 72, 00:OFF / 7F:ON). The touch row's MIDI Type column is
  // "-", so it follows the press.
  'mixer.beatFx.xpad': knob(5, 'BEAT EFFECTS', 'R18', 'X-PAD', 0x74),
  'mixer.beatFx.xpadTouch': ccButton(5, 'BEAT EFFECTS', 'R18', 'X-PAD touch', 0x72, {
    press: 'trigger',
    note: 'The chart prints CC 72 for the X-PAD touch and CC 72 again for ON/OFF (row R29); the two rows carry the same number.',
  }),
  'mixer.beatFx.beatLeft': ccButton(5, 'BEAT EFFECTS', 'R19', 'BEAT (LEFT)', 0x4c),
  'mixer.beatFx.beatRight': ccButton(5, 'BEAT EFFECTS', 'R20', 'BEAT (RIGHT)', 0x4d),
  'mixer.beatFx.autoTap': ccButton(5, 'BEAT EFFECTS', 'R21', 'AUTO/TAP', 0x45),
  // TAP is the chart's one row whose MIDI Type column says Trigger on its own.
  'mixer.beatFx.tap': ccButton(5, 'BEAT EFFECTS', 'R22', 'TAP', 0x4e, { press: 'trigger' }),
  'mixer.beatFx.quantize': noteButton(5, 'BEAT EFFECTS', 'R23', 'QUANTIZE', 0x76),
  'mixer.beatFx.frequency.LOW': ccButton(5, 'BEAT EFFECTS', 'R24', 'EFFECT FREQUENCY LOW', 0x68),
  'mixer.beatFx.frequency.MID': ccButton(5, 'BEAT EFFECTS', 'R24', 'EFFECT FREQUENCY MID', 0x67),
  'mixer.beatFx.frequency.HI': ccButton(5, 'BEAT EFFECTS', 'R24', 'EFFECT FREQUENCY HI', 0x66),
  // EFFECT SELECT carries footnote *2, so it is one selection over fourteen
  // positions: the model's BEAT_FX_TYPES are the chart's own fourteen names.
  'mixer.beatFx.type': radio(5, 'BEAT EFFECTS', 'R25', 'EFFECT SELECT', {
    DELAY: 0x2a, ECHO: 0x37, 'PING PONG': 0x33, SPIRAL: 0x2b, HELIX: 0x3e, REVERB: 0x36,
    FLANGER: 0x32, PHASER: 0x39, FILTER: 0x3b, 'TRIPLET FILTER': 0x3a, TRANS: 0x35,
    ROLL: 0x2e, 'TRIPLET ROLL': 0x2f, MOBIUS: 0x3d,
  }),
  // CH SELECT carries footnote *2 too. The chart prints 1, 2, 3, 4, MIC, CF.A,
  // CF.B and MST; the model's CHANNEL_BEAT_FX prints the channels as CH1 to CH4
  // and the master as MASTER, and has no crossfader side, so both spellings are
  // keys for the rows the model reaches and the sides are the chart's alone.
  'mixer.beatFx.channel': radio(5, 'BEAT EFFECTS', 'R26', 'CH SELECT', {
    CH1: 0x01, CH2: 0x02, CH3: 0x03, CH4: 0x04, MIC: 0x05, 'CF.A': 0x06, 'CF.B': 0x07,
    MST: 0x08, MASTER: 0x08,
  }),
  // The chart's only two-byte control: an MSB and an LSB, each 00(Min) - 7F(Max).
  'mixer.beatFx.time': {
    kind: 'control14',
    signal: 'continuous',
    numbers: [0x0d, 0x2d],
    span: [0x00, MIDI_DATA_MAX],
    group: 'BEAT EFFECTS',
    part: 'R27',
    label: 'TIME',
    source: djm(6, 'BEAT EFFECTS', 'R27'),
    note: 'The row\'s own footnote: "When FLANGER, PHASER or FILTER is selected, the value is halved. When a negative value is selected, it is set to a positive value."',
    unsourced: ['The model\'s TIME knob holds an effect time in milliseconds with a range per effect (src/core/fx.js BEAT_FX_SPECS, manual p52-56); nothing prints how a time becomes this 14-bit value, so the entry takes the knob\'s own travel as 0..1.'],
  },
  'mixer.beatFx.level': knob(6, 'BEAT EFFECTS', 'R28', 'LEVEL/DEPTH', 0x5b),
  'mixer.beatFx.onOff': ccButton(6, 'BEAT EFFECTS', 'R29', 'ON/OFF', 0x72, {
    press: 'toggle',
    note: 'The second row whose MIDI Type column says Toggle on its own, and the second row to carry CC 72 (see the X-PAD touch).',
  }),

  // The chart's last row has no control behind it: the timing clock the mixer
  // sends at the BPM it is measuring, and the one message the MIDI ON/OFF button
  // does not gate (manual p58).
  'mixer.clock': {
    kind: 'clock',
    signal: 'clock',
    group: 'Timing Clock',
    part: '-',
    label: 'Timing Clock',
    source: `${DJM_LIST} p6, Timing Clock row`,
  },
};

/** The chart's BEAT LOOP buttons: the beat count and the label it prints. */
export const CDJ_BEAT_LOOP_LABELS = [
  { beats: 1 / 16, label: '1/16' },
  { beats: 1 / 8, label: '1/8' },
  { beats: 1 / 4, label: '1/4' },
  { beats: 1 / 2, label: '1/2' },
  { beats: 1, label: '1' },
  { beats: 2, label: '2' },
  { beats: 4, label: '4' },
  { beats: 8, label: '8' },
  { beats: 16, label: '16' },
  { beats: 32, label: '32' },
  { beats: 1 / 3, label: '1/3' },
  { beats: 3 / 4, label: '3/4' },
  { beats: 3, label: '3' },
  { beats: 6, label: '6' },
  { beats: 9, label: '9' },
  { beats: 3 / 2, label: '3/2' },
  { beats: 5, label: '5' },
  { beats: 7, label: '7' },
];

/** The chart's BEAT JUMP buttons, the GUI ladder under the two arrow buttons. */
export const CDJ_BEAT_JUMP_LABELS = [
  { beats: 1 / 2, label: '1/2' },
  { beats: 1, label: '1' },
  { beats: 2, label: '2' },
  { beats: 4, label: '4' },
  { beats: 8, label: '8' },
  { beats: 16, label: '16' },
  { beats: 32, label: '32' },
  { beats: 64, label: '64' },
];

/**
 * The control name for one of the deck's BEAT LOOP buttons, from the beat count
 * the deck's own ladder holds (src/core/loop.js AUTO_LOOP_BEATS, 1/8 to 32). The
 * chart prints eighteen buttons and the deck's ladder nine; a beat count the
 * chart has no button for has no control and answers null.
 */
export function beatLoopControl(beats) {
  const found = CDJ_BEAT_LOOP_LABELS.find((candidate) => candidate.beats === beats);
  return found ? `deck.beatLoop.${found.label}` : null;
}

/**
 * The control name for one of the deck's BEAT JUMP buttons: the GUI ladder, which
 * is the same eight values the deck's own BEAT JUMP BEAT VALUE setting offers
 * (src/core/beatjump.js BEAT_JUMP_SIZES). The two arrow buttons under the loop
 * section are their own row and their own controls, `deck.beatJump16.fwd` and
 * `deck.beatJump16.rev`.
 */
export function beatJumpControl(direction, beats) {
  const found = CDJ_BEAT_JUMP_LABELS.find((candidate) => candidate.beats === beats);
  if (!found) return null;
  return `deck.beatJump.${direction > 0 ? 'fwd' : 'rev'}.${found.label}`;
}

/**
 * The CDJ-3000's control set, one entry per row of the chart.
 *
 * The player has no switch and no selection message in its chart: every control
 * is either a knob or the jog (Control Change, data 2 is the value) or a button
 * (Note, 00:OFF / 7F:ON). The BEAT LOOP and BEAT JUMP rows are eighteen and
 * sixteen buttons rather than one selection, so each carries its own control
 * name — `beatLoopControl` and `beatJumpControl` build them from a beat count.
 */
export const CDJ_3000_MIDI = {
  // ------------------------------------------------------------ knobs and jog
  'deck.jog': cdjKnob(3, '1', 'JOG(TOUCH)', 0x10, {
    law: SPEED,
    stop: 0x40,
    speedMin: 0.06,
    speedMax: 4,
    unsourced: ['The chart prints the endpoints — "4X:64 for stop, 65(0.06X) - 127(4X) in the forward direction, 63(0.06X) - 0(4X) in the reverse direction" — and calls the value "a linear value corresponding to the speed"; the interpolation between those endpoints is the model\'s, and the reverse half has one more step than the forward half.'],
  }),
  'deck.needle': cdjKnob(3, '2', 'Needle Position', 0x1c, {
    span: [0x01, MIDI_DATA_MAX],
    unsourced: ['The chart prints "1 to 127 position data from left to right side"; the model holds a playback position in seconds (src/core/deck.js Deck.touchWaveform), so the entry takes the position across the track as 0..1.'],
  }),
  'deck.tempoSlider': cdjKnob(3, '3', 'TEMPO SLIDER', 0x1d, { model: { min: -1, max: 1 } }),
  'deck.touchBrake': cdjKnob(3, '4', 'TOUCH/BRAKE', 0x1e, {
    model: { min: 0, max: 1.2, unit: 's', sourced: false },
    unsourced: ['The manual documents the knob without a range (CDJ-3000 manual p.50), so the knob\'s travel is read against the deck model\'s own 0 to 1.2 s (src/core/deck.js setVinylSpeedAdjust).'],
  }),
  'deck.encoder': cdjKnob(3, '6', 'ENCODER', 0x4f, {
    law: DELTA,
    deltaMax: 30,
    unsourced: ['The chart prints "98 - 127, 1 - 30 Difference of count from previous time is sent (±1 - ±30) When over ±30, set at ±30"; reading the 98-127 half as 128 + count, so that 127 is -1 and 98 is -30, is the model\'s.'],
  }),

  // --------------------------------------------------------------- transport
  'deck.playPause': cdjButton(3, '7', 'PLAY/PAUSE', 0x00),
  'deck.cue': cdjButton(3, '8', 'CUE', 0x01),
  'deck.searchFwd': cdjButton(3, '9', 'SEARCH FWD', 0x02),
  'deck.searchRev': cdjButton(3, '9', 'SEARCH REV', 0x03),
  'deck.trackSearchNext': cdjButton(3, '10', 'TRACK SEARCH NEXT', 0x04),
  'deck.trackSearchPrev': cdjButton(3, '10', 'TRACK SEARCH PREV', 0x05),
  'deck.quantize': cdjButton(3, '11', 'QUANTIZE', 0x06),
  'deck.slip': cdjButton(3, '12', 'SLIP', 0x07),
  'deck.timeMode': cdjButton(3, '13', 'TIME/A.CUE', 0x08),
  'deck.tempoReset': cdjButton(3, '14', 'TEMPO RESET', 0x09),
  'deck.tempoRange': cdjButton(3, '15', 'TEMPO RANGE', 0x0a),
  'deck.masterTempo': cdjButton(3, '16', 'MT', 0x0b),
  'deck.jogMode': cdjButton(3, '17', 'JOG MODE', 0x0c),
  'deck.memory': cdjButton(3, '18', 'MEMORY', 0x0d),
  'deck.callNext': cdjButton(3, '19', 'CALL Next', 0x0e),
  'deck.callPrev': cdjButton(3, '19', 'CALL Prev', 0x0f),
  'deck.delete': cdjButton(3, '20', 'DELETE', 0x10),
  'deck.encoderPush': cdjButton(3, '21', 'ENCODER PUSH', 0x11),
  'deck.back': cdjButton(3, '22', 'BACK', 0x12),
  'deck.tagTrack': cdjButton(3, '23', 'TAG TRACK', 0x13),
  'deck.trackFilter': cdjButton(3, '24', 'TRACK FILTER', 0x14),
  'deck.master': cdjButton(3, '25', 'MASTER', 0x15),
  'deck.sync': cdjButton(3, '26', 'SYNC', 0x16),
  'deck.jogTouch': cdjButton(4, '27', 'JOG TOUCH', 0x17),
  'deck.slipReverse': cdjButton(4, '28', 'SLIP REVERSE', 0x18),
  'deck.reverse': cdjButton(4, '29', 'REVERSE', 0x19),

  // ------------------------------------------------- cue, hot cues and loops
  'deck.hotCueCall': cdjButton(4, '30', 'HOT CUE CALL/DELETE', 0x1a),
  'deck.hotCue.A': cdjButton(4, '31', 'HOT CUE A', 0x1b),
  'deck.hotCue.B': cdjButton(4, '31', 'HOT CUE B', 0x1c),
  'deck.hotCue.C': cdjButton(4, '31', 'HOT CUE C', 0x1d),
  'deck.hotCue.D': cdjButton(4, '31', 'HOT CUE D', 0x1e),
  'deck.hotCue.E': cdjButton(4, '31', 'HOT CUE E', 0x1f),
  'deck.hotCue.F': cdjButton(4, '31', 'HOT CUE F', 0x20),
  'deck.hotCue.G': cdjButton(4, '31', 'HOT CUE G', 0x21),
  'deck.hotCue.H': cdjButton(4, '31', 'HOT CUE H', 0x22),
  'deck.loopIn': cdjButton(4, '32', 'LOOP IN', 0x23),
  'deck.loopOut': cdjButton(4, '32', 'LOOP OUT', 0x24),
  'deck.reloop': cdjButton(4, '33', 'RELOOP', 0x25),
  'deck.beatLoop.1/16': cdjButton(4, '34', 'BEAT LOOP 1/16', 0x26),
  'deck.beatLoop.1/8': cdjButton(4, '34', 'BEAT LOOP 1/8', 0x27),
  'deck.beatLoop.1/4': cdjButton(4, '34', 'BEAT LOOP 1/4', 0x28),
  'deck.beatLoop.1/2': cdjButton(4, '34', 'BEAT LOOP 1/2', 0x29),
  'deck.beatLoop.1': cdjButton(4, '34', 'BEAT LOOP 1', 0x2a),
  'deck.beatLoop.2': cdjButton(4, '34', 'BEAT LOOP 2', 0x2b),
  'deck.beatLoop.4': cdjButton(4, '34', 'BEAT LOOP 4', 0x2c),
  'deck.beatLoop.8': cdjButton(4, '34', 'BEAT LOOP 8', 0x2d),
  'deck.beatLoop.16': cdjButton(4, '34', 'BEAT LOOP 16', 0x2e),
  'deck.beatLoop.32': cdjButton(4, '34', 'BEAT LOOP 32', 0x2f),
  'deck.beatLoop.1/3': cdjButton(4, '34', 'BEAT LOOP 1/3', 0x30),
  'deck.beatLoop.3/4': cdjButton(4, '34', 'BEAT LOOP 3/4', 0x31),
  'deck.beatLoop.3': cdjButton(4, '34', 'BEAT LOOP 3', 0x32),
  'deck.beatLoop.6': cdjButton(4, '34', 'BEAT LOOP 6', 0x33),
  'deck.beatLoop.9': cdjButton(4, '34', 'BEAT LOOP 9', 0x34),
  'deck.beatLoop.3/2': cdjButton(4, '34', 'BEAT LOOP 3/2', 0x4c),
  'deck.beatLoop.5': cdjButton(4, '34', 'BEAT LOOP 5', 0x4d),
  'deck.beatLoop.7': cdjButton(4, '34', 'BEAT LOOP 7', 0x4e),
  // The two arrow buttons are their own row, sixteen beats each, and they are
  // separate buttons from the GUI ladder's 16, which is why they carry their own
  // names rather than `beatJumpControl`'s.
  'deck.beatJump16.fwd': cdjButton(4, '35', '16 BEAT JUMP FWD', 0x36),
  'deck.beatJump16.rev': cdjButton(4, '35', '16 BEAT JUMP REV', 0x37),
  'deck.beatJump.fwd.1/2': cdjButton(5, '36', 'BEAT JUMP FWD (1/2)', 0x38),
  'deck.beatJump.rev.1/2': cdjButton(5, '36', 'BEAT JUMP REV (1/2)', 0x39),
  'deck.beatJump.fwd.1': cdjButton(5, '36', 'BEAT JUMP FWD (1)', 0x3a),
  'deck.beatJump.rev.1': cdjButton(5, '36', 'BEAT JUMP REV (1)', 0x3b),
  'deck.beatJump.fwd.2': cdjButton(5, '36', 'BEAT JUMP FWD (2)', 0x3c),
  'deck.beatJump.rev.2': cdjButton(5, '36', 'BEAT JUMP REV (2)', 0x3d),
  'deck.beatJump.fwd.4': cdjButton(5, '36', 'BEAT JUMP FWD (4)', 0x3e),
  'deck.beatJump.rev.4': cdjButton(5, '36', 'BEAT JUMP REV (4)', 0x3f),
  'deck.beatJump.fwd.8': cdjButton(5, '36', 'BEAT JUMP FWD (8)', 0x40),
  'deck.beatJump.rev.8': cdjButton(5, '36', 'BEAT JUMP REV (8)', 0x41),
  'deck.beatJump.fwd.16': cdjButton(5, '36', 'BEAT JUMP FWD (16)', 0x42),
  'deck.beatJump.rev.16': cdjButton(5, '36', 'BEAT JUMP REV (16)', 0x43),
  'deck.beatJump.fwd.32': cdjButton(5, '36', 'BEAT JUMP FWD (32)', 0x44),
  'deck.beatJump.rev.32': cdjButton(5, '36', 'BEAT JUMP REV (32)', 0x45),
  'deck.beatJump.fwd.64': cdjButton(5, '36', 'BEAT JUMP FWD (64)', 0x46),
  'deck.beatJump.rev.64': cdjButton(5, '36', 'BEAT JUMP REV (64)', 0x47),

  // ------------------------------------------------------------------- key
  'deck.keySync': cdjButton(5, '37', 'KEY SYNC', 0x48),
  'deck.keyShiftUp': cdjButton(5, '38', 'KEY SHIFT +1', 0x49),
  'deck.keyShiftDown': cdjButton(5, '39', 'KEY SHIFT -1', 0x4a),
  'deck.keyReset': cdjButton(5, '40', 'KEY RESET', 0x4b),
};

/**
 * Both charts in one lookup. The two units are separate MIDI devices and the
 * names are prefixed, so one map can carry them: a page builds one `MidiOut` per
 * unit and hands each the settings for that unit's channel.
 */
export const MIDI_CONTROLS = { ...DJM_A9_MIDI, ...CDJ_3000_MIDI };

/**
 * Everything this module could not source, named once. Each of these is marked
 * on the entries it reaches as well; nothing here is invented, and every byte
 * that is not listed is a byte the two charts print.
 */
export const MIDI_UNSOURCED = [
  'MIDI BUTTON TYPE: the manual prints the setting, its two values and its factory value — "Sets the MIDI signal transmission method. Setting values: TOGGLE*, TRIGGER" (DJM-A9 p80) — and never says what either method does. The model reads TOGGLE as a button that latches (7F on the press, 00 on the next press of the same control) and TRIGGER as one that follows the press (7F while held, 00 on release). The chart\'s MIDI Type column says which rows the setting reaches ("Trigger/Toggle"), which is what decides where this reading is applied.',
  'Every continuous control: the charts print the data 2 range as 00(Min) - 7F(Max) and no law, so a control\'s own value is mapped onto that span linearly, and the value at either end clamps to it.',
  'TRIM: the manual documents the knob without a range (DJM-A9 p25), so its travel is read against the -26 dB to +9 dB the mixer model already uses (src/core/mixer.js TRIM_MAX_DB), which is itself marked there as undocumented.',
  'TOUCH/BRAKE: the manual documents the knob without a range (CDJ-3000 p.50), so its travel is read against the 0 to 1.2 s the deck model clamps to (src/core/deck.js setVinylSpeedAdjust).',
  'The jog and the jog ring: the CDJ-3000 chart prints the endpoints (64 for stop, 65 for 0.06X, 127 for 4X forward, 63 for 0.06X, 0 for 4X reverse) and calls the value "a linear value corresponding to the speed"; interpolating between those endpoints is the model\'s.',
  'The rotary selector: the chart prints "98 - 127, 1 - 30 Difference of count from previous time is sent (±1 - ±30) When over ±30, set at ±30"; reading the 98-127 half as 128 + count (127 is -1, 98 is -30) is the model\'s.',
  'The Beat FX TIME knob: the chart prints the MSB and LSB pair and its footnote about halving and about negative values; the model\'s TIME knob holds a time in milliseconds with a range per effect, and nothing prints how a time becomes that 14-bit value, so the entry takes the knob\'s travel as 0..1.',
  'The MIDI START/STOP button (DJM-A9 p58): the manual names the messages and prints no bytes for them, and the chart has no row for the button, so 0xFA and 0xFC are the MIDI standard\'s Start and Stop.',
  'CH2 CUE B and CH2 CH FADER: the chart prints CUE B as a Control Change (Bn 11) and CH FADER as a Note (9n 12) with the button\'s Details and MIDI Type cells beside it, where CH1, CH3 and CH4 all print both CUE buttons as Notes and the fader as a Control Change. Both language revisions of the chart print it the same way. The entries hold the printed bytes; the pattern they break would be a guess.',
  'CH4 MID: the chart prints 5C where the order the other three channels follow would put 53. Held as printed.',
  'The two USB ports: the chart prints the input selector\'s A and B positions separately and the model holds one position for the pair (src/core/mixer.js INPUT_SOURCES), so the model\'s `USB A, B` takes the chart\'s A row.',
  'Rows with no control in the models, and so no entry: the DJM-A9\'s BLUETOOTH button (p2 row L11, 9n 70), because the mixer model has no Bluetooth section, and the CDJ-3000\'s JOG RING (p3 row 5, Bn 30), because the ring is drawn by the panel and has no rotation in the model.',
];

/**
 * The position a value names, as the entry's own key, or null when the switch has
 * no such position. Where a chart prints two names for one position — the mixer's
 * MST and the model's MASTER both stand at 9n 08, the chart's A and the model's
 * `USB A, B` both at 9n 35 — both names resolve to the same key, so naming the
 * position the switch is already on sends nothing rather than an off and an on.
 */
function positionKey(entry, value) {
  const wanted = String(value).trim().toLowerCase();
  const named = Object.keys(entry.positions).find((name) => name.toLowerCase() === wanted);
  if (named === undefined) return null;
  const byte = entry.positions[named];
  return Object.keys(entry.positions).find((name) => entry.positions[name] === byte) ?? named;
}

/**
 * The jog's data 2 byte: the chart's 64 for stop, its forward half from 65 up to
 * 127 at 4X and its reverse half from 63 down to 0 at 4X, with the speed read
 * linearly between the endpoints the chart prints.
 */
function speedByte(entry, speed) {
  const numeric = Number(speed);
  const stop = entry.stop ?? 0x40;
  if (!Number.isFinite(numeric)) return stop;
  const least = entry.speedMin ?? 0.06;
  if (Math.abs(numeric) < least) return stop;
  const share = clamp(Math.abs(numeric) / (entry.speedMax ?? 4), 0, 1);
  return numeric > 0
    ? clamp(stop + Math.ceil(share * (MIDI_DATA_MAX - stop)), stop, MIDI_DATA_MAX)
    : clamp(stop - 1 - Math.floor(share * (stop - 1)), 0x00, stop - 1);
}

/**
 * The rotary selector's data 2 byte: the count itself forward, and 128 + count
 * in reverse, which is what makes the chart's 98-127 half read as -30 to -1. No
 * movement sends nothing, the row being the difference from last time.
 */
function deltaByte(entry, value) {
  const max = entry.deltaMax ?? 30;
  const count = clamp(Math.round(Number(value) || 0), -max, max);
  if (count === 0) return null;
  return count > 0 ? count : 128 + count;
}

/**
 * One unit's MIDI settings. One of these belongs to one unit: the DJM-A9 and each
 * CDJ-3000 are separate MIDI devices with their own channel, so a page builds one
 * per unit.
 */
export class MidiSettings {
  constructor({ channel = MIDI_CHANNEL_DEFAULT, buttonType = MIDI_BUTTON_TYPE_DEFAULT, midiOn = true } = {}) {
    this.channel = MIDI_CHANNEL_DEFAULT;
    this.buttonType = MIDI_BUTTON_TYPE_DEFAULT;
    this.midiOn = true;
    this.setChannel(channel);
    this.setButtonType(buttonType);
    this.setMidiOn(midiOn);
  }

  /**
   * MIDI CH (DJM-A9 p80, MY SETTINGS → MIDI) and MIDI CHANNEL (CDJ-3000 p76,
   * [UTILITY] → PRO DJ LINK) print the same value list, "1* to 16". A value
   * outside it snaps to the nearest end of the list rather than being stored as a
   * channel no unit offers.
   */
  setChannel(value) {
    const numeric = Math.round(Number(value));
    if (Number.isFinite(numeric)) this.channel = clamp(numeric, 1, MIDI_CHANNELS.length);
    return this.channel;
  }

  /** MIDI BUTTON TYPE (DJM-A9 p80): TOGGLE or TRIGGER, factory TOGGLE. */
  setButtonType(type) {
    const named = String(type).toUpperCase();
    if (MIDI_BUTTON_TYPES.includes(named)) this.buttonType = named;
    return this.buttonType;
  }

  /**
   * The MIDI section's MIDI ON/OFF button (DJM-A9 p58): "Turns MIDI on and off.
   * The button lights up when it's turned on." The player has no equivalent — it
   * sends once it is in CONTROL MODE (CDJ-3000 p71-72) — so a player's settings
   * leave this true.
   */
  setMidiOn(on) {
    this.midiOn = Boolean(on);
    return this.midiOn;
  }

  /** The Note status byte, `9n` with n the channel number (chart footnote *1). */
  get noteStatus() {
    return MIDI_STATUS.NOTE_ON + this.channel - 1;
  }

  /** The Control Change status byte, `Bn` with n the channel number. */
  get controlStatus() {
    return MIDI_STATUS.CONTROL_CHANGE + this.channel - 1;
  }

  toJSON() {
    return { channel: this.channel, buttonType: this.buttonType, midiOn: this.midiOn };
  }
}

/**
 * The MIDI output of one unit: a named control's value in, the messages the chart
 * lists out.
 *
 * The port is injected and shaped `{ send(data) }` — a Web MIDI output port is
 * exactly that shape, and so is an array in a test — so this class carries no
 * browser API and `src/core` stays DOM-free. The unit's own state is here too:
 * which buttons are latched, which position a selection stands on, so that
 * TOGGLE and the chart's "Previously selected: OFF / Newly selected: ON" rule
 * can be honoured without the panel tracking them.
 */
export class MidiOut {
  constructor({ port = null, settings = new MidiSettings(), map = MIDI_CONTROLS } = {}) {
    this.port = port;
    this.settings = settings;
    this.map = map;
    this.states = {};
    this.lastSent = [];
    this.portError = '';
  }

  /** Swap the port, as a page does when MIDI access arrives after the model. */
  setPort(port) {
    this.port = port;
    return this.port;
  }

  /** The entry behind a control name, or null. */
  entry(control) {
    return this.map[control] ?? null;
  }

  /** The control's stored state: a button's on/off, a selection's position. */
  state(control) {
    return this.states[control] ?? null;
  }

  /** Forget every stored state, as a unit that has just been powered on has none. */
  reset() {
    this.states = {};
    this.lastSent = [];
    this.portError = '';
    return this;
  }

  /**
   * What a button does, from its own row and from MIDI BUTTON TYPE. The chart's
   * MIDI Type column says "Trigger/Toggle" on the rows the setting reaches, and
   * names one or the other on the two rows it does not (INSERT and ON/OFF say
   * Toggle, TAP says Trigger). The player's buttons carry no such column and the
   * player has no such setting, so they follow the press.
   */
  lawFor(entry) {
    if (entry.press === 'toggle') return 'toggle';
    if (entry.press === 'trigger' || entry.press === 'momentary') return 'trigger';
    return MIDI_BUTTON_LAWS[this.settings.buttonType] ?? 'trigger';
  }

  /** The status byte an entry's kind sends under this unit's channel. */
  statusFor(entry) {
    return entry.kind === 'note' ? this.settings.noteStatus : this.settings.controlStatus;
  }

  /**
   * Emit for a named control's value, and hand the bytes to the port. What
   * `value` is depends on the entry's signal:
   *
   *  - `continuous` — the control's own value: dB for an EQ, a detent position
   *    for COLOR, the fader's travel, a speed for the jog, a count for the
   *    selector, and 0..1 for the controls the manual prints no range for.
   *  - `onoff` — whether the button is on. Under the factory TOGGLE law a press
   *    flips the control's stored state and a release sends nothing, which is
   *    what a latching button does; under TRIGGER the value is the state itself.
   *  - `select` / `radio` — the position's name, either the model's or the
   *    chart's own spelling.
   *
   * Returns the bytes handed over, one array per message, so a caller can assert
   * on them; a value the chart has no message for returns an empty array.
   */
  send(control, value) {
    const entry = this.entry(control);
    if (!entry) return [];
    if (entry.kind === 'clock') return this.deliver([[MIDI_STATUS.TIMING_CLOCK]]);
    if (entry.signal === 'continuous') {
      if (entry.kind === 'control14') return this.deliver(this.timeMessages(entry, value));
      const byte = this.continuousByte(entry, value);
      return this.deliver(byte === null ? [] : [[this.statusFor(entry), entry.number, byte]]);
    }
    if (entry.signal === 'onoff') return this.deliver(this.onoffMessages(control, entry, value));
    if (entry.signal === 'select') return this.deliver(this.selectMessages(control, entry, value));
    if (entry.signal === 'radio') return this.deliver(this.radioMessages(control, entry, value));
    return [];
  }

  /** A button pressed: ON under either law, a flip under TOGGLE. */
  press(control) {
    return this.send(control, true);
  }

  /** A button released: OFF under the press law, nothing under TOGGLE. */
  release(control) {
    return this.send(control, false);
  }

  /**
   * Force a button's on/off byte and store it, whatever its press law says. A
   * latching button has no release to send, so this is how a panel lines a button
   * up with a state the hardware is already in.
   */
  setState(control, on) {
    const entry = this.entry(control);
    if (!entry || entry.signal !== 'onoff') return this.send(control, on);
    const state = Boolean(on);
    this.states[control] = state;
    return this.deliver([[this.statusFor(entry), entry.number, state ? MIDI_ON : MIDI_OFF]]);
  }

  /**
   * The one message the MIDI ON/OFF button does not gate: "The MIDI timing clock
   * (BPM) is sent even when the [MIDI ON/OFF] button is switched off" (manual
   * p58). The chart's own row for it is the Timing Clock row, F8, with no control
   * behind it.
   */
  clock() {
    return this.sendSystem(MIDI_STATUS.TIMING_CLOCK);
  }

  /**
   * The MIDI START/STOP button (manual p58): "Sends the MIDI start/stop
   * messages", alternately, and sent even while MIDI is off. The manual names the
   * two messages and prints no bytes for them, and the chart has no row for the
   * button, so these two bytes are the MIDI standard's.
   */
  start() {
    return this.sendSystem(MIDI_STATUS.START);
  }

  stop() {
    return this.sendSystem(MIDI_STATUS.STOP);
  }

  /** The chart's data 2 byte for a continuous control, or null for no message. */
  continuousByte(entry, value) {
    if (entry.law === SPEED) return speedByte(entry, value);
    if (entry.law === DELTA) return deltaByte(entry, value);
    const [low, high] = entry.span;
    const range = entry.model;
    const raw = range ? (Number(value) - range.min) / (range.max - range.min) : Number(value);
    const position = Number.isFinite(raw) ? clamp(raw, 0, 1) : 0;
    return clamp(Math.round(low + position * (high - low)), low, high);
  }

  /**
   * The Beat FX TIME knob's pair: the MSB first, then the LSB, each over the
   * knob's own travel (the chart prints the two numbers and not the value law).
   */
  timeMessages(entry, value) {
    const position = clamp(Number(value) || 0, 0, 1);
    const byte = Math.round(position * MIDI_DATA_MAX);
    return entry.numbers.map((number) => [this.settings.controlStatus, number, byte]);
  }

  onoffMessages(control, entry, value) {
    const status = this.statusFor(entry);
    if (this.lawFor(entry) === 'toggle') {
      // A latching button: the press flips it and the release says nothing.
      if (!value) return [];
      const on = !this.states[control];
      this.states[control] = on;
      return [[status, entry.number, on ? MIDI_ON : MIDI_OFF]];
    }
    const on = Boolean(value);
    this.states[control] = on;
    return [[status, entry.number, on ? MIDI_ON : MIDI_OFF]];
  }

  /** A switch whose one message carries the position it was moved to. */
  selectMessages(control, entry, value) {
    const name = positionKey(entry, value);
    if (name === null) return [];
    this.states[control] = name;
    return [[this.statusFor(entry), entry.number, entry.positions[name]]];
  }

  /**
   * A one-of-N selection sent as one Note per position. The chart's footnote *2
   * is the rule — "For alternate selection of the user interface (UI) control,
   * the MIDI message will be sent as follows. Previously selected: OFF / Newly
   * selected: ON" — so the position left behind goes off before the new one goes
   * on. A value that names the position already selected sends nothing, the
   * switch not having moved.
   */
  radioMessages(control, entry, value) {
    const name = positionKey(entry, value);
    if (name === null) return [];
    const previous = this.states[control];
    if (previous === name) return [];
    const messages = [];
    if (previous !== undefined) {
      messages.push([this.statusFor(entry), entry.positions[previous], MIDI_OFF]);
    }
    messages.push([this.statusFor(entry), entry.positions[name], MIDI_ON]);
    this.states[control] = name;
    return messages;
  }

  /**
   * Hand the messages to the port, unless the MIDI ON/OFF button is off. The
   * controls' own state is stored before this, because a control that has moved
   * has moved whether or not the unit is sending.
   */
  deliver(messages) {
    if (!messages.length || !this.settings.midiOn) return [];
    for (const bytes of messages) this.handOver(bytes);
    this.lastSent = messages[messages.length - 1];
    return messages;
  }

  /** The clock, START and STOP, which the MIDI ON/OFF button does not gate. */
  sendSystem(status) {
    const bytes = [status];
    this.handOver(bytes);
    this.lastSent = bytes;
    return bytes;
  }

  /**
   * Hand one message to the port. A port that throws is the page's problem and
   * not the model's: the control has still moved, so the model keeps its state
   * and the failure is recorded for the panel to print.
   */
  handOver(bytes) {
    if (!this.port || typeof this.port.send !== 'function') return;
    try {
      this.port.send(bytes);
      this.portError = '';
    } catch (error) {
      this.portError = String((error && error.message) || error);
    }
  }

  toJSON() {
    return {
      settings: this.settings.toJSON(),
      lastSent: [...this.lastSent],
      portError: this.portError,
      states: { ...this.states },
    };
  }
}

/**
 * The player's own MIDI output. The CDJ-3000 prints one setting for it — MIDI
 * CHANNEL, 1 to 16, factory 1 (manual p.76) — and the unit sends the chart's
 * messages on that channel, so a rig with two players and a mixer has three
 * senders on one port rather than one.
 *
 * The bridge is a diff, not an event bus. The deck is a value model whose setters
 * the panels call, so the state is read and only what changed is handed over.
 * Rows whose value is a *press* rather than a state — the Hot Cue buttons, the
 * BEAT buttons, the jog's own motion, the needle's touch — cannot be seen in a
 * snapshot at all, so `press`/`release` are on the bridge for whoever handles the
 * press, and the lists below say which rows are which.
 */
const PLAYER_MIDI_STATES = [
  { key: 'playing', control: 'deck.playPause', read: (deck) => Boolean(deck.playing) },
  { key: 'master', control: 'deck.master', read: (deck) => Boolean(deck.master) },
  { key: 'sync', control: 'deck.sync', read: (deck) => Boolean(deck.sync) },
  { key: 'quantize', control: 'deck.quantize', read: (deck) => Boolean(deck.quantize) },
  { key: 'timeMode', control: 'deck.timeMode', read: (deck) => deck.timeMode },
  { key: 'tempoReset', control: 'deck.tempoReset', read: (deck) => Boolean(deck.tempo.tempoReset) },
  { key: 'masterTempo', control: 'deck.masterTempo', read: (deck) => Boolean(deck.tempo.masterTempo) },
  { key: 'jogMode', control: 'deck.jogMode', read: (deck) => deck.jogMode },
  { key: 'tempoRange', control: 'deck.tempoRange', read: (deck) => deck.tempo.range },
];

/**
 * The one row the chart reads as a value the player is *at*: the tempo fader's
 * position, which is a physical control and so is state. Every other moving row —
 * the needle strip, the jog, the touch/brake knob — is something the player
 * *moves*, and a snapshot cannot tell a finger on the strip from a track that is
 * simply playing, so those go through `send`/`press`/`release` instead. Diffing the
 * needle would put a message on the port every frame of every track.
 */
const PLAYER_MIDI_CONTINUOUS = [
  { key: 'tempoSlider', control: 'deck.tempoSlider', read: (deck) => deck.tempo.slider },
];

/**
 * The deck's MIDI CHANNEL (manual p.76) as the number the settings take. The deck
 * keeps its own list of the manual's labels as strings, which is what its UTILITY
 * row and its own setter use; this module's channel list is numbers, because the
 * status byte is built from one, so the deck's value is read as a number here.
 */
function playerChannel(deck) {
  const value = Number(deck && deck.midiChannel);
  return MIDI_CHANNELS.includes(value) ? value : MIDI_CHANNEL_DEFAULT;
}

export class PlayerMidi {
  constructor({ deck = null, port = null, controlMode = false } = {}) {
    this.deck = deck;
    this.settings = new MidiSettings({ channel: playerChannel(deck) });
    this.out = new MidiOut({ port, settings: this.settings, map: CDJ_3000_MIDI });
    this.last = null;
    // CONTROL MODE (manual pp.71, 72): the unit sends its MIDI messages only while
    // it is on, and the manual turns it off when a track is loaded from a device
    // other than the computer. The rig has no USB cable and no rekordbox, so the
    // page turns it on when it is granted a port and the setting is otherwise off:
    // a player that has not been put in control mode sends nothing.
    this.controlMode = Boolean(controlMode);
  }

  setControlMode(on) {
    this.controlMode = Boolean(on);
    return this.controlMode;
  }

  setPort(port) {
    this.out.setPort(port);
    return this;
  }

  /**
   * Read the deck's MIDI CHANNEL back into the sender. The setting belongs to the
   * deck — the panel's UTILITY row writes it there — so the channel is taken from
   * the deck on every poll rather than copied once.
   */
  channel() {
    const value = playerChannel(this.deck);
    if (this.settings.channel !== value) this.settings.setChannel(value);
    return this.settings.channel;
  }

  /** The deck's MIDI-relevant state, which is what the poll diffs. */
  snapshot() {
    const state = {};
    if (!this.deck) return state;
    for (const row of PLAYER_MIDI_STATES) state[row.key] = row.read(this.deck);
    for (const row of PLAYER_MIDI_CONTINUOUS) state[row.key] = row.read(this.deck);
    return state;
  }

  /**
   * Send what changed since the last poll. The first poll only records the state,
   * so a deck that is already playing when the port is granted does not fire a
   * burst of messages the unit never sent. Returns the bytes handed over, one
   * array per message.
   */
  poll() {
    const next = this.snapshot();
    if (!this.controlMode) {
      // Still track the state, so turning control mode on does not fire the whole
      // deck's history at the port at once.
      this.last = next;
      return [];
    }
    const previous = this.last;
    this.last = next;
    if (!previous) return [];
    this.channel();
    const messages = [];
    for (const row of PLAYER_MIDI_STATES) {
      if (next[row.key] === previous[row.key]) continue;
      // setState, not press: the deck's state is the button's position, and the
      // chart's TOGGLE law would otherwise flip a control that has not moved.
      messages.push(...this.out.setState(row.control, next[row.key]));
    }
    for (const row of PLAYER_MIDI_CONTINUOUS) {
      if (next[row.key] === previous[row.key]) continue;
      messages.push(...this.out.send(row.control, next[row.key]));
    }
    return messages;
  }

  /**
   * A row the chart prints as a value the player moves rather than a state it is
   * in: the needle strip (`deck.needle` takes the position across the track as
   * 0..1), the jog's speed, the touch/brake knob.
   */
  send(control, value) {
    return this.controlMode ? this.out.send(control, value) : [];
  }

  /** A row the chart prints as a press: the Hot Cue and BEAT buttons, the jog. */
  press(control) {
    return this.controlMode ? this.out.press(control) : [];
  }

  release(control) {
    return this.controlMode ? this.out.release(control) : [];
  }

  /** Forget the last snapshot, so the next poll records rather than sends. */
  reset() {
    this.last = null;
    this.out.reset();
    return this;
  }

  toJSON() {
    return { channel: this.settings.channel, ...this.out.toJSON() };
  }
}
