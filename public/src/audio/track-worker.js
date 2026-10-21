// Copyright (c) 2026 M3DS AI. All rights reserved. See LICENSE.
// Track worker: opens, decodes and analyses tracks off the page thread and keeps the
// deck worklet supplied with 16-bit blocks over a dedicated MessagePort ("feed"); if
// the port is not confirmed in time, messages are relayed through the page instead.
// Client jobs (see track-loader.js), each answered by { id, ... }:
//   demo {track, spec} · pcm {track, frames, rate, channels} + chunk* + end · open {track, file, analyse, meta}
// Unanswered: want {track, blocks}, close {track}. Helper copies of this module run
// `segment` jobs for the parallel first pass (segments.js).
import { BLOCK_FRAMES, BlockWriter, blockCount, heldWhole, wantedBlocks } from './blocks.js';
import { TrackIngest, mergeAnalysis } from './library.js';
import { renderDemoTrack } from './demo-track.js';
import { openSource, prepareDecoder } from './sources.js';
import { HelperPool, decodeSegment, partTransfer, planSegments, runSegments } from './segments.js';

const FEED_CONFIRM_MS = 4000;

const out = { port: null, relay: false, queue: [] };
let forceWasm = false;
const streams = new Map(); // track id → Stream
const ingests = new Map(); // job id → TrackIngest (page-decoded PCM)
const pool = new HelperPool({ url: new URL(import.meta.url) });

const errText = (e) => String((e && e.message) || e);

function toWorklet(msg, transfer = []) {
  if (out.relay) self.postMessage({ type: 'relay', message: msg }, transfer);
  else if (out.port) out.port.postMessage(msg, transfer);
  else out.queue.push([msg, transfer]);
}
function drainQueue() { out.queue.splice(0).forEach(([m, t]) => toWorklet(m, t)); }
function switchToRelay() { out.relay = true; drainQueue(); }
function offerPort(port) {
  if (!port) return switchToRelay();
  port.onmessage = (e) => {
    if (e.data.type === 'pong' && !out.port && !out.relay) { out.port = port; drainQueue(); }
  };
  port.postMessage({ type: 'ping' });
  setTimeout(() => { if (!out.port) switchToRelay(); }, FEED_CONFIRM_MS);
}

const answer = (msg, transfer = []) => self.postMessage(msg, transfer);
const answerError = (id, e) => answer({ id, error: errText(e), unsupported: !!(e && e.unsupported), probe: (e && e.probe) || null });
const blockSender = (track) => (i, data) => toWorklet({ type: 'blocks', id: track, first: i, list: [data] }, [data.buffer]);

// An open file: keeps the worklet holding exactly the wanted blocks, decoding missing
// ones in priority order. A running decode continues while the next wanted block is
// the one right after it; otherwise it restarts at the wanted block.
class Stream {
  constructor(track, source) {
    this.track = track;
    this.source = source;
    this.meta = { frames: source.frames, rate: source.rate, channels: source.channels };
    this.count = blockCount(source.frames);
    this.want = [];
    this.wanted = new Set();
    this.posted = new Set();
    this.cursor = null;
    this.filling = false;
    this.closed = false;
    this.ready = false;
  }

  setWant(list) {
    this.want = list;
    this.wanted = new Set(list);
    const gone = [];
    this.posted.forEach((i) => { if (!this.wanted.has(i)) gone.push(i); });
    if (gone.length) {
      gone.forEach((i) => this.posted.delete(i));
      toWorklet({ type: 'drop', id: this.track, blocks: gone });
    }
    if (this.ready) this.fill();
  }

  post(i, data) {
    if (this.closed || this.posted.has(i) || !this.wanted.has(i)) return;
    this.posted.add(i);
    toWorklet({ type: 'blocks', id: this.track, first: i, list: [data] }, [data.buffer]);
  }

  firstMissing() { return this.want.find((i) => !this.posted.has(i)); }

