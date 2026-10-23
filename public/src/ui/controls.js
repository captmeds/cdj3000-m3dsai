// Copyright (c) 2026 M3DS AI. All rights reserved. See LICENSE.
// DJPRO3000 control kit: LED buttons, knobs, the rotary selector, range faders, meters
// and hardware-style sliders. Each control reports plain numbers and exposes a
// `__midi` handle so MIDI MAP drives the same code path as the pointer.
import { fitScale } from './fit.js';
import { isSideways, pointerFraction } from './orient.js';
import { invalidate } from './redraw.js';

// Preserve the pressed control when a layout change moves it before the browser click.
// Click-only/keyboard input has no pending pointer release and follows the native target.
let pendingButtonClick = null;
if (typeof document !== 'undefined' && document.addEventListener) {
  document.addEventListener('pointerdown', () => { pendingButtonClick = null; }, true);
  document.addEventListener('click', (ev) => {
    const pending = pendingButtonClick; pendingButtonClick = null;
    if (!pending || ev.detail === 0 || performance.now() - pending.at > 100 || (ev.pointerId && ev.pointerId !== pending.id)) return;
    if (pending.root !== ev.target && !pending.root.contains(ev.target)) {
      ev.preventDefault(); ev.stopImmediatePropagation();
      if (pending.root.isConnected) pending.activate();
    }
  }, true);
}
const TAU = Math.PI * 2;
const KNOB_SWEEP_DEG = 280;
const KNOB_DRAG_PX = 140;
const clampTo = (lo, hi, v) => Math.min(hi, Math.max(lo, v));
const wrapPi = (a) => (a > Math.PI ? a - TAU : a < -Math.PI ? a + TAU : a);

export function el(tag, className, text) {
  const n = document.createElement(tag);
  if (className) n.className = className;
  if (text !== undefined) n.textContent = text;
  return n;
}

export function midiHandle(node, handle) {
  node.__midi = handle;
  node.classList.add('midi-mappable');
  return node;
}

// Cached writers: the panels push state every frame, so only real changes touch the DOM.
export function setValue(node, value) {
  const next = String(value);
  if (node.value !== next) node.value = next;
}
export function setProp(node, name, value) {
  if (node[name] !== value) node[name] = value;
}

export function setAttr(node, name, value) {
  const next = String(value);
  if (node.getAttribute(name) !== next) node.setAttribute(name, next);
}

export function setText(node, text) {
  const s = '' + text;
  if (node.__text !== s) { node.__text = s; node.textContent = s; }
}
export function setStyle(node, property, value) {
  node.__style = node.__style || {};
  if (node.__style[property] !== value) { node.__style[property] = value; node.style[property] = value; }
}
export function setData(node, key, value) {
  const s = '' + value;
  if (node.dataset[key] !== s) node.dataset[key] = s;
}

// Angle of the pointer around an element's centre, in the element's own (unrotated) frame.
function angleAt(ev, box) {
  const ox = ev.clientX - (box.left + box.width / 2);
  const oy = ev.clientY - (box.top + box.height / 2);
  return isSideways() ? Math.atan2(-ox, oy) : Math.atan2(oy, ox);
}

export function createButton({ label, hint, size = 'normal', className = '', toggle = false, onDown, onUp, onClick, color } = {}) {
  const root = el('button', ('btn btn-' + size + ' ' + className).trim());
  root.type = 'button';
  const caption = el('span', 'btn-label', label);
  root.append(caption);
  if (hint) root.append(el('span', 'btn-hint', hint));
  if (color) root.style.setProperty('--led', color);
  let lit = false;
  // `pressed` is the press itself, apart from the LED: a panel that redraws its LEDs
  // from the model every frame (the EFX-1000) turns `lit` off between a real mouse's
  // down and up, and the release must still count as a press.
  let pressed = false, clickReady = false;
  const setLed = (on) => { lit = !!on; if(root.classList.contains('on')!==lit)root.classList.toggle('on', lit); };
  const press = (ev) => { pressed = true; clickReady = false; setLed(toggle ? !lit : true); onDown && onDown(ev); };
  const letGo = (ev) => {
    if (!pressed) return false;
    pressed = false;
    if (!toggle) setLed(false);
    onUp && onUp(ev);
    return true;
  };
  root.addEventListener('pointerdown', (ev) => { ev.preventDefault(); root.setPointerCapture(ev.pointerId); press(ev); });
  root.addEventListener('pointerup', (ev) => { clickReady = letGo(ev); if (clickReady) pendingButtonClick = {root,id:ev.pointerId,at:performance.now(),activate:()=>{clickReady=false;onClick&&onClick();}}; });
  root.addEventListener('pointercancel', (ev) => { letGo(ev); clickReady = false; });
  // Activate on the browser click, after its target is fixed. Reflowing a panel
  // during pointerup could otherwise retarget the following click to a new button.
  // Keyboard/assistive clicks and click-only WebKit taps still get a full press/release.
  root.addEventListener('click', (ev) => {
    if (!clickReady) { press(ev); letGo(ev); }
    clickReady = false;
    onClick && onClick(ev);
  });
  midiHandle(root, { kind: 'button', toggle, get label() { return label || hint || ''; }, press,
    release: () => { const active = letGo(); clickReady = false; if (active && onClick) onClick(); } });
  return { root, setLed, setLabel: (v) => setText(caption, v), get led() { return lit; } };
}

