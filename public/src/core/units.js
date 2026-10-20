/**
 * Unit conversions shared by the deck, the mixer and the UI.
 * Everything in this app is either seconds (audio time), beats (musical time)
 * or normalised control positions (-1..1 or 0..1). Conversions live here so the
 * deck model and the audio engine cannot disagree about what a beat is.
 */

export const SECONDS_PER_MINUTE = 60;

/** The deck's time display counts down ([REMAIN]) or up (manual p.23). */
export const TIME_MODES = ['REMAIN', 'ELAPSED'];

export function clamp(value, lo, hi) {
  return value < lo ? lo : value > hi ? hi : value;
}

export function bpmToBeatSeconds(bpm) {
  return SECONDS_PER_MINUTE / bpm;
}

export function beatsToSeconds(beats, bpm) {
  return beats * bpmToBeatSeconds(bpm);
}

export function secondsToBeats(seconds, bpm) {
  return seconds / bpmToBeatSeconds(bpm);
}

export function dbToGain(db) {
  return Math.pow(10, db / 20);
}

export function gainToDb(gain) {
  return 20 * Math.log10(Math.max(gain, 1e-6));
}

export function semitonesToRatio(semitones) {
  return Math.pow(2, semitones / 12);
}

/** Round onto a control's grid. QUANTIZE snaps in beat values, so it needs this. */
export function snapToStep(value, step) {
  return step > 0 ? Math.round(value / step) * step : value;
}

/** Format a track position the way the deck display does: `m:ss.d`. */
export function formatPosition(seconds) {
  const safe = Math.max(0, seconds);
  const minutes = Math.floor(safe / 60);
  const rest = safe - minutes * 60;
  const whole = Math.floor(rest);
  const tenths = Math.floor((rest - whole) * 10);
  return `${minutes}:${String(whole).padStart(2, '0')}.${tenths}`;
}

/** Format remaining time as `-m:ss` (the deck's default display mode). */
export function formatRemaining(seconds) {
  // Round up to the whole second before splitting, or a track 59.99 s from its
  // end reads "-0:60" instead of "-1:00".
  const safe = Math.max(0, Math.ceil(seconds));
  const minutes = Math.floor(safe / 60);
  const secs = safe - minutes * 60;
  return `-${minutes}:${String(secs).padStart(2, '0')}`;
}

/** The time readout for the selected TIME MODE. */
export function formatTime(seconds, mode = 'REMAIN') {
  return mode === 'ELAPSED' ? formatPosition(seconds) : formatRemaining(seconds);
}

/**
 * The Waveform screen's time display (manual p.23 item 18: "minutes, seconds, msec"):
 * two-digit minutes, seconds and milliseconds, as the unit prints it — 02:35.350. The
 * REMAIN label beside it says which clock it is, so the value itself carries no sign.
 */
export function formatClock(seconds) {
  const millis = Math.floor(Math.max(0, seconds) * 1000 + 1e-6);
  const minutes = Math.floor(millis / 60000);
  const secs = Math.floor((millis % 60000) / 1000);
  return `${String(minutes).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${String(millis % 1000).padStart(3, '0')}`;
}

export function formatTempoPercent(percent) {
  return `${percent >= 0 ? '+' : '-'}${Math.abs(percent).toFixed(2)}%`;
}

export function formatBpm(bpm) {
  return bpm.toFixed(2);
}

export function formatSeconds(seconds, places = 3) {
  return seconds.toFixed(places);
}
