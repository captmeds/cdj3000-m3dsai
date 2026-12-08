// Copyright (c) 2026 M3DS AI. All rights reserved. See LICENSE.
/**
 * EFX-1000 face (original M3DS drawing; no maker logo). Laid out like the unit's top
 * panel: a top strip (INPUT LEVEL, SIGNAL FLOW, FOOT SW, MIDI, METER MODE + meters,
 * MIDI START/CH SET, LINK MODE, BYPASS, EFFECT OUT LEV), the beat-effect half on the
 * left and the digital jog break half on the right. Every control is built from the
 * rig's control kit, so MIDI MAP can bind it (data-midi-scope="efx").
 */
import { el, createButton, createKnob, createRotary, setText, midiHandle } from './controls.js';
import { BEAT_EFFECTS, JOG_EFFECTS, BEAT_LABELS, BANDS, FOOT_SW, MIDI_MODES, METER_MODES, JOG_CENTER, JOG_MAX } from '../core/efx1000.js';
import { invalidate } from './redraw.js';

const HOLD_MS = 700;
const SEGS = 15;

function holdButton({ label, className = '', onPress, onHold, color }) {
  let timer = null; let held = false;
  const b = createButton({ label, className, color, onDown: () => { held = false; timer = setTimeout(() => { held = true; onHold && onHold(); invalidate(); }, HOLD_MS); }, onUp: () => { clearTimeout(timer); if (!held && onPress) onPress(); invalidate(); } });
  return b;
}

/** A switch with N positions: click steps, the face shows the position. */
function slideSwitch({ title, positions, get, set, className = '' }) {
  const root = el('div', 'efx-switch ' + className);
  const head = el('div', 'efx-silk', title); const body = el('button', 'efx-switch-body hw'); body.type = 'button';
  const knob = el('span', 'efx-switch-knob'); body.append(knob);
  const legend = el('div', 'efx-switch-legend'); for (const p of positions) legend.append(el('span', '', p));
  root.append(head, body, legend);
  const step = () => { const i = positions.indexOf(get()); set(positions[(i + 1) % positions.length]); invalidate(); };
  body.addEventListener('click', step);
  midiHandle(body, { kind: 'button', label: title, press: step, release: () => {} });
  return { root, render() {
    const position = get();
    const index = positions.indexOf(position);
    const name = `${title}: ${position}`;
    if (body.getAttribute('aria-label') !== name) body.setAttribute('aria-label', name);
    body.dataset.pos = String(index);
    knob.style.top = `${(index / Math.max(1, positions.length - 1)) * 100}%`;
    [...legend.children].forEach((node, key) => node.classList.toggle('sel', key === index));
  } };
}

/** OFF / ON (momentary, pulled) / ON-LOCK (pushed) lever (p17 item 18, p18 item 38). */
function lever({ title, get, set }) {
  const root = el('div', 'efx-lever');
  root.append(el('div', 'efx-silk', title));
  const lamp = el('span', 'efx-lamp'); root.append(lamp);
  const track = el('div', 'efx-lever-track hw');
  const lock = el('button', 'efx-lever-pos', 'ON/LOCK'); const off = el('button', 'efx-lever-pos', 'OFF'); const on = el('button', 'efx-lever-pos', 'ON');
  for (const b of [lock, off, on]) b.type = 'button';
  const handle = el('span', 'efx-lever-handle'); track.append(lock, off, on, handle); root.append(track);
  lock.addEventListener('click', () => { set(get() === 'LOCK' ? 'OFF' : 'LOCK'); invalidate(); });
  off.addEventListener('click', () => { set('OFF'); invalidate(); });
  on.addEventListener('pointerdown', (e) => { e.preventDefault(); on.setPointerCapture(e.pointerId); set('ON'); invalidate(); });
  const up = () => { if (get() === 'ON') { set('OFF'); invalidate(); } };
  on.addEventListener('pointerup', up); on.addEventListener('pointercancel', up);
  midiHandle(track, { kind: 'button', label: title, press: () => set('ON'), release: () => { if (get() === 'ON') set('OFF'); } });
  return { root, render() { const p = get(); handle.dataset.pos = p; lamp.classList.toggle('lit', p !== 'OFF'); } };
}