  async fill() {
    if (this.closed || this.filling) return;
    this.filling = true;
    try {
      let i;
      while (!this.closed && (i = this.firstMissing()) !== undefined) await this.decodeFrom(i);
    } catch (e) {
      if (!this.closed) answer({ type: 'stream-error', track: this.track, error: errText(e) });
      this.cursor = null;
    } finally {
      this.filling = false;
      if (this.closed) this.release();
    }
  }

  openCursor(i) {
    this.stopCursor();
    const w = new BlockWriter(this.meta.channels, this.meta.frames, (k, d) => this.post(k, d), (k) => this.wanted.has(k) && !this.posted.has(k));
    w.seek(i);
    this.cursor = { w, it: this.source.chunks(i * BLOCK_FRAMES)[Symbol.asyncIterator](), left: null };
  }

  async decodeFrom(i) {
    if (!this.cursor || this.cursor.w.next !== i * BLOCK_FRAMES) this.openCursor(i);
    const cur = this.cursor;
    const w = cur.w;
    const total = this.meta.frames;
    while (!this.closed && this.firstMissing() === w.index) {
      const stop = Math.min(total, BLOCK_FRAMES * (w.index + 1));
      while (w.next < stop) {
        if (!cur.left) {
          const r = await cur.it.next();
          if (this.closed) return;
          if (r.done) return this.reachedEnd(w);
          cur.left = { planes: r.value.planes, count: r.value.count, used: 0 };
        }
        const c = cur.left;
        const n = Math.min(stop - w.next, c.count - c.used);
        w.write(c.planes, n, c.used);
        c.used += n;
        if (c.used >= c.count) cur.left = null; // safe: sources reuse buffers only on next()
      }
      if (w.next >= total) return this.reachedEnd(w);
    }
  }

  // Decode ended (possibly short of the header length): wanted blocks beyond → silence.
  reachedEnd(w) {
    w.end();
    this.stopCursor();
    for (let k = w.index; k < this.count; k++) {
      if (this.wanted.has(k) && !this.posted.has(k)) this.post(k, new Int16Array(this.meta.channels * BLOCK_FRAMES));
    }
  }

  stopCursor() {
    if (this.cursor) this.cursor.it.return().catch(() => {});
    this.cursor = null;
  }

  close() { this.closed = true; if (!this.filling) this.release(); }

  release() {
    this.stopCursor();
    try { this.source.close(); } catch (_) { /* already closed */ }
  }
}

async function openJob({ id, track, file, analyse, meta: known }) {
  toWorklet({ type: 'forget', id: track }); // worklet must hold only blocks this stream sent
  if (analyse) pool.warm();
  const source = await openSource(file, { wasm: forceWasm, known });
  if (!(source.frames > 0)) { source.close(); throw new Error('no audio samples in the file'); }
  const stream = new Stream(track, source);
  const prev = streams.get(track);
  if (prev) prev.close();
  streams.set(track, stream);
  const meta = Object.assign({}, stream.meta, { container: source.container, codec: source.codec, decoder: source.decoder, whole: heldWhole(source.frames, source.channels) });
  let analysis = null;
  if (analyse) {
    stream.setWant(wantedBlocks(stream.meta, [{ position: 0, reverse: false, points: [] }]));
    const plan = planSegments(source.frames, source.rate, pool.size + 1, source.seekable);
    const useWasm = source.decoder === 'wasm';
    if (plan.length > 1 && source.demuxer) pool.prepare({ codec: source.codec, wasm: useWasm });
    const progress = new Array(plan.length).fill(0);
    let lastSent = 0;
    const report = (k, frames) => {
      progress[k] = frames;
      const t = performance.now();
      if (t - lastSent < 100) return;
      lastSent = t;
      answer({ id, progress: progress.reduce((a, b) => a + b, 0) / source.frames });
    };
    const deliver = (k, d) => stream.post(k, d);
    const parts = await runSegments(plan, {
      pool,
      local: (s) => decodeSegment({ source, from: s.from, to: s.to, keep: (k) => stream.wanted.has(k), emit: deliver, onProgress: (f) => report(s.index, f) }),
      remote: (h, s) => {
        const keep = [];
        stream.wanted.forEach((k) => { const at = k * BLOCK_FRAMES; if (at >= s.from && at < s.to) keep.push(k); });
        // Helper reopens the file with our measured length and decoder choice.
        return pool.run(h, { file, known: { frames: source.frames }, wasm: useWasm, from: s.from, to: s.to, keep }, { onBlock: deliver, onProgress: (f) => report(s.index, f) });
      },
    });
    if (stream.closed) throw new Error('closed while loading');
    analysis = mergeAnalysis(parts, { frames: source.frames, sampleRate: source.rate });
    meta.segments = plan.length;
  }
  stream.ready = true;
  stream.fill();
  return { meta, analysis };
}

