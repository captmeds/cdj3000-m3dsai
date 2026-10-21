// Portions (c) Dinkum, MIT, see THIRD-PARTY-NOTICES.md. Other parts Copyright (c) 2026 M3DS AI. All rights reserved. See LICENSE.
/**
 * The rig, zoomed to fit — and pinched closer.
 *
 * The rig is a fixed piece of furniture: two players and a mixer in one row, at
 * the proportions the hardware has. It is drawn once at its own size and placed on
 * the screen by one transform — translate, the phone's quarter turn when the shell
 * is sideways, and one uniform scale, never a squash. At rest the scale is the fit:
 * the whole rig as large as the screen allows, centred. Nothing on the instrument
 * is ever cut off or abbreviated for a small screen; a small screen draws the same
 * rig smaller.
 *
 * On top of the fit the player can zoom, the way a photograph is zoomed on a phone:
 * two fingers pinch the rig closer about their midpoint and pan it, one finger on
 * the metal (not on a control) drags it, and a trackpad pinch (a wheel event with
 * ctrlKey, which is how browsers report it) zooms about the pointer. Zoom never
 * goes below the fit, and the pan is clamped so the rig can never be dragged off
 * the screen. A pinch owns its fingers: while two are down, their moves are kept
 * from the controls under them, so a pinch that starts on a knob does not turn it.
 *
 * A view is a named framing of one part of the rig — a deck or the mixer — that the
 * header's view switch asks for (`showView`): the part filling the screen's width, its
 * top edge at the top, glided to rather than jumped to. Every unit is taller than it is
 * wide and the rig is far wider than it is tall, so on a landscape screen each unit
 * already fills nearly the whole height at the fit; a view that kept the unit whole
 * would barely move. Filling the width makes it two or more times larger, and the rest
 * of it is a scroll away: a plain wheel (or a two-finger trackpad swipe) over the metal
 * pans a zoomed rig, while over a knob or the rotary selector it still turns it. The fit itself
 * is the view `null`. A pinch, a drag or a trackpad zoom leaves any named view, and
 * `onView` hears what the screen shows whenever that changes — the framed part, `null`
 * for the whole rig, `undefined` for a framing of the player's own — so the switch
 * never claims a view the player has since moved away from.
 *
 * The placement is published on the stage as its `transform`; `fitScale()` is the
 * scale a pixel-measured gesture divides by.
 */

import { isSideways } from './orient.js';

/** How far past the fit the rig can be pinched. */
const MAX_ZOOM = 6;

/** The margin a framed view leaves either side of its part, as a fraction of the screen. */
const VIEW_MARGIN = 0.03;

/** The controls that turn with the wheel themselves: a wheel over one of these is the
 *  control's, and over anything else it scrolls a zoomed rig. */
const WHEEL_CONTROL = '.knob-dial, .rotary-dial';

/** What a control is, for telling a drag on the metal from a drag on a control: a finger
 *  on any of these works the control and never pans the rig. */
const CONTROL = 'button, input, select, textarea, canvas, .knob-dial, .rotary-dial, .slider, .x-pad, .hw, [data-control]';

/** The scale the rig is drawn at right now (1 before the first fit). */
let scale = 1;

/**
 * How many screen pixels one drawing pixel is worth. A control whose gesture is
 * measured in pixels divides its travel by this: the finger moves in screen space
 * while the control thinks in its own units, and on a phone the rig is drawn at a
 * fraction of its size.
 */
export function fitScale() {
  return scale || 1;
}

/** Whether a pinch, a drag or a trackpad zoom is moving the rig right now. */
let gesturing = false;

/**
 * True while the rig is being moved by hand. A canvas keeps its bitmap for the length
 * of the gesture instead of reallocating it at every new scale, and is resized once
 * the gesture ends.
 */
export function isGesturing() {
  return gesturing;
}

