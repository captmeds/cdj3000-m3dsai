import {MOBILE_ORDER} from '../public/src/ui/mobile.js';
// EFX-1000 (clean-room, from the manual DRB1368): model, MIDI implementation, DSP, routing.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Efx1000, BEAT_EFFECTS, JOG_EFFECTS, TIME_RANGE, JOG_CENTER, CC, foldBpm, knobDb, VOCODER_CHORDS, faderPosition, FADER_SOURCES, FADER_TARGETS } from '../public/src/core/efx1000.js';
import { Efx1000Dsp } from '../public/src/audio/worklet/efx1000-processor.js';
import { Mixer } from '../public/src/core/mixer.js';
import { MIDI_MAP_ACTIONS } from '../public/src/core/midi-map.js';

const unit = () => { let t = 0; const u = new Efx1000({ now: () => t }); u.at = (v) => { t = v; }; return u; };

test('power-on state (p17-18)', () => {
  const u = unit();
  assert.equal(u.bpm, 120); assert.equal(u.timeMs, 500); assert.equal(u.bpmMode, 'AUTO'); assert.equal(u.beatEffect, 'DELAY'); assert.equal(u.jogEffect, 'JET');
  assert.deepEqual(u.bands, { LOW: true, MID: true, HI: true }); assert.equal(u.hold, false); assert.equal(u.beatLever, 'OFF'); assert.equal(u.beat, 1);
  assert.equal(BEAT_EFFECTS.length, 7); assert.equal(JOG_EFFECTS.length, 7); assert.equal(VOCODER_CHORDS.length, 7);
});

test('beat select times at 120 BPM (p20) and effect ranges (p15, p25)', () => {
  const u = unit();
  assert.equal(u.selectBeat(4), 500); assert.equal(u.selectBeat(3), 375); assert.equal(u.selectBeat(2), 250); assert.equal(u.selectBeat(0), 62.5);
  u.selectBeat(7); assert.equal(u.timeMs, 4000);
  u.selectBeatEffect('TRANS'); u.setBpm(250); u.selectBeat(0); assert.equal(u.timeMs, 30); // 60000/250/8 = 30 >= 10
  assert.deepEqual(TIME_RANGE.FLANGER, [10, 32000]); assert.deepEqual(TIME_RANGE.DELAY, [1, 16000]);
  u.selectBeatEffect('DELAY'); for (let i = 0; i < 400; i += 1) u.turnTime(10); assert.equal(u.timeMs, 16000);
  u.selectBeatEffect('PHASER'); for (let i = 0; i < 400; i += 1) u.turnTime(10); assert.equal(u.timeMs, 32000);
});

test('TIME dial lights the matching beat, or none (p20)', () => {
  const u = unit(); u.selectBeat(4); u.turnTime(1); assert.equal(u.beatIndex, null); assert.ok(u.timeManual);
  u.selectBeat(4); assert.equal(u.timeMs, 500); assert.equal(u.timeManual, false);
});

test('TAP: average of taps, 2 s max interval, 1/1 selected (p17, p20)', () => {
  const u = unit();
  u.tap(0); u.tap(500); assert.equal(u.bpmMode, 'TAP'); assert.equal(u.bpm, 120);
  u.tap(1000); u.tap(1500); assert.equal(u.bpm, 120); assert.equal(u.beatIndex, 4); assert.equal(u.timeMs, 500);
  u.tap(5000); u.tap(5400); assert.equal(u.bpm, 150); // the 3.5 s gap restarted the count
});

test('TAP held + TIME sets BPM; with BPM MODE held in 0.1 (p6, p20); TAP+beat sets BPM from time', () => {
  const u = unit(); u.tapHeld = true; u.turnTime(3); assert.equal(u.bpm, 123); u.bpmModeHeld = true; u.turnTime(2); assert.equal(u.bpm, 123.2);
  u.tapHeld = false; u.bpmModeHeld = false; u.setBpm(120); u.selectBeat(4); // 500 ms
  u.tapHeld = true; u.selectBeat(3); assert.equal(u.bpm, 90); assert.equal(u.timeMs, 500); // 3/4 beat = 500 ms -> 90 BPM
});

