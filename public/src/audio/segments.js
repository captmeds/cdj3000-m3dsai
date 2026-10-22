// Copyright (c) 2026 M3DS AI. All rights reserved. See LICENSE.
// Parallel first pass over a track: seekable files are split on block boundaries and
// each segment is decoded + analysed separately — one by the track worker, the rest
// by a pool of helper workers (same module, own decoder). Segment analyses merge into
// the same result as a single pass. A failing helper returns its segment to the local
// queue, so a job always completes (or fails exactly as a one-piece decode would).
import { BLOCK_FRAMES } from './blocks.js';
import { TrackIngest } from './library.js';

export const SEGMENT_MIN_SECONDS = 20;
export const HELPER_STALL_MS = 20000;
export const HELPER_IDLE_MS = 10000;

const nav = () => (typeof navigator === 'undefined' ? {} : navigator);

/** Helper workers to run: cores − 2, clamped to 1..3; 1 on ≤2 GB devices; 0 without nested workers. */
export function helperCount(cores = nav().hardwareConcurrency, memory = nav().deviceMemory) {
  if (typeof Worker !== 'function') return 0;
  if (memory && memory <= 2) return 1;
  const spare = (cores || 4) - 2;
  return spare < 1 ? 1 : spare > 3 ? 3 : spare;
}

/** Block-aligned [{from,to}] cuts; a single segment if unseekable or too short. */
export function planSegments(frames, rate, threads, seekable = true) {
  let n = 1;
  if (seekable) n = Math.max(1, Math.min(threads, Math.floor(frames / (rate * SEGMENT_MIN_SECONDS))));
  const size = BLOCK_FRAMES * Math.ceil(frames / n / BLOCK_FRAMES);
  const list = [];
  for (let a = 0; a < frames; a += size) list.push({ from: a, to: Math.min(a + size, frames) });
  return list;
}

/** Decode + analyse [from,to) of an open source; returns this segment's analysis part. */
export async function decodeSegment({ source, from, to, keep, emit, onProgress = () => {} }) {
  const ingest = new TrackIngest({ frames: source.frames, sampleRate: source.rate, channels: source.channels, from, to, emit, keep });
  const it = source.chunks(ingest.analyser.start)[Symbol.asyncIterator]();
  let lastReport = 0;
  try {
    for (;;) {
      if (ingest.received >= ingest.end) break;
      const step = await it.next();
      if (step.done) break;
      const c = step.value;
      ingest.push(c.planes, c.count, c.start);
      const t = performance.now();
      if (t - lastReport > 100) { lastReport = t; onProgress(Math.max(0, Math.min(ingest.received, to) - from)); }
    }
  } finally {
    it.return().catch(() => {}); // decoder cleanup is fire-and-forget
  }
  const part = ingest.finishPart();
  onProgress(to - from);
  return part;
}

/** ArrayBuffers in a part, for postMessage transfer. */
export function partTransfer(part) {
  const list = [];
  [part.waveform.overview, part.waveform.detail].forEach((v) => Object.keys(v).forEach((k) => list.push(v[k].buffer)));
  list.push(part.grid.coarse.buffer, part.grid.fine.buffer);
  return list;
}

/** Runs segments across this thread (`local`) and pool helpers (`remote`); returns parts in order. */
export async function runSegments(segments, { local, remote, pool }) {
  const todo = segments.map((s, index) => Object.assign({}, s, { index }));
  const parts = [];
  async function drainHere() {
    let s;
    while ((s = todo.shift())) parts[s.index] = await local(s);
  }
  async function helperLane() {
    while (todo.length) {
      const h = await pool.acquire();
      if (!h) return;
      const s = todo.shift();
      if (!s) { pool.release(h); return; }
      let ok = true;
      try { parts[s.index] = await remote(h, s); } catch (_) { ok = false; todo.unshift(s); }
      pool.release(h);
      if (!ok) return;
    }
  }
  const lanes = segments.length > 1 ? pool.size : 0;
  const work = [drainHere()];
  for (let i = 0; i < lanes; i++) work.push(helperLane());
  await Promise.all(work);
  await drainHere(); // anything a failed helper handed back
  return parts;
}

