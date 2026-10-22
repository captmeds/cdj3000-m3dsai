// Copyright (c) 2026 M3DS AI. All rights reserved. See LICENSE.
// Full Rig scales native artwork to the available width in a real scroll region.
// Individual hardware views fit one whole unit between the fixed bars, retaining
// pinch / ctrl-wheel zoom, bare-metal pan and double-tap reset. fitScale() is the
// current screen-px per stage-px; isGesturing() is true while the rig is being moved.
import { isSideways } from './orient.js';

const ZOOM_CEIL = 12;
const EDGE = 0.03;
const EPS = 1.001;
const KNOB_WHEEL = '.knob-dial, .rotary-dial';
const INTERACTIVE = 'button, input, select, textarea, canvas, .knob-dial, .rotary-dial, .slider, .x-pad, .hw, [data-control]';

let currentScale = 1;
let handMoving = false;

export function fitScale() { return currentScale || 1; }
export function isGesturing() { return handMoving; }

const within = (lo, hi, v) => (v < lo ? lo : v > hi ? hi : v);
const isEl = (t) => t instanceof Element;

/** Height of fixed, click-catching bars along the bottom edge (e.g. the support footer). */
export function bottomBar(doc = globalThis.document, vh = globalThis.innerHeight) {
  if (!doc || !doc.querySelectorAll) return 0;
  const bars = [];
  for (const n of doc.querySelectorAll('footer, .m3-credit, .view-switch, [data-bottom-bar]')) {
    const cs = getComputedStyle(n);
    if (cs.position !== 'fixed' || cs.display === 'none' || cs.visibility === 'hidden' || cs.pointerEvents === 'none') continue;
    const r = n.getBoundingClientRect();
    // The full-rig toolbar and credit can wrap beyond a third of a short phone.
    // It still intercepts clicks, so reserve the whole visible bar.
    if (r.height > 0 && r.height < vh) bars.push(r);
  }
  let top = vh;
  for (const r of bars.sort((a,b) => b.bottom - a.bottom)) if (r.bottom >= top - 16) top = Math.min(top, r.top);
  return Math.max(0, Math.round(vh - top));
}