test('AUTO counts 70-180 (p20), MIDI clock 40-250 (p23), BPM MODE cycles', () => {
  const u = unit();
  assert.equal(foldBpm(60, [70, 180]), 120); assert.equal(foldBpm(200, [70, 180]), 100);
  assert.equal(u.feedAutoBpm(128), 128); assert.equal(u.timeMs, 60000 / 128); assert.equal(u.feedAutoBpm(null), null); assert.equal(u.bpmMeasured, false);
  assert.equal(u.feedMidiClock(130), null); // not in MIDI mode
  assert.equal(u.pressBpmMode(), 'MIDI'); assert.equal(u.feedMidiClock(130), 130); assert.equal(u.feedMidiClock(260), null); assert.equal(u.feedAutoBpm(99), null);
  assert.equal(u.pressBpmMode(), 'TAP'); assert.equal(u.pressBpmMode(), 'AUTO');
});

test('RHYTHM mode: up to 8 taps within 2 s each, REC clears (p7, p21)', () => {
  const u = unit(); u.pressRhythmMode(); assert.equal(u.beatMode, 'RHYTHM'); assert.ok(u.rhythmRec);
  for (let i = 0; i < 12; i += 1) u.tap(i * 300);
  assert.equal(u.rhythm.length, 8); assert.equal(u.rhythmRec, false);
  const pat = u.rhythmPattern(); assert.equal(pat.events.length, 8); assert.equal(pat.lengthMs, 2400);
  u.selectBeat(5); assert.equal(u.rhythmPattern().lengthMs, 4800);
  u.pressRec(); assert.equal(u.rhythm.length, 0); u.tap(0); u.tap(400); u.tap(3000); assert.equal(u.rhythm.length, 1); // 2.6 s gap closes it
  assert.equal(u.pressBpmMode(), 'AUTO'); assert.equal(u.beatMode, 'BPM');
});

test('levers, foot switch, bypass and EFFECT OUT LEV only with an effect on (p16-19)', () => {
  const u = unit();
  u.setLever('beat', 'ON'); assert.ok(u.beatOn); u.setLever('beat', 'OFF'); assert.ok(!u.beatOn);
  u.foot(true); assert.equal(u.beatLever, 'ON'); assert.equal(u.jogLever, 'OFF'); u.foot(false); assert.equal(u.beatLever, 'OFF');
  u.setFootSw('BOTH'); u.foot(true); assert.ok(u.beatOn && u.jogOn); u.foot(false);
  u.setFootSw('JOG'); u.setLever('beat', 'LOCK'); u.foot(true); assert.equal(u.beatLever, 'LOCK'); assert.equal(u.jogLever, 'ON'); u.foot(false);
  u.setLever('beat', 'OFF'); u.setKnob('outLevel', 1); assert.equal(u.params().outGain, 1);
  u.setLever('beat', 'LOCK'); assert.ok(Math.abs(u.params().outGain - 10 ** (6 / 20)) < 1e-9);
  assert.equal(knobDb(1, 9, 0.75), 9); assert.equal(knobDb(0, 9), -Infinity); assert.equal(knobDb(0.75, 9, 0.75), 0);
  u.toggleBypass(); assert.ok(!u.beatOn); assert.ok(u.params().bypass);
});

test('jog: 0-2160 centre 1080, release returns unless HOLD (p18, p25)', () => {
  const u = unit(); u.turnJog(5000); assert.equal(u.jog, 2160); u.turnJog(-9999); assert.equal(u.jog, 0);
  u.releaseJog(); assert.equal(u.jog, JOG_CENTER); u.toggleHold(); u.turnJog(300); u.releaseJog(); assert.equal(u.jog, 1380);
  u.toggleHold(); assert.equal(u.jog, JOG_CENTER);
});

test('jog memory: 8 s max, SINGLE once, LOOP repeats, no recording during play (p18, p22)', () => {
  const u = unit(); u.memoryDown();
  for (let t = 0; t <= 10000; t += 100) u.turnJog(10, t);
  u.memoryUp(); assert.ok(u.hasMemory); assert.ok(u.memory[u.memory.length - 1][0] <= 8000);
  u.at(20000); u.playSingle(20000); u.tick(20050); assert.ok(u.jog > JOG_CENTER - 1); u.tick(29000); assert.equal(u.memPlay, null);
  u.toggleLoop(30000); u.tick(30000 + 9000); assert.ok(u.memPlay && u.memPlay.loop); assert.equal(u.memoryDown(), false);
  u.toggleLoop(40000); assert.equal(u.memPlay, null);
});

