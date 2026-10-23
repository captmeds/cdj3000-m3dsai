// Copyright (c) 2026 M3DS AI. All rights reserved. See LICENSE.
// One bounded, volatile master-only ring. Never resumes or creates rig audio.
import { MomentRing } from './moment-ring.js';
export class MomentCapture {
  constructor(app) { this.app = app; this.seconds = 0; this.history = []; this.pending = null; this.serial = 0; this.generation = 0; this.error = ''; this.epoch = 0; app.samplerRack?.patch.watchPower?.(() => { if (app.samplerRack.patch.poweredOff) { this.disconnect(); this.attempted = false; } }); }
  get enabled() { return this.app.engine.access?.full !== false && !!this.app.engine.ready && !!this.app.engine.audioRequested && !this.app.samplerRack?.patch.poweredOff; }
  get ready() { return this.enabled && !!this.node && this.ctx?.state === 'running'; }
  tick() {
    const ctx = this.app.engine.ctx;
    if (!this.enabled || !ctx || ctx.state !== 'running') { if (this.node || this.starting && this.generation === this.startGeneration) { this.disconnect(); this.attempted = false; } return; }
    if (this.ctx !== ctx) { this.disconnect(); this.ctx = ctx; this.attempted = false; this.error = ''; this.epoch = 0; }
    if (!this.node && !this.starting && !this.attempted) this.start();
    if (this.node && ctx.currentTime - (this.lastHistory ?? -1) >= .1) {
      this.lastHistory = ctx.currentTime;
      const fx = this.app.rig.mixer.beatFx;
      this.history.push({ at: ctx.currentTime, decks: this.app.rig.decks.map(d => ({ playing: d.playing, position: d.position, bpm: d.bpm })), fx: fx.engaged ? `${fx.type} → ${fx.channel}` : 'FX OFF' });
      while (this.history.length > 1 && this.history[1].at < ctx.currentTime - 31) this.history.shift();
      if (this.history.length > 340) this.history.splice(0, this.history.length - 340);
    }
  }
  async start() {
    if(this.app.engine.access?.full===false){this.error='Recording requires full membership';return;}
    this.starting = true; this.attempted = true; const ctx = this.ctx, generation = this.generation; this.startGeneration = generation;
    try {
      if (!ctx.audioWorklet || typeof AudioWorkletNode !== 'function') throw Error('Rolling capture is unavailable in this browser.');
      if (ctx.sampleRate > 96000) throw Error('Mix Moments needs an audio rate of 96 kHz or lower.');
      await ctx.audioWorklet.addModule(new URL('./worklet/moment-capture.js', import.meta.url));
      if (generation !== this.generation || !this.enabled || ctx.state !== 'running') { this.attempted = false; return; }
      this.ring = new MomentRing(ctx.sampleRate);
      const node = new AudioWorkletNode(ctx, 'mix-moment-capture', { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [2], channelCount: 2, channelCountMode: 'explicit', processorOptions: { epoch: this.epoch } });
      this.node = node; this.mute = ctx.createGain(); this.mute.gain.value = 0;
      node.port.onmessage = ({data}) => {
        if (generation !== this.generation || node !== this.node) return;
        if (data.type === 'chunk') node.port.postMessage({ type: 'ack' });
        if (data.epoch !== this.epoch) return;
        if (data.type === 'chunk') { if (data.gap) { this.ring.frames = 0; this.ring.cursor = 0; } this.ring.push(data.planes[0], data.planes[1]); this.seconds = this.ring.frames / ctx.sampleRate; }
        if (data.type === 'snapshot' && this.pending?.id === data.id) {
          const p = this.pending; clearTimeout(p.timer); this.pending = null;
          if (data.gap) { p.reject(Error('The tab was too busy to keep a continuous buffer. Let it refill and try again.')); return; }
          if (!this.ready) { p.reject(Error('Capture stopped. Turn MASTER ON and build a new buffer.')); return; }
          const planes = this.ring.snapshot(), duration = planes[0].length / data.rate, startTime = data.endTime - duration;
          p.resolve({ planes, rate: data.rate, duration, history: this.history.filter((row, i, all) => row.at >= startTime || (all[i + 1]?.at ?? Infinity) >= startTime).map(row => ({ ...row, at: row.at - startTime })) });
        }
      };
      node.onprocessorerror = () => { this.error = 'Rolling capture stopped. Reopen this tab to retry.'; this.disconnect(); };
      this.tapSource = this.app.engine.masterFormat; this.tapSource.connect(node); node.connect(this.mute).connect(ctx.destination);
      this.onState = () => { if (ctx.state !== 'running') this.clear(); };
      ctx.addEventListener('statechange', this.onState);
    } catch (error) { this.error = error.message || 'Rolling capture could not start.'; this.disconnect(); }
    finally { this.starting = false; }
  }
  snapshot() {
    if (!this.ready || this.seconds < .5) return Promise.reject(Error('Let at least half a second of master audio fill the rolling buffer.'));
    if (this.pending) return Promise.reject(Error('A moment is already being captured.'));
    const id = ++this.serial;
    return new Promise((resolve, reject) => {
      this.pending = { id, resolve, reject, timer: setTimeout(() => { if (this.pending?.id === id) { this.pending = null; reject(Error('Capture timed out. Try saving again.')); } }, 3000) };
      this.node.port.postMessage({ type: 'snapshot', id, epoch: this.epoch });
    });
  }
  clear() {
    this.epoch++; this.node?.port.postMessage({ type: 'clear', epoch: this.epoch });
    if (this.ring) { this.ring.frames = 0; this.ring.cursor = 0; } this.seconds = 0; this.history = []; this.lastHistory = -1;
    if (this.pending) { clearTimeout(this.pending.timer); this.pending.reject(Error('Capture canceled because master audio stopped.')); this.pending = null; }
  }
  disconnect() {
    this.generation++; this.clear(); this.ctx?.removeEventListener('statechange', this.onState);
    if (this.node) { try { this.tapSource?.disconnect(this.node); } catch { /* already disconnected */ } this.node.port.onmessage = null; this.node.disconnect(); this.node.port.close(); }
    this.mute?.disconnect(); this.node = null; this.mute = null; this.tapSource = null; this.ring = null;
  }
}
