// Copyright (c) 2026 M3DS AI. All rights reserved. See LICENSE.
/**
 * Deck Society watermark (owner, 21 Oct 2026, corrected): with the Deck Society wallpaper the
 * whole page behind the rig is covered by a repeating pattern of the logo, every copy tilted
 * about -15deg (brick layout, baked into brand/decksociety/ds-tile.webp at low opacity so the
 * rig stays readable). It is one fixed, full-viewport layer behind everything (z-index -1, no
 * pointer events), so it covers desktop and mobile and stays put while the page scrolls.
 * The old small logo above the rig is gone.
 */
export const TILT_DEG = -15;

export function attachDeckSocietyLogo() {
  const el = document.createElement('div');
  el.className = 'ds-logo'; el.setAttribute('aria-hidden', 'true');
  document.body.prepend(el);
  const place = () => { el.hidden = !document.documentElement.classList.contains('wallpaper-ds') || document.documentElement.classList.contains('wallpaper-off'); };
  new MutationObserver(place).observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
  place();
  return { place, el };
}
