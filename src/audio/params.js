/**
 * Writing AudioParams from the animation frame.
 *
 * The engine applies the whole model to the graph every frame, so most frames
 * re-send targets that have not changed. Each `setTargetAtTime` is an automation
 * event handed to the audio thread and inserted into that parameter's timeline;
 * a hundred-odd of them a frame is steady work on both threads for nothing.
 * `glide` remembers the last target and time constant it scheduled on a param and
 * skips the call when neither moved — the event already scheduled is still
 * approaching that same target, so skipping it changes nothing that is heard.
 *
 * A param that is also set outright somewhere must be set with `hold`, which
 * forgets the remembered target: otherwise the next `glide` back to the old target
 * would be skipped and the outright value would stick.
 */
const scheduled = new WeakMap();

/** Ramp `param` toward `value` with time constant `tau`, unless that is already under way. */
export function glide(param, value, now, tau) {
  const last = scheduled.get(param);
  if (last && last.value === value && last.tau === tau) return;
  scheduled.set(param, { value, tau });
  param.setTargetAtTime(value, now, tau);
}

/** Set `param` outright, and forget what `glide` last scheduled on it. */
export function hold(param, value) {
  scheduled.delete(param);
  param.value = value;
}
