// Portions (c) Dinkum, MIT, see THIRD-PARTY-NOTICES.md. Other parts Copyright (c) 2026 M3DS AI. All rights reserved. See LICENSE.
/**
 * Small DOM control kit: buttons with LEDs, rotary knobs and faders. Everything is
 * pointer-driven and reports plain numbers, matching the control values the rig
 * model expects (knobs -1..1 or 0..1, faders 0..1).
 */

import { fitScale } from './fit.js';
import { isSideways, pointerFraction } from './orient.js';
import { invalidate } from './redraw.js';

export function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

/**
 * MIDI MAP mode (browser extra): every control the kit builds carries a small
 * handle the mapper drives — press/release for buttons, a 0..1 value for knobs
 * and faders, steps for rotaries and jogs — so a controller moves the same code a
 * pointer does. `label` names the control for the binding key and the overlay.
 */
export function midiHandle(node, handle) {
  node.__midi = handle;
  node.classList.add('midi-mappable');
  return node;
}

/**
 * Write a node's text only when it differs. The panels push the model into the face
 * every frame, and assigning `textContent` replaces the node's text child even when
 * the string is the same: a new node, a layout invalidation and garbage, per readout,
 * sixty times a second.
 */
export function setText(node, text) {
  const value = String(text);
  if (node.__text === value) return;
  node.__text = value;
  node.textContent = value;
}

/** Set one inline style property only when it differs (see `setText`). */
export function setStyle(node, property, value) {
  const cache = node.__style || (node.__style = {});
  if (cache[property] === value) return;
  cache[property] = value;
  node.style[property] = value;
}

/** Set a `data-` attribute only when it differs: every write queues a mutation and a
 *  style invalidation for the selectors that read it, same value or not. */
export function setData(node, key, value) {
  const text = String(value);
  if (node.dataset[key] !== text) node.dataset[key] = text;
}

/** The angle of a pointer about a round control's centre, in the control's own
 *  frame: under the sideways rotation the touch is carried back into that
 *  frame first, so the dial turns the way the turned phone's circular gesture
 *  means. rotate(90deg) maps local (u, v) to screen (-v, u); the inverse maps
 *  a screen offset (dx, dy) back to (dy, -dx). */
function pointerAngle(event, rect) {
  let dx = event.clientX - rect.left - rect.width / 2;
  let dy = event.clientY - rect.top - rect.height / 2;
  if (isSideways()) {
    const px = dx;
    dx = dy;
    dy = -px;
  }
  return Math.atan2(dy, dx);
}

// A ◀ or ▶ in any label carries U+FE0E (text presentation) after it: iOS otherwise
// draws those two characters as emoji buttons.
export function createButton({
  label,
  hint,
  size = 'normal',
  className = '',
  toggle = false,
  onDown,
  onUp,
  onClick,
  color,
} = {}) {
  const root = el('button', `btn btn-${size} ${className}`.trim());
  root.type = 'button';
  const text = el('span', 'btn-label', label);
  root.append(text);
  if (hint) root.append(el('span', 'btn-hint', hint));
  let active = false;
  const setLed = (on) => {
    active = Boolean(on);
    root.classList.toggle('on', active);
  };
  const down = () => {
    if (toggle) setLed(!active);
    else setLed(true);
    if (onDown) onDown();
  };
  root.addEventListener('pointerdown', (event) => {
    event.preventDefault();
    root.setPointerCapture(event.pointerId);
    down();
  });
  const release = (event) => {
    if (!active) return;
    if (!toggle) setLed(false);
    if (onUp) onUp(event);
    if (onClick && !toggle) onClick();
  };
  root.addEventListener('pointerup', (event) => {
    release(event);
    if (toggle && onClick) onClick();
  });
  root.addEventListener('pointercancel', () => {
    if (!toggle) setLed(false);
    if (onUp) onUp();
  });
  if (color) root.style.setProperty('--led', color);
  midiHandle(root, {
    kind: 'button',
    toggle,
    get label() { return label || hint || ''; },
    press: () => down(),
    release: () => { release(); if (toggle && onClick) onClick(); },
  });
  return { root, setLed, setLabel: (value) => setText(text, value), get led() { return active; } };
}

