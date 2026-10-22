// Copyright (c) 2026 M3DS AI. All rights reserved. See LICENSE.
// Pioneer DJ DJM-A9 / CDJ-3000 style MIDI output tables and senders.
// Original DJPRO3000 module. Table data (message numbers, row references) is factual
// information read from the public Pioneer DJ "MIDI Message List" documents.
import { clamp } from './units.js';

export const MIDI_CHANNELS = Array.from({ length: 16 }, (_, i) => i + 1);
export const MIDI_CHANNEL_DEFAULT = 1;
export const MIDI_BUTTON_TYPES = ['TOGGLE', 'TRIGGER'];
export const MIDI_BUTTON_TYPE_DEFAULT = 'TOGGLE';
export const MIDI_DATA_MAX = 127;
export const MIDI_OFF = 0;
export const MIDI_ON = 127;
export const MIDI_STATUS = { NOTE_ON: 0x90, CONTROL_CHANGE: 0xb0, TIMING_CLOCK: 0xf8, START: 0xfa, STOP: 0xfc };
export const MIDI_BUTTON_LAWS = { TOGGLE: 'toggle', TRIGGER: 'trigger' };

// Our own explanations for rows whose behaviour the published list leaves open.
const GUESS = 'Our reading of the published list; not confirmed against hardware.';
const notes = {
  'mixer.ch1.inputSource': 'Each input position is sent as its own note; which notes the hardware emits when switching is our assumption.',
  'mixer.ch1.trim': 'The dB range behind the 0-127 value is our estimate. ' + GUESS,
  'mixer.ch2.inputSource': 'Each input position is sent as its own note; which notes the hardware emits when switching is our assumption.',
  'mixer.ch2.trim': 'The dB range behind the 0-127 value is our estimate. ' + GUESS,
  'mixer.ch2.cueB': 'The list shows this row as a control change rather than a note, unlike the other channels; kept as listed. ' + GUESS,
  'mixer.ch2.fader': 'The list shows this row as a note on/off rather than a continuous control, unlike the other channels; kept as listed. ' + GUESS,
  'mixer.ch3.inputSource': 'Each input position is sent as its own note; which notes the hardware emits when switching is our assumption.',
  'mixer.ch3.trim': 'The dB range behind the 0-127 value is our estimate. ' + GUESS,
  'mixer.ch4.inputSource': 'Each input position is sent as its own note; which notes the hardware emits when switching is our assumption.',
  'mixer.ch4.trim': 'The dB range behind the 0-127 value is our estimate. ' + GUESS,
  'mixer.ch4.eq.mid': 'The control number for this row breaks the pattern of the neighbouring channels; kept as listed. ' + GUESS,
  'mixer.beatFx.time': 'How the two time controls split the value is not stated; both carry the same 7-bit value here. ' + GUESS,
  'deck.jog': 'The speed-to-value curve around the centre value 64 is our own mapping. ' + GUESS,
  'deck.needle': 'Track position is mapped linearly onto 1-127; the exact scaling is our assumption.',
  'deck.touchBrake': 'The brake time range behind the value is our estimate. ' + GUESS,
  'deck.encoder': 'Turns are sent as relative steps (two\'s complement style, at most 30 per message). ' + GUESS,
};
const remarks = {
  'mixer.beatFx.xpadTouch': 'Shares control 114 with BEAT FX ON/OFF; sent as a momentary press here.',
  'mixer.beatFx.time': 'Sent on two control numbers (13 and 45) carrying the same value.',
  'mixer.beatFx.onOff': 'Shares control 114 with the X-PAD touch row; sent as a latching toggle here.',
};

