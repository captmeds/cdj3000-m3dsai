// Portions (c) Dinkum, MIT, see THIRD-PARTY-NOTICES.md. Other parts Copyright (c) 2026 M3DS AI. All rights reserved. See LICENSE.
import { renderDemoTrack } from './demo-track.js';
import { TrackIngest } from './library.js';
import { BLOCK_FRAMES } from './blocks.js';

/**
 * TrackLoader — the page's side of the track worker (`src/audio/track-worker.js`).
 *
 * `renderDemo`, `ingestBuffer` and `open` answer with promises of `{ meta, analysis }`,
 * the work done on the worker and the blocks sent from there straight to the deck
 * worklet; `want` and `close` steer an open file's blocks and need no answer. Jobs
 * wait for the worker to announce itself (`{ ready: true }`), so work handed to a
 * worker that then failed to load is not lost with it.
 *
 * A worker gets a feed of its own when it starts — `connect()` returns a fresh
 * MessagePort whose other end the worklet has been handed — so a replaced worker
 * never shares a port with the one before it.
 *
 * Where no module worker runs at all, a demo and a whole-file decode are analysed and
 * cut into blocks on the page instead, and the answer carries the `blocks` for the
 * engine to send; a file cannot be opened for streaming, and `open` says so as
 * `unsupported`, which sends the load down the whole-file path.
 *
 * A job that runs too long is taken for a hung worker: the worker is replaced, every
 * job it held fails, and `onRestart` tells the engine its open files went with it. An
 * open job reports progress as it decodes, so its clock is the time since the last
 * report (STALL_MS) rather than one budget for a file of any length.
 */
export const STALL_MS = 30000;
/** Worker deaths after which the page stops starting new ones. */
const MAX_RESTARTS = 3;

/** How long a job with no progress reports may take: a minute, and five seconds more
 *  per minute of audio. */
export function jobTimeoutMs(seconds = 0) {
  return 60000 + (seconds / 60) * 5000;
}

export class TrackLoader {
  constructor({ url = new URL('./track-worker.js', import.meta.url), connect = () => null, relay = () => {}, log = () => {}, wasm = false, threads = null, onRestart = () => {} } = {}) {
    this.url = url;
    this.connect = connect;
    this.log = log;
    this.wasm = wasm;
    // Threads a file's first pass may use, helpers included; null leaves it to the worker.
    this.threads = threads;
    this.onRestart = onRestart;
    // Where the worker's messages for the worklet go when its feed port does not work.
    this.relay = relay;
    this.worker = null;
    this.state = 'idle'; // idle → starting → ready, or inline
    this.waiting = [];   // resolvers for jobs waiting on the worker to announce itself
    this.pending = new Map();
    this.nextId = 1;
    this.restarts = 0;
  }

  /** How tracks are being loaded: 'worker', 'inline' or 'starting'. */
  get mode() {
    if (this.state === 'ready') return 'worker';
    if (this.state === 'inline') return 'inline';
    return 'starting';
  }

  start() {
    if (this.state !== 'idle') return;
    if (typeof Worker !== 'function') {
      this.fallBack('no Worker in this browser');
      return;
    }
    try {
      this.worker = new Worker(this.url, { type: 'module' });
    } catch (error) {
      this.fallBack(`worker refused: ${error && error.message}`);
      return;
    }
    this.state = 'starting';
    this.worker.onmessage = ({ data }) => this.receive(data);
    this.worker.onerror = (event) => {
      if (event && typeof event.preventDefault === 'function') event.preventDefault();
      const reason = `worker error: ${(event && event.message) || 'failed to load'}`;
      // One that never loaded will not load next time either; one that ran and died
      // is replaced, a few times.
      if (this.state === 'starting' || this.restarts >= MAX_RESTARTS) this.fallBack(reason);
      else this.restart(reason);
    };
  }

  /** Resolves true once the worker is ready, false if tracks load on the page instead. */
  whenReady() {
    this.start();
    if (this.state === 'ready') return Promise.resolve(true);
    if (this.state === 'inline') return Promise.resolve(false);
    return new Promise((resolve) => this.waiting.push(resolve));
  }

  /** Render a demo track and analyse it: `{ meta, analysis, rendered }`. */
  async renderDemo(track, spec) {
    if (!(await this.whenReady())) {
      const rendered = renderDemoTrack(spec);
      return { ...ingestWhole(rendered.channels, rendered.sampleRate), rendered };
    }
    return this.job({ type: 'demo', track, spec }, [], jobTimeoutMs(0));
  }

  /**
   * Analyse an AudioBuffer the page decoded and send it to the worklet as blocks. It
   * crosses to the worker a block's worth at a time, so the page never holds a second
   * copy of a long track.
   */
  async ingestBuffer(track, buffer) {
    const planes = Array.from({ length: Math.min(2, buffer.numberOfChannels) }, (_, c) => buffer.getChannelData(c));
    const frames = buffer.length;
    if (!(await this.whenReady())) return ingestWhole(planes, buffer.sampleRate);
    const id = this.nextId++;
    const done = this.expect(id, { type: 'pcm' }, jobTimeoutMs(frames / buffer.sampleRate));
    this.worker.postMessage({ type: 'pcm', id, track, frames, rate: buffer.sampleRate, channels: planes.length });
    for (let at = 0; at < frames; at += BLOCK_FRAMES) {
      const count = Math.min(BLOCK_FRAMES, frames - at);
      const chunk = planes.map((plane) => plane.slice(at, at + count));
      this.worker.postMessage({ type: 'chunk', id, planes: chunk, count }, chunk.map((plane) => plane.buffer));
      // Every few blocks the page gets its thread back to draw a frame.
      if ((at / BLOCK_FRAMES) % 32 === 31) await new Promise((resolve) => setTimeout(resolve, 0));
    }
    this.worker.postMessage({ type: 'end', id, rate: buffer.sampleRate });
    return done;
  }

