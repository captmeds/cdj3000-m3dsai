import { MOBILE_ORDER } from '../public/src/ui/mobile.js';
// RMX-1000 (clean-room, from the operating instructions): model, MIDI map, DSP, routing.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Rmx1000, SCENE_FX, SCENE_BUILD_UP, SCENE_BREAK_DOWN, ISOLATE_FX, XPAD_SOUNDS, XPAD_BEATS, RELEASE_FX, NOTE, CC, foldBpm, levelGain, padZone, bandAmount, FX_LOOPS } from '../public/src/core/rmx1000.js';
import { Rmx1000Dsp, drumKit } from '../public/src/audio/worklet/rmx1000-processor.js';
import { MIDI_MAP_ACTIONS } from '../public/src/core/midi-map.js';

const unit = () => { let t = 0; const u = new Rmx1000({ now: () => t }); u.at = (v) => { t = v; }; return u; };
const SR = 48000; const N = 128;
/** Render `sec` seconds of `f(t)` through a DSP with params from a model; returns [L, R] arrays. */
function render(dsp, sec, f = () => 0, onBlock = null) {
  const blocks = Math.ceil((sec * SR) / N); const L = new Float32Array(blocks * N); const R = new Float32Array(blocks * N);
  const iL = new Float32Array(N); const iR = new Float32Array(N); const oL = new Float32Array(N); const oR = new Float32Array(N);
  for (let b = 0; b < blocks; b += 1) {
    const t0 = (b * N) / SR; if (onBlock) onBlock(b, t0);
    for (let i = 0; i < N; i += 1) { const v = f(t0 + i / SR); iL[i] = v; iR[i] = v; }
    dsp.process(iL, iR, oL, oR, N, t0); dsp.t = t0 + N / SR; L.set(oL, b * N); R.set(oR, b * N);
  }
  return [L, R];
}
const peak = (a, from = 0, to = a.length) => { let p = 0; for (let i = from; i < to; i += 1) p = Math.max(p, Math.abs(a[i])); return p; };
const rms = (a, from = 0, to = a.length) => { let s = 0; for (let i = from; i < to; i += 1) s += a[i] * a[i]; return Math.sqrt(s / Math.max(1, to - from)); };
const sine = (hz, amp = 0.5) => (t) => amp * Math.sin(2 * Math.PI * hz * t);
const feed = (u, d) => { d.setParams(u.params()); for (const e of u.drainEvents()) d.event(e); };

test('power-on state and the effect lists (p8, p11-17)', () => {
  const u = unit();
  assert.equal(u.bpmMode, 'AUTO'); assert.equal(u.bpm, 120); assert.ok(u.fxInput && u.fxXpad); assert.equal(u.scene, null); assert.equal(u.isolate, null);
  assert.equal(u.release, 0); assert.equal(u.setting, 'DEFAULT'); assert.equal(u.connection, 'SEND/RETURN'); assert.equal(u.midiChannel, 1); assert.equal(u.midiButton, 'TOGGLE');
  assert.equal(SCENE_FX.length, 10); assert.deepEqual(SCENE_BUILD_UP, ['BPF ECHO', 'ECHO', 'NOISE', 'SPIRAL UP', 'REVERB UP']); assert.deepEqual(SCENE_BREAK_DOWN, ['HPF ECHO', 'LPF ECHO', 'CRUSH ECHO', 'SPIRAL DOWN', 'REVERB DOWN']);
  assert.deepEqual(ISOLATE_FX, ['ISOLATOR', 'CUT/ADD', 'TRANS/ROLL', 'GATE/DRIVE']); assert.deepEqual(XPAD_SOUNDS, ['ROLL', 'KICK', 'SNARE', 'CLAP', 'HI HAT']); assert.deepEqual(RELEASE_FX, ['VINYL BRAKE', 'ECHO', 'BACK SPIN']);
  assert.deepEqual(XPAD_BEATS, [1 / 8, 1 / 4, 1 / 2, 1, 2]);
});

