// Copyright (c) 2026 M3DS AI. All rights reserved. See LICENSE.
// Original clock implementation from DJS-1000 manual p10-13,19-20; no prior clock source used.
const finite = (n, fallback) => Number.isFinite(Number(n)) ? Number(n) : fallback;
export class SeqClock {
  constructor({ bpm = 120, division = 4 } = {}) {
    this.bpm = Math.max(0.01, Math.min(600, finite(bpm, 120)));
    this.division = Math.max(1, Math.min(32, Math.round(finite(division, 4))));
    this.running = false; this.anchorTime = 0; this.anchorBeat = 0; this.cursor = 0; this.swing = 0;
  }
  beatAt(time) { return this.anchorBeat + (finite(time, this.anchorTime) - this.anchorTime) * this.bpm / 60; }
  timeAt(beat) { return this.anchorTime + (beat - this.anchorBeat) * 60 / this.bpm; }
  start(time, beat = 0) { this.anchorTime = finite(time, 0); this.anchorBeat = finite(beat, 0); this.cursor = Math.ceil(this.anchorBeat * this.division - 1e-8); this.running = true; }
  stop() { this.running = false; }
  setBpm(bpm, time = this.anchorTime) {
    const beat = this.beatAt(time); this.bpm = Math.max(0.01, Math.min(600, finite(bpm, this.bpm)));
    this.anchorBeat = beat; this.anchorTime = time;
  }
  sync(bpm, beat, time, bar = false) {
    this.bpm = Math.max(0.01, Math.min(600, finite(bpm, this.bpm)));
    this.anchorBeat = bar ? Math.floor(beat / 4) * 4 : finite(beat, 0); this.anchorTime = finite(time, 0);
    this.cursor = Math.ceil(this.anchorBeat * this.division - 1e-8);
  }
  nudge(beats, time) { const beat = this.beatAt(time) + finite(beats, 0); this.anchorTime = time; this.anchorBeat = beat; this.cursor = Math.ceil(beat * this.division - 1e-8); }
  // Half-open windows and a monotonic cursor prevent double triggers across overlapping polls.
  events(from, to) {
    if (!this.running || !Number.isFinite(from) || !Number.isFinite(to) || to <= from) return [];
    const out = []; const low = Math.floor(this.beatAt(from) * this.division) - 1;
    this.cursor = Math.max(this.cursor, low);
    for (let guard = 0; guard < 4096; guard++) {
      const step = this.cursor;
      const beat = step / this.division + (step % 2 ? Math.max(-0.49, Math.min(0.49, this.swing)) / this.division : 0);
      const time = this.timeAt(beat);
      if (time >= to - 1e-9) break;
      this.cursor++;
      if (time >= from - 1e-9) out.push({ step, beat, time });
    }
    return out;
  }
}
