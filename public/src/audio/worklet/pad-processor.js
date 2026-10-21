// Copyright (c) 2026 M3DS AI. All rights reserved. See LICENSE.
import { PadEngine } from '../../core/pad-engine.js';
class PadProcessor extends AudioWorkletProcessor {
  constructor() {
    super(); this.renderer = new PadEngine(sampleRate);
    this.port.onmessage = ({ data }) => {
      try {
        if(data.type==='tracks')this.renderer.setTracks(data.tracks,data.performance);
        else if (data.type === 'performance') this.renderer.setPerformance(data);
        else if (data.type === 'sample') this.renderer.setSample(data.id, data.planes, data.rate);
        else if (data.type === 'clear') this.renderer.clearQueue(Math.round((data.time || 0) * sampleRate), data.slot ?? null, data.tag ?? null);
        else { const frame = Math.round(Math.max(currentTime, Number(data.time) || 0) * sampleRate); if (data.type === 'stop') this.renderer.clearQueue(frame, data.slot ?? null); this.renderer.schedule({ ...data, frame }); }
      } catch (error) { this.port.postMessage({ type: 'error', message: error.message }); }
    };
  }
  process(inputs, outputs) { this.renderer.render(outputs[0], currentFrame,inputs[0]); return true; }
}
registerProcessor('m3ds-pad-processor', PadProcessor);