test('BPM: AUTO folds into 70-180 and flashes when unmeasurable; TAP averages; TAP+NUDGE sets, +AUTO in 0.1 (p10-11)', () => {
  const u = unit();
  assert.equal(u.feedAutoBpm(128), 128); assert.equal(u.feedAutoBpm(240), 120); assert.equal(u.feedAutoBpm(62), 124); assert.ok(u.bpmMeasured);
  assert.equal(u.feedAutoBpm(null), null); assert.equal(u.bpmMeasured, false); assert.equal(foldBpm(300, [70, 180]), 150);
  u.autoDown(); assert.equal(u.autoUp(), 'TAP');
  u.at(0); u.tapDown(0); u.tapUp(); u.tapDown(500); u.tapUp(); assert.equal(u.bpm, 120); u.tapDown(1000); u.tapUp(); assert.equal(u.bpm, 120);
  u.tapDown(4000); u.tapUp(); assert.equal(u.taps.length, 1, 'a long pause restarts the count');
  u.tapDown(4500); u.nudgeDown(1); u.nudgeUp(1); assert.equal(u.bpm, 121); u.autoDown(); u.nudgeDown(1); u.nudgeUp(1); assert.equal(u.bpm, 121.1); u.autoUp(); u.tapUp();
  assert.equal(u.bpmMode, 'TAP', 'AUTO pressed under TAP did not switch the mode');
  u.autoDown(); u.autoUp(); assert.equal(u.bpmMode, 'AUTO'); assert.equal(u.feedAutoBpm(126), 126);
  const w = unit(); w.tapDown(0); assert.equal(w.bpmMode, 'TAP', 'TAP in AUTO switches to manual input');
});

test('NUDGE moves the X-PAD timing, continuously while held, and QUANTIZE toggles (p11)', () => {
  const u = unit();
  assert.equal(u.toggleQuantize(), true);
  u.nudgeDown(1, 0); assert.equal(u.nudgeMs, 5); u.tick(100); u.tick(200); u.nudgeUp(1); assert.ok(Math.abs(u.nudgeMs - 13) < 0.01, String(u.nudgeMs));
  u.nudgeDown(-1, 300); u.nudgeUp(-1); assert.ok(Math.abs(u.nudgeMs - 8) < 0.01);
  assert.equal(u.params().nudgeMs, u.nudgeMs); assert.equal(u.params().quantize, true);
});

test('SCENE FX: press selects, again turns off; the control at zero leaves the original (p11)', () => {
  const u = unit();
  assert.equal(u.pressScene('ECHO'), 'ECHO'); assert.equal(u.sceneOn, false); u.setKnob('sceneLevel', 0.6); assert.ok(u.sceneOn);
  assert.equal(u.pressScene('LPF ECHO'), 'LPF ECHO'); assert.equal(u.params().scene.type, SCENE_FX.indexOf('LPF ECHO'));
  assert.equal(u.pressScene('LPF ECHO'), null); assert.equal(u.params().scene.type, -1);
});

test('ISOLATE FX: centre detent is no effect; left/right are signed amounts (p12)', () => {
  const u = unit(); u.pressIsolate('ISOLATOR'); assert.equal(u.isolateOn, false);
  assert.equal(bandAmount(0.5), 0); assert.equal(bandAmount(0.505), 0); assert.equal(bandAmount(0), -1); assert.equal(bandAmount(1), 1);
  u.setKnob('low', 0); assert.ok(u.isolateOn); assert.equal(u.params().iso.low, -1);
  assert.equal(u.pressIsolate('ISOLATOR'), null);
});

test('X-PAD: sounds fire at once; pad zones 1/8..2/1; HOLD keeps the last position (p12-13)', () => {
  const u = unit();
  u.pressSound('KICK'); assert.deepEqual(u.drainEvents(), [{ type: 'hit', sound: 1 }]); assert.equal(u.sound, 'KICK');
  assert.equal(padZone(0), 0); assert.equal(padZone(0.99), 4); assert.equal(padZone(0.5), 2);
  u.touchPad(0.1); assert.ok(u.padActive); assert.equal(u.padBeat, 1 / 8); u.movePad(0.9); assert.equal(u.padBeat, 2); u.releasePad(); assert.equal(u.padActive, false);
  u.holdDown(); u.holdUp(); assert.equal(u.hold, true); u.touchPad(0.7); u.releasePad(); assert.ok(u.padActive, 'held'); assert.equal(u.padBeat, 1);
  u.holdDown(); u.holdUp(); assert.equal(u.padActive, false);
  u.pressSound('ROLL'); assert.equal(u.drainEvents().length, 0, 'ROLL only selects'); assert.equal(u.params().xpad.sound, 0);
});

