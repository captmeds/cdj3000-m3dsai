// Copyright (c) 2026 M3DS AI. All rights reserved. See LICENSE.
// Adaptive canvas quality. A ladder of levels lowers the canvas pixel ratio and then
// the redraw rate when the machine drops frames. Every step is an experiment: the next
// 2 s window is compared to the one that triggered it and the step is kept only when
// frames improved; otherwise it digs one level deeper, then re-measures the start level
// ("confirm") and either picks the best tried level or concludes drawing is not the
// bottleneck (refresh re-learnt, step-downs held off, back-off doubling). After a calm
// period it probes one level up and keeps it if nothing got worse. The chosen level
// persists via `store`. Pure logic, no DOM.

export const QUALITY_LEVELS = [
  { name: 'FULL', scale: 1, drawInterval: 12 },
  { name: '3/4', scale: 0.75, drawInterval: 12 },
  { name: '1/2', scale: 0.5, drawInterval: 12 },
  { name: '1/2 · 30 Hz', scale: 0.5, drawInterval: 30 },
];

export const MIN_RATIO = 0.75; // lowest readable bitmap/CSS pixel ratio
export const MAX_RATIO = 3; // highest ratio ever used
export const WINDOW_MS = 2000; // judging window
export const SETTLE_MS = 500; // ignored after a level change
export const OVERLOADED = 0.2; // missed-frame share that counts as overload
export const COMFORTABLE = 0.03; // missed-frame share that counts as calm
export const MISSED_PERIODS = 1.5; // interval > this × refresh = missed frame
export const STALL_MS = 500; // longer intervals are stalls, not evidence
export const MIN_FRAMES = 8; // fewest frames a window is judged on
export const UP_WAIT_MS = 15000;
export const DOWN_HOLD_MS = 30000;
export const MAX_WAIT_MS = 300000;
export const GAIN = 1.1; // required fps improvement
export const FLAP_MS = 60000; // a step down this soon after a kept step up penalises up-probing

const r2 = (v) => Math.round(v * 100) / 100;
const nth = (list, frac) => {
  const s = [...list].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(s.length * frac))];
};
const validIndex = (i, n) => Number.isInteger(i) && i >= 0 && i < n;

let governing = null;
export function useGovernor(g) { governing = g; return g; }
export function renderRatio() { return governing ? governing.ratio : Math.min(MAX_RATIO, globalThis.devicePixelRatio || 1); }
export function drawInterval() { return governing ? governing.drawInterval : QUALITY_LEVELS[0].drawInterval; }
export function ratioFor(level, dpr) {
  const top = Math.min(MAX_RATIO, dpr || 1);
  return Math.min(top, Math.max(MIN_RATIO, level.scale * top));
}

/** Learns the display refresh: per-window 10th percentile, minimum over the last `keep` windows. */
export class RefreshEstimate {
  constructor({ keep = 30 } = {}) {
    this.keep = keep;
    this.samples = [];
    this.windowStart = null;
    this.windows = [];
  }
  add(interval, now) {
    if (this.windowStart === null) this.windowStart = now;
    this.samples.push(interval);
    if (now - this.windowStart < WINDOW_MS) return;
    if (this.samples.length >= MIN_FRAMES) {
      this.windows.push(nth(this.samples, 0.1));
      while (this.windows.length > this.keep) this.windows.shift();
    }
    this.samples = [];
    this.windowStart = now;
  }
  resetTo(period) { this.windows = [period]; }
  get period() { return this.windows.length ? Math.min(...this.windows) : 1000 / 60; }
}

export class QualityGovernor {
  constructor(opts = {}) {
    const {
      levels = QUALITY_LEVELS, devicePixelRatio = () => globalThis.devicePixelRatio || 1,
      store = null, onChange = () => {}, log = () => {},
    } = opts;
    Object.assign(this, { levels, devicePixelRatio, store, onChange, log });
    this.refresh = new RefreshEstimate();
    this.override = null;
    this.trial = null;
    this.window = null;
    this.comfortSince = null;
    this.upWait = UP_WAIT_MS;
    this.downHold = DOWN_HOLD_MS;
    this.downHoldUntil = -Infinity;
    this.keptUpAt = -Infinity;
    this.last = null;
    const kept = store ? store.read() : null;
    this.level = validIndex(kept, levels.length) ? kept : 0;
  }

  get active() { return this.override === null ? this.level : this.override; }
  get current() { return this.levels[this.active]; }
  get ratio() { return ratioFor(this.current, this.devicePixelRatio()); }
  get drawInterval() { return this.current.drawInterval; }

  // Two levels are equivalent on this display when they render identically.
  signature(i) { const l = this.levels[i]; return ratioFor(l, this.devicePixelRatio()) + '|' + l.drawInterval; }
  name(i) { return this.levels[i].name; }

  setOverride(index) {
    const want = validIndex(index, this.levels.length) ? index : null;
    if (want === this.override) return;
    const was = this.signature(this.active);
    this.override = want;
    this.trial = null;
    this.window = null;
    this.log('info', 'quality.override', { level: want === null ? 'AUTO' : this.name(want) });
    if (this.signature(this.active) !== was) this.onChange(this.current);
  }

  observe(now, interval, { loaded = false, gesturing = false, visible = true } = {}) {
    const usable = visible && !gesturing && interval > 0 && interval <= STALL_MS;
    if (!usable) { this.window = null; return; }
    this.refresh.add(interval, now);
    if (!loaded || this.override !== null) { this.window = null; return; }
    const w = this.window || (this.window = { start: now, intervals: [] });
    if (now < w.start) return;
    w.intervals.push(interval);
    if (now - w.start < WINDOW_MS) return;
    this.window = null;
    if (w.intervals.length >= MIN_FRAMES) this.judge(now, this.measure(w.intervals));
  }