// Helper side: decode one segment, stream its blocks + progress, then its analysis part.
async function segmentJob(msg) {
  const say = (m, t = []) => self.postMessage(Object.assign({}, m, { job: msg.job }), t);
  let src = null;
  try {
    src = await openSource(msg.file, { wasm: msg.wasm, known: msg.known });
    const keep = new Set(msg.keep);
    const part = await decodeSegment({
      source: src, from: msg.from, to: msg.to,
      keep: (k) => keep.has(k),
      emit: (k, b) => say({ type: 'block', index: k, data: b }, [b.buffer]),
      onProgress: (f) => say({ type: 'progress', frames: f }),
    });
    say({ type: 'done', part }, partTransfer(part));
  } catch (e) {
    say({ type: 'error', error: errText(e), unsupported: !!(e && e.unsupported) });
  } finally {
    if (src) src.close();
  }
}

function demoJob({ track, spec }) {
  const r = renderDemoTrack(spec);
  const frames = r.channels[0].length;
  const channels = Math.min(2, r.channels.length);
  const ingest = new TrackIngest({ frames, sampleRate: r.sampleRate, channels, emit: blockSender(track) });
  ingest.push(r.channels, frames);
  const { channels: _samples, ...rendered } = r; // samples went to the worklet
  return { meta: { frames, rate: r.sampleRate, channels, whole: true, decoder: 'demo' }, analysis: ingest.finish(), rendered };
}

async function job(msg) {
  const t0 = performance.now();
  let result;
  try {
    switch (msg.type) {
      case 'demo': result = demoJob(msg); break;
      case 'open': result = await openJob(msg); break;
      case 'pcm':
        ingests.set(msg.id, new TrackIngest({ frames: msg.frames, sampleRate: msg.rate, channels: msg.channels, emit: blockSender(msg.track) }));
        return;
      case 'chunk': {
        const ing = ingests.get(msg.id);
        if (ing) ing.push(msg.planes, msg.count);
        return;
      }
      case 'end': {
        const ing = ingests.get(msg.id);
        ingests.delete(msg.id);
        result = { meta: { frames: ing.frames, rate: msg.rate, channels: ing.channels, whole: true, decoder: 'decodeAudioData' }, analysis: ing.finish() };
        break;
      }
      default: return;
    }
    answer(Object.assign({ id: msg.id }, result, { ms: performance.now() - t0 }));
  } catch (e) {
    if (msg.type === 'open') { const s = streams.get(msg.track); if (s) s.close(); }
    answerError(msg.id, e);
  }
}

self.onmessage = (ev) => {
  const msg = ev.data;
  if (msg.type === 'init') {
    offerPort(msg.feed);
    forceWasm = !!msg.wasm;
    if (Number.isInteger(msg.threads) && msg.threads > 0) pool.size = Math.min(pool.size, msg.threads - 1);
  } else if (msg.type === 'want') {
    const s = streams.get(msg.track);
    if (s) s.setWant(msg.blocks);
  } else if (msg.type === 'segment') {
    segmentJob(msg);
  } else if (msg.type === 'relay') {
    switchToRelay();
  } else if (msg.type === 'prepare') {
    prepareDecoder(msg).catch(() => {}); // segment retries and reports
  } else if (msg.type === 'close') {
    const s = streams.get(msg.track);
    streams.delete(msg.track);
    if (s) s.close();
    toWorklet({ type: 'forget', id: msg.track });
  } else {
    job(msg);
  }
};

self.postMessage({ ready: true });
