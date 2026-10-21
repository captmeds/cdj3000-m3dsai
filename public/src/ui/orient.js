// Copyright (c) 2026 M3DS AI. All rights reserved. See LICENSE.
/**
 * DJPRO3000 orientation helpers. (c) 2026 M3DS AI. Clean-room M3DS AI module (S1).
 * Upright phones use the one-unit switcher in src/ui/mobile.js, so the rig is never
 * drawn turned on its side; these helpers keep the small API the controls use.
 */

/** The rig is never rotated a quarter turn (the phone switcher replaced that). */
export const isSideways = () => false;

/** A pointer position as fractions {nx, ny} of an element's box, from its top-left. */
export function pointerFraction(event, element) {
  const box = element.getBoundingClientRect();
  return { nx: (event.clientX - box.left) / box.width, ny: (event.clientY - box.top) / box.height };
}

/** How far a drag has moved up the screen since `start` (a pointer event), in CSS px. */
export function dragUp(event, start) {
  return Number.isFinite(start?.clientY) ? start.clientY - event.clientY : null;
}

/** Keep --sideways-length / --sideways-short (used by sheet sizing in CSS) in step with the window. */
export function attachOrientation(shell) {
  const size = () => {
    const long = Math.max(window.innerWidth, window.innerHeight);
    const short = Math.min(window.innerWidth, window.innerHeight);
    shell.style.setProperty('--sideways-length', `${long}px`);
    shell.style.setProperty('--sideways-short', `${short}px`);
  };
  for (const type of ['resize', 'orientationchange']) window.addEventListener(type, size);
  size();
}
