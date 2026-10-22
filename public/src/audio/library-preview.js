// Copyright (c) 2026 M3DS AI. All rights reserved. See LICENSE.
// Independent, cancellable CUE audition. Never installs PCM on a deck or connects
// to a master node. Retains at most one decoded file, bounded to 128 MiB of PCM.
export const PREVIEW_SECONDS = 30;
export const PREVIEW_FILE_LIMIT = 64 * 1048576;
export const PREVIEW_PCM_LIMIT = 128 * 1048576;

export class LibraryPreview {
  constructor(app, onChange = () => {}) {
    this.app = app; this.onChange = onChange; this.generation = 0;
    this.source = null; this.gain = null; this.cache = null; this.pending = null;
    this.state = { status: 'idle', id: null, name: '', message: '' };
  }
  routeError() {
    const { engine, rig, samplerRack, cueSetup } = this.app;
    if (samplerRack?.patch.poweredOff || !engine.ready || engine.ctx?.state !== 'running') return 'Press MASTER ON before headphone preview.';
    const setup = cueSetup?.setup, hp = rig.mixer.headphones.A;
    if (!setup?.active) return 'Apply HEADPHONE SETUP before previewing. Use separate outputs or split mono with a breakout cable.';
    if (setup.mode === 'split') {
      if (!hp.monoSplit || engine.phonesDevice) return 'Headphone routing changed. Reapply HEADPHONE SETUP.';
    } else if (setup.mode === 'separate') {
      if (hp.monoSplit || !setup.phones || engine.phonesDevice !== setup.phones || !engine.masterDevice || engine.masterDevice === engine.phonesDevice) return 'Headphone routing changed. Reapply HEADPHONE SETUP.';
    } else return 'Apply HEADPHONE SETUP before previewing.';
    if (!(hp.level > 0)) return 'Raise the headphone level in HEADPHONE SETUP before previewing.';
    if (!(hp.mix < 1)) return 'Turn the headphone mix toward CUE before previewing.';
    return null;
  }
  change(state) { this.state = state; this.onChange(state); }
  stop(message = '', clearCache = false) {
    this.generation++;
    if (this.source) {
      this.source.onended = null;
      try { this.source.stop(); } catch { /* already ended */ }
      this.source.disconnect(); this.source = null;
    }
    this.gain?.disconnect(); this.gain = null;
    if (clearCache) this.cache = null;
    this.change({ status: 'idle', id: null, name: '', message });
  }
  get position() {
    if (this.state.status !== 'playing') return 0;
    return Math.min(this.cache?.buffer.duration || 0, this.offset + Math.max(0, this.app.engine.ctx.currentTime - this.startedAt));
  }
  get duration() { return this.state.status === 'playing' ? this.cache?.buffer.duration || 0 : 0; }
  startBuffer(buffer, offset, id, name) {
    const error = this.routeError();
    if (error) { this.stop(error, true); return false; }
    if (this.source) { this.source.onended = null; this.source.stop(); this.source.disconnect(); }
    this.gain?.disconnect();
    const token = ++this.generation, ctx = this.app.engine.ctx;
    const source = ctx.createBufferSource(), gain = ctx.createGain();
    gain.gain.value = .65; source.buffer = buffer;
    source.connect(gain).connect(this.app.engine.cueSumA);
    this.source = source; this.gain = gain;
    this.offset = Math.max(0, Math.min(buffer.duration - .02, offset)); this.startedAt = ctx.currentTime || 0;
    source.onended = () => { if (token === this.generation) this.stop('Preview finished.'); };
    source.start(0, this.offset, Math.min(PREVIEW_SECONDS, buffer.duration - this.offset));
    this.change({ status: 'playing', id, name, message: `CUE · ${name} · up to 30 s per audition` });
    return true;
  }
  seek(seconds) {
    if (this.state.status !== 'playing' || !Number.isFinite(seconds) || !this.cache || this.cache.ctx !== this.app.engine.ctx) return false;
    return this.startBuffer(this.cache.buffer, seconds, this.state.id, this.state.name);
  }
  async play({ id, name, fileFor, offset = 0 }) {
    this.stop();
    const error = this.routeError();
    if (error) { this.change({ status: 'error', id: null, name: '', message: error }); return false; }
    const token = this.generation, ctx = this.app.engine.ctx;
    this.change({ status: 'loading', id, name, message: `Reading ${name} for CUE…` });
    try {
      const file = await fileFor();
      if (token !== this.generation) return false;
      if (!file) throw Error('No local audio file is connected to this track. Add its audio or reconnect the rekordbox folder.');
      if (file.size > PREVIEW_FILE_LIMIT) throw Error('Preview supports files up to 64 MB. Load this larger file on a deck instead.');
      let buffer = this.cache?.file === file && this.cache.ctx === ctx ? this.cache.buffer : null;
      if (!buffer) {
        // Serialize decodes: selecting several rows cannot allocate several full
        // decoded files at once. A canceled read/decode may finish but never plays.
        const previous = this.pending;
        const decode = (async () => {
          await previous?.catch(() => {});
          if (token !== this.generation) return null;
          this.cache = null;
          const data = await file.arrayBuffer();
          if (token !== this.generation) return null;
          const decoded = await ctx.decodeAudioData(data);
          if (token !== this.generation) return null;
          if (decoded.length * decoded.numberOfChannels * 4 > PREVIEW_PCM_LIMIT) throw Error('Decoded preview is too large. Load this file on a deck instead.');
          // A bounded visual envelope for scrub navigation; no analysis or deck
          // waveform mutation. Sample at most ~33k points from the first channel.
          const pcm = decoded.getChannelData?.(0), wave = new Float32Array(256);
          if (pcm) for (let i = 0, stride = Math.max(1, Math.floor(pcm.length / 32768)); i < pcm.length; i += stride) {
            const bin = Math.min(255, Math.floor(i / pcm.length * 256)); wave[bin] = Math.max(wave[bin], Math.abs(pcm[i]));
          }
          this.cache = { file, buffer: decoded, ctx, wave }; return decoded;
        })();
        this.pending = decode;
        try { buffer = await decode; } finally { if (this.pending === decode) this.pending = null; }
      }
      if (token !== this.generation || !buffer) return false;
      const changed = this.routeError(); if (changed || ctx !== this.app.engine.ctx) throw Error(changed || 'Audio context changed. Try preview again.');
      this.app.touchPreview?.stop();
      return this.startBuffer(buffer, Number.isFinite(offset) ? offset : 0, id, name);
    } catch (error) {
      if (token !== this.generation) return false;
      this.stop(); this.change({ status: 'error', id: null, name: '', message: error.message || 'Could not decode this audio preview.' }); return false;
    }
  }
  tick() {
    if (!['loading', 'playing'].includes(this.state.status)) return;
    const error = this.routeError(); if (error) this.stop(error, true);
  }
}