export function attachFit(stage, { onView = () => {} } = {}) {
  let fit = 1;
  let zoom = 1;
  let pan = { x: 0, y: 0 };
  // The part of the rig the screen is framed on (an element inside the stage), or
  // null for the whole rig; kept so a resize can frame it again at the new size.
  let view = null;
  let reported = null;
  let area = { left: 0, top: 0, width: window.innerWidth, height: window.innerHeight };
  let size = { width: 1, height: 1 };
  let queued = false;

  /** The rig's box on the screen at a zoom: its size and its centred top-left corner. */
  const boxAt = (z) => {
    const s = fit * z;
    const sideways = isSideways();
    const width = (sideways ? size.height : size.width) * s;
    const height = (sideways ? size.width : size.height) * s;
    return {
      width,
      height,
      left: area.left + (area.width - width) / 2,
      top: area.top + (area.height - height) / 2,
    };
  };

  /** Keep the rig on the screen: a box larger than the area cannot leave a gap at
   *  either edge, and one smaller than it stays centred. */
  const clampPan = () => {
    const box = boxAt(zoom);
    const limitX = Math.max(0, (box.width - area.width) / 2);
    const limitY = Math.max(0, (box.height - area.height) / 2);
    pan.x = Math.max(-limitX, Math.min(limitX, pan.x));
    pan.y = Math.max(-limitY, Math.min(limitY, pan.y));
  };

  const apply = () => {
    clampPan();
    scale = fit * zoom;
    const box = boxAt(zoom);
    const left = box.left + pan.x;
    const top = box.top + pan.y;
    // rotate(90deg) about the stage's top-left corner carries its box to the left
    // of that corner, so the turned rig is shifted right by its own on-screen width.
    stage.style.transform = isSideways()
      ? `translate(${left + box.width}px, ${top}px) rotate(90deg) scale(${scale})`
      : `translate(${left}px, ${top}px) scale(${scale})`;
    stage.classList.toggle('zoomed', zoom > 1.001);
    // What the screen shows now: the part a view framed, the whole rig (null), or a
    // framing of the player's own (undefined). Only a change is reported.
    const showing = view || (zoom > 1.001 ? undefined : null);
    if (showing !== reported) {
      reported = showing;
      onView(showing);
    }
  };

  /** Leave a named view: the player has zoomed or panned the rig by hand. */
  const release = () => {
    view = null;
    stage.classList.remove('gliding');
  };

  /**
   * Frame `part` (an element of the stage): the zoom at which it fills the screen's
   * width less the margin, the pan that centres it across, and its top at the top.
   * The pan clamp then keeps the rig on the screen, so a unit shorter than the screen
   * at that zoom simply shows whole. Its box is read off the screen and
   * divided back into the stage's own pixels by the scale on screen: the mixer's face
   * carries a CSS zoom, which layout offsets do not agree on across browsers, while a
   * bounding box is always what is drawn. A turned phone has no view switch and always
   * frames the whole rig.
   */
  const frame = (part) => {
    if (!part || isSideways()) {
      zoom = 1;
      pan = { x: 0, y: 0 };
      return;
    }
    // The scale actually drawn, from the stage's own box rather than the target scale:
    // a second view asked for mid-glide is measured off the frame on screen.
    const rig = stage.getBoundingClientRect();
    const drawn = rig.width / stage.offsetWidth || scale;
    const own = part.getBoundingClientRect();
    const x = (own.left - rig.left) / drawn;
    const y = (own.top - rig.top) / drawn;
    const w = own.width / drawn;
    const h = own.height / drawn;
    const room = 1 - VIEW_MARGIN * 2;
    zoom = Math.max(1, Math.min(MAX_ZOOM, (area.width * room) / (w * fit)));
    const box = boxAt(zoom);
    const s = fit * zoom;
    pan = {
      x: area.left + area.width / 2 - box.left - (x + w / 2) * s,
      y: area.top + area.height * VIEW_MARGIN - box.top - y * s,
    };
  };

  const measure = () => {
    const header = document.querySelector('.app-header');
    // A header that floats (position: fixed, on a short screen) takes no band.
    // offsetHeight ignores transforms: under the sideways rotation a bounding
    // rectangle would report the header's length.
    const floating = header && getComputedStyle(header).position === 'fixed';
    const headerHeight = header && !floating ? header.offsetHeight : 0;
    const sideways = isSideways();
    // A phone held upright reads the rig along its long side, and its header floats
    // over the rig's edge rather than taking a band off it (src/ui/styles.css).
    area = sideways
      ? { left: 0, top: 0, width: window.innerWidth, height: window.innerHeight }
      : { left: 0, top: headerHeight, width: window.innerWidth, height: window.innerHeight - headerHeight };
    size = { width: stage.offsetWidth, height: stage.offsetHeight };
    if (!size.width || !size.height || area.height <= 0) return;
    const across = sideways ? size.height : size.width;
    const down = sideways ? size.width : size.height;
    fit = Math.min(area.width / across, area.height / down);
    if (view) frame(view);
    apply();
  };

  const queue = () => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => {
      queued = false;
      measure();
    });
  };

  /** Zoom to `next` keeping the screen point (x, y) over the same point of the rig. */
  const zoomAbout = (next, x, y) => {
    release();
    const target = Math.max(1, Math.min(MAX_ZOOM, next));
    const before = boxAt(zoom);
    const fx = (x - before.left - pan.x) / before.width;
    const fy = (y - before.top - pan.y) / before.height;
    const after = boxAt(target);
    zoom = target;
    pan = { x: x - after.left - fx * after.width, y: y - after.top - fy * after.height };
    apply();
  };

  // ---------------------------------------------------------------- gestures
  const touches = new Map();
  let pinch = null;
  let drag = null;
  let wheelIdle = 0;

  // While the rig is moved by hand the stage is its own compositor layer
  // (`.stage.pinching` in src/ui/styles.css): the browser scales the picture it
  // already has instead of repainting the whole rig at every step of the pinch, and
  // repaints it sharp once, when the fingers lift. Repainting per step is most of a
  // pinch's cost, and on a phone it holds frames up for tens of milliseconds.
  const setGesturing = (on) => {
    if (on === gesturing) return;
    gesturing = on;
    stage.classList.toggle('pinching', on);
  };
  const settle = () => setGesturing(Boolean(pinch || drag));

  const midpoint = () => {
    const [a, b] = [...touches.values()];
    return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, d: Math.hypot(a.x - b.x, a.y - b.y) || 1 };
  };

  window.addEventListener('pointerdown', (event) => {
    if (event.pointerType === 'touch') touches.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (touches.size === 2) {
      const m = midpoint();
      pinch = { d: m.d, x: m.x, y: m.y, zoom, pan: { ...pan } };
      drag = null;
      settle();
      // The second finger belongs to the pinch, not to the control under it.
      event.stopPropagation();
      event.preventDefault();
      return;
    }
    if (touches.size > 2) return;
    const onControl = event.target instanceof Element && event.target.closest(CONTROL);
    const onRig = event.target instanceof Element && stage.contains(event.target);
    if (onRig && !onControl && zoom > 1.001) {
      drag = { x: event.clientX, y: event.clientY, pan: { ...pan }, id: event.pointerId };
      settle();
    }
  }, true);

  window.addEventListener('pointermove', (event) => {
    if (event.pointerType === 'touch' && touches.has(event.pointerId)) {
      touches.set(event.pointerId, { x: event.clientX, y: event.clientY });
    }
    if (pinch && touches.size >= 2) {
      event.stopPropagation();
      const m = midpoint();
      // Pan with the midpoint, then zoom about it.
      zoom = pinch.zoom;
      pan = { x: pinch.pan.x + (m.x - pinch.x), y: pinch.pan.y + (m.y - pinch.y) };
      zoomAbout(pinch.zoom * (m.d / pinch.d), m.x, m.y);
      return;
    }
    if (drag && event.pointerId === drag.id) {
      release();
      pan = { x: drag.pan.x + event.clientX - drag.x, y: drag.pan.y + event.clientY - drag.y };
      apply();
    }
  }, true);

  const lift = (event) => {
    touches.delete(event.pointerId);
    if (touches.size < 2) pinch = null;
    if (drag && event.pointerId === drag.id) drag = null;
    settle();
  };
  window.addEventListener('pointerup', lift, true);
  window.addEventListener('pointercancel', lift, true);

  // A trackpad pinch arrives as a wheel with ctrlKey; the page must not zoom itself.
  // A plain wheel scrolls a zoomed rig — it is how a framed view's lower half is
  // reached with a mouse — unless it is over a knob, whose own wheel turns it. A
  // scroll keeps a named view named: the player is moving along the unit, not away.
  window.addEventListener('wheel', (event) => {
    if (!event.ctrlKey) {
      if (zoom <= 1.001 || isSideways()) return;
      if (event.target instanceof Element && event.target.closest(WHEEL_CONTROL)) return;
      if (!(event.target instanceof Element && stage.contains(event.target))) return;
      event.preventDefault();
      stage.classList.remove('gliding');
      const lines = event.deltaMode === 1 ? 16 : 1; // Firefox reports lines for a mouse wheel
      pan = { x: pan.x - event.deltaX * lines, y: pan.y - event.deltaY * lines };
      apply();
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    // A trackpad pinch has no lift, so it ends when its wheel events stop.
    setGesturing(true);
    clearTimeout(wheelIdle);
    wheelIdle = setTimeout(settle, 200);
    zoomAbout(zoom * Math.exp(-event.deltaY * 0.004), event.clientX, event.clientY);
  }, { passive: false, capture: true });

  // Safari's own pinch events: the rig takes the gesture instead of the page.
  for (const type of ['gesturestart', 'gesturechange', 'gestureend']) {
    window.addEventListener(type, (event) => event.preventDefault(), { passive: false });
  }

  // A double tap on the metal returns to the fit. A tap is one short, still touch:
  // the two fingers of a pinch lifting together are not a double tap.
  let lastTap = 0;
  let press = null;
  let pinched = false;
  stage.addEventListener('pointerdown', (event) => {
    press = { x: event.clientX, y: event.clientY, at: performance.now() };
  });
  window.addEventListener('pointerdown', () => { if (touches.size >= 2) pinched = true; }, true);
  stage.addEventListener('pointerup', (event) => {
    const wasPinch = pinched;
    if (touches.size === 0) pinched = false;
    if (wasPinch || !press) return;
    if (event.target instanceof Element && event.target.closest(CONTROL)) return;
    const still = Math.hypot(event.clientX - press.x, event.clientY - press.y) < 10;
    const short = performance.now() - press.at < 250;
    if (!still || !short) return;
    const now = performance.now();
    if (now - lastTap < 300 && zoom > 1.001) {
      view = null;
      zoom = 1;
      pan = { x: 0, y: 0 };
      apply();
      lastTap = 0;
      return;
    }
    lastTap = now;
  });

  // A new window width or a turn of the phone starts again from the fit. A change of
  // height alone keeps the zoom: a phone's address bar showing and hiding resizes the
  // window all the time, and a pinch must survive it.
  let width = window.innerWidth;
  const refit = () => {
    // A named view survives the new width: it is framed again at the new fit.
    if (window.innerWidth !== width) {
      width = window.innerWidth;
      if (!view) {
        zoom = 1;
        pan = { x: 0, y: 0 };
      }
    }
    queue();
  };
  window.addEventListener('resize', refit);
  window.addEventListener('orientationchange', refit);
  // The rig changes size when a screen opens or a group unfolds, and the fit has to
  // follow: the instrument is never allowed off the edge.
  if (typeof ResizeObserver === 'function') new ResizeObserver(queue).observe(stage);
  queue();

  // The glide is a transition on the stage's transform, and only a view change turns it
  // on: a pinch or a drag has to follow the fingers with no lag at all.
  stage.addEventListener('transitionend', () => stage.classList.remove('gliding'));

  return {
    /** Frame one part of the rig (an element of the stage), or the whole rig (null). */
    showView(part) {
      view = part || null;
      frame(view);
      stage.classList.add('gliding');
      apply();
    },
  };
}
