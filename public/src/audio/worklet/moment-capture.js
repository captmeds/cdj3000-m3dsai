// Copyright (c) 2026 M3DS AI. All rights reserved. See LICENSE.
// Small transferable blocks keep full-window copies off the audio render thread.
const BLOCK = 4096;
class MomentCapture extends AudioWorkletProcessor {
  constructor(options) {
    super(); this.epoch = options.processorOptions?.epoch || 0; this.cursor = 0; this.endFrame = currentFrame; this.pendingBlocks = 0; this.gap = false;
    this.planes = [new Float32Array(BLOCK), new Float32Array(BLOCK)];
    this.port.onmessage = ({data}) => {
      if (data.type === 'ack') this.pendingBlocks = Math.max(0, this.pendingBlocks - 1);
      if (data.type === 'clear') { this.epoch = data.epoch; this.cursor = 0; this.gap = false; }
      if (data.type === 'snapshot' && data.epoch === this.epoch) {
        this.flush(); this.port.postMessage({ type: 'snapshot', id: data.id, epoch: this.epoch, gap: this.gap, rate: sampleRate, endTime: this.endFrame / sampleRate });
      }
    };
  }
  flush() {
    if (!this.cursor) return;
    if (this.pendingBlocks >= 8) { this.cursor = 0; this.gap = true; return; }
    const planes = this.planes.map(p => p.slice(0, this.cursor));
    this.port.postMessage({ type: 'chunk', epoch: this.epoch, gap: this.gap, planes }, planes.map(p => p.buffer)); this.pendingBlocks++; this.gap = false; this.cursor = 0;
  }
  process(inputs, outputs) {
    const out = outputs[0] || []; for (const plane of out) plane.fill(0);
    const input = inputs[0] || [], length = out[0]?.length || 128;
    for (let i = 0; i < length; i++) {
      this.planes[0][this.cursor] = input[0]?.[i] || 0; this.planes[1][this.cursor] = input[1]?.[i] ?? input[0]?.[i] ?? 0;
      this.cursor++; if (this.cursor === BLOCK) this.flush();
    }
    this.endFrame = currentFrame + length; return true;
  }
}
registerProcessor('mix-moment-capture', MomentCapture);
