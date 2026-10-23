// Copyright (c) 2026 M3DS AI. All rights reserved. See LICENSE.
/**
 * MIX RECORDING (extra, owner request): records the master out to MP3 (320/256/192
 * kbps) or WAV (16/24-bit, 44.1/48 kHz). The tap is an AudioWorklet (worklet/rec-tap.js),
 * the encoding a Worker (rec-worker.js). With a save location from showSaveFilePicker
 * (Chrome/Edge) the bytes stream straight to the file while recording, so RAM does not
 * grow, and the WAV header is rewritten with the final sizes at stop. Without one
 * (Safari, Firefox) the file is kept in memory and downloaded at stop.
 */
export const REC_SETUP_KEY = 'cdj:recSetup';
export const MP3_BITRATES = [320, 256, 192];
export const WAV_BITS = [16, 24];
export const WAV_RATES = [44100, 48000];
export const DEFAULT_SETUP = { format: 'mp3', bitrate: 320, bits: 24, rate: 48000 };

export function readSetup(storage = globalThis.localStorage) {
  let v = null; try { v = JSON.parse(storage.getItem(REC_SETUP_KEY) || 'null'); } catch { /* none */ }
  const s = { ...DEFAULT_SETUP, ...(v && typeof v === 'object' ? v : {}) };
  if (!['mp3', 'wav'].includes(s.format)) s.format = DEFAULT_SETUP.format;
  if (!MP3_BITRATES.includes(Number(s.bitrate))) s.bitrate = DEFAULT_SETUP.bitrate;
  if (!WAV_BITS.includes(Number(s.bits))) s.bits = DEFAULT_SETUP.bits;
  if (!WAV_RATES.includes(Number(s.rate))) s.rate = DEFAULT_SETUP.rate;
  return { format: s.format, bitrate: Number(s.bitrate), bits: Number(s.bits), rate: Number(s.rate) };
}
export function writeSetup(setup, storage = globalThis.localStorage) { try { storage.setItem(REC_SETUP_KEY, JSON.stringify(readSetup({ getItem: () => JSON.stringify(setup) }))); } catch { /* private mode */ } }

/** cdj3000-mix-YYYYMMDD-HHMM in Western Indonesia Time (WIB). */
export function defaultName(date = new Date()) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Jakarta', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(date).map((p) => [p.type, p.value]));
  return `cdj3000-mix-${parts.year}${parts.month}${parts.day}-${parts.hour}${parts.minute}`;
}
export function cleanName(name, ext) {
  const base = String(name || '').replace(/\.(mp3|wav)$/i, '').replace(/[\\/:*?"<>|]+/g, '-').trim() || defaultName();
  return `${base}.${ext}`;
}
export const canPickLocation = () => typeof globalThis.showSaveFilePicker === 'function';

export class StreamRecorder {
  constructor(engine) { this.engine = engine; this.state = 'idle'; this.mime = null; this.frames = 0; this.rate = 48000; this.startedAt = 0; }
  get recording() { return this.state === 'recording'; }
  get supported() { return Boolean(this.engine.ctx && this.engine.ctx.audioWorklet && typeof Worker === 'function'); }
  elapsed(now = performance.now()) { return this.recording ? (now - this.startedAt) / 1000 : 0; }

  /** Ask for a save location (needs a user gesture). Resolves with the handle or null. */
  static async pickLocation(name, format) {
    if (!canPickLocation()) return null;
    const type = format === 'mp3' ? { description: 'MP3 audio', accept: { 'audio/mpeg': ['.mp3'] } } : { description: 'WAV audio', accept: { 'audio/wav': ['.wav'] } };
    try { return await globalThis.showSaveFilePicker({ suggestedName: name, types: [type] }); } catch { return null; }
  }

  async start(setup, { handle = null, name } = {}) {
    if (this.engine.access?.full === false) throw Error('Recording requires full membership');
    if (this.state !== 'idle') return false;
    const ctx = this.engine.ctx;
    if (!ctx || !this.supported) return false;
    this.setup = readSetup({ getItem: () => JSON.stringify(setup) });
    const ext = this.setup.format; this.name = cleanName(name, ext);
    this.mime = ext === 'mp3' ? 'audio/mpeg' : 'audio/wav';
    this.rate = ext === 'mp3' ? (ctx.sampleRate === 44100 ? 44100 : 48000) : this.setup.rate;
    if (ext === 'mp3') this.setup.rate = this.rate;
    this.parts = []; this.bytes = 0; this.frames = 0; this.error = null;
    this.writable = handle ? await handle.createWritable() : null;
    this.queue = Promise.resolve();
    if (!this.tapLoaded) { await ctx.audioWorklet.addModule(new URL('./worklet/rec-tap.js', import.meta.url)); this.tapLoaded = true; }
    this.worker = new Worker(new URL('./rec-worker.js', import.meta.url), { type: 'module' });
    this.worker.onmessage = (e) => this.onWorker(e.data);
    this.worker.onerror = (e) => { this.error = e.message || 'encoder failed'; };
    this.worker.postMessage({ type: 'start', config: this.setup, inputRate: ctx.sampleRate });
    this.tap = new AudioWorkletNode(ctx, 'rec-tap', { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [2], channelCount: 2, channelCountMode: 'explicit' });
    this.mute = ctx.createGain(); this.mute.gain.value = 0;
    this.tap.port.onmessage = (e) => {
      const m = e.data;
      if (m.type === 'pcm') this.worker.postMessage(m, [m.l.buffer, m.r.buffer]);
      else if (m.type === 'stopped') this.worker.postMessage({ type: 'stop' });
    };
    this.engine.masterFormat.connect(this.tap); this.tap.connect(this.mute).connect(ctx.destination);
    this.startedAt = performance.now(); this.state = 'recording';
    return true;
  }

  sink(bytes, position) {
    if (!bytes || !bytes.length) return;
    this.bytes += bytes.length;
    if (this.writable) { const w = this.writable; this.queue = this.queue.then(() => w.write(position === undefined ? bytes : { type: 'write', position, data: bytes })).catch((e) => { this.error = String(e); }); } else if (position === undefined) this.parts.push(bytes); else this.parts[0] = bytes;
  }

  onWorker(m) {
    if (m.type === 'bytes') { this.frames = m.frames; this.sink(m.bytes); } else if (m.type === 'error') { this.error = m.message; } else if (m.type === 'done') {
      this.frames = m.frames; this.sink(m.bytes);
      if (m.header) this.sink(m.header, 0);
      const finish = this.finish; this.finish = null; if (finish) finish();
    }
  }

  /** Stops and resolves with { blob|null, savedTo|null, name, seconds, bytes, extension, error }. */
  stop() {
    if (this.state !== 'recording') return Promise.resolve(null);
    this.state = 'stopping';
    const seconds = this.elapsed(performance.now()) || 0; const startedAt = this.startedAt;
    return new Promise((resolve) => {
      this.finish = async () => {
        try { this.engine.masterFormat.disconnect(this.tap); } catch { /* gone */ }
        this.tap.disconnect(); this.mute.disconnect(); this.worker.terminate();
        await this.queue;
        let blob = null; let savedTo = null;
        if (this.writable) { try { await this.writable.close(); savedTo = this.name; } catch (e) { this.error = String(e); } } else blob = new Blob(this.parts, { type: this.mime });
        this.parts = []; this.state = 'idle';
        resolve({ blob, savedTo, name: this.name, seconds: this.frames / this.rate || seconds, bytes: this.bytes, extension: this.setup.format, error: this.error, startedAt });
      };
      this.tap.port.postMessage({ type: 'stop' });
    });
  }
}