// Knob: mouse drags vertically (shift = fine), touch twists around the centre, wheel
// nudges 2 %, double-click resets.
export function createKnob({ label, value = 0, min = 0, max = 1, defaultValue, format, big = false, onInput } = {}) {
  const root = el('div', big ? 'knob knob-big' : 'knob');
  const dial = el('div', 'knob-dial');
  const needle = el('div', 'knob-pointer');
  const readout = el('div', 'knob-value');
  dial.append(needle);
  root.append(dial, el('div', 'knob-label', label || ''), readout);
  const range = max - min;
  let v = value;
  const show = () => {
    const f = range ? (v - min) / range : 0.5;
    setStyle(needle, 'transform', 'rotate(' + (f * KNOB_SWEEP_DEG - KNOB_SWEEP_DEG / 2) + 'deg)');
    setText(readout, format ? format(v) : v.toFixed(2));
  };
  const update = (next, emit = true) => { v = clampTo(min, max, next); show(); if (emit && onInput) onInput(v); };
  let g = null;
  dial.addEventListener('pointerdown', (ev) => {
    g = { x: ev.clientX, y: ev.clientY, v0: v, a: ev.pointerType === 'touch' ? angleAt(ev, dial.getBoundingClientRect()) : null };
    dial.setPointerCapture(ev.pointerId);
    ev.preventDefault();
  });
  dial.addEventListener('pointermove', (ev) => {
    if (!g) return;
    if (g.a !== null) {
      const a = angleAt(ev, dial.getBoundingClientRect());
      const d = wrapPi(a - g.a);
      g.a = a;
      update(v + (d * range) / (KNOB_SWEEP_DEG * Math.PI / 180));
    } else {
      const px = (isSideways() ? ev.clientX - g.x : g.y - ev.clientY) / fitScale();
      update(g.v0 + (px / KNOB_DRAG_PX) * range * (ev.shiftKey ? 0.2 : 1));
    }
  });
  const end = () => { g = null; };
  dial.addEventListener('pointerup', end);
  dial.addEventListener('pointercancel', end);
  dial.addEventListener('dblclick', () => update(defaultValue === undefined ? (min + max) / 2 : defaultValue));
  dial.addEventListener('wheel', (ev) => { ev.preventDefault(); update(v - Math.sign(ev.deltaY) * range * 0.02); }, { passive: false });
  update(value, false);
  midiHandle(root, { kind: 'knob', label: label || '', get norm() { return range ? (v - min) / range : 0; }, setNorm: (n) => update(min + n * range) });
  return { root, set: (n) => update(n, false), get value() { return v; } };
}

// Rotary selector (CDJ-3000 manual p.22/24): endless, emits whole steps of `stepDegrees`
// (clockwise = +1), press, and press-and-hold after `holdMs`.
export function createRotary({ label = 'SELECT', stepDegrees = 16, onTurn, onPress, onHold, holdMs = 500 } = {}) {
  const root = el('div', 'rotary');
  const dial = el('div', 'rotary-dial');
  const needle = el('div', 'rotary-pointer');
  const caption = el('div', 'rotary-label', label);
  const readout = el('div', 'rotary-value');
  dial.append(needle);
  root.append(dial, caption, readout);
  const unit = stepDegrees * Math.PI / 180;
  let deg = 0, pending = 0;
  const draw = () => { needle.style.transform = 'rotate(' + deg + 'deg)'; };
  const turn = (n) => { if (!n) return; deg += n * stepDegrees; draw(); onTurn && onTurn(n); };
  let track = null, timer = null, wasHeld = false;
  const cancelHold = () => { clearTimeout(timer); timer = null; };
  dial.addEventListener('pointerdown', (ev) => {
    track = angleAt(ev, dial.getBoundingClientRect());
    wasHeld = false;
    dial.setPointerCapture(ev.pointerId);
    ev.preventDefault();
    timer = setTimeout(() => { wasHeld = true; onHold && onHold(); invalidate(); }, holdMs);
  });
  dial.addEventListener('pointermove', (ev) => {
    if (track === null) return;
    const a = angleAt(ev, dial.getBoundingClientRect());
    pending += wrapPi(a - track);
    track = a;
    while (Math.abs(pending) >= unit) { const s = Math.sign(pending); pending -= s * unit; turn(s); }
  });
  dial.addEventListener('pointerup', () => { track = null; cancelHold(); if (!wasHeld && onPress) onPress(); });
  dial.addEventListener('pointercancel', () => { track = null; cancelHold(); });
  dial.addEventListener('wheel', (ev) => { ev.preventDefault(); turn(Math.sign(ev.deltaY)); }, { passive: false });
  draw();
  midiHandle(root, {
    kind: 'rotary',
    get label() { return caption.textContent || label; },
    nudge: (n) => turn(Math.sign(n) * Math.min(8, Math.round(Math.abs(n)) || 1)),
    press: () => { onPress && onPress(); },
    release: () => {},
  });
  return { root, step: turn, setReadout: (t) => setText(readout, t), setLabel: (t) => setText(caption, t) };
}

