// Portions (c) Dinkum, MIT, see THIRD-PARTY-NOTICES.md. Other parts Copyright (c) 2026 M3DS AI. All rights reserved. See LICENSE.
/**
 * Render quality under load: draw the canvases at a coarser pixel ratio, and at worst
 * less often, while the machine cannot keep up — and only while that helps.
 *
 * The canvases are the page's heaviest work: every one that changes in a frame is a
 * bitmap the browser rasterises and hands to its compositor, and that cost goes with
 * the bitmap's pixel count. A deck framed on a Retina screen draws its 9-inch screen
 * at 1629×916 pixels, sixty times a second, while it plays. On a machine with a lot else
 * open that is where frames go missing, and three bitmap pixels for every two CSS
 * pixels (instead of two for one) is a quarter of the pixels, and hardly visible.
 *
 * The ladder (`QUALITY_LEVELS`) steps the pixel ratio down, then the screens' redraw
 * rate: full; three quarters; half; half at 30 Hz. The jog platter turns by a CSS
 * transform whatever the level, so it stays smooth even at the last step.
 *
 * `QualityGovernor` watches the frame intervals while the rig is drawing, in windows
 * of `WINDOW_MS`, and judges each window against the display's own refresh period:
 *
 *  - Missing frames is not proof that the pixels are to blame. A browser that caps the
 *    frame rate (Safari's Low Power Mode, a battery saver) or a machine busy with
 *    something that is not drawing both look the same. So every step down is a trial:
 *    the next window is compared with the one that prompted it, and the step is kept
 *    only if frames came back. A step that bought nothing goes one level further, in
 *    case one step was not enough. If the last level buys nothing either, the level
 *    the trial started from is restored and measured again, because the window that
 *    started the trial may be stale — a machine that got busier mid-trial makes every
 *    level look like a loss against it. If a lower level beat the starting level as
 *    it is now, the governor goes back to that level. Otherwise drawing is not what
 *    holds the frame rate: the refresh estimate is reset to what the browser is
 *    actually delivering, and no step down is tried again for `DOWN_HOLD_MS`, doubling
 *    each time it fails.
 *  - Once comfortable for `UP_WAIT_MS` the governor tries the next level up, the same
 *    way, and keeps it only if nothing got worse; a failed step up doubles the wait, so
 *    a machine that sits on a boundary settles instead of flickering between two
 *    sharpnesses.
 *  - The refresh period is learnt from every frame, drawing or not: the shortest
 *    interval the browser delivers steadily (a window's 10th percentile, the least of
 *    the recent windows). An idle rig shows it before any load arrives.
 *  - Frames during a pinch or a drag, frames while the tab is hidden, and intervals
 *    long enough to be a stall rather than a rate are not evidence and are dropped.
 *
 * The level a machine settles on is remembered (`store`), so a slow machine starts
 * where it left off and probes upward from there instead of stuttering through the
 * first seconds of every session. The diagnostics overlay can pin a level by hand.
 *
 * The module has no DOM: the page hands it the device pixel ratio, a store and a
 * change callback, and `tests/quality.test.js` drives it with synthetic frames.
 */

export const QUALITY_LEVELS = [
  { name: 'FULL', scale: 1, drawInterval: 12 },
  { name: '3/4', scale: 0.75, drawInterval: 12 },
  { name: '1/2', scale: 0.5, drawInterval: 12 },
  { name: '1/2 · 30 Hz', scale: 0.5, drawInterval: 30 },
];

/** Never fewer than three bitmap pixels for every four CSS pixels: below that the
 *  screen's small type stops being readable. */
export const MIN_RATIO = 0.75;
/** The finest ratio a canvas is ever drawn at, whatever the display offers. */
export const MAX_RATIO = 3;

export const WINDOW_MS = 2000;
/** Frames right after a level change are not judged: the canvases resize and the
 *  jog's metal is repainted once at the new size. */
export const SETTLE_MS = 500;
/** A window missing more than this share of frames is overloaded... */
export const OVERLOADED = 0.2;
/** ...and one missing fewer than this is comfortable. */
export const COMFORTABLE = 0.03;
/** An interval past this many refresh periods is a missed frame. */
export const MISSED_PERIODS = 1.5;
/** An interval this long is a stall (a load, a hidden tab), not a frame rate. */
export const STALL_MS = 500;
/** The fewest frames a window is judged on. It is small on purpose: the machine that
 *  most needs a lower level is the one drawing ten frames a second, twenty a window. */
export const MIN_FRAMES = 8;
export const UP_WAIT_MS = 15000;
export const DOWN_HOLD_MS = 30000;
export const MAX_WAIT_MS = 5 * 60 * 1000;
/** A step is worth keeping when it raises the frame rate by this much. */
export const GAIN = 1.1;
/** A step down this soon after a step up was kept means the step up was a mistake. */
export const FLAP_MS = 60000;

/** The governor the page's canvases follow (`useGovernor`); none means full quality. */
let active = null;

export function useGovernor(governor) {
  active = governor;
  return governor;
}

