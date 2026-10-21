// Portions (c) Dinkum, MIT, see THIRD-PARTY-NOTICES.md. Other parts Copyright (c) 2026 M3DS AI. All rights reserved. See LICENSE.
import { analyseWaveform, mergeWaveform, WaveformStream } from '../core/waveform.js';
import { ChromaStream, mergeChroma, detectKey } from '../core/keydetect.js';
import { detectGrid, GridStream, gridFromParts, onsetSettings } from '../core/beatgrid.js';
import { BLOCK_FRAMES, BlockWriter } from './blocks.js';

/**
 * A track's analysis: PCM in, the waveform bands, the beat grid and the track object a
 * deck loads out.
 *
 * Files and demo tracks go through the same analysis, so everything downstream — the
 * waveform views, the beat grid, loops, sync and hot cues — works on real music
 * without a special case. Nothing here decodes or touches the DOM or the audio clock:
 * the track worker feeds it whatever its sources decode (`TrackIngest`), and the
 * analysis runs the same under Node.
 */

// The decoders are the real authority on what they can read; this list only rejects
// files that are obviously not audio before bothering them.
const AUDIO_EXTENSIONS = new Set([
  'mp3', 'mp2', 'wav', 'wave', 'flac', 'm4a', 'm4b', 'mp4', 'aac',
  'ogg', 'oga', 'opus', 'webm', 'aif', 'aiff', 'aifc', 'caf',
]);

/** Grid handed to a track whose tempo the estimator cannot read. */
export const FALLBACK_BPM = 120;

// A tempo estimate under either bound is noise: too few onsets to define a
// period, or a comb that matched nothing periodic.
const MIN_GRID_BEATS = 4;
const MIN_GRID_CONFIDENCE = 0.4;

/** Would a decoder plausibly take this file? */
export function isSupportedAudioFile(name, type) {
  if (typeof type === 'string' && type.toLowerCase().startsWith('audio/')) return true;
  const match = /\.([a-z0-9]+)$/i.exec(name || '');
  return match ? AUDIO_EXTENSIONS.has(match[1].toLowerCase()) : false;
}

/**
 * The load-time analysis of a track's PCM: band-split waveform peaks at the two
 * resolutions the display draws, and the tempo estimate with its grid. This is the
 * expensive half of a load — about a second and a half for a six-minute track — and
 * it is pure, so the audio layer runs it on the track worker (`src/audio/track-worker.js`)
 * and the page stays responsive while it runs.
 */
export function analysePcm(channels, sampleRate, { overview = 2048, detail = 8192, ...onset } = {}) {
  return {
    waveform: analyseWaveform(channels, sampleRate, { overview, detail }),
    grid: detectGrid(channels[0], sampleRate, { ...onsetSettings(sampleRate), ...onset }),
    key: keyOf(channels, sampleRate),
  };
}

function keyOf(channels, sampleRate) {
  const stream = new ChromaStream(sampleRate);
  const frames = channels[0].length;
  stream.push(channels.length > 1 ? meanOf(channels, frames) : channels[0], frames, 0);
  return detectKey(stream.part());
}

/**
 * `analysePcm` fed a chunk at a time — how a streamed file is analysed, since a long
 * one never exists whole in memory. It needs the track's length in frames up front
 * (the waveform's columns are placed from it); a track too short to stream its
 * columns is kept and analysed whole at the end, which costs nothing at that size.
 * The result is `analysePcm`'s, to the bit (tests/streams.test.js).
 *
 * `from` and `to` make it one segment of the track: it reads from `start` — a little
 * before `from`, to warm its filters up — to `end`, a little past `to`, where the onset
 * windows that start inside it end, and `part()` is its share of the analysis.
 * `mergeAnalysis` puts the segments' parts together, in track order, into the analysis
 * a single pass makes, to the bit: this is what lets the track worker split a decode
 * across threads without the grid or the waveform depending on how it was split.
 */