/** Rotary knob: drag up/down (or scroll) to change, double click to reset. */
export function createKnob({ label, value = 0, min = 0, max = 1, defaultValue, format, big = false, onInput } = {}) {
  const root = el('div', `knob${big ? ' knob-big' : ''}`);
  const dial = el('div', 'knob-dial');
  const pointer = el('div', 'knob-pointer');
  dial.append(pointer);
  const caption = el('div', 'knob-label', label || '');
  const readout = el('div', 'knob-value');
  root.append(dial, caption, readout);

  let current = value;
  const span = max - min;
  const draw = () => {
    const ratio = span === 0 ? 0.5 : (current - min) / span;
    setStyle(pointer, 'transform', `rotate(${-140 + ratio * 280}deg)`);
    setText(readout, format ? format(current) : current.toFixed(2));
  };
  const set = (next, emit = true) => {
    current = Math.max(min, Math.min(max, next));
    draw();
    if (emit && onInput) onInput(current);
  };

  let dragging = false;
  let startX = 0;
  let startY = 0;
  let startValue = 0;
  // A mouse drags a knob up and down, the way every desktop audio control works. A finger
  // twists it: on a touch screen the knob follows the finger round its centre, because a
  // twist is what a hand does to a knob, and a vertical-drag knob turns against a twist
  // that starts on its right-hand side.
  let twist = null;
  dial.addEventListener('pointerdown', (event) => {
    dragging = true;
    startX = event.clientX;
    startY = event.clientY;
    startValue = current;
    twist = event.pointerType === 'touch' ? pointerAngle(event, dial.getBoundingClientRect()) : null;
    dial.setPointerCapture(event.pointerId);
    event.preventDefault();
  });
  dial.addEventListener('pointermove', (event) => {
    if (!dragging) return;
    if (twist !== null) {
      const angle = pointerAngle(event, dial.getBoundingClientRect());
      let delta = angle - twist;
      if (delta > Math.PI) delta -= 2 * Math.PI;
      if (delta < -Math.PI) delta += 2 * Math.PI;
      twist = angle;
      // The pointer sweeps 280° from one end stop to the other (see draw above).
      set(current + (delta / ((280 * Math.PI) / 180)) * span);
      return;
    }
    const fine = event.shiftKey ? 0.2 : 1;
    // The knob reads a vertical drag; under the shell's sideways rotation the
    // control's own up is the screen's right, so the travel axis follows the
    // control and not the screen (src/ui/orient.js holds the state). The travel
    // is divided by the rig's fit scale as well: the finger crosses screen
    // pixels while the knob counts its own, and the rig is drawn small.
    const travel = (isSideways() ? event.clientX - startX : startY - event.clientY) / fitScale();
    const delta = (travel / 140) * span * fine;
    set(startValue + delta);
  });
  const stop = () => { dragging = false; };
  dial.addEventListener('pointerup', stop);
  dial.addEventListener('pointercancel', stop);
  dial.addEventListener('dblclick', () => set(defaultValue !== undefined ? defaultValue : (min + max) / 2));
  dial.addEventListener('wheel', (event) => {
    event.preventDefault();
    set(current - Math.sign(event.deltaY) * span * 0.02);
  }, { passive: false });

  set(value, false);
  midiHandle(root, {
    kind: 'knob',
    label: label || '',
    get norm() { return span === 0 ? 0 : (current - min) / span; },
    setNorm: (n) => set(min + n * span),
  });
  return { root, set: (next) => set(next, false), get value() { return current; } };
}

/**
 * Rotary selector — the CDJ's one multi-purpose control (manual p.22, p.24).
 *
 * It turns and it is pressed, and the screen it is on decides what a turn means
 * (list cursor, waveform zoom, beatgrid nudge). The hardware has no detents, so
 * travel is reported as whole steps of `stepDegrees`; the caller turns the same
 * control from the keyboard through `step()`, which keeps the drawn pointer and
 * the reported step in one place.
 */