test('BANK: hold + sound loads a BANK that has samples; the lit one again = internal; 16 s cap (p12-13)', () => {
  const u = unit();
  u.bankDown(); u.pressSound('SNARE'); u.bankUp(); assert.equal(u.bank, null, 'BANK2 empty: nothing loaded');
  const kept = u.loadBank(2, [{ name: 'a.wav', data: new Float32Array(48000 * 10) }, { name: 'b.wav', data: new Float32Array(48000 * 10) }, null, { name: 'c', data: new Float32Array(10) }], 48000);
  assert.equal(kept, 2, 'the third file is past the 16 s budget'); assert.equal(u.bankData[1][1].data.length, 48000 * 6);
  assert.equal(u.drainEvents().filter((e) => e.type === 'bank').length, 1);
  u.bankDown(); assert.ok(u.bankLoadable(2)); u.pressSound('SNARE'); u.bankUp(); assert.equal(u.bank, 2); assert.equal(u.sound, 'ROLL', 'a BANK load is not a sound press');
  u.bankDown(); u.pressSound('SNARE'); u.bankUp(); assert.equal(u.bank, null);
  u.bankDown(); u.nudgeDown(1); u.nudgeUp(1); u.bankUp(); assert.equal(u.midiChannel, 2, 'BANK + NUDGE = MIDI channel (p21)');
});

test('OVERDUB: standby until a sound, delete/mute with the held modifiers, press again erases (p13)', () => {
  const u = unit();
  u.overdubDown(); u.overdubUp(); assert.equal(u.overdub, 'STANDBY');
  u.pressSound('KICK'); assert.equal(u.overdub, 'PLAY'); u.pressSound('CLAP'); assert.deepEqual(u.odHas, [1, 3]);
  u.holdDown(); u.pressSound('CLAP'); u.holdUp(); assert.deepEqual(u.odMuted, [3]); assert.equal(u.hold, false, 'used as MUTE, HOLD did not toggle');
  u.overdubDown(); u.pressSound('KICK'); u.overdubUp(); assert.deepEqual(u.odHas, [3]); assert.equal(u.overdub, 'PLAY', 'used as DELETE, OVERDUB did not stop');
  const ev = u.drainEvents().map((e) => e.type); assert.deepEqual(ev, ['odArm', 'hit', 'odStart', 'hit', 'odMute', 'odDelete']);
  u.overdubDown(); u.overdubUp(); assert.equal(u.overdub, 'OFF'); assert.deepEqual(u.odHas, []);
});

test('RELEASE FX: back home turns off SCENE, ISOLATE and X-PAD effects (p8, p14)', () => {
  const u = unit(); u.pressScene('ECHO'); u.setKnob('sceneLevel', 0.5); u.pressIsolate('GATE/DRIVE'); u.holdDown(); u.holdUp(); u.touchPad(0.3); u.releasePad();
  assert.equal(u.setReleaseFx('BACK SPIN'), 'BACK SPIN'); u.setRelease(0.8); assert.equal(u.scene, 'ECHO');
  u.setRelease(0); assert.equal(u.scene, null); assert.equal(u.isolate, null); assert.equal(u.hold, false); assert.equal(u.padActive, false);
});