export class TrackAnalyser {
  constructor({ frames, sampleRate, overview = 2048, detail = 8192, from = 0, to = frames, ...onset }) {
    this.frames = frames;
    this.sampleRate = sampleRate;
    this.options = { overview, detail, onset: { ...onsetSettings(sampleRate), ...onset } };
    this.short = frames < 2 * Math.max(overview, detail);
    if (this.short && (from !== 0 || to !== frames)) throw new Error('a track this short is analysed whole');
    this.kept = null;
    this.waveform = this.short ? null : new WaveformStream(frames, sampleRate, { overview, detail, from, to });
    this.grid = new GridStream(this.options.onset, { from, to });
    this.chroma = new ChromaStream(sampleRate, { from, to });
    this.start = Math.min(this.waveform ? this.waveform.start : 0, this.grid.start);
    this.end = Math.min(frames, Math.max(to, this.grid.need(frames)));
    this.received = this.start;
  }

  /** The next `count` frames, one Float32Array per channel; `at` is the track frame the
   *  chunk starts at, for a segment fed a decode that starts before it does. */
  push(channels, count, at = this.received) {
    if (this.short) {
      const take = Math.min(count, this.frames - at);
      if (take <= 0) return;
      if (!this.kept) this.kept = channels.map(() => new Float32Array(this.frames));
      channels.forEach((channel, c) => this.kept[c].set(channel.subarray(0, take), at));
    } else {
      this.waveform.push(channels, count, at);
    }
    this.grid.push(channels[0], count, at);
    this.chroma.push(channels.length > 1 ? meanOf(channels, count) : channels[0], count, at);
    this.received = Math.max(this.received, at + count);
  }

  /** This segment's share of the analysis (`mergeAnalysis`). */
  part() {
    return { waveform: this.waveform.part(), grid: this.grid.part(this.frames), chroma: this.chroma.part() };
  }

  finish() {
    const { overview, detail } = this.options;
    if (this.short) {
      return {
        waveform: analyseWaveform(this.kept || [new Float32Array(this.frames)], this.sampleRate, { overview, detail }),
        grid: this.grid.finish(this.sampleRate, this.frames),
        key: detectKey(this.chroma.part()),
      };
    }
    return mergeAnalysis([this.part()], { frames: this.frames, sampleRate: this.sampleRate });
  }
}

/** Every segment's `TrackAnalyser.part()`, in track order, as the track's analysis. */
export function mergeAnalysis(parts, { frames, sampleRate, ...onset }) {
  const settings = { ...onsetSettings(sampleRate), ...onset };
  return {
    waveform: mergeWaveform(parts.map((part) => part.waveform), frames, sampleRate),
    grid: gridFromParts(parts.map((part) => part.grid), Math.max(64, Math.floor(settings.hop / 4)), sampleRate, settings),
    key: detectKey(mergeChroma(parts.map((part) => part.chroma))),
  };
}

function meanOf(channels, count) {
  const out = new Float32Array(count);
  for (const channel of channels) for (let i = 0; i < count; i += 1) out[i] += channel[i] / channels.length;
  return out;
}

/**
 * One pass over a track's samples that leaves both of the things a load needs: the
 * analysis (`TrackAnalyser`) and the 16-bit blocks the deck worklet plays
 * (`src/audio/blocks.js`). A decoder's output, a demo's rendering and a whole-file
 * decode all go through it in chunks of any size, so a track is decoded once and
 * never held whole as floats. `emit(index, data)` takes each finished block;
 * `keep(index)` says which are wanted at all — a long file keeps only its first
 * window, and the rest of its blocks are never converted.
 *
 * `from` and `to` (block boundaries) make it one segment of the track: it takes the
 * frames from its analyser's `start` to its `end`, makes the blocks in [from, to), and
 * `finishPart()` is its share of the analysis.
 */
export class TrackIngest {
  constructor({ frames, sampleRate, channels, emit, keep = () => true, from = 0, to = frames }) {
    if (from % BLOCK_FRAMES !== 0 || (to !== frames && to % BLOCK_FRAMES !== 0)) throw new Error('a segment runs from block to block');
    this.frames = frames;
    this.channels = channels;
    this.to = to;
    this.analyser = new TrackAnalyser({ frames, sampleRate, from, to });
    this.writer = new BlockWriter(channels, frames, emit, keep);
    this.writer.seek(from / BLOCK_FRAMES);
    this.received = this.analyser.start;
  }

  /** The frame after the last this segment reads. */
  get end() {
    return this.analyser.end;
  }