  measure(list) {
    const period = this.refresh.period;
    let sum = 0, late = 0;
    for (const v of list) { sum += v; if (v > MISSED_PERIODS * period) late++; }
    return { period, fps: (1000 * list.length) / sum, missed: late / list.length, p10: nth(list, 0.1) };
  }

  judge(now, m) {
    this.last = m;
    if (this.trial) return this.settleTrial(now, m);
    if (m.missed > OVERLOADED) {
      this.comfortSince = null;
      const lower = this.step(1);
      if (lower !== null && now >= this.downHoldUntil) this.startTrial(now, 'down', lower, m);
    } else if (m.missed >= COMFORTABLE) {
      this.comfortSince = null;
    } else {
      if (this.comfortSince === null) this.comfortSince = now;
      const higher = this.step(-1);
      if (higher !== null && now - this.comfortSince >= this.upWait) this.startTrial(now, 'up', higher, m);
    }
  }

  startTrial(now, direction, to, before) {
    this.trial = { direction, from: this.level, before };
    this.log('info', 'quality.trial', {
      direction, from: this.name(this.level), to: this.name(to),
      fps: r2(before.fps), missed: r2(before.missed), refreshMs: r2(before.period),
    });
    this.apply(to, now);
  }

  settleTrial(now, after) {
    const t = this.trial;
    this.trial = null;
    this.comfortSince = null;
    const info = { from: this.name(t.from), to: this.name(this.level), fpsBefore: r2(t.before.fps), fpsAfter: r2(after.fps), missedAfter: r2(after.missed) };
    if (t.direction === 'down') this.afterDown(now, t, after, info);
    else if (t.direction === 'confirm') this.afterConfirm(now, t, after, info);
    else this.afterUp(now, t, after, info);
  }

  afterDown(now, t, after, info) {
    if (after.missed <= OVERLOADED || after.fps >= GAIN * t.before.fps) return this.keepDown(now, info);
    const best = t.best && t.best.fps >= after.fps ? t.best : { level: this.level, fps: after.fps };
    const lower = this.step(1);
    if (lower !== null) {
      this.trial = { direction: 'down', from: t.from, before: t.before, best };
      this.log('info', 'quality.deeper', { from: this.name(this.level), to: this.name(lower), trialFrom: this.name(t.from), fpsAfter: r2(after.fps) });
      return this.apply(lower, now);
    }
    this.trial = { direction: 'confirm', from: t.from, before: t.before, best };
    this.log('info', 'quality.confirm', { ...info, bestTried: this.name(best.level), bestFps: r2(best.fps) });
    this.apply(t.from, now);
  }

  afterConfirm(now, t, after, info) {
    if (t.best.fps >= GAIN * after.fps) {
      this.apply(t.best.level, now);
      return this.keepDown(now, { ...info, to: this.name(t.best.level), fpsAfter: r2(t.best.fps), fpsAtStartLevel: r2(after.fps), reason: 'the machine got busier during the trial' });
    }
    this.refresh.resetTo(after.p10);
    this.downHoldUntil = now + this.downHold;
    this.downHold = Math.min(MAX_WAIT_MS, 2 * this.downHold);
    this.log('info', 'quality.reverted', {
      level: this.name(t.from), fpsBefore: r2(t.before.fps), fpsNow: r2(after.fps),
      bestTried: this.name(t.best.level), bestFps: r2(t.best.fps),
      holdS: Math.round((this.downHoldUntil - now) / 1000), reason: 'no gain: the frame rate is not held by drawing',
    });
  }

  afterUp(now, t, after, info) {
    if (after.missed > OVERLOADED || after.fps < t.before.fps / GAIN) {
      this.upWait = Math.min(MAX_WAIT_MS, 2 * this.upWait);
      this.log('info', 'quality.reverted', { ...info, reason: 'frames missed at the finer level' });
      return this.apply(t.from, now);
    }
    this.keptUpAt = now;
    this.keep('up', info);
  }

  keepDown(now, info) {
    this.downHold = DOWN_HOLD_MS;
    if (now - this.keptUpAt < FLAP_MS) this.upWait = Math.min(MAX_WAIT_MS, 2 * this.upWait);
    this.keep('down', info);
  }

  keep(direction, info) {
    this.log('info', 'quality.kept', { direction, ...info });
    if (this.store) this.store.write(this.level);
  }

  apply(index, now) {
    const was = this.signature(this.level);
    this.level = index;
    this.window = { start: now + SETTLE_MS, intervals: [] };
    if (this.override === null && this.signature(index) !== was) this.onChange(this.current);
  }

  /** Nearest level in `dir` that actually renders differently, or null. */
  step(dir) {
    const here = this.signature(this.level);
    for (let i = this.level + dir; validIndex(i, this.levels.length); i += dir) if (this.signature(i) !== here) return i;
    return null;
  }

  describe() {
    return {
      mode: this.override === null ? 'AUTO' : 'PINNED',
      level: this.current.name,
      ratio: r2(this.ratio),
      refreshMs: r2(this.refresh.period),
      trial: this.trial ? this.trial.direction : null,
      upWaitS: Math.round(this.upWait / 1000),
      last: this.last ? { fps: r2(this.last.fps), missed: r2(this.last.missed) } : null,
    };
  }
}