test('MIDI map Notes and CCs (p22-23), button type and the settings mode (p21)', () => {
  const u = unit(); const out = []; u.onMidi = (b) => out.push(b); u.midiOut = true;
  u.toggleQuantize(); assert.deepEqual(out.pop(), [0x90, NOTE.QUANTIZE, 127]);
  u.pressScene('REVERB DOWN'); assert.deepEqual(out.pop(), [0x90, 29, 127]);
  u.pressIsolate('GATE/DRIVE'); assert.deepEqual(out.pop(), [0x90, 10, 127]);
  out.length = 0; u.pressSound('HI HAT'); assert.deepEqual(out[0], [0x90, 16, 127]); u.releaseSound('HI HAT'); assert.deepEqual(out.pop(), [0x90, 16, 0]);
  u.setKnob('sub2', 1); assert.deepEqual(out.pop(), [0xb0, CC.SUB2, 127]); u.setKnob('outputLevel', 0); assert.deepEqual(out.pop(), [0xb0, 0, 0]);
  u.touchPad(0.5); assert.deepEqual(out.slice(-2), [[0x90, 19, 127], [0xb0, 6, 64]]);
  out.length = 0; u.setReleaseFx('ECHO'); assert.deepEqual(out, [[0x90, 30, 0], [0x90, 31, 127], [0x90, 32, 0]], 'switches: ON from the new position, OFF from the others');
  out.length = 0; u.setSetting('USER'); assert.deepEqual(out, [[0x90, 33, 0], [0x90, 34, 127]]);
  out.length = 0; u.overdubDown(); u.overdubUp(); u.overdubDown(); u.pressSound('SNARE'); assert.deepEqual(out.find((m) => m[1] === 37), [0x90, 37, 127], 'OVERDUB + SNARE = Note 037');
  // settings mode: NUDGE picks, TAP enters / stores, AUTO cancels
  u.enterMidiSetup(); assert.equal(u.setupText(), 'CH'); u.tapDown(); assert.equal(u.setupText(), '1'); u.nudgeDown(1); u.nudgeDown(1); u.tapDown(); assert.equal(u.midiChannel, 3);
  u.nudgeDown(1); assert.equal(u.setupText(), 'btn'); u.tapDown(); u.nudgeDown(1); assert.equal(u.setupText(), 'trG'); u.tapDown(); assert.equal(u.midiButton, 'TRIGGER');
  u.autoDown(); assert.equal(u.setup, null);
  out.length = 0; u.toggleQuantize(); assert.deepEqual(out, [[0x92, 0, 127], [0x92, 0, 0]], 'TRIGGER type: ON then OFF on channel 3');
  out.length = 0; u.holdDown(); u.holdUp(); assert.deepEqual(out, [[0x92, 18, 127]], 'HOLD is Toggle only');
  const quiet = unit(); const q = []; quiet.onMidi = (b) => q.push(b); quiet.toggleQuantize(); assert.equal(q.length, 0, 'MIDI out is off until switched on');
});

test('MY SETTINGS round-trip and validation', () => {
  const u = unit(); u.setKnob('inputLevel', 0.6); u.setConnection('MASTER'); u.toggleQuantize(); u.setReleaseFx('ECHO'); u.setFxLoop('RMX>EFX'); u.autoDown(); u.autoUp(); u.setBpm(128.5);
  const snap = u.settingsSnapshot(); const v = unit(); assert.ok(v.applySettings(JSON.parse(JSON.stringify(snap))));
  assert.equal(v.inputLevel, 0.6); assert.equal(v.connection, 'MASTER'); assert.equal(v.quantize, true); assert.equal(v.releaseFx, 'ECHO'); assert.equal(v.fxLoop, 'RMX>EFX'); assert.equal(v.bpm, 128.5);
  assert.equal(v.applySettings({ ...snap, midiChannel: 17 }), false); assert.equal(v.applySettings({ ...snap, sound: 'COWBELL' }), false); assert.equal(v.applySettings({ evil: 1 }), false); assert.equal(v.applySettings([]), false);
  assert.deepEqual(FX_LOOPS, ['EFX>RMX', 'RMX>EFX', 'RMX', 'EFX']);
});

test('levels and CONNECTION (p10): unity at centre; MASTER pads the input and makes it up at the output', () => {
  assert.equal(levelGain(0.5), 1); assert.equal(levelGain(0), 0); assert.ok(Math.abs(20 * Math.log10(levelGain(1)) - 12) < 1e-9);
  const u = unit(); u.setConnection('MASTER'); const p = u.params(); assert.ok(Math.abs(20 * Math.log10(p.inGain) + 11.8) < 1e-9); assert.ok(Math.abs(p.inGain * p.outGain - 1) < 1e-9);
});

test('DSP: idle is a wire; every SCENE FX changes the sound and its tail rings out (p15-16)', () => {
  const u = unit(); const d = new Rmx1000Dsp(SR); feed(u, d);
  const [L] = render(d, 0.2, sine(220)); assert.ok(Math.abs(peak(L, 2000) - 0.5) < 1e-3);
  for (const name of SCENE_FX) {
    const v = unit(); const x = new Rmx1000Dsp(SR); v.pressScene(name); v.setKnob('sceneLevel', 0.7); feed(v, x);
    const [a] = render(x, 1, sine(330)); const ref = new Float32Array(a.length).map((_, i) => sine(330)(i / SR));
    let diff = 0; for (let i = 24000; i < a.length; i += 1) diff += (a[i] - ref[i]) ** 2; diff = Math.sqrt(diff / (a.length - 24000));
    assert.ok(diff > 0.02, `${name} changes the sound (${diff.toFixed(3)})`); assert.ok(peak(a) < 2.5, `${name} stays bounded`);
    if (/ECHO/.test(name)) { v.pressScene(name); feed(v, x); const [tail] = render(x, 0.4, () => 0); assert.ok(rms(tail, 0, 9600) > 1e-3, `${name} echo tail rings out after the input stops`); }
  }
});

