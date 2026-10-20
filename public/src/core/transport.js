import { clamp } from './units.js';

/**
 * Playhead — the mechanical part of the deck: speed, start/stop envelopes,
 * scratching, pitch bend, reverse and slip.
 *
 * CDJ-3000 behaviours modelled here:
 *  - VINYL SPEED ADJUST sets how long PLAY takes to spin up and PAUSE takes to
 *    brake, and the UTILITY setting picks which of the two the knob drives
 *    (manual p.50, p.74): TOUCH&RELEASE both, TOUCH the stop only, RELEASE the
 *    resume only. A ramp the knob does not drive is the digital cut: instant.
 *  - JOG MODE VINYL: the platter is a record. Touching the top stops the track,
 *    turning it drives the playhead (forwards or backwards) at the scratch rate,
 *    releasing it hands the playhead back to the transport.
 *  - JOG MODE CDJ (and the platter ring in either mode): PITCH BEND — a temporary
 *    rate offset that returns to zero on release, used to line two tracks up.
 *  - Frame Search: turning the jog while paused moves the pause position
 *    (manual p.47, p.49) — the same platter travel as a scratch.
 *  - SLIP: while slipping, the "would have been" playhead keeps running underneath
 *    a scratch, loop, hot cue or reverse; when the action ends it takes over again.
 *  - REVERSE: direction flips through the same envelope, so a vinyl-mode reverse
 *    ramps up like the forward direction does, and the jog is reversed with it
 *    (manual p.46).
 */
export const VINYL_SPEED_ADJUST_MODES = ['TOUCH&RELEASE', 'TOUCH', 'RELEASE'];

export class Playhead {
  constructor({ trackSeconds = 0, vinylSpeedAdjust = 0, vinylSpeedAdjustMode = 'TOUCH', bendPercent = 0.16 } = {}) {
    this.trackSeconds = trackSeconds;
    this.vinylSpeedAdjust = vinylSpeedAdjust; // seconds of spin-up / brake at full deflection
    this.vinylSpeedAdjustMode = VINYL_SPEED_ADJUST_MODES.includes(vinylSpeedAdjustMode) ? vinylSpeedAdjustMode : 'TOUCH';
    this.bendPercent = bendPercent;           // maximum pitch-bend deviation
    this.position = 0;
    this.playing = false;
    this.baseRate = 1;
    this.direction = 1;
    this.envelope = 0;
    this.bend = 0;             // -1..1 jog bend position
    this.scratching = false;
    this.scratchSecondsPerTurn = 1.8; // 206 mm platter ≈ one 33 rpm turn per 1.8 s
    this.jogRotation = 0;      // turns accumulated during the current frame
    this.slipEnabled = false;
    this.slipping = false;
    this.slipPlaying = false; // was the transport running when the slip started?
    this.slipPosition = 0;
    this.atEnd = false;
    // Whether the transport stops when it runs out of track. A loop can run at the
    // very end of the track — the Emergency Loop plays a beat loop there (manual
    // p.57) — and the playhead then has to be allowed past the end stop, because
    // the loop is what brings it back. The deck lowers this while such a loop runs.
    this.stopAtEnd = true;
  }

  /** Seconds the transport takes to reach full speed — the RELEASE half of the knob. */
  get spinTime() {
    return this.vinylSpeedAdjustMode === 'TOUCH' ? 0 : Math.max(0, this.vinylSpeedAdjust);
  }

  /** Seconds the transport takes to brake to a stop — the TOUCH half of the knob. */
  get brakeTime() {
    return this.vinylSpeedAdjustMode === 'RELEASE' ? 0 : Math.max(0, this.vinylSpeedAdjust);
  }

  setVinylSpeedAdjustMode(mode) {
    if (VINYL_SPEED_ADJUST_MODES.includes(mode)) this.vinylSpeedAdjustMode = mode;
    return this.vinylSpeedAdjustMode;
  }

