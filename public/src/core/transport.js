// Copyright (c) 2026 M3DS AI. All rights reserved. See LICENSE.
// Playhead of one player (CDJ-3000 manual p.26–28, p.50–52, p.73): play/pause with
// VINYL SPEED ADJUST (start/stop ramps on TOUCH, RELEASE or both), pitch bend, reverse,
// frame search, vinyl-mode scratching on the jog (the platter follows the hand with a
// short lag set by JOG ADJUST), SLIP (the track keeps running underneath and playback
// returns there), and the end of the track.
// Written from the manual and black-box recordings of the previous build (tests/fixtures/s4).

export const VINYL_SPEED_ADJUST_MODES = ['TOUCH&RELEASE', 'TOUCH', 'RELEASE'];

const SECONDS_PER_TURN = 1.8; // one jog revolution of audio
const BEND_PERCENT = 0.16; // full pitch bend = ±16 %
const LAG_BASE = 0.012; // platter response, seconds, at the lightest JOG ADJUST
const LAG_PER_TENSION = 0.04;
const STILL = 1e-5; // platter speed treated as stopped
const limit = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

export class Playhead {
  constructor({ trackSeconds = 0, vinylSpeedAdjust = 0, vinylSpeedAdjustMode = 'TOUCH' } = {}) {
    this.trackSeconds = trackSeconds;
    this.vinylSpeedAdjust = vinylSpeedAdjust; // seconds a start or stop takes
    this.vinylSpeedAdjustMode = VINYL_SPEED_ADJUST_MODES.includes(vinylSpeedAdjustMode) ? vinylSpeedAdjustMode : 'TOUCH';
    this.bendPercent = BEND_PERCENT;
    this.position = 0;
    this.playing = false;
    this.baseRate = 1;
    this.direction = 1;
    this.envelope = 0; // 0 stopped … 1 at speed
    this.bend = 0;
    this.scratching = false;
    this.scratchSecondsPerTurn = SECONDS_PER_TURN;
    this.jogRotation = 0; // turns since the last advance
    this.scratchVelocity = 0;
    this.platterTension = 0.5;
    this.slipEnabled = false;
    this.slipping = false;
    this.slipPlaying = this.playing;
    this.slipPosition = 0;
    this.atEnd = false;
    this.stopAtEnd = true;
  }

  /** Start ramp (RELEASE side of VINYL SPEED ADJUST). */
  get spinTime() { return this.vinylSpeedAdjustMode === 'TOUCH' ? 0 : this.vinylSpeedAdjust; }
  /** Stop ramp (TOUCH side). */
  get brakeTime() { return this.vinylSpeedAdjustMode === 'RELEASE' ? 0 : this.vinylSpeedAdjust; }

  setVinylSpeedAdjustMode(mode) {
    if (VINYL_SPEED_ADJUST_MODES.includes(mode)) this.vinylSpeedAdjustMode = mode;
    return this.vinylSpeedAdjustMode;
  }

  get trim() { return this.syncTrim === undefined ? 1 : this.syncTrim; }

  get effectiveRate() {
    if (this.scratching) return this.scratchVelocity * this.direction;
    return this.baseRate * this.direction * this.envelope * (1 + this.bend * this.bendPercent) * this.trim;
  }

  get moving() { return this.playing || this.envelope > 0; }

  get platterLag() { return LAG_BASE + LAG_PER_TENSION * this.platterTension; }

  play() {
    if (this.playing) return false;
    this.playing = true;
    this.atEnd = false;
    if (!(this.spinTime > 0)) this.envelope = 1;
    return true;
  }

  pause() {
    if (!this.playing) return false;
    this.playing = false;
    if (!(this.brakeTime > 0)) this.envelope = 0;
    return true;
  }

  setRate(rate) { this.baseRate = rate; }

  clampPosition(position) {
    return limit(position, 0, this.trackSeconds);
  }