export class EfxPanel {
  constructor(unit, { getMeter = () => null } = {}) {
    this.unit = unit; this.getMeter = getMeter; this.renders = [];
    const u = unit; const r = (fn) => this.renders.push(fn);
    const root = el('section', 'efx1000'); root.setAttribute('aria-label', 'EFX-1000 effects unit'); root.dataset.midiScope = 'efx';
    this.root = root;
    root.append(el('div', 'efx-chassis'));

    // ----------------------------------------------------------- top strip
    const top = el('div', 'efx-top');
    const knob = (label, key, cls = '') => { const k = createKnob({ label, value: u[key], defaultValue: key === 'inputLevel' ? 0.75 : key === 'outLevel' ? 0.8 : 0.5, format: () => '', onInput: (v) => u.setKnob(key, v) }); k.root.classList.add('efx-knob'); if (cls) k.root.classList.add(cls); r(() => k.set(u[key])); return k.root; };
    top.append(knob('INPUT LEVEL', 'inputLevel', 'efx-knob-top'));
    const flow = slideSwitch({ title: 'SIGNAL FLOW CHANGE', positions: ['BEAT>JOG', 'JOG>BEAT'], get: () => u.signalFlow, set: (v) => u.setSignalFlow(v) });
    const foot = slideSwitch({ title: 'FOOT SW', positions: FOOT_SW, get: () => u.footSw, set: (v) => u.setFootSw(v) });
    const midi = slideSwitch({ title: 'MIDI', positions: MIDI_MODES, get: () => u.midiMode, set: (v) => u.setMidiMode(v) });
    for (const s of [flow, foot, midi]) { top.append(s.root); r(s.render); }
    const pedal = createButton({ label: 'FOOT', className: 'efx-pedal', onDown: () => { u.foot(true); invalidate(); }, onUp: () => { u.foot(false); invalidate(); } });
    pedal.root.title = 'Foot switch (pedal): ON while held, for the section FOOT SW picks';
    top.append(pedal.root);
    const meterBox = el('div', 'efx-meterbox');
    const mm = holdButton({ label: 'METER MODE', className: 'efx-round', onPress: () => u.pressMeterMode(), onHold: () => { this.flash = u.snapshot() ? 'SNAP' : ''; } });
    mm.root.title = 'METER MODE · hold in MIDI TRANSMIT: MIDI SNAP (snapshot)';
    const meterRows = el('div', 'efx-meter-rows'); const rows = [];
    for (const name of ['INPUT', 'OUTPUT']) {
      const row = el('div', 'efx-meter-row'); const tag = el('span', 'efx-meter-tag', name); row.append(tag);
      const lr = []; for (const side of ['L', 'R']) { const line = el('div', 'efx-meter-line'); line.append(el('span', 'efx-meter-side', side)); const segs = []; for (let i = 0; i < SEGS; i += 1) segs.push(line.appendChild(el('i', i >= SEGS - 2 ? 'hot' : i >= SEGS - 5 ? 'warm' : ''))); lr.push(segs); row.append(line); }
      rows.push({ tag, lr }); meterRows.append(row);
    }
    meterBox.append(mm.root, meterRows); top.append(meterBox);
    const start = holdButton({ label: 'START', className: 'efx-round efx-start', onPress: () => u.midiStartPress(), onHold: () => u.midiChSetHold() });
    const link = createButton({ label: 'L', className: 'efx-round efx-link', color: '#2f7bff', onClick: () => u.toggleLinkMode() });
    link.root.title = 'LINK MODE (digital link to the mixer)';
    const bypass = createButton({ label: 'B', className: 'efx-round efx-bypass', color: '#ff3b3b', onClick: () => u.toggleBypass() });
    bypass.root.title = 'BYPASS';
    const lb = el('div', 'efx-linkbox'); const l1 = el('div', 'efx-col'); l1.append(el('div', 'efx-silk', 'LINK MODE'), link.root); const l2 = el('div', 'efx-col'); l2.append(el('div', 'efx-silk', 'BYPASS'), bypass.root);
    const l0 = el('div', 'efx-col'); l0.append(el('div', 'efx-silk', 'MIDI'), start.root); start.root.title = 'MIDI START/CH SET: press = start/stop (TRANSMIT); hold = MIDI channel set';
    lb.append(l0, l1, l2); top.append(lb);
    top.append(knob('EFFECT OUT LEV.', 'outLevel', 'efx-knob-top'));
    r(() => {
      start.setLed(u.midiRunning || u.chSet); start.root.classList.toggle('blink', u.chSet); link.setLed(u.linkMode); bypass.setLed(u.bypass); bypass.root.classList.toggle('blink', u.bypass);
      const m = this.getMeter() || {}; const mode = u.meterMode; const lv = (v) => Math.round(Math.max(0, Math.min(1, (20 * Math.log10((v || 0) + 1e-6) + 36) / 39)) * SEGS);
      const show = mode === 0 ? [[m.inL, m.inR, 'mono'], [m.outL, m.outR, 'mono']] : mode === 1 ? [[m.inL, m.inR], [0, 0, 'off']] : [[0, 0, 'off'], [m.outL, m.outR]];
      rows.forEach((row, i) => { const [a, b, kind] = show[i]; const vals = kind === 'mono' ? [Math.max(a || 0, b || 0), null] : [a, b]; row.tag.classList.toggle('lit', kind !== 'off');
        row.lr.forEach((segs, s) => { const n = vals[s] === null ? 0 : lv(vals[s]); segs.forEach((seg, k) => seg.classList.toggle('lit', k < n)); }); });
      mm.root.dataset.mode = METER_MODES[mode];
    });
    root.append(top);

    // ---------------------------------------------------------- beat half
    const beat = el('div', 'efx-half efx-beat');
    const disp = el('div', 'efx-display');
    const dMode = el('span', 'efx-d-mode'); const dTime = el('span', 'efx-d-num'); const dUnit = el('span', 'efx-d-unit'); const dCount = el('span', 'efx-d-count'); const dBpm = el('span', 'efx-d-num efx-d-bpm');
    const cap = (t) => el('span', 'efx-d-cap', t);
    const c1 = el('div', 'efx-d-cell'); c1.append(cap('EFFECT TIME'), dMode, dTime, dUnit); const c2 = el('div', 'efx-d-cell efx-d-small'); c2.append(cap('RHYTHM COUNT'), dCount);
    const c3 = el('div', 'efx-d-cell'); c3.append(cap('BPM COUNTER'), dBpm, el('span', 'efx-d-unit', 'BPM'));
    disp.append(c1, c2, c3); beat.append(disp);
    r(() => {
      setText(dMode, u.beatMode === 'RHYTHM' ? 'RHYTHM' : u.bpmMode); setText(dTime, u.chSet ? `CH${u.midiMode === 'RECEIVE' ? u.rxChannel : u.txChannel}` : String(Math.round(u.timeMs))); setText(dUnit, u.chSet ? 'MIDI' : 'mSec');
      setText(dCount, u.beatMode === 'RHYTHM' ? (u.rhythmRec && !u.rhythm.length ? 'REC' : String(u.rhythm.length)) : '');
      setText(dBpm, u.tapHeld && u.bpmModeHeld ? (u.bpm % 1).toFixed(1).slice(1) : u.bpm.toFixed(u.bpm % 1 ? 1 : 0)); dBpm.classList.toggle('blink', !u.bpmMeasured && u.beatMode === 'BPM');
      dCount.classList.toggle('blink', u.rhythmRec && u.beatMode === 'RHYTHM');
    });
    const fxRow = el('div', 'efx-fxrow');
    for (const name of BEAT_EFFECTS) { const b = createButton({ label: name, className: 'efx-fx', onClick: () => u.selectBeatEffect(name) }); fxRow.append(b.root); r(() => { b.setLed(true); b.root.classList.toggle('blink', u.beatEffect === name); b.root.classList.toggle('sel', u.beatEffect === name); }); }
    beat.append(fxRow);
    const freq = el('div', 'efx-freq'); freq.append(el('div', 'efx-silk efx-rule', 'EFFECT FREQUENCY'));
    const fb = el('div', 'efx-freq-row');
    for (const band of BANDS) { const b = createButton({ label: band, className: 'efx-round efx-band', color: '#ff5a4a', onClick: () => u.toggleBand(band) }); fb.append(b.root); r(() => b.setLed(u.bands[band])); }
    freq.append(fb); beat.append(freq);
    const bl = lever({ title: 'BEAT', get: () => u.beatLever, set: (p) => u.setLever('beat', p) }); bl.root.classList.add('efx-lever-beat'); beat.append(bl.root); r(bl.render);
    // The beat ring: 8 beat buttons on an arc, BPM MODE / M / RHYTHM MODE, the TAP pad.
    const ring = el('div', 'efx-ring');
    ring.append(el('div', 'efx-ring-brand', 'm3DS ai'), el('div', 'efx-ring-name', 'PERFORMANCE EFFECTOR'), el('div', 'efx-ring-model', 'EFX-1000'));
    BEAT_LABELS.forEach((label, i) => {
      const b = createButton({ label, className: 'efx-round efx-beatbtn', color: '#ff7a6a', onClick: () => u.selectBeat(i) });
      const a = (-200 + i * (220 / 7)) * (Math.PI / 180); // from lower left over the top to the right
      b.root.style.left = `${50 + 41 * Math.cos(a)}%`; b.root.style.top = `${50 + 41 * Math.sin(a)}%`;
      ring.append(b.root); r(() => b.setLed(u.beatIndex === i));
    });
    let turnedWhileHeld = false;
    const bpmMode = createButton({ label: 'BPM MODE', className: 'efx-round efx-mode', color: '#ff4a3a', onDown: () => { u.bpmModeHeld = true; turnedWhileHeld = false; }, onUp: () => { u.bpmModeHeld = false; if (!turnedWhileHeld) u.pressBpmMode(); invalidate(); } });
    const rec = createButton({ label: 'M', className: 'efx-round efx-m', onClick: () => u.pressRec() }); rec.root.title = 'Rhythm REC: clear the rhythm and record a new one';
    const rhythm = createButton({ label: 'RHYTHM MODE', className: 'efx-round efx-mode', color: '#ff4a3a', onClick: () => u.pressRhythmMode() });
    const modes = el('div', 'efx-modes'); modes.append(bpmMode.root, rec.root, rhythm.root); ring.append(modes);
    r(() => { bpmMode.setLed(u.beatMode === 'BPM'); rhythm.setLed(u.beatMode === 'RHYTHM'); rec.setLed(u.beatMode === 'RHYTHM' && u.rhythmRec); });
    const tap = createButton({ label: 'TAP', hint: 'SHIFT', className: 'efx-tap', color: '#2f7bff', onDown: () => { u.tap(); u.tapHeld = true; }, onUp: () => { u.tapHeld = false; invalidate(); } });
    ring.append(tap.root); r(() => tap.setLed(!u.tapHeld));
    beat.append(ring);
    const time = createRotary({ label: 'TIME', stepDegrees: 12, onTurn: (n) => { turnedWhileHeld = true; u.turnTime(n); invalidate(); } });
    time.root.classList.add('efx-time'); time.root.append(el('div', 'efx-silk efx-sub', 'BPM')); beat.append(time.root);
    const bk = el('div', 'efx-knobcol'); bk.append(knob('DEPTH', 'depth'), knob('CHARACTER', 'character'), knob('MIX', 'mix', 'efx-mix')); beat.append(bk);
    root.append(beat);

    // ----------------------------------------------------------- jog half
    const jog = el('div', 'efx-half efx-jog');
    const jm = el('div', 'efx-jogmeter'); jm.append(el('span', 'efx-d-cap', 'DIGITAL JOG BREAK METER'));
    const bar = el('div', 'efx-jogbar'); const jsegs = []; for (let i = 0; i < 41; i += 1) jsegs.push(bar.appendChild(el('i', i === 20 ? 'mid' : '')));
    jm.append(bar); jog.append(jm);
    r(() => { const p = (u.jog - JOG_CENTER) / JOG_CENTER; const n = Math.round(Math.abs(p) * 20); jsegs.forEach((s, i) => { const d = i - 20; s.classList.toggle('lit', d === 0 || (p > 0 ? d > 0 && d <= n : d < 0 && -d <= n)); }); });
    const jRow = el('div', 'efx-fxrow');
    for (const name of JOG_EFFECTS) { const b = createButton({ label: name, className: 'efx-fx', onClick: () => u.selectJogEffect(name) }); jRow.append(b.root); r(() => { b.setLed(true); b.root.classList.toggle('blink', u.jogEffect === name); b.root.classList.toggle('sel', u.jogEffect === name); }); }
    jog.append(jRow);
    const mem = el('div', 'efx-mem'); mem.append(el('div', 'efx-silk efx-rule', 'JOG MEMORY PLAY'), el('div', 'efx-silk efx-jogmode', 'JOG MODE'));
    const mrow = el('div', 'efx-mem-row');
    const mBtn = createButton({ label: 'M', className: 'efx-round efx-m', onDown: () => u.memoryDown(), onUp: () => { u.memoryUp(); invalidate(); } }); mBtn.root.title = 'Jog memory: hold and turn the jog (up to 8 s)';
    const single = createButton({ label: 'SINGLE', className: 'efx-round efx-memb', color: '#ff7a6a', onClick: () => u.playSingle() });
    const loop = createButton({ label: 'LOOP', className: 'efx-round efx-memb', color: '#ff7a6a', onClick: () => u.toggleLoop() });
    const hold = createButton({ label: 'HOLD', className: 'efx-round efx-memb', color: '#ff7a6a', onClick: () => u.toggleHold() });
    mrow.append(mBtn.root, single.root, loop.root, hold.root); mem.append(mrow); jog.append(mem);
    r(() => { mBtn.setLed(u.memHeld); single.setLed(u.hasMemory); loop.setLed(u.hasMemory); hold.setLed(u.hold); single.root.classList.toggle('blink', Boolean(u.memPlay && !u.memPlay.loop)); loop.root.classList.toggle('blink', Boolean(u.memPlay && u.memPlay.loop)); });
    const jl = lever({ title: 'DIGITAL JOG', get: () => u.jogLever, set: (p) => u.setLever('jog', p) }); jl.root.classList.add('efx-lever-jog'); jog.append(jl.root); r(jl.render);
    const jk = el('div', 'efx-knobcol efx-knobcol-jog'); jk.append(knob('DEPTH', 'jogDepth'), knob('CHARACTER', 'jogCharacter'), knob('MIX', 'jogMix', 'efx-mix')); jog.append(jk);
    const chord = el('div', 'efx-chord'); jog.append(chord); r(() => { setText(chord, u.jogEffect === 'VOCODER' ? `CHORD ${u.chordName}` : ''); });
    // Jog pad: drag round it; the angle moves the parameter (0..2160, centre 1080).
    const pad = el('div', 'efx-jogpad hw'); const plate = el('div', 'efx-jogplate'); pad.append(plate); jog.append(pad);
    let last = null; let deg = 0;
    const angle = (e) => { const b = pad.getBoundingClientRect(); return Math.atan2(e.clientY - (b.top + b.height / 2), e.clientX - (b.left + b.width / 2)); };
    pad.addEventListener('pointerdown', (e) => { e.preventDefault(); pad.setPointerCapture(e.pointerId); last = angle(e); u.touchJog(); invalidate(); });
    pad.addEventListener('pointermove', (e) => { if (last === null) return; const a = angle(e); let d = a - last; if (d > Math.PI) d -= 2 * Math.PI; if (d < -Math.PI) d += 2 * Math.PI; last = a; const units = (d * 180 / Math.PI) * 3; deg += d * 180 / Math.PI; u.turnJog(units); invalidate(); });
    const end = () => { if (last === null) return; last = null; u.releaseJog(); invalidate(); };
    pad.addEventListener('pointerup', end); pad.addEventListener('pointercancel', end);
    pad.addEventListener('wheel', (e) => { e.preventDefault(); u.turnJog(-Math.sign(e.deltaY) * 60); invalidate(); clearTimeout(this.wheelT); this.wheelT = setTimeout(() => { u.releaseJog(); invalidate(); }, 250); }, { passive: false });
    midiHandle(pad, { kind: 'rotary', label: 'JOG', nudge: (n) => { u.turnJog(n * 24); clearTimeout(this.midiT); this.midiT = setTimeout(() => u.releaseJog(), 300); }, press: () => u.touchJog(), release: () => u.releaseJog() });
    r(() => { plate.style.transform = `rotate(${((u.jog - JOG_CENTER) / JOG_MAX) * 720}deg)`; });
    root.append(jog);
  }

  render() { for (const fn of this.renders) fn(); }
}