  /** Track seconds consumed per wall-clock second, before loop wrapping. */
  get effectiveRate() {
    if (this.scratching) {
      // A scratch follows the platter, so reverse playback reverses the jog too.
      return (this.jogRotation !== 0 ? this.jogRotation * this.scratchSecondsPerTurn : 0) * this.direction;
    }
    const bendRatio = 1 + this.bend * this.bendPercent;
    return this.baseRate * this.envelope * bendRatio * this.direction;
  }

  /** True while audio should still be produced (playing or still braking). */
  get moving() {
    return this.playing || this.envelope > 0;
  }

  play() {
    if (this.playing) return false;
    this.playing = true;
    this.atEnd = false;
    if (this.spinTime <= 0) this.envelope = 1;
    return true;
  }

  pause() {
    if (!this.playing) return false;
    this.playing = false;
    if (this.brakeTime <= 0) this.envelope = 0;
    return true;
  }

  setRate(rate) {
    this.baseRate = rate;
  }

  seek(seconds) {
    this.position = clamp(seconds, 0, this.trackSeconds);
    if (!this.slipping) this.slipPosition = this.position;
    this.atEnd = false;
    return this.position;
  }

  /** Frame Search: one turn of the jog is one platter turn of track. */
  frameSearch(turns) {
    return this.seek(this.position + turns * this.scratchSecondsPerTurn);
  }

  setBend(value) {
    this.bend = clamp(value, -1, 1);
    return this.bend;
  }

  releaseBend() {
    this.bend = 0;
  }

  setDirection(direction) {
    this.direction = direction < 0 ? -1 : 1;
    return this.direction;
  }

  toggleDirection() {
    return this.setDirection(-this.direction);
  }

  /** VINYL mode: a hand lands on the platter. */
  jogTouch() {
    if (this.scratching) return false;
    this.scratching = true;
    this.jogRotation = 0;
    this.beginSlip();
    return true;
  }

  /** Platter rotation for this frame, in turns (positive = clockwise = forwards). */
  jogRotate(turns) {
    this.jogRotation += turns;
  }

  jogRelease() {
    if (!this.scratching) return false;
    this.scratching = false;
    this.jogRotation = 0;
    this.endSlip();
    // The hand is off the record: playback comes back at the RELEASE speed.
    this.envelope = this.spinTime <= 0 ? 1 : 0;
    return true;
  }

  /** `force` is Slip Reverse, which slips with the Slip button off (manual p.64). */
  beginSlip(force = false) {
    if ((!this.slipEnabled && !force) || this.slipping) return false;
    this.slipping = true;
    this.slipPlaying = this.playing;
    this.slipPosition = this.position;
    return true;
  }

  /** End of a slip action: the hidden playhead becomes the real one. */
  endSlip() {
    if (!this.slipping) return false;
    this.slipping = false;
    this.slipPlaying = this.playing;
    this.position = clamp(this.slipPosition, 0, this.trackSeconds);
    return true;
  }

  advance(dt) {
    if (dt <= 0) return this.position;
    const spin = this.spinTime;
    const brake = this.brakeTime;
    if (this.playing && !this.scratching) {
      this.envelope = spin <= 0 ? 1 : Math.min(1, this.envelope + dt / spin);
    } else if (!this.playing && !this.scratching) {
      this.envelope = brake <= 0 ? 0 : Math.max(0, this.envelope - dt / brake);
    }

    if (this.slipping) {
      // The background is the playback the action interrupted, so it only runs if
      // the transport was running when the slip began — which is Slip Pause.
      const slipRate = this.slipPlaying ? this.baseRate * this.direction : 0;
      this.slipPosition = clamp(this.slipPosition + slipRate * dt, 0, this.trackSeconds);
    }

    const rate = this.effectiveRate;
    this.position += rate * dt;
    this.jogRotation = 0;

    if (this.position >= this.trackSeconds && this.stopAtEnd) {
      this.position = this.trackSeconds;
      this.atEnd = true;
      this.playing = false;
      this.envelope = 0;
    } else if (this.position < 0) {
      this.position = 0;
      this.atEnd = true;
      this.playing = false;
      this.envelope = 0;
    }
    return this.position;
  }
}