/** The pixel ratio a canvas is drawn at now. */
export function renderRatio() {
  return active ? active.ratio : Math.min(MAX_RATIO, globalThis.devicePixelRatio || 1);
}

/** The shortest time between two draws of one canvas now, in ms. */
export function drawInterval() {
  return active ? active.drawInterval : QUALITY_LEVELS[0].drawInterval;
}

/** The pixel ratio a level draws at on a display of `devicePixelRatio`. */
export function ratioFor(level, devicePixelRatio) {
  const full = Math.min(MAX_RATIO, devicePixelRatio || 1);
  return Math.min(full, Math.max(MIN_RATIO, full * level.scale));
}

/**
 * The display's refresh period, learnt from the frames: each `WINDOW_MS` of intervals
 * gives its 10th percentile, and the period is the least of the last `keep` of them.
 */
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
      this.windows.push(percentile(this.samples, 0.1));
      if (this.windows.length > this.keep) this.windows.shift();
    }
    this.samples = [];
    this.windowStart = now;
  }

  /** What the browser is delivering now is the refresh: forget the history. */
  resetTo(period) {
    this.windows = [period];
  }

  get period() {
    return this.windows.length > 0 ? Math.min(...this.windows) : 1000 / 60;
  }
}

export class QualityGovernor {
  constructor({
    levels = QUALITY_LEVELS,
    devicePixelRatio = () => globalThis.devicePixelRatio || 1,
    store = null,
    onChange = () => {},
    log = () => {},
  } = {}) {
    this.levels = levels;
    this.devicePixelRatio = devicePixelRatio;
    this.store = store;
    this.onChange = onChange;
    this.log = log;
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
    const saved = store ? store.read() : null;
    this.level = Number.isInteger(saved) && saved >= 0 && saved < levels.length ? saved : 0;
  }

  /** The level being drawn at: the pinned one, or the governor's. */
  get current() {
    return this.levels[this.override ?? this.level];
  }

  /** The canvas pixel ratio to draw at now. */
  get ratio() {
    return ratioFor(this.current, this.devicePixelRatio());
  }

  /** The shortest time between two draws of one canvas, in ms. */
  get drawInterval() {
    return this.current.drawInterval;
  }

  /** Pin a level (an index into the ladder), or `null` to let the governor decide. */
  setOverride(index) {
    const next = Number.isInteger(index) && index >= 0 && index < this.levels.length ? index : null;
    if (next === this.override) return;
    const before = this.effect(this.override ?? this.level);
    this.override = next;
    this.trial = null;
    this.window = null;
    this.log('info', 'quality.override', { level: next === null ? 'AUTO' : this.levels[next].name });
    if (this.effect(this.override ?? this.level) !== before) this.onChange(this.current);
  }

  /**
   * One frame. `interval` is the time since the previous frame; `loaded` says the rig
   * drew a canvas recently, which is the load the levels can lighten.
   */
  observe(now, interval, { loaded = false, gesturing = false, visible = true } = {}) {
    if (!visible || gesturing || !(interval > 0) || interval > STALL_MS) {
      this.window = null;
      return;
    }
    this.refresh.add(interval, now);
    if (!loaded || this.override !== null) {
      this.window = null;
      return;
    }
    if (!this.window) this.window = { start: now, intervals: [] };
    if (now < this.window.start) return; // settling after a change
    this.window.intervals.push(interval);
    if (now - this.window.start < WINDOW_MS) return;
    const { intervals } = this.window;
    this.window = null;
    if (intervals.length >= MIN_FRAMES) this.judge(now, this.measure(intervals));
  }

  measure(intervals) {
    const period = this.refresh.period;
    const missed = intervals.filter((interval) => interval > period * MISSED_PERIODS).length;
    const mean = intervals.reduce((sum, interval) => sum + interval, 0) / intervals.length;
    return {
      period,
      fps: 1000 / mean,
      missed: missed / intervals.length,
      p10: percentile(intervals, 0.1),
    };
  }

  judge(now, window) {
    this.last = window;
    if (this.trial) {
      this.settleTrial(now, window);
      return;
    }
    if (window.missed > OVERLOADED) {
      this.comfortSince = null;
      const down = this.step(+1);
      if (down !== null && now >= this.downHoldUntil) this.startTrial(now, 'down', down, window);
      return;
    }
    if (window.missed >= COMFORTABLE) {
      this.comfortSince = null;
      return;
    }
    if (this.comfortSince === null) this.comfortSince = now;
    const up = this.step(-1);
    if (up !== null && now - this.comfortSince >= this.upWait) this.startTrial(now, 'up', up, window);
  }

  startTrial(now, direction, to, before) {
    this.trial = { direction, from: this.level, before };
    this.log('info', 'quality.trial', {
      direction, from: this.levels[this.level].name, to: this.levels[to].name,
      fps: round(before.fps), missed: round(before.missed), refreshMs: round(before.period),
    });
    this.apply(to, now);
  }

