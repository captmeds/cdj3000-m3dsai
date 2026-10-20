/**
 * Microphone capture.
 *
 * The rig asks a browser for a microphone only when the MIC button is pressed
 * (manual p35), because a capture is a permission prompt and an emulation that
 * grabs a microphone on load is a bad guest. Everything here degrades: when the
 * API is missing, the page is not secure, or the user refuses, the caller keeps
 * the mixer's model alone and the panel reports `reason` — the MIC button still
 * lights, there is simply no signal behind it.
 *
 * The constraints are deliberately the raw ones: the DJM-A9 applies its own low
 * cut, EQ, talkover and effects, so echo cancellation, noise suppression and
 * automatic gain control would be processing the signal twice.
 */

export const MIC_STATES = ['idle', 'live', 'denied', 'unavailable'];

export const MIC_CONSTRAINTS = {
  echoCancellation: false,
  noiseSuppression: false,
  autoGainControl: false,
};

/** The failure names a browser reports, said in a way the panel can print. */
const MIC_REASONS = {
  NotAllowedError: 'microphone permission was refused',
  SecurityError: 'this page is not allowed to capture audio (needs https or localhost)',
  NotFoundError: 'no microphone is connected',
  OverconstrainedError: 'no microphone matched the requested settings',
  NotReadableError: 'the microphone is in use by another application',
  AbortError: 'the browser aborted the capture',
};

/**
 * Ask for a microphone and hand back what came of it:
 *
 *   { state, reason, source, stream }
 *
 * `state` is one of `MIC_STATES`; `source` is a MediaStreamAudioSourceNode the
 * caller connects into the MIC 1 input, or null. This never throws: a refused
 * capture is a state the panel has to show, not an exception to catch.
 */
export async function acquireMic(ctx) {
  const media = globalThis.navigator?.mediaDevices;
  if (!media || typeof media.getUserMedia !== 'function') {
    return {
      state: 'unavailable',
      reason: 'this browser has no getUserMedia',
      source: null,
      stream: null,
    };
  }
  try {
    const stream = await media.getUserMedia({ audio: MIC_CONSTRAINTS });
    return { state: 'live', reason: '', source: ctx.createMediaStreamSource(stream), stream };
  } catch (error) {
    const name = error?.name || 'capture failed';
    const state = name === 'NotAllowedError' || name === 'SecurityError' ? 'denied' : 'unavailable';
    return { state, reason: MIC_REASONS[name] || name, source: null, stream: null };
  }
}

/** Stop the tracks of a capture. The source node goes with them. */
export function releaseMic(capture) {
  for (const track of capture?.stream?.getTracks?.() || []) track.stop();
  return null;
}
