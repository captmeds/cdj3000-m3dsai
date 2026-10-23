// Copyright (c) 2026 M3DS AI. All rights reserved. See LICENSE.
/**
 * RMX-1000 face (original M3DS drawing; no maker logo, no photo). Laid out like the
 * unit's top panel: levels, meters and the BPM / QUANTIZE strip along the top, the
 * ISOLATE FX band with FX SOURCE on its left, the SCENE FX ring (BUILD UP above,
 * BREAK DOWN below) round the big control, SETTING and RELEASE FX on the right, and
 * the X-PAD FX row along the bottom. A thin strip under the face stands in for the
 * rear panel (CONNECTION), the SD card slot, the MIDI settings start-up and the FX
 * LOOP patch. Every control comes from the rig's control kit, so MIDI MAP can bind
 * it (data-midi-scope="rmx").
 */
import { el, createButton, createKnob, createSlider, setText, setData, setAttr, setProp, midiHandle } from './controls.js';
import { SCENE_BUILD_UP, SCENE_BREAK_DOWN, ISOLATE_FX, XPAD_SOUNDS, XPAD_BEAT_LABELS, RELEASE_FX, SETTINGS_MODES, CONNECTIONS, BANKS, padZone } from '../core/rmx1000.js';
import { invalidate } from './redraw.js';

const W = 1024; const S = 900 / W; // the layout grid is the product photo's 1024-px width
const SEGS = 12;
const at = (node, x, y) => { node.style.left = `${x * S}px`; node.style.top = `${y * S}px`; return node; };

/** A horizontal N-position slide switch: click steps to the next position. */
function slide({ title, positions, get, set, className = '' }) {
  const root = el('div', 'rmx-switch ' + className);
  if (title) root.append(el('div', 'rmx-silk', title));
  const body = el('button', 'rmx-switch-body hw'); body.type = 'button';body.setAttribute('aria-label',title||positions.join(' / ')); const knob = el('span', 'rmx-switch-knob'); body.append(knob);
  const legend = el('div', 'rmx-switch-legend'); for (const p of positions) legend.append(el('span', '', p));
  root.append(body, legend);
  const step = () => { const i = positions.indexOf(get()); set(positions[(i + 1) % positions.length]); invalidate(); };
  body.addEventListener('click', step);
  midiHandle(body, { kind: 'button', label: title || positions.join('/'), press: step, release: () => {} });
  return { root, render() { const i = positions.indexOf(get()); setData(body,'pos',String(i)); knob.style.left = `${(i / Math.max(1, positions.length - 1)) * 100}%`; [...legend.children].forEach((n, k) => n.classList.toggle('sel', k === i)); } };
}