export const DJM_A9_MIDI = {};
const DJM_ROWS = [
  ["mixer.mic.eq.hi", "control", "continuous", 30, "MIC", "L1", "EQ HI", 2, {span:[0,127],law:"position",model:{min:-12,max:12,unit:"db"}}],
  ["mixer.mic.eq.low", "control", "continuous", 31, "MIC", "L2", "EQ LOW", 2, {span:[0,127],law:"position",model:{min:-12,max:12,unit:"db"}}],
  ["mixer.mic.talkover", "note", "onoff", 97, "MIC", "L3", "TALK OVER", 2, {press:"trigger/toggle"}],
  ["mixer.mic.fx.ECHO", "control", "onoff", 97, "MIC", "L4", "MIC FX ECHO", 2, {press:"trigger/toggle"}],
  ["mixer.mic.fx.PITCH", "control", "onoff", 98, "MIC", "L5", "MIC FX PITCH", 2, {press:"trigger/toggle"}],
  ["mixer.mic.fx.MEGAPHONE", "control", "onoff", 99, "MIC", "L6", "MIC FX MEGAPHONE", 2, {press:"trigger/toggle"}],
  ["mixer.mic.fxParameter", "control", "continuous", 100, "MIC", "L7", "MIC FX PARAMETER", 2, {span:[0,127],law:"position"}],
  ["mixer.mic.reverb", "note", "onoff", 96, "MIC", "L8", "MIC REVERB", 2, {press:"trigger/toggle"}],
  ["mixer.mic.reverbParameter", "control", "continuous", 101, "MIC", "L9", "MIC REVERB PARAMETER", 2, {span:[0,127],law:"position"}],
  ["mixer.mic.on", "note", "onoff", 98, "MIC", "L10", "MIC ON", 2, {press:"trigger/toggle"}],
  ["mixer.colorFx.type.SPACE", "note", "onoff", 85, "SOUND COLOR FX", "L12", "EFFECT SPACE", 2, {press:"trigger/toggle"}],
  ["mixer.colorFx.type.DUB ECHO", "note", "onoff", 105, "SOUND COLOR FX", "L13", "EFFECT DUB ECHO", 2, {press:"trigger/toggle"}],
  ["mixer.colorFx.type.CRUSH", "note", "onoff", 106, "SOUND COLOR FX", "L14", "EFFECT CRUSH", 2, {press:"trigger/toggle"}],
  ["mixer.colorFx.type.SWEEP", "note", "onoff", 107, "SOUND COLOR FX", "L15", "EFFECT SWEEP", 2, {press:"trigger/toggle"}],
  ["mixer.colorFx.type.NOISE", "note", "onoff", 86, "SOUND COLOR FX", "L16", "EFFECT NOISE", 2, {press:"trigger/toggle"}],
  ["mixer.colorFx.type.FILTER", "note", "onoff", 87, "SOUND COLOR FX", "L17", "EFFECT FILTER", 2, {press:"trigger/toggle"}],
  ["mixer.colorFx.parameter", "control", "continuous", 108, "SOUND COLOR FX", "L18", "PARAMETER", 2, {span:[0,127],law:"position"}],
  ["mixer.headphones.A.linkCue", "note", "onoff", 15, "HEADPHONES A", "L19", "LINK CUE A", 2, {press:"trigger/toggle"}],
  ["mixer.headphones.A.monoSplit", "note", "onoff", 33, "HEADPHONES A", "L20", "MONO/SPLIT", 2, {press:"trigger/toggle"}],
  ["mixer.headphones.A.mix", "control", "continuous", 27, "HEADPHONES A", "L21", "MIXING", 2, {span:[0,127],law:"position"}],
  ["mixer.headphones.A.level", "control", "continuous", 26, "HEADPHONES A", "L22", "LEVEL", 2, {span:[0,127],law:"position"}],
  ["mixer.ch1.inputSource", "note", "radio", null, "CH1", "C1", "INPUT SELECTOR", 2, {positions:{Bluetooth:81,A:53,B:66,"USB A, B":53,DIGITAL:50,LINE:51,PHONO:52,RETURN:67,USB:74},unsourced:notes['mixer.ch1.inputSource']}],
  ["mixer.ch1.trim", "control", "continuous", 1, "CH1", "C2", "TRIM", 2, {span:[0,127],law:"position",model:{min:-26,max:9,unit:"db",sourced:false},unsourced:notes['mixer.ch1.trim']}],
  ["mixer.ch1.eq.hi", "control", "continuous", 2, "CH1", "C3", "HI", 2, {span:[0,127],law:"position",model:{min:-26,max:6,unit:"db"}}],
  ["mixer.ch1.eq.mid", "control", "continuous", 3, "CH1", "C4", "MID", 2, {span:[0,127],law:"position",model:{min:-26,max:6,unit:"db"}}],
  ["mixer.ch1.eq.low", "control", "continuous", 4, "CH1", "C5", "LOW", 2, {span:[0,127],law:"position",model:{min:-26,max:6,unit:"db"}}],
  ["mixer.ch1.color", "control", "continuous", 5, "CH1", "C6", "COLOR", 2, {span:[0,127],law:"position",model:{min:-1,max:1,unit:"detent"}}],
  ["mixer.ch1.cueA", "note", "onoff", 10, "CH1", "C7", "CUE A", 2, {press:"trigger/toggle"}],
  ["mixer.ch1.cueB", "note", "onoff", 16, "CH1", "C7", "CUE B", 2, {press:"trigger/toggle"}],
  ["mixer.ch1.fader", "control", "continuous", 17, "CH1", "C8", "CH FADER", 2, {span:[0,127],law:"position"}],
  ["mixer.ch1.assign", "control", "select", 65, "CH1", "C9", "CROSSFADER ASSIGN", 2, {positions:{A:0,THRU:64,B:127}}],
  ["mixer.ch2.inputSource", "note", "radio", null, "CH2", "C1", "INPUT SELECTOR", 3, {positions:{Bluetooth:82,A:57,B:68,"USB A, B":57,DIGITAL:54,LINE:55,PHONO:56,RETURN:69,USB:75},unsourced:notes['mixer.ch2.inputSource']}],
  ["mixer.ch2.trim", "control", "continuous", 6, "CH2", "C2", "TRIM", 3, {span:[0,127],law:"position",model:{min:-26,max:9,unit:"db",sourced:false},unsourced:notes['mixer.ch2.trim']}],
  ["mixer.ch2.eq.hi", "control", "continuous", 7, "CH2", "C3", "HI", 3, {span:[0,127],law:"position",model:{min:-26,max:6,unit:"db"}}],
  ["mixer.ch2.eq.mid", "control", "continuous", 8, "CH2", "C4", "MID", 3, {span:[0,127],law:"position",model:{min:-26,max:6,unit:"db"}}],
  ["mixer.ch2.eq.low", "control", "continuous", 9, "CH2", "C5", "LOW", 3, {span:[0,127],law:"position",model:{min:-26,max:6,unit:"db"}}],
  ["mixer.ch2.color", "control", "continuous", 10, "CH2", "C6", "COLOR", 3, {span:[0,127],law:"position",model:{min:-1,max:1,unit:"detent"}}],
  ["mixer.ch2.cueA", "note", "onoff", 11, "CH2", "C7", "CUE A", 3, {press:"trigger/toggle"}],
  ["mixer.ch2.cueB", "control", "onoff", 17, "CH2", "C7", "CUE B", 3, {press:"trigger/toggle",unsourced:notes['mixer.ch2.cueB']}],
  ["mixer.ch2.fader", "note", "onoff", 18, "CH2", "C8", "CH FADER", 3, {press:"trigger/toggle",unsourced:notes['mixer.ch2.fader']}],
  ["mixer.ch2.assign", "control", "select", 66, "CH2", "C9", "CROSSFADER ASSIGN", 3, {positions:{A:0,THRU:64,B:127}}],
  ["mixer.ch3.inputSource", "note", "radio", null, "CH3", "C1", "INPUT SELECTOR", 3, {positions:{Bluetooth:83,A:61,B:70,"USB A, B":61,DIGITAL:58,LINE:59,PHONO:60,RETURN:71,USB:76},unsourced:notes['mixer.ch3.inputSource']}],
  ["mixer.ch3.trim", "control", "continuous", 12, "CH3", "C2", "TRIM", 3, {span:[0,127],law:"position",model:{min:-26,max:9,unit:"db",sourced:false},unsourced:notes['mixer.ch3.trim']}],
  ["mixer.ch3.eq.hi", "control", "continuous", 14, "CH3", "C3", "HI", 3, {span:[0,127],law:"position",model:{min:-26,max:6,unit:"db"}}],
  ["mixer.ch3.eq.mid", "control", "continuous", 15, "CH3", "C4", "MID", 3, {span:[0,127],law:"position",model:{min:-26,max:6,unit:"db"}}],
  ["mixer.ch3.eq.low", "control", "continuous", 21, "CH3", "C5", "LOW", 3, {span:[0,127],law:"position",model:{min:-26,max:6,unit:"db"}}],
  ["mixer.ch3.color", "control", "continuous", 22, "CH3", "C6", "COLOR", 3, {span:[0,127],law:"position",model:{min:-1,max:1,unit:"detent"}}],
  ["mixer.ch3.cueA", "note", "onoff", 12, "CH3", "C7", "CUE A", 3, {press:"trigger/toggle"}],
  ["mixer.ch3.cueB", "note", "onoff", 18, "CH3", "C7", "CUE B", 3, {press:"trigger/toggle"}],
  ["mixer.ch3.fader", "control", "continuous", 19, "CH3", "C8", "CH FADER", 3, {span:[0,127],law:"position"}],
  ["mixer.ch3.assign", "control", "select", 67, "CH3", "C9", "CROSSFADER ASSIGN", 3, {positions:{A:0,THRU:64,B:127}}],
  ["mixer.ch4.inputSource", "note", "radio", null, "CH4", "C1", "INPUT SELECTOR", 4, {positions:{Bluetooth:84,A:65,B:72,"USB A, B":65,DIGITAL:62,LINE:63,PHONO:64,RETURN:73,USB:77},unsourced:notes['mixer.ch4.inputSource']}],
  ["mixer.ch4.trim", "control", "continuous", 80, "CH4", "C2", "TRIM", 4, {span:[0,127],law:"position",model:{min:-26,max:9,unit:"db",sourced:false},unsourced:notes['mixer.ch4.trim']}],
  ["mixer.ch4.eq.hi", "control", "continuous", 81, "CH4", "C3", "HI", 4, {span:[0,127],law:"position",model:{min:-26,max:6,unit:"db"}}],
  ["mixer.ch4.eq.mid", "control", "continuous", 92, "CH4", "C4", "MID", 4, {span:[0,127],law:"position",model:{min:-26,max:6,unit:"db"},unsourced:notes['mixer.ch4.eq.mid']}],
  ["mixer.ch4.eq.low", "control", "continuous", 82, "CH4", "C5", "LOW", 4, {span:[0,127],law:"position",model:{min:-26,max:6,unit:"db"}}],
  ["mixer.ch4.color", "control", "continuous", 83, "CH4", "C6", "COLOR", 4, {span:[0,127],law:"position",model:{min:-1,max:1,unit:"detent"}}],
  ["mixer.ch4.cueA", "note", "onoff", 13, "CH4", "C7", "CUE A", 4, {press:"trigger/toggle"}],
  ["mixer.ch4.cueB", "note", "onoff", 19, "CH4", "C7", "CUE B", 4, {press:"trigger/toggle"}],
  ["mixer.ch4.fader", "control", "continuous", 20, "CH4", "C8", "CH FADER", 4, {span:[0,127],law:"position"}],
  ["mixer.ch4.assign", "control", "select", 68, "CH4", "C9", "CROSSFADER ASSIGN", 4, {positions:{A:0,THRU:64,B:127}}],
  ["mixer.crossfader", "control", "continuous", 11, "CROSSFADER", "C10", "CROSSFADER", 4, {span:[0,127],law:"position",model:{min:-1,max:1}}],
  ["mixer.master.level", "control", "continuous", 24, "MASTER", "R1", "MASTER LEVEL", 4, {span:[0,127],law:"position"}],
  ["mixer.booth.eq.hi", "control", "continuous", 109, "BOOTH MONITOR", "R2", "EQ HI", 4, {span:[0,127],law:"position",model:{min:-12,max:6,unit:"db"}}],
  ["mixer.booth.eq.low", "control", "continuous", 110, "BOOTH MONITOR", "R3", "EQ LOW", 4, {span:[0,127],law:"position",model:{min:-12,max:6,unit:"db"}}],
  ["mixer.booth.level", "control", "continuous", 25, "BOOTH MONITOR", "R4", "BOOTH LEVEL", 4, {span:[0,127],law:"position"}],
  ["mixer.cueMaster.A", "note", "onoff", 14, "MASTER CUE", "R5", "CUE A", 4, {press:"trigger/toggle"}],
  ["mixer.cueMaster.B", "note", "onoff", 20, "MASTER CUE", "R6", "CUE B", 4, {press:"trigger/toggle"}],
  ["mixer.headphones.B.linkCue", "note", "onoff", 21, "HEADPHONES B", "R7", "LINK CUE", 4, {press:"trigger/toggle"}],
  ["mixer.headphones.B.monoSplit", "control", "onoff", 34, "HEADPHONES B", "R8", "MONO/SPLIT", 4, {press:"trigger/toggle"}],
  ["mixer.headphones.B.mix", "control", "continuous", 85, "HEADPHONES B", "R9", "MIXING", 4, {span:[0,127],law:"position"}],
  ["mixer.headphones.B.level", "control", "continuous", 86, "HEADPHONES B", "R10", "LEVEL", 4, {span:[0,127],law:"position"}],
  ["mixer.eqCurve", "control", "select", 33, "EQ CURVE", "R11", "EQ CURVE", 4, {positions:{ISOLATOR:0,EQ:127,EQUALIZER:127}}],
  ["mixer.faderCurve", "control", "select", 94, "CH FADER", "R12", "CH FADER CURVE", 4, {positions:{LEFT:0,"steep-top":0,CENTER:64,gradual:64,RIGHT:127,"steep-bottom":127}}],
  ["mixer.crossfaderCurve", "control", "select", 95, "CROSSFADER", "R13", "CROSSFADER CURVE", 4, {positions:{LEFT:0,steep:0,CENTER:64,intermediate:64,RIGHT:127,gradual:127}}],
  ["mixer.insert.sendChannel", "note", "radio", null, "MULTI I/O", "R14", "SEND CH", 5, {positions:{CH1:34,CH2:35,CH3:36,CH4:37,MIC:38,"CF.A":39,"CF.B":40,MASTER:41}}],
  ["mixer.insert.source", "note", "select", 111, "MULTI I/O", "R15", "INSERT SOURCE", 5, {positions:{RETURN:0,USB:127}}],
  ["mixer.insert.sendLevel", "control", "continuous", 113, "MULTI I/O", "R16", "SEND LEVEL", 5, {span:[0,127],law:"position"}],
  ["mixer.insert.engaged", "control", "onoff", 64, "MULTI I/O", "R17", "INSERT", 5, {press:"toggle"}],
  ["mixer.beatFx.xpad", "control", "continuous", 116, "BEAT EFFECTS", "R18", "X-PAD", 5, {span:[0,127],law:"position"}],
  ["mixer.beatFx.xpadTouch", "control", "onoff", 114, "BEAT EFFECTS", "R18", "X-PAD touch", 5, {press:"trigger",note:remarks['mixer.beatFx.xpadTouch']}],
  ["mixer.beatFx.beatLeft", "control", "onoff", 76, "BEAT EFFECTS", "R19", "BEAT (LEFT)", 5, {press:"trigger/toggle"}],
  ["mixer.beatFx.beatRight", "control", "onoff", 77, "BEAT EFFECTS", "R20", "BEAT (RIGHT)", 5, {press:"trigger/toggle"}],
  ["mixer.beatFx.autoTap", "control", "onoff", 69, "BEAT EFFECTS", "R21", "AUTO/TAP", 5, {press:"trigger/toggle"}],
  ["mixer.beatFx.tap", "control", "onoff", 78, "BEAT EFFECTS", "R22", "TAP", 5, {press:"trigger"}],
  ["mixer.beatFx.quantize", "note", "onoff", 118, "BEAT EFFECTS", "R23", "QUANTIZE", 5, {press:"trigger/toggle"}],
  ["mixer.beatFx.frequency.LOW", "control", "onoff", 104, "BEAT EFFECTS", "R24", "EFFECT FREQUENCY LOW", 5, {press:"trigger/toggle"}],
  ["mixer.beatFx.frequency.MID", "control", "onoff", 103, "BEAT EFFECTS", "R24", "EFFECT FREQUENCY MID", 5, {press:"trigger/toggle"}],
  ["mixer.beatFx.frequency.HI", "control", "onoff", 102, "BEAT EFFECTS", "R24", "EFFECT FREQUENCY HI", 5, {press:"trigger/toggle"}],
  ["mixer.beatFx.type", "note", "radio", null, "BEAT EFFECTS", "R25", "EFFECT SELECT", 5, {positions:{DELAY:42,ECHO:55,"PING PONG":51,SPIRAL:43,HELIX:62,REVERB:54,FLANGER:50,PHASER:57,FILTER:59,"TRIPLET FILTER":58,TRANS:53,ROLL:46,"TRIPLET ROLL":47,MOBIUS:61}}],
  ["mixer.beatFx.channel", "note", "radio", null, "BEAT EFFECTS", "R26", "CH SELECT", 5, {positions:{CH1:1,CH2:2,CH3:3,CH4:4,MIC:5,"CF.A":6,"CF.B":7,MST:8,MASTER:8}}],
  ["mixer.beatFx.time", "control14", "continuous", null, "BEAT EFFECTS", "R27", "TIME", 6, {numbers:[13,45],span:[0,127],note:remarks['mixer.beatFx.time'],unsourced:notes['mixer.beatFx.time']}],
  ["mixer.beatFx.level", "control", "continuous", 91, "BEAT EFFECTS", "R28", "LEVEL/DEPTH", 6, {span:[0,127],law:"position"}],
  ["mixer.beatFx.onOff", "control", "onoff", 114, "BEAT EFFECTS", "R29", "ON/OFF", 6, {press:"toggle",note:remarks['mixer.beatFx.onOff']}],
  ["mixer.clock", "clock", "clock", null, "Timing Clock", "-", "Timing Clock", 6],
];
function djmEntry([key, kind, signal, number, group, part, label, page, extra]) {
  const e = { kind, signal };
  if (number != null) e.number = number;
  Object.assign(e, { group, part, label, source: part === '-' ? `DJM-A9 MIDI Message List p${page}, ${group} row` : `DJM-A9 MIDI Message List p${page}, ${group} row ${part}` }, extra);
  return [key, e];
}
for (const row of DJM_ROWS) { const [k, e] = djmEntry(row); DJM_A9_MIDI[k] = e; }