  settleTrial(now, after) {
    const { direction, from, before } = this.trial;
    const trial = this.trial;
    this.trial = null;
    this.comfortSince = null;
    const detail = { from: this.levels[from].name, to: this.levels[this.level].name, fpsBefore: round(before.fps), fpsAfter: round(after.fps), missedAfter: round(after.missed) };
    if (direction === 'down') {
      const helped = after.missed <= OVERLOADED || after.fps >= before.fps * GAIN;
      if (helped) {
        this.keepDown(now, detail);
        return;
      }
      const best = trial.best && trial.best.fps >= after.fps ? trial.best : { level: this.level, fps: after.fps };
      // One step bought nothing. That is either not enough fewer pixels, or drawing is
      // not what holds the frame rate at all: the next step down tells them apart, still
      // judged against the window that started the trial.
      const deeper = this.step(+1);
      if (deeper !== null) {
        this.trial = { direction, from, before, best };
        this.log('info', 'quality.deeper', { from: this.levels[this.level].name, to: this.levels[deeper].name, trialFrom: this.levels[from].name, fpsAfter: round(after.fps) });
        this.apply(deeper, now);
        return;
      }
      // Even the last level bought nothing against the window that started the trial.
      // That window may be stale — the machine can have got busier during the trial —
      // so the level the trial started from is measured again now, before concluding.
      this.trial = { direction: 'confirm', from, before, best };
      this.log('info', 'quality.confirm', { ...detail, bestTried: this.levels[best.level].name, bestFps: round(best.fps) });
      this.apply(from, now);
      return;
    }
    if (direction === 'confirm') {
      if (trial.best.fps >= after.fps * GAIN) {
        // The starting level is slower now than a lower level was during the trial:
        // the machine got busier mid-trial, and the lower level is the one that helps.
        this.apply(trial.best.level, now);
        this.keepDown(now, { ...detail, to: this.levels[trial.best.level].name, fpsAfter: round(trial.best.fps), fpsAtStartLevel: round(after.fps), reason: 'the machine got busier during the trial' });
        return;
      }
      // Drawing is not what holds the frame rate here. What the browser delivers at
      // the starting level is taken as the refresh, so the same rate does not read as
      // overload again, and the next attempt waits longer.
      this.refresh.resetTo(after.p10);
      this.downHoldUntil = now + this.downHold;
      this.downHold = Math.min(MAX_WAIT_MS, this.downHold * 2);
      this.log('info', 'quality.reverted', {
        level: this.levels[from].name, fpsBefore: round(before.fps), fpsNow: round(after.fps),
        bestTried: this.levels[trial.best.level].name, bestFps: round(trial.best.fps),
        holdS: Math.round((this.downHoldUntil - now) / 1000), reason: 'no gain: the frame rate is not held by drawing',
      });
      return;
    }
    const worse = after.missed > OVERLOADED || after.fps < before.fps / GAIN;
    if (worse) {
      this.upWait = Math.min(MAX_WAIT_MS, this.upWait * 2);
      this.log('info', 'quality.reverted', { ...detail, reason: 'frames missed at the finer level' });
      this.apply(from, now);
      return;
    }
    this.keptUpAt = now;
    this.keep('up', detail);
  }

  keepDown(now, detail) {
    this.downHold = DOWN_HOLD_MS;
    // Overloaded again soon after a step up: that step up is what did it, so the next
    // one waits longer, the same as a step up that failed outright.
    if (now - this.keptUpAt < FLAP_MS) this.upWait = Math.min(MAX_WAIT_MS, this.upWait * 2);
    this.keep('down', detail);
  }

  keep(direction, detail) {
    this.log('info', 'quality.kept', { direction, ...detail });
    if (this.store) this.store.write(this.level);
  }

  apply(level, now) {
    const before = this.effect(this.level);
    this.level = level;
    // The frames that follow are the canvases resizing, not the new level's rate.
    this.window = { start: now + SETTLE_MS, intervals: [] };
    if (this.effect(level) !== before && this.override === null) this.onChange(this.current);
  }

  /** The next level in a direction that changes what is drawn, or null at the end. A
   *  level that draws exactly like its neighbour on this display — a half-ratio step on
   *  a screen already at the minimum ratio — is passed over. */
  step(direction) {
    const here = this.effect(this.level);
    for (let level = this.level + direction; level >= 0 && level < this.levels.length; level += direction) {
      if (this.effect(level) !== here) return level;
    }
    return null;
  }

  effect(index) {
    const level = this.levels[index];
    return `${ratioFor(level, this.devicePixelRatio())}|${level.drawInterval}`;
  }

  /** What the overlay prints. */
  describe() {
    const pinned = this.override !== null;
    return {
      mode: pinned ? 'PINNED' : 'AUTO',
      level: this.current.name,
      ratio: round(this.ratio),
      refreshMs: round(this.refresh.period),
      trial: this.trial ? this.trial.direction : null,
      upWaitS: Math.round(this.upWait / 1000),
      last: this.last ? { fps: round(this.last.fps), missed: round(this.last.missed) } : null,
    };
  }
}

function percentile(values, p) {
  const sorted = values.slice().sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))];
}

function round(value) {
  return Math.round(value * 100) / 100;
}
