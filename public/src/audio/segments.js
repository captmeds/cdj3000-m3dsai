// Portions (c) Dinkum, MIT, see THIRD-PARTY-NOTICES.md. Other parts Copyright (c) 2026 M3DS AI. All rights reserved. See LICENSE.
import { BLOCK_FRAMES } from './blocks.js';
import { TrackIngest } from './library.js';

/**
 * Segments — the first pass over a file, split across threads.
 *
 * Decoding a file and analysing it is two to three seconds of work for a five-minute
 * track, and it all used to run on one thread while the machine's other cores sat
 * idle. A file whose decoder can start mid-stream (`source.seekable`) is cut into
 * segments on block boundaries, and each is decoded and analysed on its own: one by
 * the track worker itself and the rest by helper workers (`HelperPool`), each with its
 * own decoder — WebCodecs or WebAssembly alike, which on a Safari without WebCodecs is
 * the difference between one core and several doing mpg123's work.
 *
 * Each segment reads from a little before its start, so its filters and its decoder
 * are warmed up, and a little past its end, where its last onset windows end
 * (`TrackAnalyser`); its share of the analysis merges with the others' into exactly
 * what one pass makes (`mergeAnalysis`, tests/streams.test.js). The blocks a segment
 * makes come back to the track worker, which sends them on to the worklet over its
 * one feed port, so every block still reaches the worklet in the order it was sent.
 */

/** A segment is at least this long: shorter, and opening a decoder costs more than it saves. */
export const SEGMENT_MIN_SECONDS = 20;
/** A helper that reports no progress for this long is taken for hung. */
export const HELPER_STALL_MS = 20000;
/** Helpers are let go after this long with nothing to do: each holds a decoder and a heap. */
export const HELPER_IDLE_MS = 10000;

/**
 * Helpers to keep beside the track worker: the machine's cores less two — the page and
 * the audio thread have to keep running — at most three and at least one, and one on
 * a device that says it has 2 GB of memory or less, since each helper is a heap and a
 * decoder of its own. A browser whose workers cannot start workers of their own gets
 * none, and decodes in one piece.
 */
export function helperCount(
  cores = typeof navigator !== 'undefined' ? navigator.hardwareConcurrency : 0,
  memory = typeof navigator !== 'undefined' ? navigator.deviceMemory : undefined,
) {
  if (typeof Worker !== 'function') return 0;
  if (memory && memory <= 2) return 1;
  return Math.min(3, Math.max(1, (cores || 4) - 2));
}

/**
 * Where to cut a file of `frames` at `rate` for `threads` threads: `[{ from, to }]`, in
 * order, each from and to on a block boundary (the last ending at the track's end).
 * One segment when the file cannot be decoded from the middle or is too short to share.
 */
export function planSegments(frames, rate, threads, seekable = true) {
  const count = seekable ? Math.max(1, Math.min(threads, Math.floor(frames / (SEGMENT_MIN_SECONDS * rate)))) : 1;
  const per = Math.ceil(frames / count / BLOCK_FRAMES) * BLOCK_FRAMES;
  const segments = [];
  for (let from = 0; from < frames; from += per) segments.push({ from, to: Math.min(frames, from + per) });
  return segments;
}

/**
 * Decode and analyse one segment of an open source: the blocks in [from, to) that
 * `keep` wants go to `emit`, `onProgress(frames)` hears how far it has got, and the
 * answer is its share of the analysis (`TrackIngest.finishPart`).
 */
export async function decodeSegment({ source, from, to, keep, emit, onProgress = () => {} }) {
  const ingest = new TrackIngest({ frames: source.frames, sampleRate: source.rate, channels: source.channels, from, to, emit, keep });
  const iterator = source.chunks(ingest.analyser.start)[Symbol.asyncIterator]();
  let reported = 0;
  try {
    while (ingest.received < ingest.end) {
      const { value, done } = await iterator.next();
      if (done) break;
      ingest.push(value.planes, value.count, value.start);
      const now = performance.now();
      if (now - reported > 100) {
        reported = now;
        onProgress(Math.max(0, Math.min(to, ingest.received) - from));
      }
    }
  } finally {
    // Not awaited: a decoder's own cleanup has nothing the answer needs.
    iterator.return().catch(() => {});
  }
  const part = ingest.finishPart();
  onProgress(to - from);
  return part;
}

/** The buffers of a segment's part, to hand across as transfers rather than copies. */
export function partTransfer(part) {
  const buffers = [];
  for (const view of [part.waveform.overview, part.waveform.detail]) for (const band of Object.values(view)) buffers.push(band.buffer);
  buffers.push(part.grid.coarse.buffer, part.grid.fine.buffer);
  return buffers;
}

/**
 * Run `segments` to their parts, in order: `local(segment)` on this thread and
 * `remote(helper, segment)` on every helper the pool can give, each taking the next
 * segment as it comes free. A helper that fails hands its segment back, and this
 * thread decodes it, so a job finishes whatever becomes of its helpers — and a segment
 * that cannot be decoded at all fails here too, as it would have in one piece.
 */
