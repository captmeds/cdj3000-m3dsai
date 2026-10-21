// Copyright (c) 2026 M3DS AI. All rights reserved. See LICENSE.
/**
 * MIX RECORDING tap (extra): copies the master out it is fed to the main thread in
 * blocks of 8192 frames (planar Float32, transferred). Its output is silence.
 */
const BLOCK = 8192;
class RecTap extends AudioWorkletProcessor {
  constructor() {
    super();
    this.on = true; this.fill = 0; this.l = new Float32Array(BLOCK); this.r = new Float32Array(BLOCK);
    this.port.onmessage = (e) => { if (e.data && e.data.type === 'stop') { this.send(); this.port.postMessage({ type: 'stopped' }); this.on = false; } };
  }
  send() {
    if (!this.fill) return;
    const l = this.l.slice(0, this.fill); const r = this.r.slice(0, this.fill);
    this.port.postMessage({ type: 'pcm', l, r }, [l.buffer, r.buffer]);
    this.fill = 0;
  }
  process(inputs) {
    if (!this.on) return false;
    const input = inputs[0];
    const left = input && input[0]; const right = input && (input[1] || input[0]);
    const frames = left ? left.length : 128;
    for (let i = 0; i < frames; i += 1) {
      this.l[this.fill] = left ? left[i] : 0; this.r[this.fill] = right ? right[i] : 0;
      this.fill += 1;
      if (this.fill === BLOCK) this.send();
    }
    return true;
  }
}
registerProcessor('rec-tap', RecTap);
