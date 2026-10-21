// Copyright (c) 2026 M3DS AI. All rights reserved. See LICENSE.
// Page-side client of the track worker. Jobs (demo render, AudioBuffer ingest, file
// open) are promises of { meta, analysis }; `want`/`close` are fire-and-forget. Jobs
// queue until the worker announces { ready }. Each new worker gets a fresh feed port
// from `connect()`. A job with no progress for its timeout restarts the worker (all
// pending jobs fail, onRestart fires). With no module workers, demos and whole-file
// decodes are processed on the page and `open` rejects as unsupported.
import { renderDemoTrack } from './demo-track.js';
import { TrackIngest } from './library.js';
import { BLOCK_FRAMES } from './blocks.js';

export const STALL_MS = 30000;
const RESTART_LIMIT = 3;

/** No-progress budget: 60 s + 5 s per minute of audio. */
export const jobTimeoutMs = (seconds = 0) => 60000 + 5000 * (seconds / 60);

const unsupportedError = (msg) => Object.assign(new Error(msg), { unsupported: true });
const yieldToPage = () => new Promise((r) => setTimeout(r, 0));

export class TrackLoader {
  constructor(opts = {}) {
    const { url = new URL('./track-worker.js', import.meta.url), connect = () => null, relay = () => {}, log = () => {}, wasm = false, threads = null, onRestart = () => {} } = opts;
    Object.assign(this, { url, connect, relay, log, wasm, threads, onRestart });
    this.worker = null;
    this.state = 'idle'; // idle | starting | ready | inline
    this.waiting = [];
    this.pending = new Map();
    this.nextId = 1;
    this.restarts = 0;
  }

  get mode() {
    return this.state === 'ready' ? 'worker' : this.state === 'inline' ? 'inline' : 'starting';
  }

  start() {
    if (this.state !== 'idle') return;
    if (typeof Worker !== 'function') return this.fallBack('no Worker in this browser');
    let w;
    try { w = new Worker(this.url, { type: 'module' }); } catch (e) { return this.fallBack('worker refused: ' + (e && e.message)); }
    this.worker = w;
    this.state = 'starting';
    w.onmessage = (ev) => this.receive(ev.data);
    w.onerror = (ev) => {
      if (ev && typeof ev.preventDefault === 'function') ev.preventDefault();
      const why = 'worker error: ' + ((ev && ev.message) || 'failed to load');
      // Never loaded → won't next time either; crashed after running → replace (limited).
      if (this.state === 'starting' || this.restarts >= RESTART_LIMIT) this.fallBack(why);
      else this.restart(why);
    };
  }

  whenReady() {
    this.start();
    if (this.state === 'ready' || this.state === 'inline') return Promise.resolve(this.state === 'ready');
    return new Promise((res) => this.waiting.push(res));
  }

  async renderDemo(track, spec) {
    if (await this.whenReady()) return this.job({ type: 'demo', track, spec }, [], jobTimeoutMs(0));
    const rendered = renderDemoTrack(spec);
    return Object.assign(processOnPage(rendered.channels, rendered.sampleRate), { rendered });
  }

  /** Streams a decoded AudioBuffer to the worker one block at a time. */
  async ingestBuffer(track, buffer) {
    const chans = Math.min(2, buffer.numberOfChannels);
    const planes = [];
    for (let c = 0; c < chans; c++) planes.push(buffer.getChannelData(c));
    const frames = buffer.length;
    const rate = buffer.sampleRate;
    if (!(await this.whenReady())) return processOnPage(planes, rate);
    const id = this.nextId++;
    const result = this.expect(id, { type: 'pcm' }, jobTimeoutMs(frames / rate));
    this.worker.postMessage({ type: 'pcm', id, track, frames, rate, channels: chans });
    let n = 0;
    for (let a = 0; a < frames; a += BLOCK_FRAMES, n++) {
      const len = Math.min(BLOCK_FRAMES, frames - a);
      const part = planes.map((p) => p.slice(a, a + len));
      this.worker.postMessage({ type: 'chunk', id, planes: part, count: len }, part.map((p) => p.buffer));
      if (n % 32 === 31) await yieldToPage();
    }
    this.worker.postMessage({ type: 'end', id, rate });
    return result;
  }