  /**
   * Open a file on the worker: `{ meta, analysis }`, the analysis only with `analyse`.
   * A file opened again passes the `meta` it had, so nothing is measured twice.
   * `onProgress(fraction)` hears the first pass.
   */
  async open(track, file, { analyse = true, meta = null, onProgress = () => {} } = {}) {
    if (!(await this.whenReady())) {
      const error = new Error('unsupported: no track worker');
      error.unsupported = true;
      throw error;
    }
    return this.job({ type: 'open', track, file, analyse, meta }, [], STALL_MS, onProgress);
  }

  /** Have the worker send its blocks through the page: the feed port could not be handed over. */
  useRelay() {
    if (this.state === 'ready') this.worker.postMessage({ type: 'relay' });
    else this.relayWanted = true;
  }

  want(track, blocks) {
    if (this.state === 'ready') this.worker.postMessage({ type: 'want', track, blocks });
  }

  close(track) {
    if (this.state === 'ready') this.worker.postMessage({ type: 'close', track });
  }

  job(message, transfer, timeoutMs, onProgress) {
    const id = this.nextId++;
    const done = this.expect(id, message, timeoutMs, onProgress);
    this.worker.postMessage({ ...message, id }, transfer);
    return done;
  }

  expect(id, message, timeoutMs, onProgress = null) {
    return new Promise((resolve, reject) => {
      const job = { message, resolve, reject, onProgress, timeoutMs, started: performance.now() };
      job.timer = setTimeout(() => this.stalled(id), timeoutMs);
      this.pending.set(id, job);
    });
  }

  receive(data) {
    if (data && data.ready) {
      this.state = 'ready';
      // A fresh port each time a worker starts, asked for only once it has loaded.
      const feed = this.relayWanted ? null : this.connect();
      this.worker.postMessage({ type: 'init', feed, wasm: this.wasm, threads: this.threads }, feed ? [feed] : []);
      for (const resolve of this.waiting.splice(0)) resolve(true);
      return;
    }
    if (data && data.type === 'relay') {
      this.relay(data.message);
      return;
    }
    if (data && data.type === 'stream-error') {
      this.log('error', 'tracks.stream', { track: data.track, error: data.error });
      return;
    }
    const job = this.pending.get(data.id);
    if (!job) return;
    if (data.progress !== undefined) {
      // Progress restarts a stalled-job clock: an open is timed between reports.
      clearTimeout(job.timer);
      job.timer = setTimeout(() => this.stalled(data.id), job.timeoutMs);
      if (job.onProgress) job.onProgress(data.progress);
      return;
    }
    clearTimeout(job.timer);
    this.pending.delete(data.id);
    if (data.error) {
      const error = new Error(data.error);
      error.unsupported = data.unsupported;
      error.probe = data.probe;
      job.reject(error);
      return;
    }
    this.log('info', 'tracks.job', { kind: job.message.type, ms: Math.round(data.ms), waitedMs: Math.round(performance.now() - job.started - data.ms) });
    job.resolve(data);
  }

  /** A job ran past its time: the worker is replaced, and every job it held fails. */
  stalled(id) {
    const job = this.pending.get(id);
    if (!job) return;
    this.log('error', 'tracks.timeout', { kind: job.message.type, ms: Math.round(performance.now() - job.started) });
    this.restart('timed out');
  }

  restart(reason) {
    this.restarts += 1;
    if (this.worker) this.worker.terminate();
    this.worker = null;
    this.state = 'idle';
    this.failPending(`track worker stopped: ${reason}`);
    this.onRestart();
  }

  failPending(reason) {
    for (const job of this.pending.values()) {
      clearTimeout(job.timer);
      job.reject(new Error(reason));
    }
    this.pending.clear();
  }

  /** Stop using a worker: jobs already posted to it are lost and say so, and tracks
   *  load on the page from now on. */
  fallBack(reason) {
    const wasReady = this.state === 'ready';
    this.state = 'inline';
    this.log(wasReady ? 'error' : 'warn', 'tracks.fallback', { reason });
    if (this.worker) this.worker.terminate();
    this.worker = null;
    this.failPending(`track worker stopped: ${reason}`);
    for (const resolve of this.waiting.splice(0)) resolve(false);
  }

}

/** A whole track analysed and cut into blocks on the page: the path without a worker. */
function ingestWhole(planes, sampleRate) {
  const frames = planes[0].length;
  const channels = Math.min(2, planes.length);
  const blocks = [];
  const ingest = new TrackIngest({ frames, sampleRate, channels, emit: (index, data) => { blocks[index] = data; } });
  ingest.push(planes, frames);
  return { meta: { frames, rate: sampleRate, channels, whole: true, decoder: 'inline' }, analysis: ingest.finish(), blocks };
}
