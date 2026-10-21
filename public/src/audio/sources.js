// Portions (c) Dinkum, MIT, see THIRD-PARTY-NOTICES.md. Other parts Copyright (c) 2026 M3DS AI. All rights reserved. See LICENSE.
import { BLOCK_FRAMES } from './blocks.js';
import { readPcmLayout, pcmRange, pcmToFloat, id3v2Length, readMp3Gapless, MP3_DECODER_DELAY } from './file-headers.js';

/**
 * Sources — a file opened for reading as PCM from any frame, without decoding the
 * rest of it. The track worker (`src/audio/track-worker.js`) runs one per open track.
 *
 * Every source has the same shape: `frames`, `rate`, `channels` (at most two — the rig
 * plays stereo), what it is (`container`, `codec`, `decoder`), and `chunks(from)`, an
 * async iterator of `{ start, count, planes }` that runs contiguously from frame `from`
 * to the end of the track, one Float32Array per channel. The consumer uses each chunk
 * before asking for the next, so a source may reuse its buffers.
 *
 * `PcmSource` reads WAV and AIFF straight from the file's bytes: no decoder, and any
 * position is one byte range away. `CodecSource` is everything else, demuxed by
 * Mediabunny (vendor/mediabunny) and decoded by the browser's own WebCodecs
 * AudioDecoder where it has one for the codec, or by the vendored WebAssembly builds
 * of mpg123 and libFLAC where it does not: Safari before 26 has no AudioDecoder at
 * all, and the two codecs it would then miss are the two a DJ library is made of.
 * A file neither can read is refused with `unsupported`, and the audio layer falls
 * back to the browser's whole-file decoder.
 */

/** Seconds decoded and thrown away before a position a decode starts from. */
const PREROLL_SECONDS = 0.25;
/**
 * Codecs a decode can start in the middle of, landing every frame where the start of
 * the track would have put it. PCM, FLAC and MP3 (through WebCodecs and through the
 * WebAssembly decoders alike) are measured sample-exact against a decode from the
 * start; AAC and ALAC give one output per packet on packet timestamps from the
 * container's tables. Vorbis and Opus are not on the list: a decoder restarted
 * mid-stream primes on its first packet, and the samples after it come out stamped
 * early — by that packet's length for Vorbis, by the stream's pre-skip for Opus, as
 * Chromium's decoders do it — so those decode forward from the start of the track,
 * whatever position is asked for.
 */
const SEEKABLE = new Set(['mp3', 'flac', 'aac', 'alac']);
/** A decoder's timestamp may round a frame either way; closer than this is contiguous. */
const JITTER_FRAMES = 2;

const MEDIABUNNY = new URL('../../vendor/mediabunny-1.56.2/mediabunny.min.mjs', import.meta.url).href;
const WASM_DECODERS = {
  mp3: { url: new URL('../../vendor/mpg123-decoder-1.0.3/mpg123-decoder.min.js', import.meta.url).href, global: 'mpg123-decoder', name: 'MPEGDecoder' },
  flac: { url: new URL('../../vendor/flac-decoder-0.2.11/flac-decoder.min.js', import.meta.url).href, global: 'flac-decoder', name: 'FLACDecoder' },
};

/** A file the rig's own readers cannot take, with the reason. */
export function unsupported(reason) {
  const error = new Error(`unsupported: ${reason}`);
  error.unsupported = true;
  return error;
}

/** `read(offset, length)` over a Blob, for the header readers. */
const blobReader = (file) => async (offset, length) => new Uint8Array(await file.slice(offset, offset + length).arrayBuffer());

/** Open a file with the first source that can read it. */
export async function openSource(file, options = {}) {
  return (await PcmSource.open(file)) || CodecSource.open(file, options);
}

export class PcmSource {
  static async open(file) {
    const layout = await readPcmLayout(blobReader(file), file.size);
    return layout && layout.frames > 0 ? new PcmSource(file, layout) : null;
  }

  constructor(file, layout) {
    this.file = file;
    this.layout = layout;
    this.frames = layout.frames;
    this.rate = layout.sampleRate;
    this.channels = Math.min(2, layout.channels);
    this.container = layout.container;
    this.codec = `pcm-${layout.encoding}${layout.bits}`;
    this.decoder = 'pcm';
    this.demuxer = null; // read straight from the file
  }

  async *chunks(from) {
    for (let at = Math.max(0, from); at < this.frames; at += BLOCK_FRAMES) {
      const range = pcmRange(this.layout, at, BLOCK_FRAMES);
      const bytes = new Uint8Array(await this.file.slice(range.offset, range.offset + range.length).arrayBuffer());
      yield { start: at, count: range.frames, planes: pcmToFloat(this.layout, bytes, range.frames) };
    }
  }

