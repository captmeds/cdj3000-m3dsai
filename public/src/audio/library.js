// Copyright (c) 2026 M3DS AI. All rights reserved. See LICENSE.
// Track analysis pipeline (pure, no DOM/audio): PCM → waveform bands, beat grid, key,
// plus the deck-loadable track description. Streamed tracks are analysed chunk by
// chunk (TrackAnalyser) and can be split into block-aligned segments whose parts
// merge to the single-pass result (mergeAnalysis). TrackIngest does analysis and
// 16-bit block cutting in one pass.
import { analyseWaveform, mergeWaveform, WaveformStream } from '../core/waveform.js';
import { ChromaStream, mergeChroma, detectKey } from '../core/keydetect.js';
import { detectGrid, GridStream, gridFromParts, onsetSettings } from '../core/beatgrid.js';
import { BLOCK_FRAMES, BlockWriter } from './blocks.js';

// Pre-filter only; the decoders have the final say.
const EXTENSIONS = 'mp3 mp2 wav wave flac m4a m4b mp4 aac ogg oga opus webm aif aiff aifc caf'.split(' ');

export const FALLBACK_BPM = 120;
const GRID_MIN_BEATS = 4;
const GRID_MIN_CONFIDENCE = 0.4;
const KNOWN_BPM_TOLERANCE = 0.06;