/** Pool of helper workers: lazy start, replacement on death/stall, release after idling. */
export class HelperPool {
  constructor({ url, size = helperCount() } = {}) {
    Object.assign(this, { url, size });
    for (const key of ['live', 'idle', 'waiting']) this[key] = [];
    this.nextJob = 1;
    Object.assign(this, { idleTimer: null, preparation: null });
  }

  warm() {
    clearTimeout(this.idleTimer);
    while (this.live.length < this.size) if (!this.spawn()) break;
  }

  /** Pre-load decoder for `codec` in every helper, current and future. */
  prepare(preparation) {
    this.preparation = preparation;
    this.live.forEach((h) => h.worker.postMessage(Object.assign({ type: 'prepare' }, preparation)));
  }

  spawn() {
    let worker;
    try { worker = new Worker(this.url, { type: 'module' }); } catch (_) {
      this.size = this.live.length; // nested workers unavailable
      return null;
    }
    const h = { worker, job: null, dead: false, timer: null };
    if (this.preparation) worker.postMessage(Object.assign({ type: 'prepare' }, this.preparation));
    worker.onmessage = (e) => this.receive(h, e.data);
    worker.onerror = (e) => {
      if (e && e.preventDefault) e.preventDefault();
      this.kill(h, new Error('helper failed: ' + ((e && e.message) || 'no message')));
    };
    this.live.push(h);
    this.idle.push(h);
    return h;
  }

  acquire() {
    clearTimeout(this.idleTimer);
    let h = this.idle.shift();
    if (!h && this.live.length < this.size) { this.spawn(); h = this.idle.shift(); }
    if (h) return Promise.resolve(h);
    if (!this.live.length) return Promise.resolve(null);
    return new Promise((res) => this.waiting.push(res));
  }

  release(h) {
    if (h.dead) return;
    if (this.waiting.length) { this.waiting.shift()(h); return; }
    this.idle.push(h);
    if (this.idle.length === this.live.length) {
      clearTimeout(this.idleTimer);
      this.idleTimer = setTimeout(() => this.clear(), HELPER_IDLE_MS);
    }
  }

  run(h, message, { onBlock, onProgress }) {
    return new Promise((resolve, reject) => {
      const id = this.nextJob++;
      h.job = { id, resolve, reject, onBlock, onProgress };
      this.watch(h);
      h.worker.postMessage(Object.assign({}, message, { type: 'segment', job: id }));
    });
  }

  receive(h, msg) {
    const job = h.job;
    if (!job || msg.job !== job.id) return;
    switch (msg.type) {
      case 'block': job.onBlock(msg.index, msg.data); break;
      case 'progress': this.watch(h); job.onProgress(msg.frames); break;
      case 'done':
      case 'error':
        clearTimeout(h.timer);
        h.job = null;
        if (msg.type === 'done') job.resolve(msg.part);
        else { const err = new Error(msg.error); err.unsupported = msg.unsupported; job.reject(err); }
        break;
      default:
    }
  }

  watch(h) {
    clearTimeout(h.timer);
    h.timer = setTimeout(() => this.kill(h, new Error('helper stalled')), HELPER_STALL_MS);
  }

  kill(h, err) {
    if (h.dead) return;
    h.dead = true;
    clearTimeout(h.timer);
    h.worker.terminate();
    this.live = this.live.filter((x) => x !== h);
    this.idle = this.idle.filter((x) => x !== h);
    if (h.job) h.job.reject(err);
    h.job = null;
    while (this.waiting.length) {
      const fresh = this.live.length < this.size ? this.spawn() : null;
      if (!fresh && this.live.length) break;
      if (fresh) this.idle = this.idle.filter((x) => x !== fresh);
      this.waiting.shift()(fresh);
    }
  }

  clear() {
    this.idle.forEach((h) => { h.dead = true; h.worker.terminate(); });
    this.live = this.live.filter((h) => !h.dead);
    this.idle = [];
  }
}