  seek(position) {
    this.position = this.clampPosition(position);
    this.atEnd = false;
    if (!this.slipping) this.slipPosition = this.position;
    return this.position;
  }

  /** Jog turned with the deck paused: steps through the audio. */
  frameSearch(turns) {
    this.position = this.clampPosition(this.position + turns * this.scratchSecondsPerTurn);
    this.atEnd = false;
    if (!this.slipping) this.slipPosition = this.position;
    return this.position;
  }

  setBend(amount) {
    this.bend = limit(Number(amount), -1, 1);
    return this.bend;
  }

  releaseBend() { this.bend = 0; }

  setDirection(direction) {
    this.direction = direction < 0 ? -1 : 1;
    return this.direction;
  }

  toggleDirection() { return this.setDirection(-this.direction); }

  /** Hand on the platter: playback follows the hand from the speed it had. */
  jogTouch() {
    if (this.scratching) return false;
    this.scratchVelocity = this.baseRate * this.envelope * (1 + this.bend * this.bendPercent); // platter speed, forward = +
    this.scratching = true;
    this.jogRotation = 0;
    this.beginSlip();
    return true;
  }

  jogRotate(turns) { this.jogRotation += turns; }

  /** Hand off: playback picks up from the speed the platter had (VINYL SPEED ADJUST). */
  jogRelease() {
    if (!this.scratching) return false;
    this.scratching = false;
    this.jogRotation = 0;
    // With VINYL SPEED ADJUST off, or when playing with no start ramp, it is straight at speed;
    // otherwise the platter carries on from the hand's speed and ramps from there.
    const instant = !(this.vinylSpeedAdjust > 0) || (this.playing && !(this.spinTime > 0));
    this.envelope = instant ? 1 : (this.baseRate === 0 ? 0 : limit(this.scratchVelocity / this.baseRate, 0, 1));
    this.scratchVelocity = 0;
    this.endSlip();
    return true;
  }

  beginSlip() {
    if (!this.slipEnabled || this.slipping) return false;
    this.slipping = true;
    this.slipPlaying = this.playing;
    this.slipPosition = this.position;
    return true;
  }

  endSlip() {
    if (!this.slipping) return false;
    this.slipping = false;
    this.slipPlaying = this.playing;
    this.position = this.slipPosition;
    return true;
  }

  advance(dt) {
    if (!Number.isFinite(dt) || dt <= 0) return this.position;
    if (this.scratching) {
      const target = (this.jogRotation * this.scratchSecondsPerTurn) / dt;
      this.scratchVelocity = target + (this.scratchVelocity - target) * Math.exp(-dt / this.platterLag);
      if (Math.abs(this.scratchVelocity) < STILL) this.scratchVelocity = 0; // platter has come to rest
    } else if (this.playing) {
      if (this.envelope < 1) this.envelope = this.spinTime > 0 ? Math.min(1, this.envelope + dt / this.spinTime) : 1;
    } else if (this.envelope > 0) {
      this.envelope = this.brakeTime > 0 ? Math.max(0, this.envelope - dt / this.brakeTime) : 0;
    }
    this.jogRotation = 0;
    const step = this.effectiveRate * dt;
    this.position += step;
    if (this.slipping && this.slipPlaying) {
      this.slipPosition = Math.max(0, this.slipPosition + this.baseRate * this.direction * dt);
      if (this.stopAtEnd) this.slipPosition = Math.min(this.trackSeconds, this.slipPosition);
    }
    if (this.position < 0) this.position = 0;
    // Running off either end of the track (back to the start, or past the end unless that is
    // switched off) stops it.
    const offEnd = this.stopAtEnd && this.position >= this.trackSeconds, offStart = step < 0 && this.position <= 0;
    if (offEnd || offStart) {
      this.position = offEnd ? this.trackSeconds : 0;
      this.playing = false;
      this.envelope = 0;
      this.atEnd = true;
    }
    return this.position;
  }
}