export const CDJ_BEAT_LOOP_LABELS = [
  [0.0625, '1/16'], [0.125, '1/8'], [0.25, '1/4'], [0.5, '1/2'], [1, '1'], [2, '2'], [4, '4'], [8, '8'], [16, '16'], [32, '32'],
  [0.333333333, '1/3'], [0.75, '3/4'], [3, '3'], [6, '6'], [9, '9'], [1.5, '3/2'], [5, '5'], [7, '7'],
].map(([beats, label]) => ({ beats, label }));
export const CDJ_BEAT_JUMP_LABELS = [0.5, 1, 2, 4, 8, 16, 32, 64].map((beats) => ({ beats, label: beats === 0.5 ? '1/2' : String(beats) }));

export function beatLoopControl(beats) {
  const hit = CDJ_BEAT_LOOP_LABELS.find((x) => x.beats === beats);
  return hit ? `deck.beatLoop.${hit.label}` : null;
}
export function beatJumpControl(direction, beats) {
  const hit = CDJ_BEAT_JUMP_LABELS.find((x) => x.beats === beats);
  if (!hit) return null;
  return `deck.beatJump.${direction > 0 ? 'fwd' : 'rev'}.${hit.label}`;
}

export const CDJ_3000_MIDI = {};
const CDJ_ROWS = [
  ["deck.jog", "control", "continuous", 16, "1", "JOG(TOUCH)", 3, {span:[0,127],law:"speed",stop:64,speedMin:0.06,speedMax:4,unsourced:notes['deck.jog']}],
  ["deck.needle", "control", "continuous", 28, "2", "Needle Position", 3, {span:[1,127],law:"position",unsourced:notes['deck.needle']}],
  ["deck.tempoSlider", "control", "continuous", 29, "3", "TEMPO SLIDER", 3, {span:[0,127],law:"position",model:{min:-1,max:1}}],
  ["deck.touchBrake", "control", "continuous", 30, "4", "TOUCH/BRAKE", 3, {span:[0,127],law:"position",model:{min:0,max:1.2,unit:"s",sourced:false},unsourced:notes['deck.touchBrake']}],
  ["deck.encoder", "control", "continuous", 79, "6", "ENCODER", 3, {span:[0,127],law:"delta",deltaMax:30,unsourced:notes['deck.encoder']}],
  ["deck.playPause", "note", "onoff", 0, "7", "PLAY/PAUSE", 3, {press:"momentary"}],
  ["deck.cue", "note", "onoff", 1, "8", "CUE", 3, {press:"momentary"}],
  ["deck.searchFwd", "note", "onoff", 2, "9", "SEARCH FWD", 3, {press:"momentary"}],
  ["deck.searchRev", "note", "onoff", 3, "9", "SEARCH REV", 3, {press:"momentary"}],
  ["deck.trackSearchNext", "note", "onoff", 4, "10", "TRACK SEARCH NEXT", 3, {press:"momentary"}],
  ["deck.trackSearchPrev", "note", "onoff", 5, "10", "TRACK SEARCH PREV", 3, {press:"momentary"}],
  ["deck.quantize", "note", "onoff", 6, "11", "QUANTIZE", 3, {press:"momentary"}],
  ["deck.slip", "note", "onoff", 7, "12", "SLIP", 3, {press:"momentary"}],
  ["deck.timeMode", "note", "onoff", 8, "13", "TIME/A.CUE", 3, {press:"momentary"}],
  ["deck.tempoReset", "note", "onoff", 9, "14", "TEMPO RESET", 3, {press:"momentary"}],
  ["deck.tempoRange", "note", "onoff", 10, "15", "TEMPO RANGE", 3, {press:"momentary"}],
  ["deck.masterTempo", "note", "onoff", 11, "16", "MT", 3, {press:"momentary"}],
  ["deck.jogMode", "note", "onoff", 12, "17", "JOG MODE", 3, {press:"momentary"}],
  ["deck.memory", "note", "onoff", 13, "18", "MEMORY", 3, {press:"momentary"}],
  ["deck.callNext", "note", "onoff", 14, "19", "CALL Next", 3, {press:"momentary"}],
  ["deck.callPrev", "note", "onoff", 15, "19", "CALL Prev", 3, {press:"momentary"}],
  ["deck.delete", "note", "onoff", 16, "20", "DELETE", 3, {press:"momentary"}],
  ["deck.encoderPush", "note", "onoff", 17, "21", "ENCODER PUSH", 3, {press:"momentary"}],
  ["deck.back", "note", "onoff", 18, "22", "BACK", 3, {press:"momentary"}],
  ["deck.tagTrack", "note", "onoff", 19, "23", "TAG TRACK", 3, {press:"momentary"}],
  ["deck.trackFilter", "note", "onoff", 20, "24", "TRACK FILTER", 3, {press:"momentary"}],
  ["deck.master", "note", "onoff", 21, "25", "MASTER", 3, {press:"momentary"}],
  ["deck.sync", "note", "onoff", 22, "26", "SYNC", 3, {press:"momentary"}],
  ["deck.jogTouch", "note", "onoff", 23, "27", "JOG TOUCH", 4, {press:"momentary"}],
  ["deck.slipReverse", "note", "onoff", 24, "28", "SLIP REVERSE", 4, {press:"momentary"}],
  ["deck.reverse", "note", "onoff", 25, "29", "REVERSE", 4, {press:"momentary"}],
  ["deck.hotCueCall", "note", "onoff", 26, "30", "HOT CUE CALL/DELETE", 4, {press:"momentary"}],
  ["deck.hotCue.A", "note", "onoff", 27, "31", "HOT CUE A", 4, {press:"momentary"}],
  ["deck.hotCue.B", "note", "onoff", 28, "31", "HOT CUE B", 4, {press:"momentary"}],
  ["deck.hotCue.C", "note", "onoff", 29, "31", "HOT CUE C", 4, {press:"momentary"}],
  ["deck.hotCue.D", "note", "onoff", 30, "31", "HOT CUE D", 4, {press:"momentary"}],
  ["deck.hotCue.E", "note", "onoff", 31, "31", "HOT CUE E", 4, {press:"momentary"}],
  ["deck.hotCue.F", "note", "onoff", 32, "31", "HOT CUE F", 4, {press:"momentary"}],
  ["deck.hotCue.G", "note", "onoff", 33, "31", "HOT CUE G", 4, {press:"momentary"}],
  ["deck.hotCue.H", "note", "onoff", 34, "31", "HOT CUE H", 4, {press:"momentary"}],
  ["deck.loopIn", "note", "onoff", 35, "32", "LOOP IN", 4, {press:"momentary"}],
  ["deck.loopOut", "note", "onoff", 36, "32", "LOOP OUT", 4, {press:"momentary"}],
  ["deck.reloop", "note", "onoff", 37, "33", "RELOOP", 4, {press:"momentary"}],
  ["deck.beatLoop.1/16", "note", "onoff", 38, "34", "BEAT LOOP 1/16", 4, {press:"momentary"}],
  ["deck.beatLoop.1/8", "note", "onoff", 39, "34", "BEAT LOOP 1/8", 4, {press:"momentary"}],
  ["deck.beatLoop.1/4", "note", "onoff", 40, "34", "BEAT LOOP 1/4", 4, {press:"momentary"}],
  ["deck.beatLoop.1/2", "note", "onoff", 41, "34", "BEAT LOOP 1/2", 4, {press:"momentary"}],
  ["deck.beatLoop.1", "note", "onoff", 42, "34", "BEAT LOOP 1", 4, {press:"momentary"}],
  ["deck.beatLoop.2", "note", "onoff", 43, "34", "BEAT LOOP 2", 4, {press:"momentary"}],
  ["deck.beatLoop.4", "note", "onoff", 44, "34", "BEAT LOOP 4", 4, {press:"momentary"}],
  ["deck.beatLoop.8", "note", "onoff", 45, "34", "BEAT LOOP 8", 4, {press:"momentary"}],
  ["deck.beatLoop.16", "note", "onoff", 46, "34", "BEAT LOOP 16", 4, {press:"momentary"}],
  ["deck.beatLoop.32", "note", "onoff", 47, "34", "BEAT LOOP 32", 4, {press:"momentary"}],
  ["deck.beatLoop.1/3", "note", "onoff", 48, "34", "BEAT LOOP 1/3", 4, {press:"momentary"}],
  ["deck.beatLoop.3/4", "note", "onoff", 49, "34", "BEAT LOOP 3/4", 4, {press:"momentary"}],
  ["deck.beatLoop.3", "note", "onoff", 50, "34", "BEAT LOOP 3", 4, {press:"momentary"}],
  ["deck.beatLoop.6", "note", "onoff", 51, "34", "BEAT LOOP 6", 4, {press:"momentary"}],
  ["deck.beatLoop.9", "note", "onoff", 52, "34", "BEAT LOOP 9", 4, {press:"momentary"}],
  ["deck.beatLoop.3/2", "note", "onoff", 76, "34", "BEAT LOOP 3/2", 4, {press:"momentary"}],
  ["deck.beatLoop.5", "note", "onoff", 77, "34", "BEAT LOOP 5", 4, {press:"momentary"}],
  ["deck.beatLoop.7", "note", "onoff", 78, "34", "BEAT LOOP 7", 4, {press:"momentary"}],
  ["deck.beatJump16.fwd", "note", "onoff", 54, "35", "16 BEAT JUMP FWD", 4, {press:"momentary"}],
  ["deck.beatJump16.rev", "note", "onoff", 55, "35", "16 BEAT JUMP REV", 4, {press:"momentary"}],
  ["deck.beatJump.fwd.1/2", "note", "onoff", 56, "36", "BEAT JUMP FWD (1/2)", 5, {press:"momentary"}],
  ["deck.beatJump.rev.1/2", "note", "onoff", 57, "36", "BEAT JUMP REV (1/2)", 5, {press:"momentary"}],
  ["deck.beatJump.fwd.1", "note", "onoff", 58, "36", "BEAT JUMP FWD (1)", 5, {press:"momentary"}],
  ["deck.beatJump.rev.1", "note", "onoff", 59, "36", "BEAT JUMP REV (1)", 5, {press:"momentary"}],
  ["deck.beatJump.fwd.2", "note", "onoff", 60, "36", "BEAT JUMP FWD (2)", 5, {press:"momentary"}],
  ["deck.beatJump.rev.2", "note", "onoff", 61, "36", "BEAT JUMP REV (2)", 5, {press:"momentary"}],
  ["deck.beatJump.fwd.4", "note", "onoff", 62, "36", "BEAT JUMP FWD (4)", 5, {press:"momentary"}],
  ["deck.beatJump.rev.4", "note", "onoff", 63, "36", "BEAT JUMP REV (4)", 5, {press:"momentary"}],
  ["deck.beatJump.fwd.8", "note", "onoff", 64, "36", "BEAT JUMP FWD (8)", 5, {press:"momentary"}],
  ["deck.beatJump.rev.8", "note", "onoff", 65, "36", "BEAT JUMP REV (8)", 5, {press:"momentary"}],
  ["deck.beatJump.fwd.16", "note", "onoff", 66, "36", "BEAT JUMP FWD (16)", 5, {press:"momentary"}],
  ["deck.beatJump.rev.16", "note", "onoff", 67, "36", "BEAT JUMP REV (16)", 5, {press:"momentary"}],
  ["deck.beatJump.fwd.32", "note", "onoff", 68, "36", "BEAT JUMP FWD (32)", 5, {press:"momentary"}],
  ["deck.beatJump.rev.32", "note", "onoff", 69, "36", "BEAT JUMP REV (32)", 5, {press:"momentary"}],
  ["deck.beatJump.fwd.64", "note", "onoff", 70, "36", "BEAT JUMP FWD (64)", 5, {press:"momentary"}],
  ["deck.beatJump.rev.64", "note", "onoff", 71, "36", "BEAT JUMP REV (64)", 5, {press:"momentary"}],
  ["deck.keySync", "note", "onoff", 72, "37", "KEY SYNC", 5, {press:"momentary"}],
  ["deck.keyShiftUp", "note", "onoff", 73, "38", "KEY SHIFT +1", 5, {press:"momentary"}],
  ["deck.keyShiftDown", "note", "onoff", 74, "39", "KEY SHIFT -1", 5, {press:"momentary"}],
  ["deck.keyReset", "note", "onoff", 75, "40", "KEY RESET", 5, {press:"momentary"}],
];
for (const [key, kind, signal, number, part, label, page, extra] of CDJ_ROWS) {
  CDJ_3000_MIDI[key] = { kind, signal, number, part, label, source: `CDJ-3000 MIDI Message List p${page}, row ${part}`, ...extra };
}

