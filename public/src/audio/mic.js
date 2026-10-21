// Copyright (c) 2026 M3DS AI. All rights reserved. See LICENSE.
/**
 * DJPRO3000 microphone capture for the mixer's MIC input. (c) 2026 M3DS AI.
 * Clean-room M3DS AI module (S1), written from the Media Capture spec: getUserMedia
 * error names map to a state the mixer shows and a plain-English reason.
 */
export const MIC_STATES = ['idle', 'live', 'denied', 'unavailable'];

/** A DJ mic goes straight to the mixer: no browser voice processing. */
export const MIC_CONSTRAINTS = { echoCancellation: false, noiseSuppression: false, autoGainControl: false };

const REASONS = {
  NotAllowedError: ['denied', 'microphone permission was refused'],
  SecurityError: ['denied', 'this page is not allowed to capture audio (needs https or localhost)'],
  NotFoundError: ['unavailable', 'no microphone is connected'],
  NotReadableError: ['unavailable', 'the microphone is in use by another application'],
  OverconstrainedError: ['unavailable', 'no microphone matched the requested settings'],
  AbortError: ['unavailable', 'the browser aborted the capture'],
};

const result = (state, reason, source = null, stream = null) => ({ state, reason, source, stream });

/** Ask for the microphone and wrap it as a source on `ctx`. Never throws. */
export async function acquireMic(ctx) {
  const media = globalThis.navigator?.mediaDevices;
  if (!media?.getUserMedia) return result('unavailable', 'this browser has no getUserMedia');
  let stream = null;
  try {
    stream = await media.getUserMedia({ audio: { ...MIC_CONSTRAINTS } });
    return result('live', '', ctx.createMediaStreamSource(stream), stream);
  } catch (err) {
    stream?.getTracks?.().forEach((t) => t.stop());
    const [state, reason] = REASONS[err?.name] || ['unavailable', err?.name || 'unknown error'];
    return result(state, reason);
  }
}

/** Stop a capture's tracks. Returns null so callers can write `capture = releaseMic(capture)`. */
export function releaseMic(capture) {
  capture?.stream?.getTracks?.().forEach((t) => t.stop());
  return null;
}