export async function runSegments(segments, { local, remote, pool }) {
  const queue = segments.map((segment, index) => ({ ...segment, index }));
  const parts = [];
  const runLocal = async () => {
    for (let segment = queue.shift(); segment; segment = queue.shift()) parts[segment.index] = await local(segment);
  };
  const slot = async () => {
    while (queue.length > 0) {
      const helper = await pool.acquire();
      if (!helper) return;
      const segment = queue.shift();
      if (!segment) {
        pool.release(helper);
        return;
      }
      try {
        parts[segment.index] = await remote(helper, segment);
        pool.release(helper);
      } catch {
        queue.unshift(segment);
        pool.release(helper);
        return;
      }
    }
  };
  await Promise.all([runLocal(), ...Array.from({ length: segments.length > 1 ? pool.size : 0 }, slot)]);
  await runLocal();
  return parts;
}

/**
 * Helper workers: the track worker's own module, started from inside it, each taking
 * one `segment` at a time. They start when a job needs them, are replaced when one
 * dies or hangs, and are let go when there has been nothing to do for HELPER_IDLE_MS.
 */
export class HelperPool {
  constructor({ url, size = helperCount() } = {}) {
    this.url = url;
    this.size = size;
    this.live = [];
    this.idle = [];
    this.waiting = [];
    this.nextJob = 1;
    this.idleTimer = null;
    this.preparation = null;
  }

  /** Start the helpers now, so they load while the job that wants them gets ready. */
  warm() {
    clearTimeout(this.idleTimer);
    while (this.live.length < this.size && this.spawn()) { /* one more */ }
  }

  /**
   * Have every helper load what decoding `codec` takes (`prepareDecoder`) — now, and
   * any started later — so a segment handed over does not wait on a module and a
   * WebAssembly compile first.
   */
  prepare(preparation) {
    this.preparation = preparation;
    for (const helper of this.live) helper.worker.postMessage({ type: 'prepare', ...preparation });
  }

  spawn() {
    let worker;
    try {
      worker = new Worker(this.url, { type: 'module' });
    } catch {
      // No workers inside workers here: one piece it is, from now on.
      this.size = this.live.length;
      return null;
    }
    const helper = { worker, job: null, dead: false, timer: null };
    if (this.preparation) worker.postMessage({ type: 'prepare', ...this.preparation });
    worker.onmessage = ({ data }) => this.receive(helper, data);
    worker.onerror = (event) => {
      if (event && typeof event.preventDefault === 'function') event.preventDefault();
      this.kill(helper, new Error(`helper failed: ${(event && event.message) || 'no message'}`));
    };
    this.live.push(helper);
    this.idle.push(helper);
    return helper;
  }

  /** A free helper, starting one if there is room; null when there are none to have. */
  acquire() {
    clearTimeout(this.idleTimer);
    const helper = this.idle.shift() || (this.live.length < this.size ? (this.spawn(), this.idle.shift()) : null);
    if (helper) return Promise.resolve(helper);
    if (this.live.length === 0) return Promise.resolve(null);
    return new Promise((resolve) => this.waiting.push(resolve));
  }

  release(helper) {
    if (helper.dead) return;
    const waiter = this.waiting.shift();
    if (waiter) {
      waiter(helper);
      return;
    }
    this.idle.push(helper);
    if (this.idle.length === this.live.length) {
      clearTimeout(this.idleTimer);
      this.idleTimer = setTimeout(() => this.clear(), HELPER_IDLE_MS);
    }
  }

  /** Run one segment on `helper`: `message` is the job; blocks and progress go to the handlers. */
  run(helper, message, { onBlock, onProgress }) {
    return new Promise((resolve, reject) => {
      const id = this.nextJob++;
      helper.job = { id, resolve, reject, onBlock, onProgress };
      this.watch(helper);
      helper.worker.postMessage({ ...message, type: 'segment', job: id });
    });
  }

  receive(helper, data) {
    const job = helper.job;
    if (!job || data.job !== job.id) return; // a helper's `ready`, or a job already given up
    if (data.type === 'block') job.onBlock(data.index, data.data);
    else if (data.type === 'progress') {
      this.watch(helper);
      job.onProgress(data.frames);
    } else if (data.type === 'done' || data.type === 'error') {
      clearTimeout(helper.timer);
      helper.job = null;
      if (data.type === 'done') job.resolve(data.part);
      else job.reject(Object.assign(new Error(data.error), { unsupported: data.unsupported }));
    }
  }

  /** Restart the helper's stall clock. */
  watch(helper) {
    clearTimeout(helper.timer);
    helper.timer = setTimeout(() => this.kill(helper, new Error('helper stalled')), HELPER_STALL_MS);
  }

  kill(helper, error) {
    if (helper.dead) return;
    helper.dead = true;
    clearTimeout(helper.timer);
    helper.worker.terminate();
    this.live = this.live.filter((other) => other !== helper);
    this.idle = this.idle.filter((other) => other !== helper);
    if (helper.job) helper.job.reject(error);
    helper.job = null;
    // Whoever was waiting for a helper gets a fresh one, or nothing if none will start.
    while (this.waiting.length > 0) {
      const replacement = this.live.length < this.size ? this.spawn() : null;
      if (!replacement && this.live.length > 0) break;
      this.idle = this.idle.filter((other) => other !== replacement);
      this.waiting.shift()(replacement);
    }
  }

  /** Let every idle helper go. */
  clear() {
    for (const helper of [...this.idle]) {
      helper.dead = true;
      helper.worker.terminate();
    }
    this.live = this.live.filter((helper) => !helper.dead);
    this.idle = [];
  }
}