  /** The next `count` frames, one Float32Array per channel; `at` is the track frame
   *  the chunk starts at. Frames past `end` are not wanted and are dropped. */
  push(planes, count, at = this.received) {
    const take = Math.min(count, this.end - at);
    if (take <= 0) return;
    this.analyser.push(planes, take, at);
    const offset = this.writer.next - at;
    if (offset >= 0 && offset < take && this.writer.next < this.to) {
      this.writer.write(planes, Math.min(take - offset, this.to - this.writer.next), offset);
    }
    this.received = Math.max(this.received, at + take);
  }

  /** Pad a decode that ended short of the length its header gave with silence, so the
   *  waveform and the grid still span it, and hand over the last block. */
  complete() {
    const silence = new Float32Array(Math.min(Math.max(0, this.end - this.received), 65536));
    const planes = Array.from({ length: this.channels }, () => silence);
    while (this.received < this.end) this.push(planes, Math.min(silence.length, this.end - this.received));
    if (this.to === this.frames) this.writer.end();
  }

  /** The whole track's analysis, once every frame is in. */
  finish() {
    this.complete();
    return this.analyser.finish();
  }

  /** This segment's share of the analysis (`mergeAnalysis`), once its frames are in. */
  finishPart() {
    this.complete();
    return this.analyser.part();
  }
}

/**
 * Turn a track's metadata and its analysis into the track object a deck loads. The
 * cheap half of a load: it only decides which tempo the deck works from.
 *
 * A track that arrives knowing its tempo (`bpm`, a demo track) keeps the measured
 * grid only when the measurement agrees with it to within 6% — a disagreeing
 * estimate is a bad estimate. A track that does not (a file) keeps the measured grid
 * only when it is trustworthy (`gridIsTrustworthy`), and otherwise falls back to
 * `fallbackBpm` at offset zero, so quantised features still land somewhere musical
 * and the display can say the tempo was assumed rather than measured.
 */
export function describeTrack(meta, analysis, { fallbackBpm = FALLBACK_BPM } = {}) {
  const channels = (meta?.channels || []).filter((channel) => channel && channel.length > 0);
  const sampleRate = meta.sampleRate || 44100;
  const detected = analysis.grid;
  const known = Number.isFinite(meta.bpm) && meta.bpm > 0 ? meta.bpm : null;
  const trusted = known !== null
    ? Math.abs(detected.bpm - known) <= known * 0.06
    : gridIsTrustworthy(detected);
  return {
    name: meta.name || 'UNTITLED',
    artist: meta.artist || 'FILE',
    // A track's own key wins (a demo's; rekordbox's is put on later); otherwise the analysed one.
    ...(meta.key || meta.keySemitone != null || !analysis.key
      ? { key: meta.key || '--', keyName: null, keySemitone: meta.keySemitone ?? 0, keyDetected: false }
      : { key: analysis.key.key, keyName: analysis.key.name, keySemitone: analysis.key.semitone, keyDetected: true }),
    duration: meta.duration ?? (channels.length > 0 ? channels[0].length / sampleRate : 0),
    waveform: analysis.waveform,
    bpm: trusted ? detected.bpm : (known ?? fallbackBpm),
    gridOffset: trusted ? detected.offset : (meta.gridOffset || 0),
    sourceBpm: known,
    detectedBpm: trusted ? detected.bpm : null,
    gridConfidence: detected.confidence,
    gridDetected: trusted,
  };
}

/**
 * Waveform bands, beat grid and metadata for decoded PCM, in one synchronous call:
 * `describeTrack` over `analysePcm`.
 *
 * Takes `{ channels, sampleRate, duration, name, artist, key, keySemitone, bpm }`.
 */
export function analyseTrack(track, { fallbackBpm = FALLBACK_BPM, ...options } = {}) {
  const channels = (track?.channels || []).filter((channel) => channel && channel.length > 0);
  if (channels.length === 0) throw new Error('no audio samples to analyse');
  return describeTrack({ ...track, channels }, analysePcm(channels, track.sampleRate || 44100, options), { fallbackBpm });
}

export function gridIsTrustworthy(detected) {
  return Number.isFinite(detected.bpm)
    && detected.bpm > 0
    && detected.beats >= MIN_GRID_BEATS
    && detected.confidence >= MIN_GRID_CONFIDENCE;
}
