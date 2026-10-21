// Portions (c) Dinkum, MIT, see THIRD-PARTY-NOTICES.md. Other parts Copyright (c) 2026 M3DS AI. All rights reserved. See LICENSE.
/**
 * Diagnostics — what the rig knows about its own health, kept cheaply enough to run
 * all the time so a report taken after something went wrong already holds the
 * evidence.
 *
 * Four kinds of record, all bounded:
 *  - an event log, a ring of the last `capacity` entries (`log`, `error`), each with
 *    its time, level, name and a small detail object;
 *  - counters (`count`) for things worth totting up rather than listing — drift
 *    corrections, frames that threw, canvases drawn and skipped;
 *  - gauges (`gauge`) for the latest value of something sampled — heap, resident
 *    PCM, audio latency;
 *  - frame timing: `beginFrame` / `phase` / `endFrame` record how long each phase of
 *    the animation frame took, over the last `frameWindow` frames, plus the interval
 *    between frames, which is what a user sees as lag.
 *
 * Nothing here touches the DOM or the audio graph, so the same object is shared by
 * every layer (`diagnostics`, the rig's one instance) and runs under Node's tests.
 * The page's HUD (`src/ui/diagnostics-hud.js`) draws it and exports `report()`.
 */

const LEVELS = ['debug', 'info', 'warn', 'error'];

/** A frame whose interval is past this many milliseconds is a visible stutter. */
export const LONG_FRAME_MS = 50;

export class Diagnostics {
  constructor({ capacity = 400, frameWindow = 240, now = () => globalThis.performance?.now?.() ?? Date.now() } = {}) {
    this.capacity = capacity;
    this.frameWindow = frameWindow;
    this.now = now;
    this.entries = [];
    this.counters = new Map();
    this.gauges = new Map();
    this.levelCounts = { debug: 0, info: 0, warn: 0, error: 0 };
    // Repeats of one error (a frame phase that throws every frame) collapse onto one
    // entry with a count, so a fault cannot flush the rest of the log out of the ring.
    this.lastError = null;
    // Echo to the console as well (the HUD's verbose switch, or ?debug in the URL).
    this.echo = false;
    this.sink = null;
    this.started = now();
    // Frame timing: one ring per phase, plus the interval and the frame's own work.
    this.phases = new Map();
    this.intervals = new Float64Array(frameWindow);
    this.work = new Float64Array(frameWindow);
    this.frameCount = 0;
    this.frameIndex = -1;
    this.frameStart = 0;
    this.lastFrameAt = null;
    this.longFrames = 0;
    // Long frames since the last `takeWorstInterval`, for a once-a-second summary.
    this.recentLong = { count: 0, ms: 0 };
  }

  // ------------------------------------------------------------------ the log

  log(level, event, detail = {}) {
    const lvl = LEVELS.includes(level) ? level : 'info';
    const entry = { t: Math.round(this.now() - this.started), level: lvl, event, detail };
    this.levelCounts[lvl] += 1;
    this.entries.push(entry);
    if (this.entries.length > this.capacity) this.entries.splice(0, this.entries.length - this.capacity);
    if (this.echo && this.sink) this.sink(entry);
    return entry;
  }

  /** Log an exception. A repeat of the error just logged bumps its count instead. */
  error(event, error, detail = {}) {
    const message = String((error && error.message) || error);
    if (this.lastError && this.lastError.event === event && this.lastError.detail.message === message) {
      this.lastError.detail.repeats = (this.lastError.detail.repeats || 1) + 1;
      this.lastError.detail.lastT = Math.round(this.now() - this.started);
      this.levelCounts.error += 1;
      return this.lastError;
    }
    const stack = error && typeof error.stack === 'string' ? error.stack.split('\n').slice(0, 6).join('\n') : undefined;
    this.lastError = this.log('error', event, { ...detail, message, ...(stack ? { stack } : {}) });
    return this.lastError;
  }

  count(name, by = 1) {
    this.counters.set(name, (this.counters.get(name) || 0) + by);
  }

  gauge(name, value) {
    this.gauges.set(name, value);
  }

  // -------------------------------------------------------------- frame timing

  /** Open a frame at the animation frame's timestamp. */
  beginFrame(at = this.now()) {
    this.frameIndex = (this.frameIndex + 1) % this.frameWindow;
    this.frameCount += 1;
    const interval = this.lastFrameAt === null ? 0 : at - this.lastFrameAt;
    this.lastFrameAt = at;
    this.intervals[this.frameIndex] = interval;
    if (interval > LONG_FRAME_MS) {
      this.longFrames += 1;
      this.recentLong.count += 1;
      this.recentLong.ms = Math.max(this.recentLong.ms, interval);
    }
    for (const ring of this.phases.values()) ring[this.frameIndex] = 0;
    this.frameStart = this.now();
    return interval;
  }

  /** Add `ms` to a phase of the open frame. */
  phase(name, ms) {
    let ring = this.phases.get(name);
    if (!ring) {
      ring = new Float64Array(this.frameWindow);
      this.phases.set(name, ring);
    }
    ring[this.frameIndex] += ms;
  }

  endFrame() {
    this.work[this.frameIndex] = this.now() - this.frameStart;
  }

  /** The long frames since the last call — how many, and the longest — and reset. */
  takeWorstInterval() {
    const taken = this.recentLong;
    this.recentLong = { count: 0, ms: 0 };
    return taken;
  }

  /** Mean, 95th percentile and worst of each phase over the window, in ms. */
  frameStats() {
    const filled = Math.min(this.frameCount, this.frameWindow);
    const summary = (ring) => {
      const values = Array.from(ring.subarray(0, filled)).sort((a, b) => a - b);
      if (values.length === 0) return { mean: 0, p95: 0, max: 0 };
      const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
      return { mean: round(mean), p95: round(values[Math.floor((values.length - 1) * 0.95)]), max: round(values[values.length - 1]) };
    };
    const interval = summary(this.intervals);
    const phases = {};
    for (const [name, ring] of this.phases) phases[name] = summary(ring);
    return {
      frames: this.frameCount,
      fps: interval.mean > 0 ? round(1000 / interval.mean) : 0,
      interval,
      work: summary(this.work),
      phases,
      longFrames: this.longFrames,
    };
  }

  // ----------------------------------------------------------------- the report

  /** Everything, as one plain object: what a bug report attaches. */
  report(extra = {}) {
    return {
      uptimeMs: Math.round(this.now() - this.started),
      levels: { ...this.levelCounts },
      counters: Object.fromEntries(this.counters),
      gauges: Object.fromEntries(this.gauges),
      frames: this.frameStats(),
      log: this.entries.slice(),
      ...extra,
    };
  }
}

function round(value) {
  return Math.round(value * 100) / 100;
}

/** The rig's one instance, shared by the model, the audio layer and the page. */
export const diagnostics = new Diagnostics();
