/**
 * The rig on a phone held upright.
 *
 * A page cannot turn the device, so the rig turns itself: in portrait on a phone
 * the stage is drawn rotated a quarter turn, so the rig on screen is the rig on
 * a table seen in landscape and the reader simply turns the phone. The page does
 * the geometry, and every pointer coordinate that arrives from a control is
 * carried back from screen space into the element's own before the control reads
 * it. At every other width the rig is already its own landscape row and none of
 * this applies. src/ui/fit.js composes the turn into the stage's one transform.
 */

/** A phone held upright is this narrow; nothing wider is turned. */
const PHONE_PORTRAIT_MAX = 500;

let sideways = false;

/** Whether the shell is holding the rig sideways right now. */
export function isSideways() {
  return sideways;
}

/**
 * A pointer event as fractions across an element the way the element drew
 * itself: {nx, ny} in [0, 1] from the element's own top-left corner. Under the
 * sideways rotation the element's screen box stands on its side - a bounding
 * rectangle whose width is the element's height and whose height is its width -
 * so the fractions come back out of the rotated box rather than out of it
 * directly.
 */
export function pointerFraction(event, element) {
  const rect = element.getBoundingClientRect();
  const dx = event.clientX - rect.left;
  const dy = event.clientY - rect.top;
  if (sideways) return { nx: dy / rect.height, ny: (rect.width - dx) / rect.width };
  return { nx: dx / rect.width, ny: dy / rect.height };
}

/**
 * A pointer drag's travel along the axis a vertical control reads, up positive.
 * Knobs ask for this because under the rotation the control's vertical is the
 * screen's horizontal: a drag to the right turns the knob up, which is what the
 * turned phone's own upward gesture is.
 */
export function dragUp(event, start) {
  if (sideways) return event.clientX - start.clientX;
  return start.clientY - event.clientY;
}

/**
 * Watch the window and hold the shell sideways while it is a phone held
 * upright. The stage's drawn length is the screen's longer side and is set
 * here, because only script knows the live viewport the way the rotation needs
 * it; everything else is CSS (`body.sideways` in src/ui/styles.css).
 */
export function attachOrientation(shell) {
  const apply = () => {
    const width = window.innerWidth;
    const height = window.innerHeight;
    document.documentElement.style.setProperty('--sideways-length', `${Math.max(width, height)}px`);
    document.documentElement.style.setProperty('--sideways-short', `${Math.min(width, height)}px`);
    // Upright phones now get the one-unit switcher (src/ui/mobile.js) instead of the turn.
    const next = false && height > width && width <= PHONE_PORTRAIT_MAX;
    if (next === sideways) return;
    sideways = next;
    shell.classList.toggle('sideways', sideways);
  };
  window.addEventListener('resize', apply);
  window.addEventListener('orientationchange', apply);
  apply();
}
