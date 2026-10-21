// Copyright (c) 2026 M3DS AI. All rights reserved. See LICENSE.
// Track sources: a file opened for PCM reading from any frame. Common shape:
//   frames, rate, channels (≤2), container, codec, decoder, demuxer,
//   chunks(from) → async iterator of { start, count, planes } contiguous to the end.
// PcmSource reads WAV/AIFF bytes directly. CodecSource demuxes with Mediabunny and
// decodes with WebCodecs where available, else with the vendored WASM mpg123/libFLAC
// builds (older Safari). Unreadable files throw `unsupported` → whole-file fallback.
import { BLOCK_FRAMES } from './blocks.js';
import { readPcmLayout, pcmRange, pcmToFloat, id3v2Length, readMp3Gapless, MP3_DECODER_DELAY } from './file-headers.js';

const PREROLL_SECONDS = 0.25; // decoded and discarded before a mid-track start
// Codecs measured sample-exact when decoding starts mid-stream. Vorbis/Opus prime on
// their first packet and stamp output early, so they always decode from the top.
const SEEKABLE = new Set(['mp3', 'flac', 'aac', 'alac']);
const JITTER_FRAMES = 2; // timestamp rounding tolerance

const vendor = (p) => new URL('../../vendor/' + p, import.meta.url).href;
const MEDIABUNNY = vendor('mediabunny-1.56.2/mediabunny.min.mjs');
const WASM = {
  mp3: { url: vendor('mpg123-decoder-1.0.3/mpg123-decoder.min.js'), global: 'mpg123-decoder', name: 'MPEGDecoder' },
  flac: { url: vendor('flac-decoder-0.2.11/flac-decoder.min.js'), global: 'flac-decoder', name: 'FLACDecoder' },
};

export function unsupported(reason) {
  return Object.assign(new Error('unsupported: ' + reason), { unsupported: true });
}

const sliceBytes = async (file, a, b) => new Uint8Array(await file.slice(a, b).arrayBuffer());

export async function openSource(file, options = {}) {
  const pcm = await PcmSource.open(file);
  return pcm || CodecSource.open(file, options);
}

export class PcmSource {
  static async open(file) {
    const layout = await readPcmLayout((o, n) => sliceBytes(file, o, o + n), file.size);
    if (!layout || layout.frames <= 0) return null;
    return new PcmSource(file, layout);
  }

  constructor(file, layout) {
    this.file = file;
    this.layout = layout;
    this.frames = layout.frames;
    this.rate = layout.sampleRate;
    this.channels = layout.channels > 2 ? 2 : layout.channels;
    this.container = layout.container;
    this.codec = 'pcm-' + layout.encoding + layout.bits;
    this.decoder = 'pcm';
    this.demuxer = null;
  }

  async *chunks(from) {
    for (let f = from > 0 ? from : 0; f < this.frames; f += BLOCK_FRAMES) {
      const r = pcmRange(this.layout, f, BLOCK_FRAMES);
      const raw = await sliceBytes(this.file, r.offset, r.offset + r.length);
      yield { start: f, count: r.frames, planes: pcmToFloat(this.layout, raw, r.frames) };
    }
  }

  close() {}
}

let mbPromise = null;
const mediabunny = () => mbPromise || (mbPromise = import(MEDIABUNNY));
const webCodecsOk = new Map(); // codec → boolean, per worker
const wasmClasses = new Map(); // codec → Promise<DecoderClass>

function wasmClass(codec) {
  let p = wasmClasses.get(codec);
  if (!p) {
    const w = WASM[codec];
    p = import(w.url).then(() => globalThis[w.global][w.name]); // UMD bundle sets a global
    wasmClasses.set(codec, p);
  }
  return p;
}

/** Warm up Mediabunny (and the WASM decoder when it will be used) ahead of a job. */
export async function prepareDecoder({ codec, wasm = false }) {
  await mediabunny();
  if (!wasm || !WASM[codec]) return;
  const D = await wasmClass(codec);
  const d = new D();
  await d.ready;
  d.free();
}

async function safe(fn) {
  try { return await fn(); } catch (_) { return null; }
}

async function pickDecoder(track, codec, forceWasm) {
  if (!codec) return null;
  if (codec.startsWith('pcm-')) return (await track.canDecode()) ? 'pcm' : null;
  if (!WASM[codec]) return (await track.canDecode()) ? 'webcodecs' : null;
  if (!forceWasm) {
    if (!webCodecsOk.has(codec)) {
      let yes = false;
      try {
        const cfg = await track.getDecoderConfig();
        yes = typeof AudioDecoder === 'function' && !!cfg && (await AudioDecoder.isConfigSupported(cfg)).supported === true;
      } catch (_) { yes = false; }
      webCodecsOk.set(codec, yes);
    }
    if (webCodecsOk.get(codec)) return 'webcodecs';
  }
  await wasmClass(codec);
  return 'wasm';
}

