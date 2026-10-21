// Copyright (c) 2026 M3DS AI. All rights reserved. See LICENSE.
// Original sampler renderer. DJS-1000 manual p12,28-38 and RMX-IGNITE manual p35-44.
// PCM remains in memory on the device. Shared by realtime worklets and offline rendering.
const clamp = (n, a, b, d = a) => Number.isFinite(Number(n)) ? Math.max(a, Math.min(b, Number(n))) : d;
export class PadEngine {
  constructor(rate = 48000, maxVoices = 64) {
    this.rate = rate; this.maxVoices = maxVoices; this.samples = new Map(); this.voices = []; this.queue = []; this.pitchRate = 1; this.durationFactor = 1;
  }
  setPerformance({pitch=0,durationFactor=1}={}) { this.pitchRate=2 ** (clamp(pitch,-24,24,0)/12); this.durationFactor=clamp(durationFactor,0.25,4,1); }
  setSample(id, planes, rate = this.rate) {
    if (!Array.isArray(planes) || !planes.length || !planes[0]?.length || !Number.isFinite(rate) || rate <= 0) throw new Error('Invalid sample');
    const length = Math.min(...planes.slice(0, 2).map(p => p.length));
    this.samples.set(id, { planes: planes.slice(0, 2).map(p => Float32Array.from(p, x => Number.isFinite(x) ? x : 0)), length, rate });
  }
  schedule(event) {
    if (!event || !Number.isFinite(event.frame)) return;
    this.queue.push({ ...event, frame: Math.max(0, Math.round(event.frame)) }); this.queue.sort((a, b) => a.frame - b.frame);
  }
  clearQueue(from = 0, slot = null, tag = null) { this.queue = this.queue.filter(e => e.frame < from || (slot !== null && e.slot !== slot) || (tag !== null && e.tag !== tag)); }
  stop(slot = null) { for (const v of this.voices) if (slot === null || v.slot === slot) { v.releasing = true; v.releaseAge = 0; } }
  trigger(e) {
    if (e.type === 'stop') { this.stop(e.slot ?? null); return; }
    if (e.type === 'off') { for (const v of this.voices) if (v.slot === e.slot && v.mode === 'gate') { v.releasing = true; v.releaseAge = 0; } return; }
    const sample = this.samples.get(e.sample ?? e.slot); if (!sample) return;
    if (e.choke) this.voices = this.voices.filter(v => v.choke !== e.choke);
    const start = Math.round(clamp(e.start, 0, 1) * (sample.length - 1));
    const end = Math.max(start + 1, Math.round(clamp(e.end, 0, 1, 1) * sample.length));
    const loopStart = Math.max(start, Math.min(end - 1, Math.round(clamp(e.loopStart, 0, 1) * sample.length)));
    const pitch = clamp(e.pitch, -48, 48, 0); const pan = clamp(e.pan, -1, 1, 0);
    this.voices.push({ sample, slot: e.slot, choke: e.choke || 0, pos: start, start, end, loopStart,
      mode: ['loop', 'gate'].includes(e.mode) ? e.mode : 'oneshot', speed: sample.rate / this.rate * 2 ** (pitch / 12),
      gain: clamp(e.velocity, 0, 1, 1) * clamp(e.volume, 0, 2, 1), pan, age: 0,
      attack: Math.round(clamp(e.attack, 0, 10) * this.rate), release: Math.max(16, Math.round(clamp(e.release, 0, 10, 0.01) * this.rate)),
      releasing: false, releaseAge: 0, grainStarts: new Float64Array([-1e9,-1e9]), grainPositions: new Float64Array(2) });
    if (this.voices.length > this.maxVoices) this.voices.shift();
  }
  render(output, frame = 0) {
    const length = output[0]?.length || 0; for (const plane of output) plane.fill(0);
    for (let i = 0; i < length; i++) {
      while (this.queue.length && this.queue[0].frame <= frame + i) this.trigger(this.queue.shift());
      let left = 0, right = 0;
      for (let n = this.voices.length - 1; n >= 0; n--) {
        const v = this.voices[n];
        if (v.pos >= v.end) {
          if (v.mode === 'loop') v.pos = v.loopStart + (v.pos - v.loopStart) % (v.end - v.loopStart);
          else { this.voices.splice(n, 1); continue; }
        }
        const a = Math.floor(v.pos), f = v.pos - a, b = Math.min(a + 1, v.end - 1);
        const env = (v.attack ? Math.min(1, v.age / v.attack) : 1) * (v.releasing ? Math.max(0, 1 - v.releaseAge / v.release) : 1);
        const x = v.sample.planes[0], y = v.sample.planes[1] || x;
        const g = v.gain * env;
        let l=x[a]+(x[b]-x[a])*f,r=y[a]+(y[b]-y[a])*f;
        if (this.durationFactor !== 1) {
          const hop=128;if(v.age%hop===0||v.grainStarts[0]<-1e8){const slot=Math.floor(v.age/hop)%2;v.grainStarts[slot]=v.age;v.grainPositions[slot]=v.pos;}
          l=0;r=0;
          for(let k=0;k<2;k++){const age=v.age-v.grainStarts[k];if(age<0||age>=hop*2)continue;let pos=v.grainPositions[k]+age*v.speed*this.pitchRate;
            if(v.mode==='loop'&&pos>=v.end)pos=v.loopStart+(pos-v.loopStart)%(v.end-v.loopStart);if(pos<v.start||pos>=v.end)continue;
            const a=Math.floor(pos),b=Math.min(a+1,v.end-1),f=pos-a,w=Math.sin(Math.PI*age/(hop*2))**2;l+=(x[a]+(x[b]-x[a])*f)*w;r+=(y[a]+(y[b]-y[a])*f)*w;
          }
        }
        left += l*g*Math.min(1,1-v.pan);right += r*g*Math.min(1,1+v.pan);
        v.pos += v.speed*this.pitchRate/this.durationFactor; v.age++;
        if (v.releasing && ++v.releaseAge >= v.release) this.voices.splice(n, 1);
      }
      if (output[0]) output[0][i] = left;
      if (output[1]) output[1][i] = right;
    }
  }
}
// Local kit synthesis: independent waveforms/noise, no manufacturer sound library.
export function makePadSound(kind, rate = 48000, seconds = 0.5) {
  const out = new Float32Array(Math.round(rate * seconds)); let phase = 0, seed = 12345;
  for (let i = 0; i < out.length; i++) {
    const t = i / rate; seed = (Math.imul(seed, 1664525) + 1013904223) | 0;
    const noise = seed / 2147483648;
    const hz = kind === 'kick' ? 42 + 140 * Math.exp(-35 * t) : kind === 'bass' ? 65.406 : 220;
    phase += 2 * Math.PI * hz / rate;
    out[i] = kind === 'kick' ? Math.sin(phase) * Math.exp(-t * 10)
      : kind === 'bass' ? (2 / Math.PI * Math.asin(Math.sin(phase))) * Math.exp(-t * 5)
      : kind === 'hat' ? noise * Math.exp(-t * 60) * 0.35
      : kind === 'clap' ? noise * Math.exp(-t * 18) * (0.3 + 0.4 * Math.sin(t * 500) ** 2)
      : (noise * 0.6 + Math.sin(phase) * 0.3) * Math.exp(-t * 16);
  }
  return [out];
}