  close() {}
}

let mediabunny = null;
const loadMediabunny = () => (mediabunny ||= import(MEDIABUNNY));

/**
 * Codecs WebCodecs was asked about, and the answer: whether this browser's
 * AudioDecoder takes the codec is the same answer for every file in it.
 */
const webCodecs = new Map();
/** The WebAssembly decoder classes loaded in this worker, by codec. */
const wasmDecoders = new Map();

/** The WebAssembly decoder class for `codec`, loading its bundle the first time. */
async function wasmDecoder(codec) {
  if (!wasmDecoders.has(codec)) {
    const spec = WASM_DECODERS[codec];
    // The builds are UMD bundles: imported as modules, they set a global of their own.
    wasmDecoders.set(codec, import(spec.url).then(() => globalThis[spec.global][spec.name]));
  }
  return wasmDecoders.get(codec);
}

/**
 * Load what decoding `codec` will take before a file asks for it: Mediabunny, and the
 * WebAssembly decoder where this worker is to use one, instantiated once so its
 * module is compiled. A helper worker does this while the track worker is still
 * reading the file's header (`HelperPool.prepare`), so its segment starts decoding at once.
 */
export async function prepareDecoder({ codec, wasm = false }) {
  await loadMediabunny();
  if (!wasm || !WASM_DECODERS[codec]) return;
  const Decoder = await wasmDecoder(codec);
  const decoder = new Decoder();
  await decoder.ready;
  decoder.free();
}

export class CodecSource {
  /**
   * `wasm: true` decodes MP3 and FLAC with WebAssembly even where WebCodecs could —
   * how the path Safari takes is exercised in a browser that does not need it.
   */
  static async open(file, { wasm = false, known = null } = {}) {
    const mb = await loadMediabunny();
    const input = new mb.Input({ formats: mb.ALL_FORMATS, source: new mb.BlobSource(file) });
    try {
      let track = null;
      try {
        track = await input.getPrimaryAudioTrack();
      } catch (error) {
        throw unsupported(`container (${(error && error.message) || error})`);
      }
      if (!track) throw unsupported('no audio track');
      const codec = await track.getCodec();
      const decoder = await chooseDecoder(mb, track, codec, wasm);
      if (!decoder) {
        // The container was read, and what it says goes with the refusal: the page's
        // whole-file decoder uses it to size the decode and to decode at the file's rate.
        const error = unsupported(`codec ${codec || 'unknown'}`);
        error.probe = await probeTrack(track);
        throw error;
      }
      const format = await input.getFormat();
      const source = new CodecSource(input, track, {
        codec,
        decoder,
        container: format ? format.name : 'unknown',
        rate: await track.getSampleRate(),
        channels: Math.min(2, await track.getNumberOfChannels()),
      });
      await source.measure(mb, file, known);
      return source;
    } catch (error) {
      input.dispose();
      throw error;
    }
  }

  constructor(input, track, { codec, decoder, container, rate, channels }) {
    this.input = input;
    this.track = track;
    this.codec = codec;
    this.decoder = decoder;
    this.demuxer = 'mediabunny';
    this.container = container;
    this.rate = rate;
    this.channels = channels;
    this.trim = 0;
    this.frames = 0;
    this.mb = null;
    this.seekable = SEEKABLE.has(codec) || codec.startsWith('pcm-');
  }

  /**
   * The track's length in frames, and for an MP3 the frames its encoder and decoder
   * put in front of the music (see src/audio/file-headers.js). With a LAME tag the
   * length is exact and read from the header; without one it is the container's
   * duration, which for an MP3 means reading every frame header in the file — over a
   * second for a two-hour mix — so a file opened again passes the length it had
   * (`known`) instead.
   */
  async measure(mb, file, known) {
    this.mb = mb;
    let gapless = null;
    if (this.codec === 'mp3') {
      const head = new Uint8Array(await file.slice(0, 10).arrayBuffer());
      const skip = id3v2Length(head);
      gapless = readMp3Gapless(new Uint8Array(await file.slice(skip, skip + 8192).arrayBuffer()));
      if (gapless && gapless.delay === null) gapless = null;
      if (gapless) this.trim = gapless.delay + MP3_DECODER_DELAY;
    }
    if (known && known.frames > 0) {
      this.frames = known.frames;
      return;
    }
    if (gapless && gapless.frames) {
      this.frames = Math.max(0, gapless.frames * gapless.samplesPerFrame - gapless.delay - gapless.padding);
      return;
    }
    const first = await this.track.getFirstTimestamp();
    const end = await this.track.computeDuration();
    let frames = Math.round((end - Math.min(0, first)) * this.rate);
    if (gapless) frames -= gapless.delay + gapless.padding;
    this.frames = Math.max(0, frames);
  }

