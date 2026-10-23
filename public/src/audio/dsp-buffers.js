// Copyright (c) 2026 M3DS AI. All rights reserved. See LICENSE.
// Original procedural white noise and power-decay response, with public defaults
// established by recorded observations. No reference function bodies were read.
function noiseInto(samples, envelope) {
  for(let frame=0;frame<samples.length;frame++) {
    const white = 2 * Math.random() - 1;
    samples[frame] = envelope ? white * envelope(frame / samples.length) : white;
  }
}
export function createNoiseBuffer(context, seconds = 1) {
  const buffer = context.createBuffer(1, Math.trunc(context.sampleRate * seconds), context.sampleRate);
  noiseInto(buffer.getChannelData(0));return buffer;
}
export function createImpulseResponse(context, {seconds = 2.4, decay = 3.2} = {}) {
  const buffer = context.createBuffer(2, Math.trunc(context.sampleRate * seconds), context.sampleRate);
  for(let channel=0;channel<2;channel++)noiseInto(buffer.getChannelData(channel), phase => (1-phase)**decay);
  return buffer;
}
