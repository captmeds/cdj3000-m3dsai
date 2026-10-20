import { drawInterval } from './quality.js';

/**
 * When a canvas is worth redrawing.
 *
 * The rig's canvases — two 9-inch screens, two jog wheels and the Beat FX screen — are
 * its heaviest work. Painting is only half of the cost: a canvas that changed is a new
 * bitmap the browser has to hand to its compositor (and in Safari, a stream of drawing
 * commands sent to its GPU process to replay). Painted on every frame whether anything
 * on them changed or not, they keep the page's thread busy doing nothing visible, and
 * leave a busy machine nothing over.
 *
 * A `RedrawGate` draws its canvas when:
 *  - what the canvas shows has changed: the panel passes a `key` naming everything it
 *    draws that can change without the user touching anything (the playback position,
 *    a blink phase, a track arriving, the other deck's phase), and the key also carries
 *    the input epoch — every press, drag, key or wheel anywhere on the page bumps it
 *    (`attachInvalidation`), so anything a control changes is drawn on the next frame;
 *  - the canvas was resized, which clears it;
 *  - `BACKSTOP_MS` has passed, so a change the key does not name is on screen within a
 *    second rather than never.
 * and never while the canvas is off screen (a framed or zoomed view), nor more often
 * than the render quality allows (`drawInterval`, src/ui/quality.js) — `MIN_INTERVAL_MS`
 * at full quality, so a 120 Hz display gets the screens at 60.
 */

export const BACKSTOP_MS = 1000;
export const MIN_INTERVAL_MS = 12;

let epoch = 0;
let draws = 0;

/** How many canvas draws there have been. The render quality governor judges frame
 *  rates only while the rig is drawing, since that is the load its levels lighten. */
export function drawCount() {
  return draws;
}

/** Something changed that the gates' keys cannot see: draw everything next frame. */
export function invalidate() {
  epoch += 1;
}

/** Bump the epoch on every input the page receives. A pointer move only counts while
 *  a button or finger is down: a mouse passing over the rig changes nothing. */
export function attachInvalidation(target) {
  const options = { capture: true, passive: true };
  for (const type of ['pointerdown', 'pointerup', 'pointercancel', 'wheel', 'keydown', 'keyup', 'input', 'change', 'drop', 'visibilitychange']) {
    target.addEventListener(type, invalidate, options);
  }
  target.addEventListener('pointermove', (event) => { if (event.buttons !== 0) invalidate(); }, options);
}

/** Whether a measured box is at least partly inside the window. */
export function onScreen(rect) {
  if (!rect || !(rect.width > 0) || !(rect.height > 0)) return false;
  const width = globalThis.innerWidth ?? Infinity;
  const height = globalThis.innerHeight ?? Infinity;
  return rect.right > 0 && rect.bottom > 0 && rect.left < width && rect.top < height;
}

/** Every gate on the page, for the diagnostics overlay. */
export const gates = [];

export class RedrawGate {
  constructor(name) {
    this.name = name;
    this.key = null;
    this.at = -Infinity;
    this.drawn = 0;
    this.skipped = 0;
    gates.push(this);
  }

  /** Decide whether to draw now, and remember what was drawn if so. */
  shouldDraw(key, now, { visible = true, resized = false } = {}) {
    if (!visible) {
      // Drawn again the moment it comes back into view, whatever the key says then.
      this.key = null;
      this.skipped += 1;
      return false;
    }
    const full = `${epoch}|${key}`;
    const due = resized || full !== this.key || now - this.at >= BACKSTOP_MS;
    if (!due || (!resized && now - this.at < drawInterval())) {
      this.skipped += 1;
      return false;
    }
    this.key = full;
    this.at = now;
    this.drawn += 1;
    draws += 1;
    return true;
  }
}