// Native range fader (tempo slider, channel faders). `center` adds a detent at 0.
export function createFader({ value = 0, min = 0, max = 1, step, vertical = false, center = false, format, onInput } = {}) {
  const root = el('div', vertical ? 'fader fader-vertical' : 'fader');
  const input = el('input', 'fader-input');
  Object.assign(input, { type: 'range', min: '' + min, max: '' + max, step: '' + (step ?? (max - min) / 200), value: '' + value });
  if (vertical) input.setAttribute('orient', 'vertical');
  const readout = el('div', 'fader-value');
  const caption = el('div', 'fader-label');
  root.append(input, readout, caption);
  let v = value;
  const show = () => setText(readout, format ? format(v) : v.toFixed(2));
  const update = (next, emit = true) => {
    v = +next;
    if (center && Math.abs(v) < (max - min) * 0.012) { if (min < 0) v = 0; input.value = '' + v; }
    show();
    if (emit && onInput) onInput(v);
  };
  input.addEventListener('input', () => update(input.value));
  show();
  midiHandle(root, {
    kind: 'fader',
    get label() { return caption.textContent || ''; },
    get norm() { return max === min ? 0 : (v - min) / (max - min); },
    setNorm: (n) => { input.value = '' + (min + n * (max - min)); update(input.value); },
  });
  return {
    root, input,
    set: (next) => { if (+next !== v || input.value !== '' + next) input.value = '' + next; update(next, false); },
    setLabel: (t) => setText(caption, t),
    setFormat: (fn) => { format = fn; show(); },
    get value() { return v; },
  };
}

export function group(title, className = '') {
  const box = el('div', ('control-group ' + className).trim());
  if (title) box.append(el('div', 'group-title', title));
  return box;
}

const METER_SEGMENTS = 12;
export function meterBar(vertical = true) {
  const root = el("div", vertical ? "meter meter-vertical" : "meter");
  const lamps = Array.from({ length: METER_SEGMENTS }, () => el("div", "meter-seg"));
  root.append(...lamps);
  return { root, set(level) {
    const lit = Math.round(clampTo(0, 1, level) * METER_SEGMENTS);
    lamps.forEach((lamp, index) => {
      lamp.classList.toggle("hot", index >= METER_SEGMENTS - 2);
      lamp.classList.toggle("lit", index < lit);
    });
  } };
}

// Hardware-style long-throw slider: slot, cap, optional ticks (every 4th long) and legend.
// Cap centre runs from `start` over `travel` px along `axis`; `reverse` puts max first;
// `detent` snaps within 0.6 % of the span; double-click returns to detent or centre.
export function createSlider({ className = '', axis = 'y', start, travel, min = 0, max = 1, value = 0, reverse = false, detent = null, ticks = 0, legend = '', onInput } = {}) {
  const root = el("div", ["slider", "slider-" + axis, className].filter(Boolean).join(" "));
  const position = axis === "x" ? "left" : "top";
  root.append(el("div", "slider-slot"));
  if (legend) root.append(el("div", "slider-legend", legend));
  for (let index = 0; index <= ticks && ticks > 0; index++) {
    const tick = el("div", index % 4 === 0 ? "slider-tick long" : "slider-tick");
    tick.style[position] = start + travel * index / ticks + "px";
    root.append(tick);
  }
  const cap = el("div", "slider-cap");
  root.append(cap);
  let current = value;
  const span = max - min;
  const write = (next, notify) => {
    current = clampTo(min, max, next);
    if (detent !== null && Math.abs(current - detent) < span * 6e-3) current = detent;
    const fraction = span ? (current - min) / span : 0;
    setStyle(cap, position, start + travel * (reverse ? 1 - fraction : fraction) + "px");
    if (notify && onInput) onInput(current);
  };
  let active = null;
  const point = (event) => {
    const fraction = pointerFraction(event, root);
    return axis === "x" ? fraction.nx * root.offsetWidth : fraction.ny * root.offsetHeight;
  };
  const move = (event) => {
    const delta = (point(event) - active.point) / travel * (reverse ? -1 : 1);
    write(active.value + delta * span * (event.shiftKey ? 0.2 : 1), true);
  };
  root.addEventListener("pointerdown", (event) => {
    active = { id: event.pointerId, point: point(event), value: current };
    root.setPointerCapture(event.pointerId);
    event.preventDefault();
  });
  root.addEventListener("pointermove", (event) => {
    if (active?.id === event.pointerId) move(event);
  });
  for (const type of ["pointerup", "pointercancel"]) root.addEventListener(type, () => {
    active = null;
  });
  root.addEventListener("dblclick", () => write(detent === null ? (min + max) / 2 : detent, true));
  write(value, false);
  midiHandle(root, { kind: "fader", label: legend || "slider", get norm() {
    return span ? (current - min) / span : 0;
  }, setNorm: (n) => write(min + n * span, true) });
  return { root, set: (next) => write(next, false), get value() {
    return current;
  } };
}
