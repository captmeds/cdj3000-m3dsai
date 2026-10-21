// Portions (c) Dinkum, MIT, see THIRD-PARTY-NOTICES.md. Other parts Copyright (c) 2026 M3DS AI. All rights reserved. See LICENSE.
import { BLOCK_FRAMES, BlockWriter, blockCount, heldWhole, wantedBlocks } from './blocks.js';
import { TrackIngest, mergeAnalysis } from './library.js';
import { renderDemoTrack } from './demo-track.js';
import { openSource, prepareDecoder } from './sources.js';
import { HelperPool, decodeSegment, partTransfer, planSegments, runSegments } from './segments.js';

/**
 * The track worker: everything about a track that is not playing it, off the page's
 * thread. It opens files, decodes them, analyses them, and keeps the deck worklet
 * supplied with the 16-bit blocks it plays (`src/audio/blocks.js`).
 *
 * Blocks go to the worklet over `feed`, a MessagePort whose other end the worklet
 * holds, so decoded audio never crosses the page's thread. Every message about a
 * track's blocks — the blocks, a `drop`, a `forget` — goes the same way, and a port
 * delivers in order, so a drop can never overtake the block it drops.
 *
 * Jobs from the client (`src/audio/track-loader.js`) carry an `id`, answered by a
 * message with the same `id`:
 *   demo  { track, spec }                  render a demo track; all its blocks are sent
 *   pcm   { track, frames, rate, channels } then `chunk { planes, count }` messages,
 *         then `end`: samples the page decoded itself, analysed and sent whole
 *   open  { track, file, analyse }         open a file; with `analyse` decode all of
 *         it once for the analysis, sending the blocks a deck will want first
 * and answers are `{ id, meta, analysis }`, `{ id, progress }` while an open runs, or
 * `{ id, error, unsupported }`. Two messages need no answer: `want { track, blocks }`
 * sets which blocks of an open file the worklet should hold, and `close { track }`
 * forgets a track and closes its file.
 *
 * The first pass over a file is split across threads (`src/audio/segments.js`): this
 * worker starts helper workers of its own — this same module — and each takes a
 * `segment` job, answered to this worker, not the page.
 */

/**
 * How long the worker waits for the worklet to answer its feed port's `ping` before it
 * sends blocks through the page instead. The worklet only gets its end once the audio
 * graph is built, which on a slow phone is a second or two after the worker starts.
 */
const FEED_CONFIRM_MS = 4000;

let feed = null;      // the port to the worklet, once the worklet has answered on it
let relay = false;    // blocks go through the page, the port having gone unanswered
const held = [];      // messages waiting for one or the other
let wasm = false;
/** Open files by track id. */
const streams = new Map();
/** Jobs of the whole-file decode path that are still receiving chunks. */
const ingests = new Map();
/** The helpers the first pass shares out to. A helper has one too, and never starts it. */
const pool = new HelperPool({ url: new URL(import.meta.url) });

/**
 * A message for the worklet's block store. It goes straight to the worklet over the
 * feed port once that port has proved it works; a browser that would not hand the
 * port to the worklet, or dropped it on the way, gets its blocks through the page
 * (`relay`), a transfer of the same buffers, one more hop and no copy. Until one or
 * the other is settled, messages wait here, in order.
 */
function send(message, transfer = []) {
  if (relay) self.postMessage({ type: 'relay', message }, transfer);
  else if (feed) feed.postMessage(message, transfer);
  else held.push([message, transfer]);
}

function flush() {
  for (const [message, transfer] of held.splice(0)) send(message, transfer);
}

/** Try the port the page handed over: a `ping`, and the port is used once it is answered. */
function tryFeed(port) {
  if (!port) {
    useRelay();
    return;
  }
  port.onmessage = ({ data }) => {
    if (data.type !== 'pong' || feed || relay) return;
    feed = port;
    flush();
  };
  port.postMessage({ type: 'ping' });
  setTimeout(() => { if (!feed) useRelay(); }, FEED_CONFIRM_MS);
}

function useRelay() {
  relay = true;
  flush();
}
const reply = (message, transfer = []) => self.postMessage(message, transfer);
const failure = (id, error) => reply({ id, error: String((error && error.message) || error), unsupported: Boolean(error && error.unsupported), probe: (error && error.probe) || null });

/** Send finished blocks of a track that is held whole, as they are made. */
const sendBlock = (track) => (index, data) => send({ type: 'blocks', id: track, first: index, list: [data] }, [data.buffer]);