  async open(track, file, { analyse = true, meta = null, onProgress = () => {} } = {}) {
    if (!(await this.whenReady())) throw unsupportedError('unsupported: no track worker');
    return this.job({ type: 'open', track, file, analyse, meta }, [], STALL_MS, onProgress);
  }

  useRelay() {
    if (this.state === 'ready') this.worker.postMessage({ type: 'relay' });
    else this.relayWanted = true;
  }

  want(track, blocks) { if (this.state === 'ready') this.worker.postMessage({ type: 'want', track, blocks }); }

  close(track) { if (this.state === 'ready') this.worker.postMessage({ type: 'close', track }); }

  job(message, transfer, timeoutMs, onProgress) {
    const id = this.nextId++;
    const p = this.expect(id, message, timeoutMs, onProgress);
    this.worker.postMessage(Object.assign({}, message, { id }), transfer);
    return p;
  }

  expect(id, message, timeoutMs, onProgress = null) {
    return new Promise((resolve, reject) => {
      const entry = { message, resolve, reject, onProgress, timeoutMs, started: performance.now(), timer: null };
      entry.timer = setTimeout(() => this.stalled(id), timeoutMs);
      this.pending.set(id, entry);
    });
  }

  receive(data) {
    if (data && data.ready) {
      this.state = 'ready';
      const feed = this.relayWanted ? null : this.connect();
      this.worker.postMessage({ type: 'init', feed, wasm: this.wasm, threads: this.threads }, feed ? [feed] : []);
      this.waiting.splice(0).forEach((res) => res(true));
      return;
    }
    if (data && data.type === 'relay') return this.relay(data.message);
    if (data && data.type === 'stream-error') return this.log('error', 'tracks.stream', { track: data.track, error: data.error });
    const entry = this.pending.get(data.id);
    if (!entry) return;
    clearTimeout(entry.timer);
    if (data.progress !== undefined) {
      entry.timer = setTimeout(() => this.stalled(data.id), entry.timeoutMs);
      if (entry.onProgress) entry.onProgress(data.progress);
      return;
    }
    this.pending.delete(data.id);
    if (data.error) {
      entry.reject(Object.assign(new Error(data.error), { unsupported: data.unsupported, probe: data.probe }));
      return;
    }
    const waited = performance.now() - entry.started - data.ms;
    this.log('info', 'tracks.job', { kind: entry.message.type, ms: Math.round(data.ms), waitedMs: Math.round(waited) });
    entry.resolve(data);
  }

  stalled(id) {
    const entry = this.pending.get(id);
    if (!entry) return;
    this.log('error', 'tracks.timeout', { kind: entry.message.type, ms: Math.round(performance.now() - entry.started) });
    this.restart('timed out');
  }

  restart(reason) {
    this.restarts++;
    this.dropWorker();
    this.state = 'idle';
    this.rejectAll('track worker stopped: ' + reason);
    this.onRestart();
  }

  dropWorker() { if (this.worker) this.worker.terminate(); this.worker = null; }

  rejectAll(reason) {
    this.pending.forEach((e) => { clearTimeout(e.timer); e.reject(new Error(reason)); });
    this.pending.clear();
  }

  fallBack(reason) {
    const level = this.state === 'ready' ? 'error' : 'warn';
    this.state = 'inline';
    this.log(level, 'tracks.fallback', { reason });
    this.dropWorker();
    this.rejectAll('track worker stopped: ' + reason);
    this.waiting.splice(0).forEach((res) => res(false));
  }
}

function processOnPage(planes, sampleRate) {
  const frames = planes[0].length;
  const channels = Math.min(2, planes.length);
  const blocks = [];
  const ingest = new TrackIngest({ frames, sampleRate, channels, emit: (i, d) => { blocks[i] = d; } });
  ingest.push(planes, frames);
  return { meta: { frames, rate: sampleRate, channels, whole: true, decoder: 'inline' }, analysis: ingest.finish(), blocks };
}