export function isSupportedAudioFile(name, type) {
  if (typeof type === 'string' && /^audio\//i.test(type)) return true;
  const m = String(name || '').match(/\.([a-z0-9]+)$/i);
  return !!m && EXTENSIONS.includes(m[1].toLowerCase());
}

function downmix(planes, n) {
  const mono = new Float32Array(n);
  const k = planes.length;
  planes.forEach((p) => { for (let i = 0; i < n; i++) mono[i] += p[i] / k; });
  return mono;
}
const monoOf = (planes, n) => (planes.length > 1 ? downmix(planes, n) : planes[0]);

/** Whole-buffer analysis. */
export function analysePcm(channels, sampleRate, { overview = 2048, detail = 8192, ...onset } = {}) {
  const samples = channels[0].length;
  const mixed = monoOf(channels, samples);
  return { waveform: analyseWaveform(channels, sampleRate, { overview, detail }), grid: detectGrid(channels[0], sampleRate, onset), key: detectKey((() => {
    const stream = new ChromaStream(sampleRate);
    stream.push(mixed, samples);
    return stream.part();
  })()) };
}

/** Streaming analysis of a track (or a [from,to) segment of it). */
export class TrackAnalyser {
  constructor({ frames, sampleRate, overview = 2048, detail = 8192, from = 0, to = frames, ...onset }) {
  const config = Object.assign(onsetSettings(sampleRate), onset);
  Object.assign(this, { frames, sampleRate, options: { overview, detail, onset: config }, short: frames < detail * 2, kept: null });
  if (this.short && (from !== 0 || to !== frames)) throw new Error("a track this short is analysed whole");
  this.waveform = new WaveformStream(frames, sampleRate, { overview, detail, from, to });
  this.grid = new GridStream(config, { from, to });
  this.chroma = new ChromaStream(sampleRate, { from, to });
  this.start = Math.min(this.waveform.start, this.grid.start);
  this.end = Math.min(frames, to + config.hop);
  this.received = this.start;
}

  push(channels, count, at = this.received) {
    if (!this.short) this.waveform.push(channels, count, at);
    else {
      const n = Math.min(count, this.frames - at);
      if (n <= 0) return;
      if (!this.kept) this.kept = channels.map(() => new Float32Array(this.frames));
      for (let c = 0; c < channels.length; c++) this.kept[c].set(channels[c].subarray(0, n), at);
    }
    this.grid.push(channels[0], count, at);
    this.chroma.push(monoOf(channels, count), count, at);
    if (at + count > this.received) this.received = at + count;
  }

  part() {
    return { waveform: this.waveform.part(), grid: this.grid.part(this.frames), chroma: this.chroma.part() };
  }

  finish() {
    if (!this.short) return mergeAnalysis([this.part()], { frames: this.frames, sampleRate: this.sampleRate });
    const { overview, detail } = this.options;
    return {
      waveform: analyseWaveform(this.kept || [new Float32Array(this.frames)], this.sampleRate, { overview, detail }),
      grid: this.grid.finish(this.sampleRate, this.frames),
      key: detectKey(this.chroma.part()),
    };
  }
}

/** Combine segment parts (in track order) into the full analysis. */
export function mergeAnalysis(parts, { frames, sampleRate, ...onset }) {
  const cfg = Object.assign(onsetSettings(sampleRate), onset);
  const pick = (k) => parts.map((p) => p[k]);
  return {
    waveform: mergeWaveform(pick('waveform'), frames, sampleRate),
    grid: gridFromParts(pick('grid'), Math.max(64, Math.floor(cfg.hop / 4)), sampleRate, cfg),
    key: detectKey(mergeChroma(pick('chroma'))),
  };
}

/** One pass: analysis + 16-bit blocks for [from,to) (block-aligned). */
export class TrackIngest {
  constructor({ frames, sampleRate, channels, emit, keep = () => true, from = 0, to = frames }) {
  if (from % BLOCK_FRAMES || to !== frames && to % BLOCK_FRAMES) throw new Error("a segment runs from block to block");
  Object.assign(this, { frames, channels, to, analyser: new TrackAnalyser({ frames, sampleRate, from, to }), writer: new BlockWriter(channels, to, emit, keep) });
  this.writer.seek(from / BLOCK_FRAMES);
  this.received = this.analyser.start;
}

  get end() {
  return this.analyser.end;
}

  push(planes, count, at = this.received) {
  this.analyser.push(planes, count, at);
  const begin = Math.max(at, this.writer.next);
  const stop = Math.min(at + count, this.to);
  if (stop > begin) this.writer.write(planes, stop - begin, begin - at);
  this.received = Math.max(this.received, at + count);
}

  /** Pad a short decode with silence to the declared length, then flush. */
  complete() {
  while (this.received < this.end) {
    const size = Math.min(BLOCK_FRAMES, this.end - this.received);
    this.push(Array.from({ length: this.channels }, () => new Float32Array(size)), size);
  }
  this.writer.end();
}

  finish() {
  this.complete();
  return this.analyser.finish();
}

  finishPart() {
  this.complete();
  return this.analyser.part();
}
}

/**
 * Deck track object from metadata + analysis. A known tempo keeps the measured grid
 * only within ±6 %; an unknown one needs a trustworthy grid, else FALLBACK_BPM at 0.
 */
export function describeTrack(meta, analysis, { fallbackBpm = FALLBACK_BPM } = {}) {
  const grid = analysis.grid;
  const source = Number.isFinite(meta.bpm) && meta.bpm > 0 ? meta.bpm : null;
  const detected = source ? Number.isFinite(grid.bpm) && grid.bpm > 0 && Math.abs(grid.bpm - source) / source <= KNOWN_BPM_TOLERANCE : gridIsTrustworthy(grid);
  const knownKey = !!meta.key || Number.isFinite(meta.keySemitone);
  const key = knownKey ? null : analysis.key;
  return { name: meta.name || "UNTITLED", artist: meta.artist || "FILE", key: meta.key || key?.key || "--", keyName: key ? key.name : null, keySemitone: Number.isFinite(meta.keySemitone) ? meta.keySemitone : key?.semitone ?? 0, keyDetected: !!key, duration: meta.channels?.[0]?.length ? meta.channels[0].length / (meta.sampleRate || 44100) : meta.duration || 0, waveform: analysis.waveform, bpm: detected ? grid.bpm : source || fallbackBpm, gridOffset: meta.gridOffset ?? (detected ? grid.offset : 0), sourceBpm: source, detectedBpm: detected ? grid.bpm : null, gridConfidence: grid.confidence, gridDetected: detected };
}

export function analyseTrack(track, { fallbackBpm = FALLBACK_BPM, ...options } = {}) {
  const planes = ((track && track.channels) || []).filter((c) => c && c.length);
  if (!planes.length) throw new Error('no audio samples to analyse');
  const meta = Object.assign({}, track, { channels: planes });
  return describeTrack(meta, analysePcm(planes, track.sampleRate || 44100, options), { fallbackBpm });
}

export function gridIsTrustworthy(g) {
  return Number.isFinite(g.bpm) && g.bpm > 0 && g.beats >= GRID_MIN_BEATS && g.confidence >= GRID_MIN_CONFIDENCE;
}