test('MIDI TRANSMIT: CC table and program change (p24-26)', () => {
  const u = unit(); const out = []; u.onMidi = (m) => out.push(m); u.setMidiMode('TRANSMIT'); u.txChannel = 3;
  u.selectBeatEffect('FLANGER'); assert.deepEqual(out.pop(), [0xc2, (5 << 3) | 1]);
  u.selectBeat(4); assert.deepEqual(out.slice(-2), [[0xb2, CC.BEAT_SELECT, 250 >> 7], [0xb2, CC.BEAT_SELECT + 32, 250 & 127]]); // flanger sends time/2
  u.toggleBand('MID'); assert.deepEqual(out.pop(), [0xb2, 0x42, 0b101]);
  u.setLever('beat', 'LOCK'); assert.deepEqual(out.pop(), [0xb2, 0x40, 2]);
  u.setKnob('depth', 1); assert.deepEqual(out.pop(), [0xb2, 0x5b, 127]);
  u.turnJog(100); assert.deepEqual(out.slice(-2), [[0xb2, 0x10, 1180 >> 7], [0xb2, 0x30, 1180 & 127]]);
  u.setSignalFlow('JOG>BEAT'); assert.equal(out.pop()[1] & 64, 64);
  out.length = 0; const n = u.snapshot(); assert.equal(n, out.length); assert.ok(n >= 14);
  assert.equal(u.midiStartPress(), 'START'); assert.deepEqual(out.pop(), [0xfa]); u.midiStartPress(); assert.deepEqual(out.pop(), [0xfc]);
  u.setMidiMode('OFF'); out.length = 0; u.setKnob('mix', 0.2); assert.equal(out.length, 0);
});

test('MIDI RECEIVE: channel-matched control (p23-26)', () => {
  const u = unit(); u.setMidiMode('RECEIVE'); u.rxChannel = 2;
  assert.equal(u.receive([0xb0, 0x5b, 0]), false); // wrong channel
  assert.ok(u.receive([0xc1, (7 << 3) | 7])); assert.equal(u.beatEffect, 'PHASER'); assert.equal(u.jogEffect, 'VOCODER');
  u.receive([0xc1, 64 | (1 << 3) | 1]); assert.equal(u.signalFlow, 'JOG>BEAT'); assert.equal(u.beatEffect, 'DELAY');
  u.receive([0xb1, 0x0d, 1000 >> 7]); u.receive([0xb1, 0x2d, 1000 & 127]); assert.equal(u.timeMs, 1000);
  u.receive([0xb1, 0x40, 3]); assert.ok(u.beatOn && u.jogOn); u.receive([0xb1, 0x42, 4]); assert.deepEqual(u.bands, { LOW: false, MID: false, HI: true });
  u.receive([0xb1, 0x10, 2160 >> 7]); u.receive([0xb1, 0x30, 2160 & 127]); assert.equal(u.jog, 2160);
  u.receive([0xb1, 0x53, 127]); assert.equal(u.jogMix, 1); u.receive([0xb1, 0x45, 2]); assert.equal(u.beatMode, 'RHYTHM');
  // CH SET (p23): hold, turn TIME, TAP confirms on the receive side
  assert.ok(u.midiChSetHold()); u.turnTime(3); assert.equal(u.rxChannel, 5); u.tap(); assert.equal(u.chSet, false);
});

test('MY SETTINGS snapshot validates and round-trips', () => {
  const a = unit(); a.selectBeatEffect('ECHO'); a.setKnob('jogMix', 0.9); a.setFootSw('BOTH'); a.toggleBand('HI'); a.pressBpmMode(); a.pressBpmMode(); a.setBpm(127.5, 'TAP');
  const snap = JSON.parse(JSON.stringify(a.settingsSnapshot()));
  const b = unit(); assert.ok(b.applySettings(snap)); assert.deepEqual(b.settingsSnapshot(), snap); assert.equal(b.bpm, 127.5);
  assert.equal(b.applySettings({ ...snap, beatEffect: 'REVERB' }), false); assert.equal(b.applySettings({ evil: 1 }), false); assert.equal(b.applySettings([]), false);
  assert.equal(b.applySettings({ txChannel: 17 }), false);
});

