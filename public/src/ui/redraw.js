// Copyright (c) 2026 M3DS AI. All rights reserved. See LICENSE.
/**
 * DJPRO3000 canvas redraw gating. (c) 2026 M3DS AI. Clean-room M3DS AI module (S1).
 * A canvas redraws when what it shows changes (its key), when it was resized, when
 * the user did something (invalidate), or at least once a second as a backstop; never
 * while it is off screen, and never more often than every MIN_INTERVAL_MS.
 */
export const BACKSTOP_MS = 1000;
export const MIN_INTERVAL_MS = 12;

let generation = 0;
let draws = 0;

/** Every canvas drawn so far, across all gates. */
export const drawCount = () => draws;

/** Mark every gate stale, e.g. after input. */
export function invalidate() { generation += 1; }

const INPUT_EVENTS = ['pointerdown', 'pointerup', 'pointercancel', 'wheel', 'keydown', 'keyup', 'input', 'change', 'drop', 'visibilitychange', 'pointermove'];

/** Invalidate on any user input reaching `target` (listens in the capture phase, passively). */
export function attachInvalidation(target) {
  for (const type of INPUT_EVENTS) target.addEventListener(type, invalidate, { capture: true, passive: true });
}

/** Whether a client rect has area and overlaps the viewport. */
export function onScreen(rect) {
  if (!rect || !(rect.width > 0) || !(rect.height > 0)) return false;
  const vw = globalThis.innerWidth ?? Infinity;
  const vh = globalThis.innerHeight ?? Infinity;
  return rect.bottom > 0 && rect.right > 0 && rect.top < vh && rect.left < vw;
}

/** Every gate made, so the diagnostics overlay can list draw and skip counts. */
export const gates = [];

export class RedrawGate {
  constructor(name) {
    this.name = name;
    this.key = null;
    this.at = null;
    this.drawn = 0;
    this.skipped = 0;
    gates.push(this);
  }

  /** Decide whether to draw now; counts the outcome. */
  shouldDraw(key, now, { visible = false, resized = false } = {}) {
    const stamp = `${generation}|${key}`;
    const since = this.at === null ? Infinity : now - this.at;
    const draw = Boolean(visible) && (resized || (since >= MIN_INTERVAL_MS && (stamp !== this.key || since >= BACKSTOP_MS)));
    if (!draw) { this.skipped += 1; return false; }
    this.key = stamp; this.at = now; this.drawn += 1; draws += 1;
    return true;
  }
}