export function createRotary({ label = 'SELECT', stepDegrees = 16, onTurn, onPress, onHold, holdMs = 500 } = {}) {
  const root = el('div', 'rotary');
  const dial = el('div', 'rotary-dial');
  const pointer = el('div', 'rotary-pointer');
  dial.append(pointer);
  const caption = el('div', 'rotary-label', label);
  const readout = el('div', 'rotary-value');
  root.append(dial, caption, readout);

  const stepRadians = (Math.PI / 180) * stepDegrees;
  let angle = 0;
  let accumulator = 0;
  const paint = () => { pointer.style.transform = `rotate(${angle}deg)`; };
  const turn = (steps) => {
    if (!steps) return;
    angle += steps * stepDegrees;
    paint();
    if (onTurn) onTurn(steps);
  };
  const feed = (radians) => {
    accumulator += radians;
    while (Math.abs(accumulator) >= stepRadians) {
      const direction = Math.sign(accumulator);
      accumulator -= direction * stepRadians;
      turn(direction);
    }
  };

  let dragging = false;
  let lastAngle = 0;
  let holdTimer = null;
  let held = false;
  dial.addEventListener('pointerdown', (event) => {
    const rect = dial.getBoundingClientRect();
    dragging = true;
    held = false;
    lastAngle = pointerAngle(event, rect);
    dial.setPointerCapture(event.pointerId);
    event.preventDefault();
    // Press and hold: the selector's second function (p.22, p.37).
    holdTimer = setTimeout(() => {
      held = true;
      if (onHold) onHold();
      // A hold ends in a timer, not an input event: tell the canvases it changed.
      invalidate();
    }, holdMs);
  });
  dial.addEventListener('pointermove', (event) => {
    if (!dragging) return;
    const rect = dial.getBoundingClientRect();
    const angleNow = pointerAngle(event, rect);
    let delta = angleNow - lastAngle;
    if (delta > Math.PI) delta -= 2 * Math.PI;
    if (delta < -Math.PI) delta += 2 * Math.PI;
    lastAngle = angleNow;
    feed(delta); // clockwise is a step forward
  });
  const release = () => {
    dragging = false;
    if (holdTimer) clearTimeout(holdTimer);
    holdTimer = null;
    if (!held && onPress) onPress();
  };
  dial.addEventListener('pointerup', release);
  dial.addEventListener('pointercancel', () => {
    dragging = false;
    if (holdTimer) clearTimeout(holdTimer);
    holdTimer = null;
  });
  dial.addEventListener('wheel', (event) => {
    event.preventDefault();
    turn(Math.sign(event.deltaY));
  }, { passive: false });

  paint();
  midiHandle(root, {
    kind: 'rotary',
    get label() { return caption.textContent || label; },
    nudge: (steps) => turn(Math.sign(steps) * Math.min(8, Math.round(Math.abs(steps)) || 1)),
    press: () => { if (onPress) onPress(); },
    release: () => {},
  });
  return {
    root,
    step: turn,
    setReadout: (text) => setText(readout, text),
    setLabel: (text) => setText(caption, text),
  };
}

/** Fader / slider. `vertical` gives the CDJ tempo slider and the channel faders. */
export function createFader({ value = 0, min = 0, max = 1, step, vertical = false, center = false, format, onInput } = {}) {
  const root = el('div', `fader${vertical ? ' fader-vertical' : ''}`);
  const input = el('input', 'fader-input');
  input.type = 'range';
  input.min = String(min);
  input.max = String(max);
  input.step = String(step ?? (max - min) / 200);
  input.value = String(value);
  if (vertical) input.setAttribute('orient', 'vertical');
  const readout = el('div', 'fader-value');
  const caption = el('div', 'fader-label');
  root.append(input, readout, caption);

  let current = value;
  const paint = () => {
    setText(readout, format ? format(current) : current.toFixed(2));
  };
  const set = (next, emit = true) => {
    current = Number(next);
    if (center && Math.abs(current) < (max - min) * 0.012) {
      current = min < 0 ? 0 : current; // centre detent
      input.value = String(current);
    }
    paint();
    if (emit && onInput) onInput(current);
  };
  input.addEventListener('input', () => set(input.value));
  paint();
  midiHandle(root, {
    kind: 'fader',
    get label() { return caption.textContent || ''; },
    get norm() { return max === min ? 0 : (current - min) / (max - min); },
    setNorm: (n) => { const v = min + n * (max - min); input.value = String(v); set(input.value); },
  });
  return {
    root,
    input,
    set: (next) => {
      // Writing a range input's value re-lays the thumb out even when it is unchanged.
      if (Number(next) !== current || input.value !== String(next)) input.value = String(next);
      set(next, false);
    },
    setLabel: (text) => setText(caption, text),
    setFormat: (fn) => { format = fn; paint(); },
    get value() { return current; },
  };
}

