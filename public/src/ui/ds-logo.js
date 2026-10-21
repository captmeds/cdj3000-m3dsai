// Copyright (c) 2026 M3DS AI. All rights reserved. See LICENSE.
/**
 * Deck Society logo (owner, 21 Oct 2026). With the Deck Society wallpaper the logo is its
 * own element, not the background: it sits in the empty band between the header and the
 * top of the rig, scaled to fit that band, and is hidden when the band is too small. The
 * background stays plain near-black. Re-placed on resize, rotation, view changes and stage
 * transforms.
 */
const RATIO = 7212 / 3065; // trimmed logo width / height
const PAD = 8;             // clear space to the header and the rig, CSS px
const MIN_H = 22;          // below this the logo is hidden

/** Union rect of the rig (the stage's visible units) in viewport px, or null. */
export function rigRect(stage) {
  let r = null;
  for (const el of stage.children) {
    const b = el.getBoundingClientRect();
    if (!b.width || !b.height || getComputedStyle(el).display === 'none') continue;
    r = r ? { top: Math.min(r.top, b.top), left: Math.min(r.left, b.left), right: Math.max(r.right, b.right), bottom: Math.max(r.bottom, b.bottom) } : { top: b.top, left: b.left, right: b.right, bottom: b.bottom };
  }
  return r;
}

/** Where the logo goes: {left, top, width, height} or null to hide. Pure, for tests. */
export function placeLogo({ headerBottom, rigTop, viewportWidth }) {
  const top = headerBottom + PAD;
  const bandH = rigTop - PAD - top;
  const maxW = Math.min(viewportWidth * 0.6, 900);
  let height = Math.min(bandH, maxW / RATIO, 220);
  if (!(height >= MIN_H)) return null;
  const width = height * RATIO;
  return { left: (viewportWidth - width) / 2, top: top + (bandH - height) / 2, width, height };
}

export function attachDeckSocietyLogo({ header = document.querySelector('.app-header'), stage = document.getElementById('stage') } = {}) {
  const img = document.createElement('img');
  img.className = 'ds-logo'; img.alt = 'Deck Society'; img.decoding = 'async'; img.hidden = true;
  img.src = '/brand/decksociety/decksociety-logo.webp';
  img.onerror = () => { img.onerror = null; img.src = '/brand/decksociety/decksociety-logo.png'; };
  document.body.append(img);
  let queued = false;
  const place = () => {
    queued = false;
    const on = document.documentElement.classList.contains('wallpaper-ds');
    const rig = on && stage ? rigRect(stage) : null;
    const spot = rig && header ? placeLogo({ headerBottom: header.getBoundingClientRect().bottom, rigTop: rig.top, viewportWidth: document.documentElement.clientWidth }) : null;
    img.hidden = !spot;
    if (spot) Object.assign(img.style, { left: `${spot.left}px`, top: `${spot.top}px`, width: `${spot.width}px`, height: `${spot.height}px` });
  };
  const queue = () => { if (!queued) { queued = true; requestAnimationFrame(place); } };
  for (const t of ['resize', 'orientationchange', 'scroll']) window.addEventListener(t, queue, { passive: true });
  window.visualViewport?.addEventListener('resize', queue);
  if (stage) new MutationObserver(queue).observe(stage, { attributes: true, subtree: true, attributeFilter: ['style', 'class'] });
  new MutationObserver(queue).observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
  new MutationObserver(queue).observe(document.body, { attributes: true, attributeFilter: ['class'] });
  if (header) new ResizeObserver(queue).observe(header);
  setTimeout(queue, 300); setTimeout(queue, 1500);
  queue();
  return { place, img };
}
