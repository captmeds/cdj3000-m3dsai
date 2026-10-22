// Copyright (c) 2026 M3DS AI. All rights reserved. See LICENSE.
// View adapters over the existing jog, sync-phase and cue-bank APIs.
export class NudgeHold {
  constructor(deck, enabled) { this.deck = deck; this.enabled = enabled; this.held = new Set(); this.direction = 0; this.track = null; }
  begin(direction) {
    const d = this.deck;
    if (!this.enabled() || !d.loaded || !d.playing || d.locked || d.jogTouching || d.playhead.scratching) return;
    this.track = d.track; this.held.add(direction); this.tick();
  }
  end(direction) { this.held.delete(direction); this.tick(); }
  stop() {
    this.held.clear();
    // A physical jog touch owns its own release; do not clear that touch here.
    if (this.direction && !this.deck.jogTouching) this.deck.releaseJog();
    this.direction = 0; this.track = null;
  }
  tick() {
    if (!this.held.size) { if (this.direction || this.track) this.stop(); return; }
    const d = this.deck;
    if (!this.enabled() || !d.playing || !d.loaded || d.locked || d.track !== this.track || d.jogTouching || d.playhead.scratching) { this.stop(); return; }
    const direction = Math.sign([...this.held].reduce((sum, value) => sum + value, 0));
    if (direction !== this.direction) {
      if (this.direction) d.releaseJog();
      this.direction = direction;
      // A small outer-jog turn starts a gentle bend; zero turns on subsequent
      // model frames maintains it without accumulating towards maximum bend.
      if (direction) d.rotateJog(direction / 24, { outer: true });
    } else if (direction) d.rotateJog(0, { outer: true });
  }
}

export function phaseReading(rig, deck, sampler = null) {
  const master = rig.masterDeck;
  const valid = d => d?.loaded && Number.isFinite(d.position) && d.grid?.bpm > 0 && Number.isFinite(d.grid.offset);
  if (sampler?.enabled) {
    if (!valid(deck) || !(sampler.unit.bpm > 0)) return { state: 'unavailable', beats: null, ms: null, reference: 'DJS', estimated: false };
    // SamplerMaster.error uses audible seconds and the opposite sign from the
    // deck-master correction. Adapt its public reading, preserving its clock.
    const seconds = -sampler.error(deck), beats = Math.max(-.5, Math.min(.5, seconds / deck.beatSeconds));
    if (!Number.isFinite(beats)) return { state: 'unavailable', beats: null, ms: null, reference: 'DJS', estimated: false };
    return { state: !deck.playing || !sampler.unit.playing ? 'paused' : Math.abs(beats) <= .02 ? 'aligned' : beats > 0 ? 'behind' : 'ahead', beats, ms: seconds * 1000, reference: 'DJS', estimated: !deck.track.gridDetected };
  }
  if (!valid(deck) || !valid(master)) return { state: 'unavailable', beats: null, ms: null, reference: master?.id, estimated: false };
  const estimated = !deck.track.gridDetected || !master.track.gridDetected;
  if (deck === master) return { state: 'reference', beats: 0, ms: 0, reference: master.id, estimated };
  const seconds = rig.phaseError(deck, master, deck.sync ? deck.syncFactor ?? 1 : 1);
  if (!Number.isFinite(seconds) || !(deck.rate > 0)) return { state: 'unavailable', beats: null, ms: null, reference: master.id, estimated };
  const beats = Math.max(-.5, Math.min(.5, seconds / deck.grid.beatSeconds));
  return { state: !deck.playing || !master.playing ? 'paused' : Math.abs(beats) <= .02 ? 'aligned' : beats > 0 ? 'behind' : 'ahead', beats, ms: seconds / deck.rate * 1000, reference: master.id, estimated };
}

export function cuePadState(deck, index) {
  const at = deck.cues.at(index), set = at !== null;
  const loop = set && deck.cues.isLoop(index), value = deck.cues.values[index];
  const active = loop && deck.loops.active && Math.abs(deck.loops.in - value.in) < .001 && Math.abs(deck.loops.out - value.out) < .001;
  const name = set ? String(deck.cues.nameFor(index) || (loop ? 'Saved loop' : 'Hot cue')).slice(0, 80) : 'Set cue';
  const color = deck.cues.colorFor(index);
  return { set, loop, active, at, name, color: /^#[0-9a-f]{6}$/i.test(color || '') ? color : '#78cfff' };
}