export const MIDI_CONTROLS = { ...DJM_A9_MIDI, ...CDJ_3000_MIDI };
// Rows whose mapping is our own assumption rather than a documented fact.
export const MIDI_UNSOURCED = [
  'Input selector notes are sent one note per position.',
  'TRIM dB scaling is estimated.',
  'Channel 2 CUE B is a control change as listed.',
  'Channel 2 fader is a note as listed.',
  'Channel 4 EQ MID control number kept as listed.',
  'BEAT FX TIME carries one 7-bit value on both control numbers.',
  'X-PAD touch and BEAT FX ON/OFF share control 114.',
  'Jog speed curve around 64 is our own.',
  'Needle position scaling to 1-127 is assumed.',
  'TOUCH/BRAKE time range is estimated.',
  'Encoder steps are relative and capped at 30.',
  'No physical hardware has been used to confirm any of the above.',
];

function rangeOf(entry) { const m = entry.model ?? {}; return [m.min ?? 0, m.max ?? 1]; }
function toByte(entry, x) {
  const [lo, hi] = entry.span ?? [0, MIDI_DATA_MAX];
  return clamp(Math.round(lo + x * (hi - lo)), lo, hi);
}

export class MidiSettings {
  constructor({ channel = MIDI_CHANNEL_DEFAULT, buttonType = MIDI_BUTTON_TYPE_DEFAULT, midiOn = true } = {}) {
    this.channel = MIDI_CHANNEL_DEFAULT; this.buttonType = MIDI_BUTTON_TYPE_DEFAULT; this.midiOn = true;
    this.setChannel(channel); this.setButtonType(buttonType); this.setMidiOn(midiOn);
  }
  setChannel(value) {
    const n = Number(value);
    if (Number.isNaN(n)) return this.channel;
    this.channel = clamp(Math.round(n), 1, 16);
    return this.channel;
  }
  setButtonType(type) {
    const t = String(type ?? '').toUpperCase();
    if (MIDI_BUTTON_TYPES.includes(t)) this.buttonType = t;
    return this.buttonType;
  }
  setMidiOn(on) { this.midiOn = Boolean(on); return this.midiOn; }
  get noteStatus() { return MIDI_STATUS.NOTE_ON - 1 + this.channel; }
  get controlStatus() { return MIDI_STATUS.CONTROL_CHANGE - 1 + this.channel; }
  toJSON() { return { channel: this.channel, buttonType: this.buttonType, midiOn: this.midiOn }; }
}