// --------------------------------------------------------------------- DSP
const SR = 48000; const N = 128;
function render(dsp, seconds, sig = (i) => 0.3 * Math.sin((2 * Math.PI * 220 * i) / SR) + 0.2 * Math.sin((2 * Math.PI * 3000 * i) / SR), start = 0) {
  const L = new Float32Array(N); const R = new Float32Array(N); const oL = new Float32Array(N); const oR = new Float32Array(N);
  let diff = 0; let energy = 0; let outE = 0; let i0 = start; const blocks = Math.round((seconds * SR) / N);
  for (let b = 0; b < blocks; b += 1) {
    for (let k = 0; k < N; k += 1) { L[k] = sig(i0 + k); R[k] = L[k]; }
    dsp.process(L, R, oL, oR, N, i0 / SR);
    for (let k = 0; k < N; k += 1) { assert.ok(Number.isFinite(oL[k]) && Number.isFinite(oR[k])); diff += (oL[k] - L[k]) ** 2; energy += L[k] ** 2; outE += oL[k] ** 2; }
    i0 += N;
  }
  return { diff: diff / Math.max(1e-12, energy), out: outE / Math.max(1e-12, energy), end: i0 };
}

test('DSP: lever off and BYPASS pass the input unchanged', () => {
  const u = unit(); const d = new Efx1000Dsp(SR); d.setParams(u.params());
  assert.ok(render(d, 0.3).diff < 1e-9);
  u.setLever('beat', 'LOCK'); u.toggleBypass(); d.setParams(u.params()); render(d, 0.1); assert.ok(render(d, 0.3).diff < 1e-6);
});

test('DSP: every beat and jog effect changes the sound and stays bounded', () => {
  for (const name of BEAT_EFFECTS) {
    const u = unit(); const d = new Efx1000Dsp(SR); u.selectBeatEffect(name); u.setLever('beat', 'LOCK'); d.setParams(u.params());
    const r = render(d, 1); assert.ok(r.diff > 0.02, `${name} ${r.diff}`); assert.ok(r.out < 20, name);
  }
  for (const name of JOG_EFFECTS) {
    const u = unit(); const d = new Efx1000Dsp(SR); u.selectJogEffect(name); u.setLever('jog', 'LOCK'); u.turnJog(700); d.setParams(u.params());
    const r = render(d, 1); assert.ok(r.diff > 0.02, `${name} ${r.diff}`); assert.ok(r.out < 20, name);
  }
});

test('DSP: DELAY stops with the lever, ECHO rings on (p12); no bands = no delay sound (p27)', () => {
  const burst = (i) => (i < SR * 0.2 ? 0.5 * Math.sin(i * 0.05) : 0);
  for (const [name, tail] of [['DELAY', false], ['ECHO', true]]) {
    const u = unit(); const d = new Efx1000Dsp(SR); u.selectBeatEffect(name); u.setLever('beat', 'LOCK'); d.setParams(u.params());
    const a = render(d, 0.3, burst); u.setLever('beat', 'OFF'); d.setParams(u.params());
    const L = new Float32Array(N); const o = new Float32Array(N); const o2 = new Float32Array(N); let e = 0; let i0 = a.end;
    for (let b = 0; b < (SR * 0.8) / N; b += 1) { d.process(L, L, o, o2, N, i0 / SR); for (const v of o) e += v * v; i0 += N; }
    assert.equal(e > 1, tail, `${name} tail energy ${e}`);
  }
  const u = unit(); const d = new Efx1000Dsp(SR); for (const b of ['LOW', 'MID', 'HI']) u.toggleBand(b); u.setLever('beat', 'LOCK'); d.setParams(u.params());
  render(d, 0.05); assert.ok(render(d, 0.5).diff < 0.01);
});