export function attachFit(stage, { onView = () => {} } = {}) {
  const viewport = document.createElement('section'), space = document.createElement('div');
  viewport.className = 'rig-scroll'; viewport.setAttribute('aria-label', 'Full rig hardware'); viewport.tabIndex = 0;
  space.className = 'rig-scroll-space'; stage.before(viewport); viewport.append(space); space.append(stage);
  document.body.classList.add('rig-workspace-ready', 'rig-scroll-active');
  viewport.addEventListener('keydown', event => {
    if (event.target !== viewport) return;
    event.stopPropagation();
    // WebKit ports differ in native Home/End scrolling of a focused section.
    // Keep the real region keyboard-accessible without affecting child controls.
    if (!event.altKey && !event.ctrlKey && !event.metaKey && document.body.classList.contains('rig-scroll-active') && ['Home','End'].includes(event.key)) {
      event.preventDefault();
      viewport.scrollTo({top:event.key === 'Home' ? 0 : viewport.scrollHeight,behavior:'instant'});
    }
  });
  const st = {
    base: 1, z: 1, px: 0, py: 0, part: null, told: null, pending: false,
    vw: { x: 0, y: 0, w: innerWidth, h: innerHeight }, dims: { w: 1, h: 1 },
  };
  const scrolling = () => !st.part && st.z <= EPS;
  let scrollScale = 1;
  let barObserver = null;

  // On-screen footprint of the rig at zoom z (before panning), centred in the viewport area.
  function footprint(z) {
    const k = st.base * z;
    const turned = isSideways();
    const w = (turned ? st.dims.h : st.dims.w) * k;
    const h = (turned ? st.dims.w : st.dims.h) * k;
    return { w, h, x: st.vw.x + (st.vw.w - w) / 2, y: st.vw.y + (st.vw.h - h) / 2 };
  }

  function commit() {
    const scroll = scrolling();
    document.body.classList.toggle('rig-scroll-active', scroll);
    viewport.tabIndex = scroll ? 0 : -1;
    if (scroll) {
      const anchor = viewport.scrollTop / scrollScale;
      currentScale = scrollScale = st.vw.w / st.dims.w;
      viewport.style.top = `${st.vw.y}px`; viewport.style.bottom = `${innerHeight - st.vw.y - st.vw.h}px`;
      space.style.height = `${Math.ceil(st.dims.h * currentScale)}px`;
      stage.style.transform = `scale(${currentScale})`;
      stage.classList.remove('zoomed', 'gliding');
      viewport.scrollTop = anchor * scrollScale;
      if (st.told !== null) { st.told = null; onView(null); }
      return;
    }
    const fp = footprint(st.z);
    const mx = Math.max(0, (fp.w - st.vw.w) / 2);
    const my = Math.max(0, (fp.h - st.vw.h) / 2);
    st.px = within(-mx, mx, st.px);
    st.py = within(-my, my, st.py);
    currentScale = st.base * st.z;
    const tx = fp.x + st.px;
    const ty = fp.y + st.py;
    stage.style.transform = isSideways()
      ? `translate(${tx + fp.w}px, ${ty}px) rotate(90deg) scale(${currentScale})`
      : `translate(${tx}px, ${ty}px) scale(${currentScale})`;
    stage.classList.toggle('zoomed', st.z > EPS);
    const now = st.part || (st.z > EPS ? undefined : null);
    if (now !== st.told) { st.told = now; onView(now); }
  }

  function leaveView() { st.part = null; stage.classList.remove('gliding'); }
  function home() { st.z = 1; st.px = 0; st.py = 0; }

  function frameOn(el) {
    if (!el || isSideways()) { home(); return; }
    // Cancel the stage's current transform, including an in-flight view transition.
    // Rects include the mixer's native CSS zoom; offsetWidth/Height do not.
    const sr = stage.getBoundingClientRect(), er = el.getBoundingClientRect();
    const renderedScale = sr.width / stage.offsetWidth;
    const ex = (er.left - sr.left) / renderedScale, ey = (er.top - sr.top) / renderedScale;
    const ew = er.width / renderedScale, eh = er.height / renderedScale;
    // Fit the whole unit: by width, but never taller than the visible band, so its lower
    // controls are neither off screen nor under the fixed footer (they would get no clicks).
    const byW = (st.vw.w * (1 - 2 * EDGE)) / (ew * st.base);
    const byH = eh > 0 ? (st.vw.h * (1 - 2 * EDGE)) / (eh * st.base) : byW;
    st.z = within(1, ZOOM_CEIL, Math.min(byW, byH));
    const fp = footprint(st.z);
    const s = st.base * st.z;
    st.px = st.vw.x + st.vw.w / 2 - fp.x - (ex + ew / 2) * s;
    st.py = st.vw.y + Math.max(st.vw.h * EDGE, (st.vw.h - eh * s) / 2) - fp.y - ey * s;
  }

  function remeasure() {
    const hdr = document.querySelector('.app-header');
    // Floating/fixed headers still intercept clicks; reserve their visible top band.
    const hr = hdr?.getBoundingClientRect();
    const band = hr && hr.height > 0 ? Math.max(0, Math.min(innerHeight, hr.bottom)) : 0;
    const turned = isSideways();
    // A fixed bar along the bottom (the support footer) covers the rig: keep out of it.
    const foot = bottomBar();
    st.vw = turned ? { x: 0, y: 0, w: innerWidth, h: innerHeight - foot } : { x: 0, y: band, w: innerWidth, h: innerHeight - band - foot };
    if (scrolling()) st.vw.w = viewport.clientWidth;
    st.dims = { w: stage.offsetWidth, h: stage.offsetHeight };
    if (!st.dims.w || !st.dims.h || st.vw.h <= 0) return;
    st.base = turned
      ? Math.min(st.vw.w / st.dims.h, st.vw.h / st.dims.w)
      : Math.min(st.vw.w / st.dims.w, st.vw.h / st.dims.h);
    if (st.part) frameOn(st.part);
    commit();
  }

  function schedule() {
    if (st.pending) return;
    st.pending = true;
    requestAnimationFrame(() => { st.pending = false; remeasure(); });
  }

  // Zoom to `target`, keeping screen point (sx, sy) pinned to the same spot on the rig.
  function zoomAt(target, sx, sy) {
    leaveView();
    const nz = within(1, ZOOM_CEIL, target);
    const a = footprint(st.z);
    const u = (sx - a.x - st.px) / a.w;
    const v = (sy - a.y - st.py) / a.h;
    const b = footprint(nz);
    st.z = nz;
    st.px = sx - b.x - u * b.w;
    st.py = sy - b.y - v * b.h;
    commit();
  }

  // ---- pointer gestures
  const fingers = new Map();
  let pinch = null, drag = null, wheelTimer = 0;
  const setMoving = (on) => {
    if (handMoving === on) return;
    handMoving = on;
    stage.classList.toggle('pinching', on);
  };
  const recheck = () => setMoving(!!(pinch || drag));
  const pair = () => {
    const [p, q] = Array.from(fingers.values());
    return { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2, d: Math.hypot(p.x - q.x, p.y - q.y) || 1 };
  };

  addEventListener('pointerdown', (e) => {
    if (scrolling()) return;
    if (e.pointerType === 'touch') fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (fingers.size === 2) {
      const c = pair();
      pinch = { c, z: st.z, px: st.px, py: st.py };
      drag = null;
      recheck();
      e.stopPropagation();
      e.preventDefault();
      return;
    }
    if (fingers.size > 2) return;
    const t = e.target;
    if (isEl(t) && stage.contains(t) && !t.closest(INTERACTIVE) && st.z > EPS) {
      drag = { id: e.pointerId, x: e.clientX, y: e.clientY, px: st.px, py: st.py };
      recheck();
    }
  }, true);

  addEventListener('pointermove', (e) => {
    if (e.pointerType === 'touch' && fingers.has(e.pointerId)) fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pinch && fingers.size >= 2) {
      e.stopPropagation();
      const c = pair();
      st.z = pinch.z;
      st.px = pinch.px + c.x - pinch.c.x;
      st.py = pinch.py + c.y - pinch.c.y;
      zoomAt(pinch.z * (c.d / pinch.c.d), c.x, c.y);
    } else if (drag && drag.id === e.pointerId) {
      leaveView();
      st.px = drag.px + e.clientX - drag.x;
      st.py = drag.py + e.clientY - drag.y;
      commit();
    }
  }, true);

  const up = (e) => {
    fingers.delete(e.pointerId);
    if (fingers.size < 2) pinch = null;
    if (drag && drag.id === e.pointerId) drag = null;
    recheck();
  };
  addEventListener('pointerup', up, true);
  addEventListener('pointercancel', up, true);

  addEventListener('wheel', (e) => {
    if (scrolling()) { if (e.ctrlKey && stage.contains(e.target)) e.preventDefault(); return; }
    if (e.ctrlKey) {
      // Trackpad pinch: no lift event, so the gesture ends 200 ms after the last wheel.
      e.preventDefault();
      e.stopPropagation();
      setMoving(true);
      clearTimeout(wheelTimer);
      wheelTimer = setTimeout(recheck, 200);
      zoomAt(st.z * Math.exp(-e.deltaY * 0.004), e.clientX, e.clientY);
      return;
    }
    if (st.z <= EPS || isSideways()) return;
    const t = e.target;
    if (!isEl(t) || t.closest(KNOB_WHEEL) || !stage.contains(t)) return;
    e.preventDefault();
    stage.classList.remove('gliding');
    const mul = e.deltaMode === 1 ? 16 : 1;
    st.px -= e.deltaX * mul;
    st.py -= e.deltaY * mul;
    commit();
  }, { passive: false, capture: true });

  ['gesturestart', 'gesturechange', 'gestureend'].forEach((n) => addEventListener(n, (e) => e.preventDefault(), { passive: false }));

  // Double tap on bare metal (two short, still taps within 300 ms) returns to the fit.
  let prevTap = 0, down = null, wasPinch = false;
  addEventListener('pointerdown', () => { if (fingers.size >= 2) wasPinch = true; }, true);
  stage.addEventListener('pointerdown', (e) => { down = { x: e.clientX, y: e.clientY, t: performance.now() }; });
  stage.addEventListener('pointerup', (e) => {
    const pinched = wasPinch;
    if (!fingers.size) wasPinch = false;
    if (pinched || !down) return;
    if (isEl(e.target) && e.target.closest(INTERACTIVE)) return;
    const t = performance.now();
    if (Math.hypot(e.clientX - down.x, e.clientY - down.y) >= 10 || t - down.t >= 250) return;
    if (t - prevTap < 300 && st.z > EPS) {
      st.part = null;
      home();
      commit();
      prevTap = 0;
    } else {
      prevTap = t;
    }
  });

  // Width change / rotation resets a free zoom (a named view is re-framed); height-only
  // changes (mobile address bar) keep the zoom.
  let lastW = innerWidth;
  const onResize = () => {
    if (innerWidth !== lastW) { lastW = innerWidth; if (!st.part) home(); }
    schedule();
  };
  addEventListener('resize', onResize);
  addEventListener('orientationchange', onResize);
  if (typeof ResizeObserver === 'function') {
    const observer = new ResizeObserver(schedule); observer.observe(stage);
    barObserver = observer;
    // Async toolbar entries can wrap onto another row without resizing the window.
    const header = document.querySelector('.app-header'); if (header) observer.observe(header);
    // Power/connection status and recording controls can also wrap the fixed footer.
    for (const bar of document.querySelectorAll('footer, .m3-credit, [data-bottom-bar]')) observer.observe(bar);
  }
  schedule();
  stage.addEventListener('transitionend', () => stage.classList.remove('gliding'));

  return {
    showView(part) {
      st.part = part || null;
      home();
      document.body.classList.toggle('rig-scroll-active', !st.part);
      remeasure();
    },
    setActive(active) { viewport.inert = !active; schedule(); },
    scrollToTop() { viewport.scrollTo({ top: 0, behavior: 'instant' }); },
    watchBar(bar) { barObserver?.observe(bar); schedule(); },
  };
}