export class MidiOut {
  constructor({ port, settings, map } = {}) {
    this.port = port; this.settings = settings ?? new MidiSettings(); this.map = map ?? MIDI_CONTROLS;
    this.states = {}; this.lastSent = []; this.portError = '';
  }
  setPort(port) { this.port = port; this.portError = ''; return port; }
  entry(control) { return this.map[control] ?? null; }
  state(control) { return this.states[control] ?? null; }
  reset() { this.states = {}; this.lastSent = []; this.portError = ''; return this.toJSON(); }
  lawFor(entry) {
    if (entry?.press === 'toggle') return 'toggle';
    if (entry?.press === 'trigger' || entry?.press === 'momentary') return 'trigger';
    return MIDI_BUTTON_LAWS[this.settings.buttonType];
  }
  statusFor(entry) { return entry?.kind === 'note' ? this.settings.noteStatus : this.settings.controlStatus; }
  send(control, value) {
    const entry = this.entry(control);
    if (!entry) return [];
    let messages;
    if (entry.signal === 'clock') messages = [[MIDI_STATUS.TIMING_CLOCK]];
    else if (entry.kind === 'control14') messages = this.timeMessages(entry, value);
    else if (entry.signal === 'continuous') { const b = this.continuousByte(entry, value); messages = b == null ? [] : [[this.statusFor(entry), entry.number, b]]; }
    else if (entry.signal === 'onoff') messages = this.onoffMessages(control, entry, value);
    else if (entry.signal === 'select') messages = this.selectMessages(control, entry, value);
    else if (entry.signal === 'radio') messages = this.radioMessages(control, entry, value);
    else messages = [];
    return this.deliver(messages);
  }
  press(control) { return this.send(control, true); }
  release(control) { return this.send(control, false); }
  setState(control, on) {
    const entry = this.entry(control);
    if (!entry || entry.signal !== 'onoff') return [];
    const v = on ? MIDI_ON : MIDI_OFF; this.states[control] = Boolean(on);
    return this.deliver([[this.statusFor(entry), entry.number, v]]);
  }
  clock() { return this.sendSystem(MIDI_STATUS.TIMING_CLOCK); }
  start() { return this.sendSystem(MIDI_STATUS.START); }
  stop() { return this.sendSystem(MIDI_STATUS.STOP); }
  continuousByte(entry, value) {
    if (entry.law === 'speed') {
      const v = Number(value) || 0, stop = entry.stop ?? 64, lo = entry.speedMin ?? 0.06, hi = entry.speedMax ?? 4;
      const a = Math.abs(v);
      if (a < lo) return stop;
      const t = clamp((a - lo) / (hi - lo), 0, 1);
      return v > 0 ? Math.round(stop + 1 + t * (MIDI_DATA_MAX - stop - 1)) : Math.round(stop - 1 - t * (stop - 1));
    }
    if (entry.law === 'delta') {
      const n = clamp(Math.round(Number(value)), -(entry.deltaMax ?? 30), entry.deltaMax ?? 30);
      if (!n) return null;
      return n < 0 ? 128 + n : n;
    }
    const [lo, hi] = rangeOf(entry);
    let x = (Number(value) - lo) / (hi - lo);
    if (!Number.isFinite(x)) x = Number.isNaN(x) ? 0 : x > 0 ? 1 : 0;
    return toByte(entry, x);
  }
  timeMessages(entry, value) {
    let x = Number(value); if (Number.isNaN(x)) x = 0;
    const b = toByte(entry, clamp(x, 0, 1));
    return entry.numbers.map((n) => [this.settings.controlStatus, n, b]);
  }
  onoffMessages(control, entry, value) {
    const status = this.statusFor(entry);
    if (this.lawFor(entry) === 'toggle') {
      if (!value) return [];
      const next = !this.states[control]; this.states[control] = next;
      const v = next ? MIDI_ON : MIDI_OFF;
      return [[status, entry.number, v]];
    }
    const v = value ? MIDI_ON : MIDI_OFF; this.states[control] = Boolean(value);
    return [[status, entry.number, v]];
  }
  selectMessages(control, entry, value) {
    const pos = entry.positions ?? {};
    if (!Object.hasOwn(pos, value)) return [];
    this.states[control] = Object.keys(pos).find((k) => pos[k] === pos[value]);
    return [[this.statusFor(entry), entry.number, pos[value]]];
  }
  radioMessages(control, entry, value) {
    const pos = entry.positions ?? {};
    if (!Object.hasOwn(pos, value)) return [];
    const status = this.statusFor(entry), out = [], prev = this.states[control];
    if (prev != null && Object.hasOwn(pos, prev)) {
      if (pos[prev] === pos[value]) return [];
      out.push([status, pos[prev], MIDI_OFF]);
    }
    out.push([status, pos[value], MIDI_ON]);
    this.states[control] = Object.keys(pos).find((k) => pos[k] === pos[value]);
    return out;
  }
  deliver(messages) {
    if (!this.settings.midiOn) return [];
    for (const m of messages) this.handOver(m);
    return messages;
  }
  sendSystem(status) { const m = [status]; this.handOver(m); return m; }
  handOver(bytes) {
    this.lastSent = bytes;
    if (!this.port || typeof this.port.send !== 'function') return;
    try { this.port.send(bytes); this.portError = ''; } catch (err) { this.portError = String(err?.message ?? err); }
  }
  toJSON() { return { settings: this.settings.toJSON(), lastSent: this.lastSent, portError: this.portError, states: { ...this.states } }; }
}