export class CodecSource {
  /** `wasm: true` forces the WASM MP3/FLAC path; `known` reuses a previous length. */
  static async open(file, { wasm = false, known = null } = {}) {
    const mb = await mediabunny();
    const input = new mb.Input({ formats: mb.ALL_FORMATS, source: new mb.BlobSource(file) });
    try {
      let track;
      try { track = await input.getPrimaryAudioTrack(); } catch (e) { throw unsupported('container (' + ((e && e.message) || e) + ')'); }
      if (!track) throw unsupported('no audio track');
      const codec = await track.getCodec();
      const decoder = await pickDecoder(track, codec, wasm);
      if (!decoder) {
        const err = unsupported('codec ' + (codec || 'unknown'));
        err.probe = {
          rate: await safe(() => track.getSampleRate()),
          channels: await safe(() => track.getNumberOfChannels()),
          seconds: await safe(() => track.computeDuration()),
        };
        throw err;
      }
      const fmt = await input.getFormat();
      const src = new CodecSource(input, track, {
        codec, decoder,
        container: fmt ? fmt.name : 'unknown',
        rate: await track.getSampleRate(),
        channels: Math.min(2, await track.getNumberOfChannels()),
      });
      await src.measure(mb, file, known);
      return src;
    } catch (e) {
      input.dispose();
      throw e;
    }
  }

  constructor(input, track, { codec, decoder, container, rate, channels }) {
    Object.assign(this, { input, track, codec, decoder, container, rate, channels });
    this.demuxer = 'mediabunny';
    this.trim = 0;
    this.frames = 0;
    this.mb = null;
    this.seekable = SEEKABLE.has(codec) || codec.startsWith('pcm-');
  }

  /** Length in frames; for MP3 also the leading trim (encoder delay + 529). */
  async measure(mb, file, known) {
    this.mb = mb;
    let gl = null;
    if (this.codec === 'mp3') {
      const skip = id3v2Length(await sliceBytes(file, 0, 10));
      gl = readMp3Gapless(await sliceBytes(file, skip, skip + 8192));
      if (gl && gl.delay === null) gl = null;
      if (gl) this.trim = MP3_DECODER_DELAY + gl.delay;
    }
    if (known && known.frames > 0) { this.frames = known.frames; return; }
    if (gl && gl.frames) { this.frames = Math.max(0, gl.samplesPerFrame * gl.frames - gl.delay - gl.padding); return; }
    const t0 = await this.track.getFirstTimestamp();
    const t1 = await this.track.computeDuration();
    let n = Math.round(this.rate * (t1 - Math.min(t0, 0)));
    if (gl) n -= gl.delay + gl.padding;
    this.frames = n > 0 ? n : 0;
  }

  async *chunks(from) {
    let want = from > 0 ? from : 0;
    const seekTo = this.seekable ? Math.max(0, (want + this.trim) / this.rate - PREROLL_SECONDS) : 0;
    for await (const d of this.decoded(seekTo)) {
      let at = Math.round(d.timestamp * this.rate) - this.trim;
      if (Math.abs(at - want) <= JITTER_FRAMES) at = want;
      if (at + d.count <= want) continue; // pre-roll / warm-up output
      if (at > want) {
        // stream gap → silence keeps later frames in place
        const n = Math.min(at - want, this.frames - want);
        const zero = new Float32Array(n);
        const planes = [];
        for (let c = 0; c < this.channels; c++) planes.push(zero);
        yield { start: want, count: n, planes };
        want += n;
      }
      const off = want - at;
      const n = Math.min(d.count - off, this.frames - want);
      if (n <= 0) break;
      yield { start: want, count: n, planes: d.planes.map((p) => p.subarray(off, off + n)) };
      want += n;
      if (want >= this.frames) break;
    }
  }

  /** Raw decoded output from `start` seconds: { timestamp, count, planes }. */
  async *decoded(start) {
    const mb = this.mb;
    if (this.decoder === 'wasm') { yield* this.decodedWasm(mb, start); return; }
    let buf = [];
    for await (const s of new mb.AudioSampleSink(this.track).samples(start)) {
      try {
        const n = s.numberOfFrames;
        if (!buf.length || buf[0].length < n) buf = Array.from({ length: this.channels }, () => new Float32Array(n));
        for (let c = 0; c < this.channels; c++) s.copyTo(buf[c], { planeIndex: Math.min(c, s.numberOfChannels - 1), format: 'f32-planar' });
        yield { timestamp: s.timestamp, count: n, planes: n === buf[0].length ? buf : buf.map((p) => p.subarray(0, n)) };
      } finally {
        s.close();
      }
    }
  }

  // WASM decoders are driven packet by packet (cheaper than the sample sink).
  async *decodedWasm(mb, start) {
    const D = await wasmClass(this.codec);
    const dec = new D();
    await dec.ready;
    const sink = new mb.EncodedPacketSink(this.track);
    const first = (await sink.getPacket(start)) || (await sink.getFirstPacket());
    try {
      if (!first) return;
      for await (const pkt of sink.packets(first)) {
        const out = this.codec === 'mp3' ? dec.decodeFrame(pkt.data) : await dec.decodeFrames([pkt.data]);
        if (!out.samplesDecoded) continue; // unreadable frame → left as a gap
        const planes = [];
        for (let c = 0; c < this.channels; c++) planes.push(out.channelData[Math.min(c, out.channelData.length - 1)]);
        yield { timestamp: pkt.timestamp, count: out.samplesDecoded, planes };
      }
    } finally {
      dec.free();
    }
  }

  close() { this.input.dispose(); }
}