test('DSP: ISOLATOR kills / boosts a band; GATE cuts quiet sound; DRIVE stays bounded (p16-17)', () => {
  const run = (type, amt, f) => { const u = unit(); u.pressIsolate(type); u.setKnob('low', 0.5 + amt / 2); u.setKnob('mid', 0.5 + amt / 2); u.setKnob('hi', 0.5 + amt / 2); const d = new Rmx1000Dsp(SR); feed(u, d); const [a] = render(d, 0.5, f); return rms(a, 12000); };
  const ref = rms(new Float32Array(24000).map((_, i) => sine(100)(i / SR)));
  assert.ok(run('ISOLATOR', -1, sine(100)) < ref * 0.05, 'full left kills'); assert.ok(run('ISOLATOR', 1, sine(100)) > ref * 1.8, 'full right boosts');
  assert.ok(run('GATE/DRIVE', -0.9, sine(1000, 0.005)) < 0.0005, 'gate removes the quiet tone');
  assert.ok(run('GATE/DRIVE', 0.9, sine(1000, 0.5)) < 1.2, 'drive bounded');
  assert.ok(run('CUT/ADD', -1, sine(60)) < ref * 0.3, 'CUT LOW takes the bass drum out');
});

test('DSP: X-PAD repeats lock to the beat grid with QUANTIZE; OVERDUB replays the loop; mutes hold (p11, p13)', () => {
  const u = unit(); u.setBpm(120); u.toggleQuantize(); u.pressSound('KICK'); u.drainEvents();
  const d = new Rmx1000Dsp(SR); d.setAnchor(0.1); feed(u, d); render(d, 0.05);
  u.touchPad(0.3); feed(u, d); // 1/4 beat = 125 ms at 120 BPM
  const spy = (dsp) => { const list = []; let t0 = 0; const orig = dsp.hit.bind(dsp); dsp.hit = (i, when = 0, rec = true) => { list.push(t0 + when); return orig(i, when, rec); }; return { list, at: (t) => { t0 = t; } }; };
  const s1 = spy(d); render(d, 1.2, () => 0, (b, t0) => s1.at(t0)); const onsets = s1.list;
  assert.ok(onsets.length >= 8, String(onsets.length));
  for (const t of onsets) { const k = (t - 0.1) / 0.125; assert.ok(Math.abs(k - Math.round(k)) < 0.01, `onset ${t.toFixed(4)} on the 1/4-beat grid`); }
  // overdub: a hit recorded once comes back every 4 beats (2 s at 120)
  const w = unit(); w.setBpm(120); const x = new Rmx1000Dsp(SR); feed(w, x);
  w.overdubDown(); w.overdubUp(); feed(w, x); w.pressSound('SNARE'); feed(w, x);
  const s2 = spy(x); render(x, 4.4, () => 0, (b, t0) => s2.at(t0 + 0));
  assert.equal(s2.list.length, 2, 'the recorded SNARE came back twice in 4.4 s');
  assert.ok(Math.abs(s2.list[1] - s2.list[0] - 2) < 0.01, 'one loop = 4 beats = 2 s');
  w.holdDown(); w.pressSound('SNARE'); w.holdUp(); feed(w, x); s2.list.length = 0;
  render(x, 2.2, () => 0, (b, t0) => s2.at(t0 + 4.4)); assert.equal(s2.list.length, 0, 'muted');
});