// Deck fields mirrored to the deck's MIDI channel, in send order.
const PLAYER_WATCH = [
  ['playing', 'deck.playPause', (d) => d.playing],
  ['master', 'deck.master', (d) => d.master],
  ['sync', 'deck.sync', (d) => d.sync],
  ['quantize', 'deck.quantize', (d) => d.quantize],
  ['timeMode', 'deck.timeMode', (d) => d.timeMode],
  ['tempoReset', 'deck.tempoReset', (d) => d.tempo?.tempoResetOn],
  ['masterTempo', 'deck.masterTempo', (d) => d.tempo?.masterTempo],
  ['jogMode', 'deck.jogMode', (d) => d.jogMode],
  ['tempoRange', 'deck.tempoRange', (d) => d.tempo?.range],
  ['tempoSlider', 'deck.tempoSlider', (d) => d.tempo?.slider],
];

function deckChannel(deck) {
  const n = Number(deck?.midiChannel);
  return Number.isFinite(n) ? clamp(Math.round(n), 1, 16) : MIDI_CHANNEL_DEFAULT;
}

export class PlayerMidi {
  constructor({ deck, port, controlMode } = {}) {
    this.deck = deck;
    this.settings = new MidiSettings({ channel: deckChannel(deck) });
    this.out = new MidiOut({ port, settings: this.settings, map: CDJ_3000_MIDI });
    this.controlMode = Boolean(controlMode);
    this.last = null;
  }
  setControlMode(on) { this.controlMode = Boolean(on); return this.controlMode; }
  setPort(port) { return this.out.setPort(port); }
  channel() { const c = deckChannel(this.deck); this.settings.setChannel(c); return c; }
  snapshot() {
    if (!this.deck) return {};
    const s = {};
    for (const [k, , read] of PLAYER_WATCH) s[k] = read(this.deck);
    return s;
  }
  poll() {
    this.channel();
    const now = this.snapshot(), sent = [];
    if (!this.controlMode || !this.last) { this.last = now; return sent; }
    for (const [k, control] of PLAYER_WATCH) {
      if (now[k] === this.last[k]) continue;
      const v = now[k];
      if (k === 'tempoSlider') sent.push(...this.out.send(control, v));
      else sent.push(...this.out.setState(control, typeof v === 'boolean' ? v : true));
    }
    this.last = now;
    return sent;
  }
  send(control, value) { if (!this.controlMode) return []; this.channel(); return this.out.send(control, value); }
  press(control) { return this.send(control, true); }
  release(control) { return this.send(control, false); }
  reset() { this.out.reset(); this.last = null; return this.toJSON(); }
  toJSON() { return { channel: this.channel(), ...this.out.toJSON() }; }
}
