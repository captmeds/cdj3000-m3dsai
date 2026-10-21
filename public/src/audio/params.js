// Copyright (c) 2026 M3DS AI. All rights reserved. See LICENSE.
/**
 * DJPRO3000 AudioParam helpers. (c) 2026 M3DS AI. Clean-room M3DS AI module (S1),
 * written from the Web Audio API spec.
 */
/** Ease a parameter toward `value` from time `now` with time constant `tau` (seconds). */
export function glide(param, value, now, tau) {
  param.setTargetAtTime(value, now, tau);
}
/** Jump a parameter to `value` straight away (no ramp). */
export function hold(param, value) {
  param.value = value;
}