test('DSP: TRANS follows the beat anchor (cuts the latter half of 1/1 at 120 BPM)', () => {
  const u = unit(); u.selectBeatEffect('TRANS'); u.setLever('beat', 'LOCK'); u.setKnob('mix', 1); const d = new Efx1000Dsp(SR); d.setParams(u.params()); d.setAnchor(0);
  const L = new Float32Array(N).fill(0.5); const o = new Float32Array(N); const o2 = new Float32Array(N); const level = [];
  for (let i0 = 0; i0 < SR; i0 += N) { d.process(L, L, o, o2, N, i0 / SR); level.push([i0 / SR, Math.abs(o[N - 1])]); }
  const at = (t) => level.find(([s]) => s >= t)[1];
  assert.ok(at(0.1) > 0.4 && at(0.35) < 0.05 && at(0.6) > 0.4 && at(0.85) < 0.05, JSON.stringify([at(0.1), at(0.35), at(0.6), at(0.85)]));
});

test('DSP cost: one second of every effect renders well under real time', () => {
  const u = unit(); u.selectBeatEffect('PITCH ECHO'); u.selectJogEffect('VOCODER'); u.setLever('beat', 'LOCK'); u.setLever('jog', 'LOCK'); u.turnJog(500);
  const d = new Efx1000Dsp(SR); d.setParams(u.params()); const t = performance.now(); render(d, 1); const ms = performance.now() - t;
  assert.ok(ms < 400, `${ms.toFixed(0)} ms for 1 s`);
});

// ------------------------------------------------------------- DJM-A9 routing
test('DJM-A9 MULTI I/O: Return method sends with INSERT off; auto-off rules hold (DJM p42-45)', () => {
  const m = new Mixer();
  m.setInsertSendChannel('CH1'); assert.ok(m.insertSendGain(0) > 0); assert.equal(m.insertSendGain(1), 0); assert.equal(m.insertReturnGain, 0); assert.equal(m.insertReplacesChannel(0), false);
  m.setInsert(true); assert.equal(m.insertReturnGain, 1); assert.ok(m.insertReplacesChannel(0));
  m.channels[0].setInputSource('RETURN'); assert.ok(m.insertAutoOff); assert.equal(m.insertSendGain(0), 0);
  m.channels[0].setInputSource('DIGITAL'); m.channels[2].setInputSource('RETURN'); m.setInsert(false); assert.ok(m.insertSendGain(0) > 0); // return method into CH3
  m.setInsertSendChannel('MASTER'); assert.ok(m.insertAutoOff); assert.equal(m.insertSendGain(0), 0); // would feed itself
});

test('wiring: engine patches the unit, panel is MIDI-mappable, settings and FX tab exist', () => {
  const engine = readFileSync(new URL('../public/src/audio/engine.js', import.meta.url), 'utf8');
  assert.ok(engine.includes("addModule(new URL('./worklet/efx1000-processor.js'") && engine.includes('this.patchFxLoop()') && engine.includes('for (const node of chain) { from.connect(node); from = node; }') && engine.includes("channel.inputSource === 'RETURN'"));
  const app = readFileSync(new URL('../public/src/ui/app.js', import.meta.url), 'utf8');
  assert.ok(app.includes('efx1000: efxUnit.settingsSnapshot()') && app.includes('saveCloudSettings(payload)') && app.includes('rig.multiIoDeck()') && app.includes('proLink.remoteMaster()'));
  const html = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8'); assert.ok(html.includes('data-view="efx"'));
  const mobile = readFileSync(new URL('../public/src/ui/mobile.js', import.meta.url), 'utf8'); assert.deepEqual(MOBILE_ORDER.filter(v=>['A','mixer','efx','B'].includes(v)), ['A','mixer','efx','B']);
  const panel = readFileSync(new URL('../public/src/ui/efx-panel.js', import.meta.url), 'utf8'); assert.ok(panel.includes("dataset.midiScope = 'efx'") && !/pioneer/i.test(panel));
  assert.equal(MIDI_MAP_ACTIONS.filter((a) => a.id.startsWith('efx.')).length, 12);
  for (const f of ['../public/src/core/efx1000.js', '../public/src/audio/worklet/efx1000-processor.js', '../public/src/ui/efx-panel.js']) assert.ok(readFileSync(new URL(f, import.meta.url), 'utf8').startsWith('// Copyright (c) 2026 M3DS AI. All rights reserved. See LICENSE.'), f);
});

