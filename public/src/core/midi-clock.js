// Copyright (c) 2026 M3DS AI. All rights reserved. See LICENSE.
/**
 * MIDI timing clock (DJM-A9 p57-58, browser extra on the wire): "The MIDI timing clock
 * is sent regardless of the MIDI ON/OFF setting" and MIDI START/STOP "sends the MIDI
 * start/stop messages". 24 clocks per quarter note (MIDI 1.0) at the master BPM,
 * scheduled ahead with Web MIDI's timestamped send so the spacing is exact even when
 * the page's timers jitter. `ClockFollower` reads an external clock's BPM.
 */
export const PPQN = 24;
export const CLOCK = 0xf8; export const START = 0xfa; export const STOP = 0xfc; export const CONTINUE = 0xfb;

export class MidiClock {
  constructor({ getBpm, now = () => performance.now(), lookaheadMs = 40 } = {}) {
    this.getBpm = getBpm || (() => 120);
    this.now = now; this.lookaheadMs = lookaheadMs;
    this.port = null; this.enabled = false; this.running = false; this.next = null; this.sent = 0;
  }
  setPort(port) { this.port = port || null; this.next = null; return this.port; }
  setEnabled(on) { this.enabled = Boolean(on); this.next = null; return this.enabled; }
  interval() { const bpm = Number(this.getBpm()); return 60000 / ((Number.isFinite(bpm) && bpm > 20 ? bpm : 120) * PPQN); }
  /** Schedule the clocks due before now + lookahead. Call every ~10 ms. */
  tick() {
    if (!this.enabled || !this.port) return 0;
    const t = this.now(); let n = 0;
    if (this.next === null || this.next < t - 100) this.next = t;
    while (this.next < t + this.lookaheadMs) { this.port.send([CLOCK], this.next); this.next += this.interval(); n += 1; }
    this.sent += n; return n;
  }
  start() { if (!this.port) return false; this.running = true; this.port.send([START], this.next ?? this.now()); return true; }
  stop() { if (!this.port) return false; this.running = false; this.port.send([STOP]); return true; }
}

export class ClockFollower {
  constructor({ window = 48 } = {}) { this.window = window; this.times = []; this.running = false; this.bpm = null; }
  /** Feed one message with its timestamp (ms). Returns the BPM when it changed. */
  handle(data, at) {
    const s = data && data[0];
    if (s === START || s === CONTINUE) { this.running = true; return null; }
    if (s === STOP) { this.running = false; return null; }
    if (s !== CLOCK) return null;
    const last = this.times[this.times.length - 1];
    if (last !== undefined && at - last > 500) this.times = [];
    this.times.push(at); if (this.times.length > this.window + 1) this.times.shift();
    if (this.times.length < PPQN + 1) return null;
    const span = this.times[this.times.length - 1] - this.times[0];
    const bpm = 60000 / ((span / (this.times.length - 1)) * PPQN);
    const rounded = Math.round(bpm * 10) / 10;
    if (rounded === this.bpm) return null;
    this.bpm = rounded; return rounded;
  }
}