/**
 * One open file: its source, the blocks the worklet has been sent, and the blocks it
 * should have. `fill` decodes what is wanted and missing, most urgent first. A decode
 * (`cursor`) always stops on a block boundary, holding whatever of the last chunk it
 * did not use, so when the next block a playing deck wants is the one after the last
 * it got, the same decode carries on; anywhere else it starts afresh from there.
 */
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
    this.ready = false; // set once the first pass (if any) is over
  }

  setWant(blocks) {
    this.want = blocks;
    this.wanted = new Set(blocks);
    const drop = [...this.posted].filter((index) => !this.wanted.has(index));
    if (drop.length > 0) {
      for (const index of drop) this.posted.delete(index);
      send({ type: 'drop', id: this.track, blocks: drop });
    }
    if (this.ready) this.fill();
  }

  post(index, data) {
    if (this.closed || !this.wanted.has(index) || this.posted.has(index)) return;
    this.posted.add(index);
    send({ type: 'blocks', id: this.track, first: index, list: [data] }, [data.buffer]);
  }

  nextMissing() {
    for (const index of this.want) if (!this.posted.has(index)) return index;
    return undefined;
  }

  async fill() {
    if (this.filling || this.closed) return;
    this.filling = true;
    try {
      for (let index = this.nextMissing(); index !== undefined && !this.closed; index = this.nextMissing()) {
        await this.run(index);
      }
    } catch (error) {
      if (!this.closed) reply({ type: 'stream-error', track: this.track, error: String((error && error.message) || error) });
      this.cursor = null;
    } finally {
      this.filling = false;
      if (this.closed) this.release();
    }
  }

  /** Decode from block `index` on, for as long as each next block is the one most wanted. */
  async run(index) {
    if (!this.cursor || this.cursor.writer.next !== index * BLOCK_FRAMES) {
      this.endCursor();
      const writer = new BlockWriter(this.meta.channels, this.meta.frames, (at, data) => this.post(at, data), (at) => this.wanted.has(at) && !this.posted.has(at));
      writer.seek(index);
      this.cursor = { writer, iterator: this.source.chunks(index * BLOCK_FRAMES)[Symbol.asyncIterator](), pending: null };
    }
    const cursor = this.cursor;
    const { writer } = cursor;
    while (!this.closed && this.nextMissing() === writer.index) {
      // One whole block, then the plan is looked at again.
      const end = Math.min(this.meta.frames, (writer.index + 1) * BLOCK_FRAMES);
      while (writer.next < end) {
        if (!cursor.pending) {
          const { value, done } = await cursor.iterator.next();
          if (this.closed) return;
          if (done) {
            this.ended(writer);
            return;
          }
          cursor.pending = { planes: value.planes, count: value.count, offset: 0 };
        }
        const chunk = cursor.pending;
        const take = Math.min(end - writer.next, chunk.count - chunk.offset);
        writer.write(chunk.planes, take, chunk.offset);
        chunk.offset += take;
        // The rest of the chunk waits for the next block: a source reuses its buffers only
        // when it is asked for the next chunk, so holding this one is safe.
        if (chunk.offset >= chunk.count) cursor.pending = null;
      }
      if (writer.next >= this.meta.frames) {
        this.ended(writer);
        return;
      }
    }
  }

  /** The decode reached the end of the file: anything wanted past it is silence. */
  ended(writer) {
    writer.end();
    this.endCursor();
    // A decode that ends before the length the header gave leaves blocks nobody can
    // decode; sent as silence, they are never asked for again.
    for (let rest = writer.index; rest < this.count; rest += 1) {
      if (this.wanted.has(rest) && !this.posted.has(rest)) this.post(rest, new Int16Array(BLOCK_FRAMES * this.meta.channels));
    }
  }

  endCursor() {
    if (this.cursor) this.cursor.iterator.return().catch(() => {});
    this.cursor = null;
  }

  close() {
    this.closed = true;
    if (!this.filling) this.release();
  }

  release() {
    this.endCursor();
    try {
      this.source.close();
    } catch { /* a source already gone */ }
  }
}