test('fader effect (p19): off by default; JOG BREAK follows the fader down, DEPTH / MIX follow it', () => {
  const u = unit();
  assert.equal(u.faderFx, false); assert.equal(u.faderInput(0.2), null); assert.equal(u.jog, JOG_CENTER, 'off: the fader does nothing');
  assert.deepEqual(FADER_SOURCES, ['SEND CH', 'CROSSFADER']); assert.deepEqual(FADER_TARGETS, ['JOG BREAK', 'DEPTH', 'MIX']);
  u.setFaderFx(true); assert.equal(u.jogOn, false);
  u.faderInput(1); assert.equal(u.jogOn, false, 'fully up: no break');
  u.faderInput(0.5); assert.ok(u.jogOn, 'fader down engages the jog break without the lever'); assert.equal(u.jog, 1620); assert.ok(u.params().jog.on);
  u.faderInput(0); assert.equal(u.jog, 2160);
  u.faderInput(1); assert.equal(u.jogOn, false); assert.equal(u.jog, JOG_CENTER);
  u.setFaderTarget('DEPTH'); u.faderInput(0.25); assert.equal(u.depth, 0.25); assert.equal(u.jogOn, false);
  u.setFaderTarget('MIX'); u.faderInput(0.75); assert.equal(u.mix, 0.75); assert.equal(u.depth, 0.25);
  u.setFaderTarget('JOG BREAK'); u.faderInput(0.3); assert.ok(u.jogOn); u.setFaderFx(false); assert.equal(u.jogOn, false, 'switching off releases the break');
  const out = []; const t = unit(); t.onMidi = (b) => out.push(b); t.setMidiMode('TRANSMIT'); t.setFaderFx(true); t.faderInput(0.5); assert.ok(out.some((m) => m[1] === CC.JOG), 'the break is sent like a jog turn');
});

test('fader effect source: SEND CH fader, CF.A / CF.B sides, the crossfader; MASTER has none', () => {
  const mixer = { crossfader: -0.5, insert: { sendChannel: 'CH3' }, channels: [{ fader: 1 }, { fader: 1 }, { fader: 0.4 }, { fader: 1 }] };
  assert.equal(faderPosition(mixer, 'SEND CH'), 0.4); assert.equal(faderPosition(mixer, 'CROSSFADER'), 0.25);
  mixer.insert.sendChannel = 'CF.A'; assert.equal(faderPosition(mixer, 'SEND CH'), 0.75);
  mixer.insert.sendChannel = 'CF.B'; assert.equal(faderPosition(mixer, 'SEND CH'), 0.25);
  mixer.insert.sendChannel = 'MASTER'; assert.equal(faderPosition(mixer, 'SEND CH'), null); assert.equal(faderPosition(null, 'SEND CH'), null);
  const u = unit(); u.setFaderFx(true); u.faderInput(0.3); assert.ok(u.jogOn); u.faderInput(null); assert.equal(u.jogOn, false, 'no fader = released');
});

test('MIDI OUT/THRU (p23) and both extras ride MY SETTINGS; UTILITY item exists', () => {
  const u = unit(); assert.equal(u.thruActive, false); u.setMidiThru(true); assert.equal(u.thruActive, false, 'no port yet'); u.setMidiThruPort('IAC Bus 1'); assert.ok(u.thruActive);
  u.setFaderFx(true); u.setFaderSource('CROSSFADER'); u.setFaderTarget('MIX');
  const v = unit(); assert.ok(v.applySettings(JSON.parse(JSON.stringify(u.settingsSnapshot()))));
  assert.deepEqual([v.midiThru, v.midiThruPort, v.faderFx, v.faderSource, v.faderTarget], [true, 'IAC Bus 1', true, 'CROSSFADER', 'MIX']);
  assert.equal(v.applySettings({ faderTarget: 'VOLUME' }), false); assert.equal(v.applySettings({ midiThruPort: 7 }), false);
  const settings = readFileSync(new URL('../public/src/core/settings.js', import.meta.url), 'utf8'); assert.match(settings, /key: 'efxLink'/);
  const app = readFileSync(new URL('../public/src/ui/app.js', import.meta.url), 'utf8');
  assert.match(app, /efxLink\.thru\(event\.data\)/); assert.match(app, /unsupported in this browser/); assert.match(app, /faderInput\(faderPosition\(rig\.mixer/);
});
