// Copyright (c) 2026 M3DS AI. All rights reserved. See LICENSE.
import { BEAT_FX_TYPES, BEAT_FX_BEATS } from '../core/fx.js';
export const FX_PAD_DEFAULTS = [
  { name: 'Echo Out', type: 'ECHO', beat: 1, amount: .5, target: 'MASTER', mode: 'hold' },
  { name: 'Filter Sweep', type: 'FILTER', beat: 4, amount: .5, target: 'A', mode: 'hold' },
  { name: 'Beat Roll', type: 'ROLL', beat: .5, amount: .5, target: 'B', mode: 'hold' },
  { name: 'Reverb Wash', type: 'REVERB', beat: 50, amount: .5, target: 'MASTER', mode: 'latch' },
];
export function cleanFxPads(value) {
  return FX_PAD_DEFAULTS.map((fallback, i) => {
    const p = value?.[i] || {};
    const type = BEAT_FX_TYPES.includes(p.type) ? p.type : fallback.type;
    const beat = BEAT_FX_BEATS[type].includes(p.beat) ? p.beat : type === fallback.type ? fallback.beat : BEAT_FX_BEATS[type][0];
    return { name: typeof p.name === 'string' ? p.name.trim().slice(0, 32) || fallback.name : fallback.name,
      type, beat,
      amount: Number.isFinite(p.amount) ? Math.max(0, Math.min(1, p.amount)) : fallback.amount,
      target: ['A', 'B', 'MASTER'].includes(p.target) ? p.target : fallback.target,
      mode: p.mode === 'latch' ? 'latch' : p.mode === 'hold' ? 'hold' : fallback.mode };
  });
}
// Ownership includes the resolved channel: remapping or hardware edits relinquish
// the bank's active indicator without later releasing somebody else's effect.
export class PerformanceFxBank {
  constructor(fx, decks, pads) { this.fx = fx; this.decks = decks; this.pads = cleanFxPads(pads); this.owner = null; }
  signature() { const f = this.fx; return JSON.stringify([f.type, f.channel, f.fraction, f.timeMillis, f.level, f.depth, f.frequencyBands, f.quantize, f.active, f.xpadTouched, f.xpadPosition]); }
  channel(target) { return target === 'MASTER' ? 'MASTER' : `CH${this.decks.find(d => d.id === target).mixerChannel + 1}`; }
  tick() {
    if (!this.owner) return;
    if (this.signature() !== this.owner.signature) this.owner = null;
    else if (this.channel(this.pads[this.owner.index].target) !== this.fx.channel) this.reset();
  }
  start(index) {
    this.tick(); const p = this.pads[index];
    if (p.mode === 'latch' && this.owner?.index === index) { this.reset(); return; }
    const f = this.fx; f.active = false; f.xpadTouched = false;
    for (let i = 0; i < BEAT_FX_TYPES.length && f.type !== p.type; i++) f.cycleType(1);
    f.setChannel(this.channel(p.target)); f.setFraction(f.fractions.includes(p.beat) ? p.beat : f.fractions[0]);
    f.setLevel(p.amount); f.setDepth(p.amount);
    for (const band of ['LOW', 'MID', 'HI']) f.setFrequencyBand(band, true);
    f.active = true;
    this.owner = { index, signature: this.signature() };
  }
  release(index) { this.tick(); if (this.owner?.index === index && this.pads[index].mode === 'hold') this.reset(); }
  stopOwned() { this.tick(); if (this.owner) this.reset(); }
  reset() { this.fx.active = false; this.fx.xpadTouched = false; this.owner = null; }
}