async function open({ id, track, file, analyse, meta: known }) {
  // A track opened again (after a close, or in a worker started after one that died)
  // may still have blocks in the worklet from before; they are forgotten first, so
  // every block the worklet holds is one this stream knows it sent.
  send({ type: 'forget', id: track });
  // A first pass is likely to be split: the helpers start while the header is read.
  if (analyse) pool.warm();
  const source = await openSource(file, { wasm, known });
  if (!(source.frames > 0)) {
    source.close();
    throw new Error('no audio samples in the file');
  }
  const stream = new Stream(track, source);
  streams.get(track)?.close();
  streams.set(track, stream);
  const meta = {
    ...stream.meta,
    container: source.container,
    codec: source.codec,
    decoder: source.decoder,
    whole: heldWhole(source.frames, source.channels),
  };
  let analysis = null;
  if (analyse) {
    // The one full decode: it analyses every frame, and sends on the way the blocks a
    // deck on this track will want first — all of them for a track held whole. It runs
    // in segments on as many threads as the pool gives (`src/audio/segments.js`).
    stream.setWant(wantedBlocks(stream.meta, [{ position: 0, reverse: false, points: [] }]));
    const segments = planSegments(source.frames, source.rate, 1 + pool.size, source.seekable);
    if (segments.length > 1 && source.demuxer) pool.prepare({ codec: source.codec, wasm: source.decoder === 'wasm' });
    const done = segments.map(() => 0);
    let reported = 0;
    const progress = (index, frames) => {
      done[index] = frames;
      const now = performance.now();
      if (now - reported < 100) return;
      reported = now;
      reply({ id, progress: done.reduce((sum, frames) => sum + frames, 0) / source.frames });
    };
    const post = (index, data) => stream.post(index, data);
    const parts = await runSegments(segments, {
      pool,
      local: (segment) => decodeSegment({
        source,
        from: segment.from,
        to: segment.to,
        keep: (index) => stream.wanted.has(index),
        emit: post,
        onProgress: (frames) => progress(segment.index, frames),
      }),
      remote: (helper, segment) => pool.run(helper, {
        file,
        // The helper opens the file itself, with the length this one measured and the
        // decoder this one chose, so every segment is read the same way.
        known: { frames: source.frames },
        wasm: source.decoder === 'wasm',
        from: segment.from,
        to: segment.to,
        keep: [...stream.wanted].filter((index) => index * BLOCK_FRAMES >= segment.from && index * BLOCK_FRAMES < segment.to),
      }, { onBlock: post, onProgress: (frames) => progress(segment.index, frames) }),
    });
    if (stream.closed) throw new Error('closed while loading');
    analysis = mergeAnalysis(parts, { frames: source.frames, sampleRate: source.rate });
    meta.segments = segments.length;
  }
  stream.ready = true;
  stream.fill();
  return { meta, analysis };
}

/** A helper's job: one segment of a file, its blocks and its part sent to the worker that asked. */
async function segment(data) {
  const answer = (message, transfer = []) => self.postMessage({ ...message, job: data.job }, transfer);
  let source = null;
  try {
    source = await openSource(data.file, { wasm: data.wasm, known: data.known });
    const keep = new Set(data.keep);
    const part = await decodeSegment({
      source,
      from: data.from,
      to: data.to,
      keep: (index) => keep.has(index),
      emit: (index, block) => answer({ type: 'block', index, data: block }, [block.buffer]),
      onProgress: (frames) => answer({ type: 'progress', frames }),
    });
    answer({ type: 'done', part }, partTransfer(part));
  } catch (error) {
    answer({ type: 'error', error: String((error && error.message) || error), unsupported: Boolean(error && error.unsupported) });
  } finally {
    if (source) source.close();
  }
}

function demo({ track, spec }) {
  const rendered = renderDemoTrack(spec);
  const frames = rendered.channels[0].length;
  const channels = Math.min(2, rendered.channels.length);
  const ingest = new TrackIngest({ frames, sampleRate: rendered.sampleRate, channels, emit: sendBlock(track) });
  ingest.push(rendered.channels, frames);
  const about = { ...rendered };
  delete about.channels; // the samples went to the worklet as blocks
  return { meta: { frames, rate: rendered.sampleRate, channels, whole: true, decoder: 'demo' }, analysis: ingest.finish(), rendered: about };
}

async function handle(data) {
  const { id, type } = data;
  const started = performance.now();
  try {
    let result;
    if (type === 'demo') result = demo(data);
    else if (type === 'open') result = await open(data);
    else if (type === 'pcm') {
      ingests.set(id, new TrackIngest({ frames: data.frames, sampleRate: data.rate, channels: data.channels, emit: sendBlock(data.track) }));
      return;
    } else if (type === 'chunk') {
      ingests.get(id)?.push(data.planes, data.count);
      return;
    } else if (type === 'end') {
      const ingest = ingests.get(id);
      ingests.delete(id);
      result = { meta: { frames: ingest.frames, rate: data.rate, channels: ingest.channels, whole: true, decoder: 'decodeAudioData' }, analysis: ingest.finish() };
    } else return;
    reply({ id, ...result, ms: performance.now() - started });
  } catch (error) {
    if (type === 'open') streams.get(data.track)?.close();
    failure(id, error);
  }
}

self.onmessage = ({ data }) => {
  switch (data.type) {
    case 'init':
      tryFeed(data.feed);
      wasm = Boolean(data.wasm);
      if (Number.isInteger(data.threads) && data.threads > 0) pool.size = Math.min(pool.size, data.threads - 1);
      break;
    case 'want': {
      const stream = streams.get(data.track);
      if (stream) stream.setWant(data.blocks);
      break;
    }
    case 'segment':
      segment(data);
      break;
    case 'relay':
      useRelay();
      break;
    case 'prepare':
      prepareDecoder(data).catch(() => {}); // the segment will try again, and say why
      break;
    case 'close': {
      const stream = streams.get(data.track);
      streams.delete(data.track);
      if (stream) stream.close();
      send({ type: 'forget', id: data.track });
      break;
    }
    default:
      handle(data);
  }
};

self.postMessage({ ready: true });