/** A labelled group of controls, the way the hardware is silk-screened. */
export function group(title, className = '') {
  const root = el('div', `control-group ${className}`.trim());
  if (title) root.append(el('div', 'group-title', title));
  return root;
}

export function meterBar(vertical = true) {
  const root = el('div', `meter${vertical ? ' meter-vertical' : ''}`);
  for (let i = 0; i < 12; i += 1) root.append(el('div', 'meter-seg'));
  const segments = [...root.children];
  return {
    root,
    set(level) {
      const lit = Math.round(Math.max(0, Math.min(1, level)) * segments.length);
      segments.forEach((segment, index) => {
        segment.classList.toggle('lit', index < lit);
        segment.classList.toggle('hot', index >= segments.length - 2);
      });
    },
  };
}

/**
 * A long-throw fader drawn as the hardware draws it: a slot, a cap with a white
 * index line, and optional scale ticks and a legend. `start` and `travel` are where
 * the cap's centre runs along `axis` inside the control, in its own pixels; `reverse`
 * puts `max` at the start (a channel fader's 10 at the top). A drag moves the cap by
 * the finger's travel along the slot, read through pointerFraction so it is right
 * under any zoom or rotation; a double click returns it to its detent (or the middle).
 */
export function createSlider({ className = '', axis = 'y', start, travel, min = 0, max = 1, value = 0, reverse = false, detent = null, ticks = 0, legend = '', onInput } = {}) {
  const root = el('div', `slider slider-${axis} ${className}`.trim());
  const cap = el('div', 'slider-cap');
  root.append(el('div', 'slider-slot'));
  if (legend) root.append(el('div', 'slider-legend', legend));
  const along = axis === 'y' ? 'top' : 'left';
  for (let i = 0; i <= ticks && ticks > 0; i += 1) {
    const tick = el('div', `slider-tick${i % 4 === 0 ? ' long' : ''}`);
    tick.style[along] = `${start + (i / ticks) * travel}px`;
    root.append(tick);
  }
  root.append(cap);
  const span = max - min;
  let current = value;
  const fraction = (v) => {
    const f = (v - min) / span;
    return reverse ? 1 - f : f;
  };
  const paint = () => { cap.style[along] = `${start + fraction(current) * travel}px`; };
  const set = (next, emit) => {
    let v = Math.max(min, Math.min(max, next));
    if (detent !== null && Math.abs(v - detent) < span * 0.006) v = detent; // the detent
    if (v === current && !emit) return;
    current = v;
    paint();
    if (emit && onInput) onInput(current);
  };
  const read = (event) => {
    const { nx, ny } = pointerFraction(event, root);
    return axis === 'y' ? ny * root.offsetHeight : nx * root.offsetWidth;
  };
  let grab = null;
  root.addEventListener('pointerdown', (event) => {
    event.preventDefault();
    root.setPointerCapture(event.pointerId);
    grab = { at: read(event), value: current };
  });
  root.addEventListener('pointermove', (event) => {
    if (!grab) return;
    const moved = ((read(event) - grab.at) / travel) * span * (reverse ? -1 : 1);
    set(grab.value + moved * (event.shiftKey ? 0.2 : 1), true);
  });
  const stop = () => { grab = null; };
  root.addEventListener('pointerup', stop);
  root.addEventListener('pointercancel', stop);
  root.addEventListener('dblclick', () => set(detent ?? (min + max) / 2, true));
  paint();
  midiHandle(root, {
    kind: 'fader',
    label: legend || className.split(' ')[0] || 'slider',
    get norm() { return (current - min) / span; },
    setNorm: (n) => set(min + n * span, true),
  });
  return { root, set: (next) => set(next, false), get value() { return current; } };
}