export class RmxPanel {
  constructor(unit, { getMeter = () => null, onLoadBank = null, returnConnected = () => false, enableReturn = () => {}, getFxLoop = () => 'EFX>RMX', onFxLoop = null } = {}) {
    this.unit = unit; this.getMeter = getMeter; this.renders = [];
    const u = unit; const r = (fn) => this.renders.push(fn);
    const root = el('section', 'rmx1000'); root.setAttribute('aria-label', 'RMX-1000 remix station'); root.dataset.midiScope = 'rmx';
    this.root = root;
    const face = el('div', 'rmx-face'); root.append(face);
    face.append(el('div', 'rmx-chassis'));
    const put = (node, x, y) => { face.append(at(node, x, y)); return node; };
    const knob = (label, key, x, y, cls = '', def = 0.5) => {
      const k = createKnob({ label, value: u[key], defaultValue: def, format: () => '', onInput: (v) => u.setKnob(key, v) });
      k.root.classList.add('rmx-knob'); if (cls) k.root.classList.add(...cls.split(' ')); put(k.root, x, y); k.root.tabIndex=0;k.root.setAttribute('role','slider');k.root.setAttribute('aria-label',label);k.root.setAttribute('aria-valuemin','0');k.root.setAttribute('aria-valuemax','1');k.root.addEventListener('keydown',e=>{let v=u[key];if(e.key==='Home')v=0;else if(e.key==='End')v=1;else if(['ArrowRight','ArrowUp'].includes(e.key))v+=0.02;else if(['ArrowLeft','ArrowDown'].includes(e.key))v-=0.02;else return;e.preventDefault();u.setKnob(key,v);invalidate();});r(() => {k.set(u[key]);setAttr(k.root,'aria-valuenow',String(u[key]));}); return k;
    };
    const button = (label, x, y, cls, opts) => { const b = createButton({ label, className: 'rmx-btn ' + cls, ...opts }); put(b.root, x, y); return b; };

    // --------------------------------------------------- levels + meters (p10)
    knob('INPUT LEVEL', 'inputLevel', 55, 78, 'rmx-knob-s');
    knob('OUTPUT LEVEL', 'outputLevel', 345, 78, 'rmx-knob-s');
    const meters = put(el('div', 'rmx-meters'), 205, 86); const rows = [];
    for (const name of ['INPUT', 'OUTPUT']) {
      const row = el('div', 'rmx-meter-row'); row.append(el('span', 'rmx-meter-tag', name)); const segs = [];
      for (let i = 0; i < SEGS; i += 1) segs.push(row.appendChild(el('i', i === SEGS - 1 ? 'hot' : i >= SEGS - 4 ? 'warm' : '')));
      rows.push(segs); meters.append(row);
      if (name === 'INPUT') { const sc = el('div', 'rmx-meter-scale'); for (const t of ['dB', '-15', '-9', '-6', '-3', '-1', '0', '1', '3', '5', '9', 'OVER']) sc.append(el('span', '', t)); meters.append(sc); }
    }
    r(() => {
      const m = this.getMeter() || {}; const lv = (v) => Math.round(Math.max(0, Math.min(1, (20 * Math.log10((v || 0) + 1e-6) + 30) / 36)) * SEGS);
      [Math.max(m.inL || 0, m.inR || 0), Math.max(m.outL || 0, m.outR || 0)].forEach((v, i) => { const n = lv(v); rows[i].forEach((s, k) => s.classList.toggle('lit', k < n)); });
    });

    // ----------------------------------------------- BPM / QUANTIZE (p10-11)
    const q = button('QUANTIZE', 412, 63, 'rmx-red rmx-wide', { color: '#ff3b30', onClick: () => u.toggleQuantize() });
    put(el('div', 'rmx-silk rmx-dark', 'NUDGE'), 412, 92);
    const nudge = (label, dir, x) => button(label, x, 112, 'rmx-nudge', { onDown: () => u.nudgeDown(dir), onUp: () => { u.nudgeUp(dir); invalidate(); } });
    nudge('−', -1, 397); nudge('+', 1, 428);
    const disp = put(el('div', 'rmx-bpm'), 494, 90); const num = el('span', 'rmx-bpm-num'); disp.append(num, el('span', 'rmx-bpm-unit', 'BPM'));
    const auto = button('AUTO', 570, 63, 'rmx-red rmx-wide', { color: '#ff3b30', onDown: () => u.autoDown(), onUp: () => { u.autoUp(); invalidate(); } });
    const tap = button('TAP', 570, 112, 'rmx-round rmx-tap', { onDown: () => { u.tapDown(); invalidate(); }, onUp: () => { u.tapUp(); invalidate(); } });
    r(() => {
      q.setLed(u.quantize); auto.setLed(u.bpmMode === 'AUTO');
      const text = u.setup ? u.setupText() : u.flash ? u.flash : u.tapHeld && u.fine ? (u.bpm % 1).toFixed(1).slice(1) : String(u.bpm >= 100 ? Math.round(u.bpm) : u.bpm.toFixed(1));
      setText(num, text); num.classList.toggle('blink', Boolean(u.setup && u.setup.editing) || (!u.bpmMeasured && u.bpmMode === 'AUTO' && !u.setup));
    });

    // ------------------------------------------------- ISOLATE FX band (p12)
    face.append(el('div', 'rmx-isoband'));
    put(el('div', 'rmx-silk rmx-dark rmx-iso-title', 'ISOLATE FX'), 340, 170);
    put(el('div', 'rmx-silk rmx-dark rmx-src-title', 'FX SOURCE'), 62, 222);
    const src = (label, which, y) => { const b = button(label, 50, y, 'rmx-amber rmx-src', { color: '#ffb020', onClick: () => u.toggleSource(which) }); r(() => b.setLed(which === 'INPUT' ? u.fxInput : u.fxXpad)); };
    src('INPUT', 'INPUT', 176); src('X-PAD', 'X-PAD', 270);
    const isoX = [212, 268, 406, 462];
    ISOLATE_FX.forEach((name, i) => { const b = button(name.replace('/', ' / '), isoX[i], 177, 'rmx-amber rmx-iso', { color: '#ffb020', onClick: () => u.pressIsolate(name) }); r(() => { b.setLed(true); b.root.classList.toggle('blink', u.isolate === name); b.root.classList.toggle('sel', u.isolate === name); }); });
    knob('LOW', 'low', 158, 234, 'rmx-knob-l rmx-iso-knob'); knob('MID', 'mid', 337, 234, 'rmx-knob-l rmx-iso-knob'); knob('HI', 'hi', 512, 234, 'rmx-knob-l rmx-iso-knob');

    // ---------------------------------------------------- SCENE FX ring (p11)
    const ring = put(el('div', 'rmx-ring'), 757, 235);
    put(el('div', 'rmx-silk rmx-scene-title', 'SCENE FX'), 750, 50);
    const arc = (names, from, to, cls) => names.forEach((name, i) => {
      const a = (from + ((to - from) * i) / (names.length - 1)) * (Math.PI / 180);
      const b = createButton({ label: name, className: 'rmx-scene ' + cls, color: cls === 'rmx-up' ? '#ff3b30' : '#2f8bff', onClick: () => u.pressScene(name) });
      b.root.style.left = `${50 + 41 * Math.cos(a)}%`; b.root.style.top = `${50 + 41 * Math.sin(a)}%`; b.root.style.setProperty('--rot', `${(a * 180) / Math.PI + (cls === 'rmx-up' ? 90 : -90)}deg`);
      ring.append(b.root); r(() => { b.setLed(true); b.root.classList.toggle('blink', u.scene === name); b.root.classList.toggle('sel', u.scene === name); });
    });
    arc(SCENE_BUILD_UP, -152, -28, 'rmx-up'); arc(SCENE_BREAK_DOWN, 152, 28, 'rmx-down');
    ring.append(el('div', 'rmx-silk rmx-build', 'BUILD UP'), el('div', 'rmx-silk rmx-break', 'BREAK DOWN'));
    const glow = el('div', 'rmx-glow'); ring.append(glow);
    const scene = createKnob({ label: '', value: u.sceneLevel, defaultValue: 0, format: () => '', onInput: (v) => u.setKnob('sceneLevel', v) });
    scene.root.classList.add('rmx-knob', 'rmx-sceneknob'); ring.append(scene.root);
    r(() => { scene.set(u.sceneLevel); const up = SCENE_BUILD_UP.includes(u.scene); glow.style.setProperty('--glow', u.scene ? (up ? '#ff3b30' : '#2f8bff') : '#2f8bff'); glow.style.opacity = String(u.sceneOn ? 0.45 + u.sceneLevel * 0.55 : 0.18); glow.classList.toggle('lit', u.sceneOn); });
    knob('SUB PARAMETER 1', 'sub1', 598, 382, 'rmx-knob-s'); knob('SUB PARAMETER 2', 'sub2', 895, 380, 'rmx-knob-m');

    // ------------------------------------------- SETTING / RELEASE FX (p14)
    const brand = put(el('div', 'rmx-brand'), 918, 38); brand.append(el('b', '', 'm3DS ai'));
    const setting = slide({ title: 'SETTING', positions: SETTINGS_MODES, get: () => u.setting, set: (v) => u.setSetting(v), className: 'rmx-setting' }); put(setting.root, 950, 88); r(setting.render);
    put(el('div', 'rmx-silk rmx-rel-title', 'RELEASE FX'), 966, 138);
    const relSel = slide({ title: '', positions: RELEASE_FX, get: () => u.releaseFx, set: (v) => u.setReleaseFx(v), className: 'rmx-relsel' }); put(relSel.root, 962, 172); r(relSel.render);
    const lever = createSlider({ className: 'rmx-lever', axis: 'y', start: 10, travel: 62, value: u.release, onInput: (v) => { u.setRelease(v); invalidate(); } });
    lever.root.tabIndex=0;lever.root.setAttribute('role','slider');lever.root.setAttribute('aria-label','Release lever');lever.root.setAttribute('aria-valuemin','0');lever.root.setAttribute('aria-valuemax','1');lever.root.addEventListener('keydown',e=>{if(e.key==='Home')u.setRelease(0);else if(e.key==='End')u.setRelease(1);else if(['ArrowUp','ArrowDown'].includes(e.key))u.setRelease(u.release+(e.key==='ArrowDown'?0.1:-0.1));else return;e.preventDefault();invalidate();});
    put(lever.root, 968, 238); const lamp = put(el('div', 'rmx-rel-lamp'), 928, 240);
    r(() => { lever.set(u.release);setAttr(lever.root,'aria-valuenow',String(u.release)); lamp.style.setProperty('--lvl', String(u.release)); lamp.classList.toggle('lit', u.release > 0); });
    const name = put(el('div', 'rmx-name'), 955, 305); name.append(el('span', '', 'REMIX STATION'), el('b', '', 'RMX-1000'));

    // --------------------------------------------------- X-PAD FX (p12-13)
    put(el('div', 'rmx-silk rmx-xpad-title', 'X-PAD FX'), 335, 345);
    const bank = button('', 112, 323, 'rmx-bank', { onDown: () => u.bankDown(), onUp: () => { u.bankUp(); invalidate(); } }); put(el('div', 'rmx-silk rmx-tag', 'BANK'), 112, 300);
    bank.root.setAttribute('aria-label','BANK');
    bank.root.title = 'BANK: hold + KICK / SNARE / CLAP / HI HAT loads BANK 1-4 (load samples with SD CARD below); hold + NUDGE = MIDI channel';
    const bankLeds = [];
    put(el('div', 'rmx-bankrule'), 335, 300);
    for (let b = 1; b <= BANKS; b += 1) { const led = put(el('span', 'rmx-bankled', String(b)), [252, 309, 367, 424][b - 1], 300); bankLeds.push(led); }
    r(() => bankLeds.forEach((led, i) => { const n = i + 1; led.classList.toggle('lit', u.bank === n || (u.bankHeld && u.bankLoadable(n))); led.classList.toggle('blink', u.bankHeld && u.bankLoadable(n)); }));
    const soundX = [190, 252, 309, 367, 424];
    XPAD_SOUNDS.forEach((s, i) => { const b = button(s, soundX[i], 325, 'rmx-green rmx-sound', { color: '#7dff4a', onDown: () => { u.pressSound(s); invalidate(); }, onUp: () => u.releaseSound(s) }); r(() => { b.setLed(u.sound === s); b.root.classList.toggle('muted', u.odMuted.includes(i)); }); });
    const od = button('', 512, 322, 'rmx-square rmx-od', { color: '#7dff4a', onDown: () => u.overdubDown(), onUp: () => { u.overdubUp(); invalidate(); } });
    od.root.setAttribute('aria-label','OVERDUB DELETE');
    put(el('div', 'rmx-silk rmx-tag', 'OVERDUB'), 512, 297); put(el('div', 'rmx-silk rmx-plate', 'DELETE'), 512, 347);
    const hold = button('HOLD', 512, 390, 'rmx-round rmx-hold', { color: '#7dff4a', onDown: () => u.holdDown(), onUp: () => { u.holdUp(); invalidate(); } });
    put(el('div', 'rmx-silk rmx-plate', 'MUTE'), 512, 420);
    r(() => { od.setLed(u.overdub !== 'OFF'); od.root.classList.toggle('blink', u.overdub === 'STANDBY'); hold.setLed(u.hold); });
    knob('X-PAD LEVEL', 'xpadLevel', 60, 378, 'rmx-knob-s', 0.7); knob('PITCH', 'pitch', 165, 380, 'rmx-knob-s');
    // The X-PAD: a touch strip of five beat zones (1/8 .. 2/1, p13).
    const pad = put(el('div', 'rmx-xpad hw'), 335, 385); const zones = [];
    XPAD_BEAT_LABELS.forEach((label) => { const z = el('div', 'rmx-zone'); z.append(el('span', 'rmx-zone-dots'), el('span', 'rmx-zone-label', label)); zones.push(pad.appendChild(z)); });
    const posOf = (e) => { const b = pad.getBoundingClientRect(); return Math.min(1, Math.max(0, (e.clientX - b.left) / Math.max(1, b.width))); };
    let padId = null, padClickReady = false;
    pad.addEventListener('pointerdown', (e) => { e.preventDefault();padClickReady=false; padId = e.pointerId; pad.setPointerCapture(e.pointerId); u.touchPad(posOf(e)); invalidate(); });
    pad.addEventListener('pointermove', (e) => { if (padId !== e.pointerId) return; u.movePad(posOf(e)); invalidate(); });
    const padEnd = (e) => { if (padId !== e.pointerId) return; padId = null;padClickReady=true; u.releasePad(); invalidate(); };
    pad.addEventListener('click',e=>{if(!padClickReady){u.touchPad(e.detail?posOf(e):u.padPos);u.releasePad();invalidate();}padClickReady=false;});
    pad.addEventListener('pointerup', padEnd); pad.addEventListener('pointercancel', padEnd);
    pad.tabIndex=0;pad.setAttribute('role','slider');pad.setAttribute('aria-label','X-PAD beat position');pad.setAttribute('aria-valuemin','0');pad.setAttribute('aria-valuemax','1');pad.addEventListener('keydown',e=>{if(['ArrowLeft','ArrowRight'].includes(e.key)){u.touchPad(Math.min(1,Math.max(0,u.padPos+(e.key==='ArrowRight'?0.2:-0.2))));}else if(e.key===' '||e.key==='Enter')u.touchPad(u.padPos);else return;e.preventDefault();invalidate();});pad.addEventListener('keyup',e=>{if(e.key===' '||e.key==='Enter'||e.key.startsWith('Arrow')){u.releasePad();invalidate();}});
    midiHandle(pad, { kind: 'knob', label: 'X-PAD', get norm() { return u.padPos; }, setNorm: (n) => { if (!u.padTouch) u.touchPad(n); else u.movePad(n); clearTimeout(this.padT); this.padT = setTimeout(() => { u.releasePad(); invalidate(); }, 400); } });
    r(() => { setAttr(pad,'aria-valuenow',String(u.padPos));const z = u.padActive ? padZone(u.padTouch ? u.padPos : u.heldPos) : -1; zones.forEach((n, i) => n.classList.toggle('lit', i === z)); pad.classList.toggle('held', u.hold && !u.padTouch && u.padActive); });

    // ------------------------------------------- rear strip / SD / patch
    const rear = el('div', 'rmx-rear'); root.append(rear);
    const conn = slide({ title: 'CONNECTION', positions: CONNECTIONS, get: () => u.connection, set: (v) => u.setConnection(v), className: 'rmx-conn' }); rear.append(conn.root); r(conn.render);
    const sd = el('div', 'rmx-sd'); sd.append(el('span', 'rmx-silk', 'SD CARD'));
    const bankSel = el('select', 'rmx-bank-select'); for (let b = 1; b <= BANKS; b += 1) { const o = el('option', '', `BANK${b}`); o.value = String(b); bankSel.append(o); }
    bankSel.setAttribute('aria-label','Sample bank');
    const file = el('input'); file.type = 'file'; file.accept = 'audio/*,.wav'; file.multiple = true; file.hidden = true;
    const load = createButton({ label: 'LOAD SLOTS', className: 'rmx-mini', onClick: () => file.click() });
    load.root.title = 'Load up to 4 sounds into the chosen BANK (SLOT1-4, 16 s per BANK). Then hold BANK and press KICK / SNARE / CLAP / HI HAT.';
    file.addEventListener('change', async () => { const files = [...file.files].slice(0, 4); file.value = ''; if (onLoadBank && files.length) { this.sdNote = await onLoadBank(Number(bankSel.value), files); invalidate(); } });
    const note = el('span', 'rmx-sd-note'); sd.append(bankSel, load.root, file, note); rear.append(sd);
    r(() => setText(note, this.sdNote || ''));
    const setupBtn = createButton({ label: 'MIDI SETUP', className: 'rmx-mini', onClick: () => { if (u.setup) u.setupCancel(); else u.enterMidiSetup(); } });
    setupBtn.root.title = 'MIDI settings mode (the unit starts in it with HOLD + TAP held at power-on): NUDGE picks CH / btn / out, TAP enters and stores, AUTO goes back';
    rear.append(setupBtn.root); r(() => setupBtn.setLed(Boolean(u.setup)));
    const loop = el('label', 'rmx-loop'); loop.append(el('span', 'rmx-silk', 'FX LOOP (DJM-A9 SEND/RETURN)'));
    const loopSel = el('select', 'rmx-loop-select');loopSel.setAttribute('aria-label','Effects loop order');
    for (const [v, t] of [['EFX>RMX', 'EFX-1000 → RMX-1000'], ['RMX>EFX', 'RMX-1000 → EFX-1000'], ['RMX', 'RMX-1000 only'], ['EFX', 'EFX-1000 only']]) { const o = el('option', '', t); o.value = v; loopSel.append(o); }
    loopSel.addEventListener('change', () => { if (onFxLoop) onFxLoop(loopSel.value); invalidate(); });
    loop.append(loopSel); rear.append(loop);
    const hint=el('div','rmx-route'),message=el('span'),enable=el('button','','ENABLE MIXER INSERT');enable.type='button';enable.addEventListener('click',enableReturn);hint.append(message,enable);root.append(hint);r(()=>{const connected=returnConnected();setText(message,connected?'Mixer return connected · IGNITE follows the selected loop':'Select INSERT or a channel RETURN to hear this unit');setProp(enable,'hidden',!!connected);});
    r(() => { const v = getFxLoop(); if (loopSel.value !== v) loopSel.value = v; });
  }

  render() { for (const fn of this.renders) fn(); }
}