  async *chunks(from) {
    const start = this.seekable ? Math.max(0, (from + this.trim) / this.rate - PREROLL_SECONDS) : 0;
    let next = Math.max(0, from);
    for await (const { timestamp, count, planes } of this.decoded(start)) {
      let first = Math.round(timestamp * this.rate) - this.trim;
      if (Math.abs(first - next) <= JITTER_FRAMES) first = next;
      if (first + count <= next) continue; // pre-roll, or a decoder's warm-up
      if (first > next) {
        // A gap in the stream: silence, so every later frame keeps its place.
        const gap = Math.min(first - next, this.frames - next);
        const silence = new Float32Array(gap);
        yield { start: next, count: gap, planes: Array.from({ length: this.channels }, () => silence) };
        next += gap;
      }
      const skip = next - first;
      const take = Math.min(count - skip, this.frames - next);
      if (take <= 0) break;
      yield { start: next, count: take, planes: planes.map((plane) => plane.subarray(skip, skip + take)) };
      next += take;
      if (next >= this.frames) break;
    }
  }

  /**
   * Decoded audio from `start` seconds (the packet holding it) on, as
   * `{ timestamp, count, planes }` with `this.channels` planes — a mono frame in a
   * stereo stream fills both. WebCodecs decodes through Mediabunny's sample sink. The
   * WebAssembly decoders are driven here, packet by packet, with their output planes
   * handed on as they are: through the sink they cost two more copies and an object a
   * frame, which made a FLAC decode twice as slow.
   */
  async *decoded(start) {
    const mb = this.mb;
    if (this.decoder === 'wasm') {
      const Decoder = await wasmDecoder(this.codec);
      const decoder = new Decoder();
      await decoder.ready;
      const packets = new mb.EncodedPacketSink(this.track);
      const first = (await packets.getPacket(start)) || (await packets.getFirstPacket());
      try {
        if (!first) return;
        for await (const packet of packets.packets(first)) {
          // mpg123's decoder answers at once; libFLAC's `decodeFrames` answers with a promise.
          const decoded = this.codec === 'mp3' ? decoder.decodeFrame(packet.data) : await decoder.decodeFrames([packet.data]);
          const count = decoded.samplesDecoded;
          if (count === 0) continue; // a frame the decoder could not read: its time is left as a gap
          const planes = [];
          for (let c = 0; c < this.channels; c += 1) planes.push(decoded.channelData[Math.min(c, decoded.channelData.length - 1)]);
          yield { timestamp: packet.timestamp, count, planes };
        }
      } finally {
        decoder.free();
      }
      return;
    }
    let planes = [];
    for await (const sample of new mb.AudioSampleSink(this.track).samples(start)) {
      try {
        const count = sample.numberOfFrames;
        if (planes[0] === undefined || planes[0].length < count) planes = Array.from({ length: this.channels }, () => new Float32Array(count));
        for (let c = 0; c < this.channels; c += 1) {
          sample.copyTo(planes[c], { planeIndex: Math.min(c, sample.numberOfChannels - 1), format: 'f32-planar' });
        }
        yield { timestamp: sample.timestamp, count, planes: count === planes[0].length ? planes : planes.map((plane) => plane.subarray(0, count)) };
      } finally {
        sample.close();
      }
    }
  }

  close() {
    this.input.dispose();
  }
}

/** What a track's container says about it: `{ rate, channels, seconds }`, any of them null. */
async function probeTrack(track) {
  const read = async (get) => {
    try {
      return await get();
    } catch {
      return null;
    }
  };
  return {
    rate: await read(() => track.getSampleRate()),
    channels: await read(() => track.getNumberOfChannels()),
    seconds: await read(() => track.computeDuration()),
  };
}

async function chooseDecoder(mb, track, codec, forceWasm) {
  if (!codec) return null;
  if (codec.startsWith('pcm-')) return (await track.canDecode()) ? 'pcm' : null;
  if (WASM_DECODERS[codec]) {
    if (!forceWasm && !webCodecs.has(codec)) {
      let supported = false;
      try {
        const config = await track.getDecoderConfig();
        supported = typeof AudioDecoder === 'function' && Boolean(config) && (await AudioDecoder.isConfigSupported(config)).supported === true;
      } catch {
        supported = false;
      }
      webCodecs.set(codec, supported);
    }
    if (!forceWasm && webCodecs.get(codec)) return 'webcodecs';
    await wasmDecoder(codec);
    return 'wasm';
  }
  return (await track.canDecode()) ? 'webcodecs' : null;
}