test('DSP: ROLL loops the input at the pad beat; FX SOURCE off sends the input round the effects (p13-14)', () => {
  const u = unit(); u.setBpm(120); u.setKnob('xpadLevel', 1); u.pressSound('ROLL'); const d = new Rmx1000Dsp(SR); feed(u, d);
  render(d, 0.3, sine(200)); u.touchPad(0.5); feed(u, d); // 1/2 beat = 250 ms
  const ramp = (t) => (t % 1) - 0.5; const [a] = render(d, 1, ramp);
  const L = 0.25 * SR; const s = Math.round(0.1 * SR); assert.ok(Math.abs(a[s + 12000] - a[s + 12000 + L]) < 0.02, 'the loop repeats every half beat');
  const v = unit(); v.pressScene('LPF ECHO'); v.setKnob('sceneLevel', 1); v.toggleSource('INPUT'); const x = new Rmx1000Dsp(SR); feed(v, x);
  const [b] = render(x, 0.4, sine(5000)); assert.ok(Math.abs(peak(b, 4000) - 0.5) < 0.01, 'INPUT off: the input bypasses the low-pass');
});

test('DSP: RELEASE FX VINYL BRAKE stops the sound; BACK SPIN plays it backwards (p17)', () => {
  const u = unit(); u.setBpm(120); const d = new Rmx1000Dsp(SR); feed(u, d); render(d, 1, sine(300));
  u.setRelease(1); feed(u, d); const [a] = render(d, 1.6, sine(300)); assert.ok(rms(a, SR * 1.3) < 0.02, 'stopped after the brake');
  const v = unit(); v.setReleaseFx('BACK SPIN'); const x = new Rmx1000Dsp(SR); feed(v, x); render(x, 1, sine(300)); v.setRelease(1); feed(v, x);
  let head0 = null; render(x, 0.2, sine(300), (blk) => { if (blk === 1) head0 = x.rel.head; }); assert.ok(x.rel.on && x.rel.head < head0 - 0.15 * SR, 'the read head runs backwards');
});

test('drum kit: four internal sounds, short and bounded (p17)', () => {
  const k = drumKit(SR); assert.equal(k.length, 5); for (const b of k.slice(1)) { assert.ok(b.length > 1000 && b.length < SR); assert.ok(peak(b) <= 1.01 && peak(b) > 0.1); }
});

test('MIDI MAP actions for the RMX and the rig wiring', () => {
  const ids = MIDI_MAP_ACTIONS.filter((a) => a.id.startsWith('rmx.')).map((a) => a.id); assert.ok(ids.length >= 18, String(ids.length));
  const rig = { rmx: unit() }; const act = (id) => MIDI_MAP_ACTIONS.find((a) => a.id === id);
  act('rmx.sceneLevel').value(rig, 127); assert.equal(rig.rmx.sceneLevel, 1); act('rmx.kick').press(rig); assert.equal(rig.rmx.sound, 'KICK');
  act('rmx.pad').value(rig, 64); assert.ok(rig.rmx.padTouch); act('rmx.pad').value(rig, 0); assert.equal(rig.rmx.padTouch, false);
  const app = readFileSync(new URL('../public/src/ui/app.js', import.meta.url), 'utf8'); const eng = readFileSync(new URL('../public/src/audio/engine.js', import.meta.url), 'utf8');
  assert.match(app, /attachRmx1000/); assert.match(app, /rmx1000: rmxUnit\.settingsSnapshot\(\)/); assert.match(app, /cdj:rmx1000/); assert.match(eng, /setFxLoop/);
  const html = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8'); assert.match(html, /data-view="rmx"/);
  const mobile = readFileSync(new URL('../public/src/ui/mobile.js', import.meta.url), 'utf8'); assert.equal(MOBILE_ORDER[MOBILE_ORDER.indexOf('efx')+1],'rmx');assert.equal(MOBILE_ORDER[MOBILE_ORDER.indexOf('rmx')+1],'B');assert.ok(MOBILE_ORDER.includes('efx'));assert.ok(MOBILE_ORDER.includes('B'));
});

test('clean-room: M3DS header, no maker logo or photo in the RMX files', () => {
  for (const f of ['../public/src/core/rmx1000.js', '../public/src/audio/worklet/rmx1000-processor.js', '../public/src/ui/rmx-panel.js']) {
    const s = readFileSync(new URL(f, import.meta.url), 'utf8'); assert.match(s, /^\/\/ Copyright \(c\) 2026 M3DS AI/); assert.doesNotMatch(s, /pioneer/i); assert.doesNotMatch(s, /\.(png|jpe?g|webp)/i);
  }
});
