// Copyright (c) 2026 M3DS AI. All rights reserved. See LICENSE.
// Health record for DJPRO3000: a bounded event ring, counters, gauges and per-frame
// timing. No DOM or audio access, so it runs in Node tests and in every layer.

const LEVEL_NAMES = new Set(['debug', 'info', 'warn', 'error']);
const clockNow = () => (globalThis.performance && globalThis.performance.now ? globalThis.performance.now() : Date.now());
const r2 = (v) => Math.round(v * 100) / 100;

/** Frame gaps above this (ms) count as a visible stutter. */
export const LONG_FRAME_MS = 50;

function stats(samples, n) {
  if (!n) return { mean: 0, p95: 0, max: 0 };
  const sorted = Array.prototype.slice.call(samples, 0, n).sort((x, y) => x - y);
  let total = 0;
  for (const v of sorted) total += v;
  return { mean: r2(total / n), p95: r2(sorted[Math.floor((n - 1) * 0.95)]), max: r2(sorted[n - 1]) };
}

export class Diagnostics {
  constructor(options = {}) {
    const { capacity = 400, frameWindow = 240, now = clockNow } = options;
    Object.assign(this, { capacity, frameWindow, now, echo: false, sink: null });
    this.entries = [];
    this.counters = new Map();
    this.gauges = new Map();
    this.levelCounts = { debug: 0, info: 0, warn: 0, error: 0 };
    this.lastError = null;
    this.started = now();
    this.phases = new Map();
    this.intervals = new Float64Array(frameWindow);
    this.work = new Float64Array(frameWindow);
    this.frameCount = 0;
    this.frameIndex = -1;
    this.frameStart = 0;
    this.lastFrameAt = null;
    this.longFrames = 0;
    this.recentLong = { count: 0, ms: 0 };
  }

  elapsed() { return Math.round(this.now() - this.started); }

  log(level, event, detail = {}) {
    const entry = { t: this.elapsed(), level: LEVEL_NAMES.has(level) ? level : 'info', event, detail };
    this.levelCounts[entry.level]++;
    this.entries.push(entry);
    const over = this.entries.length - this.capacity;
    if (over > 0) this.entries.splice(0, over);
    if (this.echo && this.sink) this.sink(entry);
    return entry;
  }

  /** Records an exception; an identical repeat of the previous one only bumps its count. */
  error(event, error, detail = {}) {
    const message = String((error && error.message) || error);
    const prev = this.lastError;
    if (prev && prev.event === event && prev.detail.message === message) {
      prev.detail.repeats = (prev.detail.repeats || 1) + 1;
      prev.detail.lastT = this.elapsed();
      this.levelCounts.error++;
      return prev;
    }
    const extra = { ...detail, message };
    if (error && typeof error.stack === 'string') extra.stack = error.stack.split('\n', 6).join('\n');
    return (this.lastError = this.log('error', event, extra));
  }

  count(name, by = 1) { this.counters.set(name, by + (this.counters.get(name) || 0)); }

  gauge(name, value) { this.gauges.set(name, value); }

  beginFrame(at = this.now()) {
    const slot = (this.frameIndex = (this.frameIndex + 1) % this.frameWindow);
    this.frameCount++;
    const gap = this.lastFrameAt === null ? 0 : at - this.lastFrameAt;
    this.lastFrameAt = at;
    this.intervals[slot] = gap;
    if (gap > LONG_FRAME_MS) {
      this.longFrames++;
      this.recentLong.count++;
      if (gap > this.recentLong.ms) this.recentLong.ms = gap;
    }
    this.phases.forEach((ring) => { ring[slot] = 0; });
    this.frameStart = this.now();
    return gap;
  }

  phase(name, ms) {
    if (!this.phases.has(name)) this.phases.set(name, new Float64Array(this.frameWindow));
    this.phases.get(name)[this.frameIndex] += ms;
  }

  endFrame() { this.work[this.frameIndex] = this.now() - this.frameStart; }

  takeWorstInterval() {
    const out = this.recentLong;
    this.recentLong = { count: 0, ms: 0 };
    return out;
  }

  frameStats() {
    const n = Math.min(this.frameCount, this.frameWindow);
    const interval = stats(this.intervals, n);
    const phases = {};
    this.phases.forEach((ring, name) => { phases[name] = stats(ring, n); });
    return { frames: this.frameCount, fps: interval.mean > 0 ? r2(1000 / interval.mean) : 0, interval, work: stats(this.work, n), phases, longFrames: this.longFrames };
  }

  report(extra = {}) {
    return {
      uptimeMs: this.elapsed(),
      levels: { ...this.levelCounts },
      counters: Object.fromEntries(this.counters),
      gauges: Object.fromEntries(this.gauges),
      frames: this.frameStats(),
      log: [...this.entries],
      ...extra,
    };
  }
}

/** Shared instance used by the model, audio layer and page. */
export const diagnostics = new Diagnostics();
