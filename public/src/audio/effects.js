// Portions (c) Dinkum, MIT, see THIRD-PARTY-NOTICES.md. Other parts Copyright (c) 2026 M3DS AI. All rights reserved. See LICENSE.
import { clamp } from '../core/units.js';
import {
  BEAT_FX_SPECS,
  FX_FREQUENCY_SPLIT_HZ,
  helixOverlayFeedback,
  mobiusOscillatorLevel,
  quantizeOffsetSeconds,
  soundColorParameters,
  spiralFeedback,
  transGateOffset,
  xpadFilterCutoffHz,
  xpadWaveform,
  BEAT_FX_BALANCE_TYPES,
  beatFxBalanceGains,
} from '../core/fx.js';
import { MIC_LOW_CUT_HZ } from '../core/mixer.js';
import { glide, hold } from './params.js';

/**
 * Mixer effect units.
 *
 * SOUND COLOR FX is per channel and is switched by one centre-detented knob:
 * anti-clockwise and clockwise are the two directions of the selected effect, and
 * dead centre is a hard bypass. BEAT FX is a send/return around the path the CH
 * SELECT button picks, so the rack below is the wet side of that pair and the
 * original sound stays the channel's own path (manual p47 item 10, p56 footnotes
 * 1-2). The MIC section is its own channel — low cut, two band EQ, three
 * microphone effects and a reverb — that lands on the master sum past the
 * talkover.
 *
 * The units are built once and cross-gated, so changing effect never rebuilds the
 * graph mid-set (which would click). Both racks implement the DJM-A9's lists and
 * nothing else: there is no pitch, brake or slip-roll unit to gate, and MOBIUS,
 * TRIPLET FILTER, TRIPLET ROLL and HELIX all have a live path.
 */

export function createImpulseResponse(ctx, { seconds = 2.4, decay = 3.2 } = {}) {
  const length = Math.max(1, Math.floor(ctx.sampleRate * seconds));
  const impulse = ctx.createBuffer(2, length, ctx.sampleRate);
  for (let channel = 0; channel < 2; channel += 1) {
    const data = impulse.getChannelData(channel);
    for (let i = 0; i < length; i += 1) {
      data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / length, decay);
    }
  }
  return impulse;
}

export function createNoiseBuffer(ctx, seconds = 1) {
  const length = Math.floor(ctx.sampleRate * seconds);
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < length; i += 1) data[i] = Math.random() * 2 - 1;
  return buffer;
}

/**
 * The Sound Color FX that add to the channel rather than process it. The manual
 * gives each character's two directions (p40-41) and does not say which of them
 * layers over the sound; this split is the model's decision — SPACE, DUB ECHO
 * and NOISE read as a colour laid over the channel, while a filter or a sweep
 * has to replace the sound to read as an effect at all. The rest cross-fade dry
 * against wet by the knob amount.
 */
const ADDITIVE_COLOR_FX = new Set(['SPACE', 'DUB ECHO', 'NOISE']);

/**
 * FILTER is a filter, not a blend: once the knob leaves centre the whole sound
 * goes through it, and the corner's sweep is the effect. Cross-fading dry against
 * the filtered sound would leave half the bass under a high-pass at half travel,
 * and a filter that only fully cuts at the end stop.
 */
const FILTERING_COLOR_FX = new Set(['FILTER']);

/**
 * Keeps only the selected branch of an effect in the rendered graph. A branch is
 * `{ head, tail, ring }`: `head` is fed from the effect's input (none for a branch
 * that is a sound of its own), `tail` feeds the wet sum, and `ring` is how long, in
 * seconds, whatever is inside it can go on sounding once its input stops — a reverb's
 * impulse, an echo's delay line.
 *
 * Muting a branch with a gain is not enough to stop it costing anything: a branch
 * that is fed the music keeps computing, and one that is still pulled from the
 * wet sum keeps computing whatever is inside it — a convolver in a feedback loop,
 * a free-running oscillator, an oversampled wave shaper. A branch attached at
 * neither end is not reachable from the output, and the browser does not render
 * it at all.
 *
 * A branch that is left stops being fed after `linger` seconds — longer than the
 * gain ramps that fade it out, so switching never cuts a branch while it is heard —
 * and leaves the wet sum `ring` seconds after that. The wait for the ring is not for
 * the listener (the branch is already faded) but for the branch: a node out of the
 * graph is frozen, not cleared, so a reverb detached mid-tail would play that old
 * tail the next time it is attached. Left to ring out on silence first, what it
 * freezes is silence.
 */
class BranchRouter {
  constructor(input, wet, { linger = 0 } = {}) {
    this.input = input;
    this.wet = wet;
    this.linger = linger;
    this.current = null;
  }

  select(branch) {
    if (branch === this.current) return;
    const previous = this.current;
    this.current = branch;
    if (branch) {
      BranchRouter.cancel(branch);
      if (branch.head && !branch.fed) {
        this.input.connect(branch.head);
        branch.fed = true;
      }
      if (!branch.heard) {
        branch.tail.connect(this.wet);
        branch.heard = true;
      }
    }
    if (previous) this.release(previous);
  }

  /** Stop feeding `branch`, then take it out of the wet sum once it has rung out. */
  release(branch) {
    const later = (seconds, action) => {
      if (seconds <= 0) {
        action();
        return null;
      }
      return setTimeout(action, seconds * 1000);
    };
    const unfeed = () => {
      if (branch === this.current || !branch.fed) return;
      this.input.disconnect(branch.head);
      branch.fed = false;
    };
    const unhear = () => {
      if (branch === this.current || !branch.heard) return;
      branch.tail.disconnect(this.wet);
      branch.heard = false;
    };
    branch.timers = [later(this.linger, unfeed), later(this.linger + (branch.ring ?? 0), unhear)];
  }

  static cancel(branch) {
    for (const timer of branch.timers ?? []) clearTimeout(timer);
    branch.timers = [];
  }
}

/** One channel's SOUND COLOR FX: input -> bypass/wet mix -> output. */
export class SoundColorFx {
  constructor(ctx) {
    this.ctx = ctx;
    this.input = ctx.createGain();
    this.output = ctx.createGain();
    this.dry = ctx.createGain();
    this.wet = ctx.createGain();
    this.wet.gain.value = 0;
    this.input.connect(this.dry).connect(this.output);

    // FILTER and SWEEP both ride this one filter.
    this.filter = ctx.createBiquadFilter();
    this.filter.type = 'lowpass';
    this.filter.frequency.value = 20000;
    this.filter.Q.value = 1;
    // X7: a second, fixed Butterworth stage makes FILTER a 4-pole (24 dB/oct) sweep
    // like a DJ mixer's, with the resonance on the first stage; SWEEP bypasses it (allpass).
    this.filter2 = ctx.createBiquadFilter();
    this.filter2.type = 'lowpass';
    this.filter2.frequency.value = 20000;
    this.filter2.Q.value = -5.3;
    // The filter branch has its own gain, like every other branch, so it fades out
    // with them when the type changes instead of staying in the wet sum.
    this.filterGain = ctx.createGain();
    this.filterGain.gain.value = 0;
    this.filter.connect(this.filter2).connect(this.filterGain);

    this.shaper = ctx.createWaveShaper();
    this.shaperGain = ctx.createGain();
    this.shaperGain.gain.value = 0;
    // CRUSH clockwise passes the crushed sound through a high-pass filter
    // (manual p41), so the crusher sits behind one.
    this.crushHighpass = ctx.createBiquadFilter();
    this.crushHighpass.type = 'highpass';
    this.crushHighpass.frequency.value = 20;
    this.shaperGain.connect(this.shaper).connect(this.crushHighpass);
    this.bits = null;

    this.noise = ctx.createBufferSource();
    this.noise.buffer = createNoiseBuffer(ctx, 2);
    this.noise.loop = true;
    this.noiseBand = ctx.createBiquadFilter();
    this.noiseBand.type = 'bandpass';
    this.noiseBand.frequency.value = 2000;
    this.noiseGain = ctx.createGain();
    this.noiseGain.gain.value = 0;
    this.noise.connect(this.noiseBand).connect(this.noiseGain);
    this.noise.start();

    this.delay = ctx.createDelay(1.5);
    this.delayFeedback = ctx.createGain();
    this.delayFeedback.gain.value = 0;
    this.delayTone = ctx.createBiquadFilter();
    this.delayTone.type = 'lowpass';
    this.delayTone.frequency.value = 6000;
    this.delayGain = ctx.createGain();
    this.delayGain.gain.value = 0;
    this.delay.connect(this.delayTone).connect(this.delayFeedback).connect(this.delay);
    this.delay.connect(this.delayGain);

    this.reverb = ctx.createConvolver();
    this.reverb.buffer = createImpulseResponse(ctx, { seconds: 3, decay: 2.4 });
    // SPACE's PARAMETER is a feedback amount (manual p40), which a convolver can
    // only have as a loop back into itself.
    this.reverbTone = ctx.createBiquadFilter();
    this.reverbTone.type = 'peaking';
    this.reverbTone.frequency.value = 1200;
    this.reverbTone.Q.value = 0.7;
    this.reverbGain = ctx.createGain();
    this.reverbGain.gain.value = 0;
    this.reverbFeedback = ctx.createGain();
    this.reverbFeedback.gain.value = 0;
    this.reverb.connect(this.reverbTone).connect(this.reverbGain);
    this.reverbGain.connect(this.reverbFeedback).connect(this.reverb);

    this.wet.connect(this.output);

    // Only the selected mode's branch is in the graph (BranchRouter). Beyond the
    // cost — the SPACE convolver alone is a three-second stereo convolution per
    // channel — a branch left in the wet sum is heard: the filter branch used to
    // add a second copy of the music, +6 dB, to every additive type.
    const filterBranch = { head: this.filter, tail: this.filterGain };
    this.branches = {
      lowpass: filterBranch, highpass: filterBranch, bandpass: filterBranch, notch: filterBranch,
      bits: { head: this.shaperGain, tail: this.crushHighpass },
      noise: { head: null, tail: this.noiseGain },
      // The echo can hold its longest delay; the reverb rings for its impulse.
      delay: { head: this.delay, tail: this.delayGain, ring: 1.6 },
      reverb: { head: this.reverb, tail: this.reverbGain, ring: 3.2 },
    };
    this.router = new BranchRouter(this.input, this.wet, { linger: 0.1 });
  }

  /**
   * Applied every frame from the channel's colour knob position, the mixer's
   * shared PARAMETER knob and the selected type. Every branch the manual
   * describes is set here; the ones the type does not use are muted so the graph
   * never carries a stale effect. Every figure it applies comes from
   * `soundColorParameters` in `src/core/fx.js` — the unit does no arithmetic of
   * its own on the manual's roles.
   */
  setParameters(type, value, parameter = 0.5, eq = {}, enabled = true) {
    const params = soundColorParameters(type, value, parameter, eq);
    const { mode, amount, cutoffHz, resonanceDb, bits, feedback, seconds, wet, volume, centerHz, q, toneHz, highpassHz, noiseQ } = params;
    // The section's own switch is part of the law, not just the knob: the manual has
    // pressing the running effect's button again turn the section off (p39), and what
    // is heard then is the original sound, which is the dry path at full.
    const bypass = !enabled || amount < 1e-4;
    const now = this.ctx.currentTime;
    const ramp = (node, target, time = 0.01) => glide(node, target, now, time);

    const additive = ADDITIVE_COLOR_FX.has(type);
    // At the knob's centre the wet path is shut, so no branch is needed: the
    // resting state of every channel costs no effect processing at all.
    this.router.select(bypass ? null : this.branches[mode] ?? null);
    // Ramped, like every other parameter here: this runs once a frame while the
    // knob turns, and a stepped gain is heard as zipper noise.
    const filtering = FILTERING_COLOR_FX.has(type);
    const dry = additive ? 1 : filtering ? 0 : 1 - clamp(amount, 0, 1);
    const wetLevel = additive || filtering ? 1 : clamp(amount, 0, 1);
    ramp(this.dry.gain, bypass ? 1 : dry);
    ramp(this.wet.gain, bypass ? 0 : wetLevel);
    // Web Audio reads Q in dB for the low-pass and high-pass modes, so the
    // FILTER's PARAMETER knob arrives as the model's 1 dB to 6 dB of resonance
    // (manual p41 gives the knob the role and no figure) — enough to hear the
    // peak without the sweep overshooting the master. SWEEP's q is a plain Q —
    // the bandwidth of its notch and band-pass modes.
    ramp(this.filter.Q, bypass ? 1 : q ?? resonanceDb ?? 1);
    ramp(this.filter.frequency, bypass ? 20000 : centerHz ?? cutoffHz ?? 20000);
    // Every branch that is not in use is closed, so switching effect mid-set
    // cannot leak the previous one.
    ramp(this.filterGain.gain, 0);
    ramp(this.noiseGain.gain, 0);
    ramp(this.shaperGain.gain, 0);
    ramp(this.delayGain.gain, 0);
    ramp(this.delayFeedback.gain, 0);
    ramp(this.reverbGain.gain, 0);
    ramp(this.reverbFeedback.gain, 0);
    ramp(this.crushHighpass.frequency, 20);
    // At the centre every branch stays closed, feedback included: an echo left
    // circulating behind a muted wet path would come back, stale, the next time
    // the knob leaves centre.
    if (bypass) return { bypass, mode };
    switch (mode) {
      case 'lowpass':
      case 'highpass':
      case 'bandpass':
      case 'notch':
        if (this.filter.type !== mode) this.filter.type = mode;
        {
          const fourPole = mode === 'lowpass' || mode === 'highpass';
          const second = fourPole ? mode : 'allpass';
          if (this.filter2.type !== second) this.filter2.type = second;
          ramp(this.filter2.frequency, fourPole ? (centerHz ?? cutoffHz ?? 20000) : 20000);
          // Half the resonant peak is taken back so a full PARAMETER does not jump the master.
          const peak = fourPole ? Math.max(0, (resonanceDb ?? 2.3) - 2.3) : 0;
          ramp(this.filterGain.gain, Math.pow(10, -peak / 40));
        }
        break;
      case 'bits':
        // A new curve is a new allocation and a copy onto the audio thread, so it
        // is only built when the bit depth actually changes.
        if (this.bits !== bits) {
          this.shaper.curve = bitsCurve(bits);
          this.bits = bits;
        }
        ramp(this.shaperGain.gain, 1);
        ramp(this.crushHighpass.frequency, highpassHz ?? 20);
        break;
      case 'noise':
        // PARAMETER is the volume of the noise; COLOR moves the filter it
        // passes through and the channel's EQ/ISO knobs are the noise's quality
        // (manual p41). Both the corner and the band's Q come from the model.
        ramp(this.noiseBand.frequency, cutoffHz ?? 1200);
        ramp(this.noiseBand.Q, noiseQ ?? 1);
        ramp(this.noiseGain.gain, (volume ?? 0.5) * 0.5);
        break;
      case 'delay':
        ramp(this.delay.delayTime, seconds);
        ramp(this.delayFeedback.gain, feedback ?? 0);
        ramp(this.delayTone.frequency, toneHz ?? 6000);
        ramp(this.delayGain.gain, amount);
        break;
      case 'reverb':
      default:
        ramp(this.reverbTone.frequency, toneHz ?? 1200);
        ramp(this.reverbTone.gain, amount * 8);
        ramp(this.reverbGain.gain, (wet ?? amount) * 0.9);
        ramp(this.reverbFeedback.gain, (feedback ?? 0) * 0.8);
        break;
    }
    return { bypass, mode };
  }
}

function bitsCurve(bits = 8) {
  const levels = Math.pow(2, clamp(bits, 2, 16));
  const samples = 1024;
  const curve = new Float32Array(samples);
  for (let i = 0; i < samples; i += 1) {
    const x = (i / (samples - 1)) * 2 - 1;
    curve[i] = Math.round(x * levels) / levels;
  }
  return curve;
}

/**
 * BEAT FX — the unit itself, which is the wet side of the send/return the engine
 * wires around the CH SELECT path (manual p47 item 10, p56 footnotes 1-2). It has
 * no dry path of its own: the original sound is the channel's own path, and
 * LEVEL/DEPTH's balance on it is `Mixer.beatFxBalance` (manual p48 item 12,
 * p52-56). Every effect the A9 has is wired once; `setType` opens the wet path for
 * the selected one, and the timing parameter is shared, which is exactly how a
 * beat effect behaves when you change the beat fraction on the fly.
 *
 * The units that move on the beat — FILTER's cut-off sweep, FLANGER's, PHASER's,
 * TRANS's gate and MOBIUS's oscillator sweep — are started together by
 * `alignToGrid`, which is what QUANTIZE drives (manual p47 item 6, p49).
 *
 * Every knob this rack reads belongs to a row of the manual's table (p52-56):
 * which effects LEVEL/DEPTH moves the original sound for comes from
 * `Mixer.beatFxBalance` and BEAT_FX_BALANCE_TYPES, and the four effects whose row
 * gives that knob a second job — SPIRAL's feedback, HELIX's overlay ratio,
 * TRANS's duty and MOBIUS's oscillator volume — take their laws from
 * src/core/fx.js rather than from figures of their own.
 */
export class BeatFxRack {
  constructor(ctx) {
    this.ctx = ctx;
    this.input = ctx.createGain();
    this.output = ctx.createGain();
    this.wet = ctx.createGain();
    this.wet.gain.value = 0;
    // The moving units, in one list: QUANTIZE starts them together (manual p47
    // item 6, p49). `timing` is the effect time `setTiming` was last handed, and
    // `gridKey` what the units were started against, so a frame that changes
    // nothing does not restart them.
    this.movingUnits = [];
    this.deadUnits = [];
    this.timing = 0;
    this.gridKey = null;
    this.quantizeGrid = false;

    // FX FREQUENCY (LOW, MID, HI): the wet path can be split into the three
    // bands so each button gates its own range (manual p48 item 8). The split is
    // only in circuit when a band is off; with all three on the effect is full
    // bandwidth and takes the direct path. The corners are the model's figures
    // (FX_FREQUENCY_SPLIT_HZ) — the manual prints the three buttons and not
    // where the split parts.
    this.direct = ctx.createGain();
    this.direct.gain.value = 1;
    this.bandSplit = ctx.createGain();
    this.bandSplit.gain.value = 0;
    this.wet.connect(this.direct).connect(this.output);
    this.wet.connect(this.bandSplit);
    this.bandPaths = {
      low: bandPath(ctx, this.bandSplit, this.output, 'lowpass', FX_FREQUENCY_SPLIT_HZ.low),
      mid: bandPath(ctx, this.bandSplit, this.output, 'bandpass', FX_FREQUENCY_SPLIT_HZ.mid),
      high: bandPath(ctx, this.bandSplit, this.output, 'highpass', FX_FREQUENCY_SPLIT_HZ.high),
    };

    // DELAY / ECHO / SPIRAL / HELIX / ROLL / TRIPLET ROLL
    this.delay = ctx.createDelay(4);
    this.delay.delayTime.value = 0.25;
    this.delayFeedback = ctx.createGain();
    this.delayFeedback.gain.value = 0;
    this.delayTone = ctx.createBiquadFilter();
    this.delayTone.type = 'lowpass';
    this.delayTone.frequency.value = 6000;
    this.delayGain = ctx.createGain();
    this.delay.connect(this.delayTone).connect(this.delayFeedback).connect(this.delay);
    this.delay.connect(this.delayGain);

    // PING PONG: two delay lines feeding each other across the stereo field.
    this.pingL = ctx.createDelay(4);
    this.pingR = ctx.createDelay(4);
    this.pingFeedbackL = ctx.createGain();
    this.pingFeedbackR = ctx.createGain();
    this.pingFeedbackL.gain.value = 0.5;
    this.pingFeedbackR.gain.value = 0.5;
    this.pingPanL = ctx.createStereoPanner(-1);
    this.pingPanR = ctx.createStereoPanner(1);
    this.pingGain = ctx.createGain();
    this.pingGain.gain.value = 0;
    this.pingL.connect(this.pingPanL).connect(this.pingGain);
    this.pingL.connect(this.pingFeedbackL).connect(this.pingR);
    this.pingR.connect(this.pingPanR).connect(this.pingGain);
    this.pingR.connect(this.pingFeedbackR).connect(this.pingL);

    // REVERB: the X-PAD moves the cut-off frequency of its filter (manual p53).
    this.reverb = ctx.createConvolver();
    this.reverb.buffer = createImpulseResponse(ctx, { seconds: 3.4, decay: 2.8 });
    this.reverbTone = ctx.createBiquadFilter();
    this.reverbTone.type = 'lowpass';
    this.reverbTone.frequency.value = 12000;
    this.reverbGain = ctx.createGain();
    this.reverbGain.gain.value = 0;
    this.reverb.connect(this.reverbTone).connect(this.reverbGain);

    // FILTER and TRIPLET FILTER: one cut-off frequency cycling on the beat, the
    // triplet version simply running the triplet beat ladder (manual p54-55).
    // The LFO walks a low-pass cut-off, which is the sweep the manual describes.
    this.filter = ctx.createBiquadFilter();
    this.filter.type = 'lowpass';
    this.filter.frequency.value = 1000;
    this.filter.Q.value = 1;
    this.filterGain = ctx.createGain();
    this.filterGain.gain.value = 0;
    // The LFO drives `detune`, in cents, rather than `frequency`: the sweep moves
    // in octaves either side of the centre, which is how a cut-off sweep is heard,
    // and it can never reach 0 Hz. Swung in hertz, the corner crossed zero every
    // cycle and the filter rang past twice the level it was fed.
    this.filterLfoDepth = ctx.createGain();
    this.filterLfoDepth.gain.value = 2400;
    this.filterLfoDepth.connect(this.filter.detune);
    this.buildMovingUnit('filterLfo', this.filterLfoDepth, { rate: 1 });
    this.filter.connect(this.filterGain);

    // FLANGER: the moving cycle is the beat fraction (manual p54).
    this.flanger = ctx.createDelay(0.05);
    this.flanger.delayTime.value = 0.004;
    this.flangerDepth = ctx.createGain();
    this.flangerDepth.gain.value = 0.002;
    this.flangerDepth.connect(this.flanger.delayTime);
    this.buildMovingUnit('flangerLfo', this.flangerDepth, { rate: 0.25 });
    this.flangerGain = ctx.createGain();
    this.flangerGain.gain.value = 0;
    this.flanger.connect(this.flangerGain);

    // PHASER: four allpass stages swept together on the beat.
    this.phaserStages = [];
    let phaserNode = null;
    for (let i = 0; i < 4; i += 1) {
      const stage = ctx.createBiquadFilter();
      stage.type = 'allpass';
      stage.frequency.value = 400 * (i + 1);
      stage.Q.value = 0.7;
      if (phaserNode) phaserNode.connect(stage);
      phaserNode = stage;
      this.phaserStages.push(stage);
    }
    // In cents on `detune`, for the same reason as the FILTER's sweep: the stages
    // move together in octaves and none is swept through 0 Hz.
    this.phaserLfoDepth = ctx.createGain();
    this.phaserLfoDepth.gain.value = 1200;
    for (const stage of this.phaserStages) this.phaserLfoDepth.connect(stage.detune);
    this.buildMovingUnit('phaserLfo', this.phaserLfoDepth, { rate: 0.25 });
    this.phaserGain = ctx.createGain();
    this.phaserGain.gain.value = 0;
    phaserNode.connect(this.phaserGain);

    // TRANS: the cut cycle is the effect time (manual p55) and LEVEL/DEPTH sets
    // the duty (p55, "and duty"). A square oscillator is stuck at a 50% duty, so
    // the gate is a sawtooth through a comparator instead: the saw crosses zero
    // once a cycle and the DC offset moves where, which is the duty. `trans.gain`
    // sits at 0 and the comparator's 0/1 output is what opens it, so the gate is
    // the hard cut the manual describes.
    this.trans = ctx.createGain();
    this.trans.gain.value = 0;
    this.transOffset = ctx.createConstantSource();
    this.transOffset.offset.value = 1; // duty 1: the gate is open, the original sound
    this.transSum = ctx.createGain();
    this.transSum.gain.value = 1;
    this.transOffset.connect(this.transSum);
    this.buildMovingUnit('transLfo', this.transSum, { type: 'sawtooth', rate: 4 });
    this.transComparator = ctx.createWaveShaper();
    this.transComparator.curve = comparatorCurve();
    // The comparator's output is a hard edge, which is what TRANS is; 2x
    // oversampling keeps the edge from folding back as it switches.
    this.transComparator.oversample = '2x';
    this.transSum.connect(this.transComparator).connect(this.trans.gain);
    this.transGain = ctx.createGain();
    this.transGain.gain.value = 0;
    this.trans.connect(this.transGain);
    this.transOffset.start();

    // MOBIUS: an oscillator whose frequency rises (or falls) with the beat, the
    // sweep driven by a saw LFO so it restarts in time (manual p56).
    this.mobius = ctx.createOscillator();
    this.mobius.type = 'sawtooth';
    this.mobius.frequency.value = 110;
    this.mobiusLfoDepth = ctx.createGain();
    this.mobiusLfoDepth.gain.value = 110;
    this.mobiusLfoDepth.connect(this.mobius.frequency);
    this.buildMovingUnit('mobiusLfo', this.mobiusLfoDepth, { type: 'sawtooth', rate: 1 });
    this.mobiusGain = ctx.createGain();
    this.mobiusGain.gain.value = 0;
    this.mobius.connect(this.mobiusGain);
    // The oscillator itself is the sound, not a beat cycle, so it runs from the
    // moment it is built; only the sweep that walks it is a moving unit.
    this.mobius.start();

    this.wet.connect(this.output);

    // Only the selected type's branch is in the graph (BranchRouter): with every
    // branch in it the rack runs a 3.4-second convolution, four swept all-pass
    // stages, the MOBIUS oscillator and an oversampled comparator whatever effect is
    // chosen. `setType` steps the branch gains rather than ramping them, so the
    // branch being left is detached at once — it is already silent.
    // The rings are the longest each unit can hold once its feedback is let go:
    // the four-second delay lines and the 3.4-second impulse.
    const delayBranch = { head: this.delay, tail: this.delayGain, ring: 4.2 };
    const filterBranch = { head: this.filter, tail: this.filterGain };
    this.branches = {
      DELAY: delayBranch, ECHO: delayBranch, SPIRAL: delayBranch, HELIX: delayBranch,
      ROLL: delayBranch, 'TRIPLET ROLL': delayBranch,
      'PING PONG': { head: this.pingL, tail: this.pingGain, ring: 4.2 },
      REVERB: { head: this.reverb, tail: this.reverbGain, ring: 3.6 },
      FILTER: filterBranch, 'TRIPLET FILTER': filterBranch,
      FLANGER: { head: this.flanger, tail: this.flangerGain },
      PHASER: { head: this.phaserStages[0], tail: this.phaserGain },
      TRANS: { head: this.trans, tail: this.transGain },
      MOBIUS: { head: null, tail: this.mobiusGain },
    };
    this.router = new BranchRouter(this.input, this.wet, { linger: 0.1 });
    // Off until the model turns it on (`setEngaged`): the send is open to the CH
    // SELECT path whether or not the effect is on, so an effect that is off would
    // otherwise run on the whole master all the time, heard by no one.
    this.engaged = false;
    this.type = 'DELAY';
    this.setType('DELAY');
  }

  /**
   * ON/OFF (manual p48 item 13) as far as the graph is concerned: whether the effect
   * is heard at all, which the model reports as a mix above zero. Off, the wet path is
   * already faded; the feedback is let go so the delay lines drain, and the unit leaves
   * the graph once they have (BranchRouter). On, the type is set up again from its
   * defaults, which also restores the feedback that was let go.
   */
  setEngaged(on) {
    const engaged = Boolean(on);
    if (engaged === this.engaged) return engaged;
    this.engaged = engaged;
    if (engaged) {
      this.setType(this.type);
    } else {
      hold(this.delayFeedback.gain, 0);
      hold(this.pingFeedbackL.gain, 0);
      hold(this.pingFeedbackR.gain, 0);
      this.router.select(null);
    }
    return engaged;
  }

  /**
   * Build one of the units that moves on the beat: an oscillator at `rate` cycles
   * per second, wired into the gain that scales its sweep. The oscillator is not
   * started here — `startUnits` starts every moving unit together, on the beat
   * while QUANTIZE is receiving the grid and immediately while it is not (manual
   * p47 item 6, p49).
   */
  buildMovingUnit(name, target, { type = 'sine', rate = 1 } = {}) {
    const oscillator = this.ctx.createOscillator();
    oscillator.type = type;
    oscillator.frequency.value = rate;
    oscillator.connect(target);
    this.movingUnits.push({ name, node: oscillator, target, type, rate });
    this[name] = oscillator;
    return oscillator;
  }

  /**
   * Start every moving unit at `when`, on the same sweep gains. An
   * OscillatorNode starts once and has no phase control, so a unit that is
   * already running can only be put back on the grid by starting it again: each
   * one is rebuilt here and reconnected to its depth gain, and the one it
   * replaces is stopped at the same moment. The gain stages, the effects and the
   * taps are untouched — this is a re-start of five oscillators, not a rebuild of
   * the rack, and `alignToGrid` only asks for one when the grid it is aligned to
   * has changed.
   */
  startUnits(when = 0) {
    // The units the last re-align replaced are silent by now — they were stopped
    // at the moment these ones start — so the graph can let go of them.
    for (const dead of this.deadUnits) {
      try {
        dead.disconnect();
      } catch {
        // Already detached: nothing to do.
      }
    }
    this.deadUnits = [];
    for (const unit of this.movingUnits) {
      if (unit.node) {
        try {
          unit.node.stop(when);
        } catch {
          // Never started: there is nothing to stop.
        }
        this.deadUnits.push(unit.node);
      }
      const oscillator = this.ctx.createOscillator();
      oscillator.type = unit.type;
      oscillator.frequency.value = unit.rate;
      oscillator.connect(unit.target);
      oscillator.start(when);
      unit.node = oscillator;
      this[unit.name] = oscillator;
    }
    this.unitStartTime = when;
    return when;
  }

  /**
   * QUANTIZE (manual p47 item 6, p49). `state` is the model's own screen state:
   * 'locked' while the unit is receiving GRID information, 'unavailable' while
   * QUANTIZE is on without a grid, 'off' while the button is out. `bpm` and
   * `beatPhase` are the player feeding the grid — its tempo and how far into its
   * current beat it is, 0..1 — and `gridSource` names that player, which is the
   * CH SELECT position the send is open on.
   *
   * While the state is 'locked' the moving units start on the next beat, at the
   * offset `quantizeOffsetSeconds` works out; in the other two states they start
   * immediately and free-run, which is what the manual's gray screen means.
   *
   * They are re-started only when what they are aligned to changes: the state,
   * the player (`gridSource`, the CH SELECT position) or the effect's own beat
   * fraction (`beats`, the model's value). A tempo change does not re-align them —
   * the unit's cycle and the beat are both the BPM, so a unit started on a beat
   * stays on it — and it is the comparison that runs per frame, not a re-start.
   */
  alignToGrid({ state = 'off', bpm = null, beatPhase = 0, gridSource = null, beats = 0 } = {}) {
    const locked = this.setQuantizeGrid(state === 'locked');
    // A level-typed effect has no beat-derived cycle (REVERB, manual p53), so its
    // own parameter does not re-align anything.
    const cycle = locked && this.timing > 0 && Number(beats) !== 0
      ? Number(beats).toFixed(3)
      : 'none';
    const key = `${locked}:${gridSource}:${cycle}`;
    if (key === this.gridKey) return 0;
    this.gridKey = key;
    const offset = locked ? quantizeOffsetSeconds(beatPhase, { bpm, quantizeGrid: true }) : 0;
    this.startUnits(this.ctx.currentTime + offset);
    return offset;
  }

  /** Whether the units sit on the grid: the model's `quantizeState === 'locked'` (manual p49). */
  setQuantizeGrid(on) {
    this.quantizeGrid = Boolean(on);
    return this.quantizeGrid;
  }

  /** Effects this rack implements. The A9's list, all of it. */
  static get implemented() {
    return Object.keys(BEAT_FX_SPECS);
  }

  setType(type) {
    this.type = type;
    this.router.select(this.engaged ? this.branches[type] ?? null : null);
    const on = (node, value) => {
      if (node) hold(node.gain, value);
    };
    on(this.delayGain, 0);
    on(this.pingGain, 0);
    on(this.reverbGain, 0);
    on(this.filterGain, 0);
    on(this.flangerGain, 0);
    on(this.phaserGain, 0);
    on(this.transGain, 0);
    on(this.mobiusGain, 0);
    hold(this.delayFeedback.gain, 0);
    hold(this.delayTone.frequency, 6000);
    hold(this.pingFeedbackL.gain, 0.5);
    hold(this.pingFeedbackR.gain, 0.5);
    switch (type) {
      case 'DELAY':
        on(this.delayGain, 0.7);
        hold(this.delayFeedback.gain, 0.32);
        break;
      case 'ECHO':
        on(this.delayGain, 0.8);
        hold(this.delayFeedback.gain, 0.62);
        hold(this.delayTone.frequency, 3800);
        break;
      case 'SPIRAL':
        on(this.delayGain, 0.8);
        // LEVEL/DEPTH owns the feedback from here on (setMix, manual p53); this
        // is only the value the type starts on.
        hold(this.delayFeedback.gain, 0.7);
        hold(this.delayTone.frequency, 5200);
        break;
      case 'HELIX':
        // A recorded slice repeated with the overlay ratio set by LEVEL/DEPTH:
        // all the way clockwise fixes the output sound, which is the manual's
        // own note on the row (p53). setMix owns that ratio.
        on(this.delayGain, 0.9);
        hold(this.delayFeedback.gain, 0.96);
        hold(this.delayTone.frequency, 8000);
        break;
      case 'ROLL':
      case 'TRIPLET ROLL':
        // The slice repeats instead of decaying: feedback sits at the edge of
        // holding and LEVEL/DEPTH takes the dry sound out of the balance.
        on(this.delayGain, 0.95);
        hold(this.delayFeedback.gain, 0.95);
        break;
      case 'PING PONG':
        on(this.pingGain, 0.85);
        break;
      case 'REVERB':
        on(this.reverbGain, 0.9);
        break;
      case 'FILTER':
      case 'TRIPLET FILTER':
        on(this.filterGain, 0.9);
        break;
      case 'FLANGER':
        on(this.flangerGain, 0.9);
        break;
      case 'PHASER':
        on(this.phaserGain, 0.9);
        break;
      case 'TRANS':
        on(this.transGain, 0.95);
        break;
      case 'MOBIUS':
        on(this.mobiusGain, 0.5);
        break;
      default:
        break;
    }
    return this.type;
  }

  /**
   * Timing of the effect, in seconds — the model computes it from BPM and beats.
   * The same number is the moving cycle of the cyclic effects, which is what the
   * manual calls the beat fraction for FILTER, FLANGER and PHASER (p54), and it
   * is what `alignToGrid` reads to see whether the units are on the grid.
   *
   * The clamp is the manual's own span, read from the model: 1 ms is the
   * shortest TIME any effect prints (DELAY and ECHO, p52) and 32000 ms the
   * longest (MOBIUS, p56). A level-typed effect has no beat-derived time
   * (REVERB, p53), so nothing is set and the moving units stay where they are.
   */
  setTiming(seconds, { ramp = false } = {}) {
    const value = Number(seconds);
    if (!Number.isFinite(value) || value === 0) {
      this.timing = 0;
      return null;
    }
    const time = clamp(Math.abs(value), MIN_BEAT_FX_TIME, MAX_BEAT_FX_TIME);
    this.timing = time;
    const now = this.ctx.currentTime;
    if (ramp || this.type === 'SPIRAL') {
      // SPIRAL sweeps its delay time, which is what bends the pitch of the repeats.
      glide(this.delay.delayTime, time, now, 0.08);
    } else {
      glide(this.delay.delayTime, time, now, 0.01);
      glide(this.pingL.delayTime, time / 2, now, 0.01);
      glide(this.pingR.delayTime, time / 2, now, 0.01);
    }
    // Every moving unit runs the same cycle, and the record keeps the rate so a
    // unit re-started later starts at the timing the rack is on.
    const rate = 1 / time;
    for (const unit of this.movingUnits) {
      unit.rate = rate;
      if (unit.node) glide(unit.node.frequency, rate, now, 0.02);
    }
    if (this.mobiusLfoDepth) {
      // MOBIUS keeps rising or falling in time with the beat: the beat's sign
      // sets which way the saw LFO walks the oscillator (manual p56).
      glide(this.mobiusLfoDepth.gain, value < 0 ? -110 : 110, now, 0.05);
    }
    return time;
  }

  /**
   * The X-PAD's quantitative parameter, the DEPTH knob (manual p47 item 3: the
   * pad "adjust[s] the time/quantitative parameter for the effect"). For the
   * effects whose X-PAD moves the effect time the model has already folded the
   * slide into `setTiming`; what is left here is the model's own amount for the
   * moving units' sweep. The manual prints each effect's X-PAD target and no
   * travel for the slide (p52-56), so these figures are the model's, and
   * LEVEL/DEPTH's own jobs are in `setMix`.
   */
  setDepth(depth) {
    const now = this.ctx.currentTime;
    glide(this.flangerDepth.gain, 0.0005 + depth * 0.004, now, 0.05);
    // Resonance in dB (a low-pass reads Q that way), topped at the colour FILTER's
    // +6 dB so a sweep through the kick does not clip the return.
    glide(this.filter.Q, 1 + depth * 5, now, 0.05);
    // The sweep's reach either side of 1 kHz: one octave to three (125 Hz-8 kHz).
    glide(this.filterLfoDepth.gain, 1200 + depth * 2400, now, 0.05);
    for (const [index, stage] of this.phaserStages.entries()) {
      glide(stage.frequency, 200 * (index + 1) * (1 + depth * 4), now, 0.05);
    }
    // Half an octave to two octaves either way.
    glide(this.phaserLfoDepth.gain, 600 + depth * 1800, now, 0.05);
    return depth;
  }

  /**
   * The X-PAD (manual p47 item 3): a slide moves the selected effect's
   * parameter. For the effects whose X-PAD moves the time, the model has already
   * folded the position into `setTiming`; the two that move something else read
   * their law from the model, so the pad and its tests share one figure.
   */
  setXpad(position, target) {
    const now = this.ctx.currentTime;
    const value = clamp(position, 0, 1);
    if (target === 'cut-off frequency for the filter') {
      glide(this.reverbTone.frequency, xpadFilterCutoffHz(value), now, 0.05);
    } else if (target === 'waveform of the oscillator') {
      this.mobius.type = xpadWaveform(value);
    }
    return value;
  }

  /** FX FREQUENCY buttons: gate the wet path into the selected bands. */
  setBands(bands = { low: true, mid: true, hi: true }) {
    const low = bands.low !== false;
    const mid = bands.mid !== false;
    const hi = bands.hi !== false;
    const full = low && mid && hi;
    const now = this.ctx.currentTime;
    // With every band open the effect is unfiltered, so the split is taken out
    // of circuit rather than left to sum three filtered copies of itself.
    glide(this.direct.gain, full ? 1 : 0, now, 0.01);
    glide(this.bandSplit.gain, full ? 0 : 1, now, 0.01);
    glide(this.bandPaths.low.gate.gain, low ? 1 : 0, now, 0.01);
    glide(this.bandPaths.mid.gate.gain, mid ? 1 : 0, now, 0.01);
    glide(this.bandPaths.high.gate.gain, hi ? 1 : 0, now, 0.01);
    return { low, mid, hi };
  }

  /**
   * LEVEL/DEPTH knob and the ON/OFF button, as the wet side of the send/return:
   * this is how much of the effect the return carries. The effects the manual
   * calls a balance move the original sound against it, and the original sound is
   * the channel's own path, so that half of the balance is `Mixer.beatFxBalance`
   * and not a gain here (manual p48 item 12, p52-56). The effects the manual calls
   * an effect level, an overlay ratio or the oscillator's volume leave the
   * original sound alone and scale the effect here. The three effects whose row
   * gives LEVEL/DEPTH a second job take it here — SPIRAL's feedback, HELIX's
   * overlay ratio and TRANS's duty — and MOBIUS's oscillator volume is that
   * knob's only job. All four laws come from src/core/fx.js.
   */
  setMix(mix) {
    const now = this.ctx.currentTime;
    const wet = clamp(mix, 0, 1);
    // Balance-type effects crossfade at equal power (beatFxBalanceGains); level types stay linear.
    glide(this.wet.gain, BEAT_FX_BALANCE_TYPES.includes(this.type) ? beatFxBalanceGains(wet).wet : wet, now, 0.01);
    if (this.type === 'SPIRAL') glide(this.delayFeedback.gain, spiralFeedback(wet), now, 0.05);
    if (this.type === 'HELIX') glide(this.delayFeedback.gain, helixOverlayFeedback(wet), now, 0.05);
    if (this.type === 'TRANS') glide(this.transOffset.offset, transGateOffset(wet), now, 0.02);
    if (this.type === 'MOBIUS') glide(this.mobiusGain.gain, mobiusOscillatorLevel(wet), now, 0.05);
    return mix;
  }
}

/**
 * The shortest and longest TIME the manual prints across the fourteen effects
 * (p52-56): DELAY and ECHO go down to 1 ms, MOBIUS up to 32000 ms. Read from
 * BEAT_FX_SPECS — the model holds those rows in milliseconds and the rack works
 * in seconds — so the rack's clamp and the model's ranges cannot drift apart.
 */
const MIN_BEAT_FX_TIME = Math.min(...Object.values(BEAT_FX_SPECS).map((spec) => spec.time.min)) / 1000;
const MAX_BEAT_FX_TIME = Math.max(...Object.values(BEAT_FX_SPECS).map((spec) => spec.time.max)) / 1000;

/**
 * The step curve that turns a sawtooth into a gate: 0 below zero, 1 at or above.
 * TRANS's duty comes from where the saw crosses zero, which the DC offset in
 * `transOffset` moves (manual p55 gives LEVEL/DEPTH the duty and no figures).
 */
function comparatorCurve() {
  const samples = 2048;
  const curve = new Float32Array(samples);
  for (let i = 0; i < samples; i += 1) {
    const x = (i / (samples - 1)) * 2 - 1;
    curve[i] = x < 0 ? 0 : 1;
  }
  return curve;
}

/** One band of the FX FREQUENCY split: a filter and the gate on its output. */
function bandPath(ctx, source, destination, type, frequency) {
  const filter = ctx.createBiquadFilter();
  filter.type = type;
  filter.frequency.value = frequency;
  filter.Q.value = 0.7;
  const gate = ctx.createGain();
  gate.gain.value = 0;
  source.connect(filter).connect(gate).connect(destination);
  return { filter, gate };
}

/**
 * The MIC section's audio path (manual p34-35, p80):
 *
 *   MIC 1 --+-> LEVEL 1 --+
 *   MIC 2 --+-> LEVEL 2 --+-> meter -> LOW CUT -> EQ(HI/LOW) -> MIC FX -> REVERB -> out
 *
 * The talkover is not here: it ducks everything *other* than the microphone
 * (manual p34), so it belongs on the master path in `src/audio/engine.js` and
 * this channel bypasses it.
 *
 * A browser exposes one capture, so it lands on the MIC 1 input; MIC 2 is wired
 * with no source, the way channels 3 and 4 are wired with no deck.
 */
export class MicChannel {
  constructor(ctx) {
    this.ctx = ctx;
    this.mic1 = ctx.createGain();
    this.mic2 = ctx.createGain();
    this.input = ctx.createGain();
    this.mic1.connect(this.input);
    this.mic2.connect(this.input);

    // The input tap is what talkover listens to (manual p34: "while sound is
    // input to the microphone"): the level before the low cut and the EQ.
    this.meter = ctx.createAnalyser();
    this.meter.fftSize = 512;

    // MIC LOW CUT (manual p80): the switch cuts the low frequencies for MC work.
    // The manual prints the switch without a corner frequency.
    this.lowCut = ctx.createBiquadFilter();
    this.lowCut.type = 'highpass';
    this.lowCut.frequency.value = MIC_LOW_CUT_HZ;
    this.lowCut.Q.value = 0.7;

    // MIC EQ (HI, LOW): 10 kHz and 100 Hz, -12 dB to +12 dB (manual p34, p90).
    this.eqLow = ctx.createBiquadFilter();
    this.eqLow.type = 'lowshelf';
    this.eqLow.frequency.value = 100;
    this.eqHigh = ctx.createBiquadFilter();
    this.eqHigh.type = 'highshelf';
    this.eqHigh.frequency.value = 10000;

    this.input.connect(this.meter);
    this.input.connect(this.lowCut).connect(this.eqLow).connect(this.eqHigh);

    // The three MIC FX (manual p35). Every branch is built once and cross-gated,
    // so selecting another effect never rebuilds the graph mid-sentence.
    this.dry = ctx.createGain();
    this.wet = ctx.createGain();
    this.wet.gain.value = 0;
    this.output = ctx.createGain();
    // The dry path and the effect sum here, and the reverb is added on top of
    // that sum. It has to be a fan-out rather than a loop back into the sum: a
    // Web Audio cycle without a delay node in it mutes itself.
    this.fxSum = ctx.createGain();
    this.dry.connect(this.fxSum);
    this.wet.connect(this.fxSum);
    this.fxSum.connect(this.output);
    this.eqHigh.connect(this.dry);

    // ECHO: "outputs a delay sound several times while attenuating it", with the
    // delay set by MIC ECHO BEATS (manual p35, p80).
    this.echo = ctx.createDelay(4);
    this.echo.delayTime.value = 0.5;
    this.echoFeedback = ctx.createGain();
    this.echoFeedback.gain.value = 0;
    this.echoTone = ctx.createBiquadFilter();
    this.echoTone.type = 'lowpass';
    this.echoTone.frequency.value = 4000;
    this.echoGain = ctx.createGain();
    this.echoGain.gain.value = 0;
    this.echo.connect(this.echoTone).connect(this.echoFeedback).connect(this.echo);
    this.echo.connect(this.echoGain);

    // PITCH: "changes the pitch of the microphone sound" (manual p35). A single
    // sawtooth-modulated tap shifts the pitch by ramping the delay time; the
    // ramp wrap is a click that a grain-based shifter would crossfade away, and
    // Web Audio's built-in nodes cannot do that without a worklet.
    this.pitch = ctx.createDelay(0.2);
    this.pitch.delayTime.value = PITCH_BASE_SECONDS;
    this.pitchLfo = ctx.createOscillator();
    this.pitchLfo.type = 'sawtooth';
    this.pitchLfo.frequency.value = PITCH_RATE_HZ;
    this.pitchDepth = ctx.createGain();
    this.pitchDepth.gain.value = 0;
    this.pitchLfo.connect(this.pitchDepth).connect(this.pitch.delayTime);
    this.pitchGain = ctx.createGain();
    this.pitchGain.gain.value = 0;
    this.pitch.connect(this.pitchGain);
    this.pitchLfo.start();

    // MEGAPHONE: "makes the microphone sound as though it is coming through a
    // megaphone" (manual p35) — a narrow band and a hard drive.
    this.megaHigh = ctx.createBiquadFilter();
    this.megaHigh.type = 'highpass';
    this.megaHigh.frequency.value = 500;
    this.megaLow = ctx.createBiquadFilter();
    this.megaLow.type = 'lowpass';
    this.megaLow.frequency.value = 3000;
    this.megaShaper = ctx.createWaveShaper();
    this.megaShaper.curve = driveCurve(12);
    this.megaDrive = 12;
    this.megaGain = ctx.createGain();
    this.megaGain.gain.value = 0;
    this.megaHigh.connect(this.megaLow).connect(this.megaShaper).connect(this.megaGain);

    // Only the selected effect is in the graph (BranchRouter), which is what lets
    // a microphone that is not in use cost nothing: the PITCH shifter's LFO, for
    // one, runs for ever and keeps its delay line computing while it is attached.
    // Detaching waits for the 20 ms gain ramps to finish.
    this.fxBranches = {
      ECHO: { head: this.echo, tail: this.echoGain, ring: 4.2 },
      PITCH: { head: this.pitch, tail: this.pitchGain },
      MEGAPHONE: { head: this.megaHigh, tail: this.megaGain },
    };
    this.fxRouter = new BranchRouter(this.eqHigh, this.wet, { linger: 0.15 });

    // MIC REVERB (manual p35) sits after the effect, so the reverb tail follows
    // the echo or the pitch shift rather than being processed by it.
    this.reverb = ctx.createConvolver();
    this.reverb.buffer = createImpulseResponse(ctx, { seconds: 2.6, decay: 3 });
    this.reverbGain = ctx.createGain();
    this.reverbGain.gain.value = 0;
    this.reverb.connect(this.reverbGain);
    // In the graph only while MIC REVERB is on, detached once its 50 ms ramp has
    // faded it: a convolver left attached computes whether or not it is heard.
    this.reverbBranch = { head: this.reverb, tail: this.reverbGain, ring: 2.8 };
    this.reverbRouter = new BranchRouter(this.fxSum, this.output, { linger: 0.3 });
  }

  /** The two LEVEL knobs (manual p34). MIC 2 has no source in a browser. */
  setLevels(gains = { mic1: 0, mic2: 0 }) {
    const now = this.ctx.currentTime;
    glide(this.mic1.gain, gains.mic1 ?? 0, now, 0.01);
    glide(this.mic2.gain, gains.mic2 ?? 0, now, 0.01);
    return gains;
  }

  /** MIC LOW CUT (manual p80). */
  setLowCut(on) {
    const now = this.ctx.currentTime;
    glide(this.lowCut.frequency, on ? MIC_LOW_CUT_HZ : 20, now, 0.02);
    return Boolean(on);
  }

  /** MIC EQ (HI, LOW) in dB (manual p34). */
  setEq({ high = 0, low = 0 } = {}) {
    const now = this.ctx.currentTime;
    glide(this.eqHigh.gain, high, now, 0.02);
    glide(this.eqLow.gain, low, now, 0.02);
    return { high, low };
  }

  /**
   * MIC FX (manual p35). ECHO adds its repeats to the microphone sound; PITCH
   * and MEGAPHONE replace it, because a shifted or megaphoned voice is the
   * sound rather than a layer over it. `parameter` is the MIC FX PARAMETER knob
   * and `echoSeconds` the echo time the MIC ECHO BEATS value works out to.
   */
  setFx(type = null, parameter = 0.5, echoSeconds = 0.5) {
    const now = this.ctx.currentTime;
    const knob = clamp(parameter, 0, 1);
    const ramp = (node, value, time = 0.02) => glide(node, value, now, time);
    this.fxRouter.select(this.fxBranches[type] ?? null);
    // Every branch is closed first, so switching effect cannot leak the last one.
    ramp(this.echoGain.gain, 0);
    ramp(this.echoFeedback.gain, 0);
    ramp(this.pitchGain.gain, 0);
    ramp(this.pitchDepth.gain, 0);
    ramp(this.megaGain.gain, 0);
    switch (type) {
      case 'ECHO':
        ramp(this.echo.delayTime, clamp(echoSeconds, 0.01, 4), 0.05);
        ramp(this.echoFeedback.gain, 0.2 + knob * 0.6);
        ramp(this.echoGain.gain, 0.7);
        glide(this.dry.gain, 1, now, 0.02);
        glide(this.wet.gain, 1, now, 0.02);
        break;
      case 'PITCH': {
        // The PARAMETER knob runs the shift from a fifth down to a fifth up;
        // the manual documents the knob without a range (p35).
        const shift = (knob - 0.5) * (2 * PITCH_RANGE);
        ramp(this.pitchDepth.gain, -(shift / PITCH_RATE_HZ), 0.05);
        ramp(this.pitchGain.gain, 1);
        glide(this.dry.gain, 0, now, 0.02);
        glide(this.wet.gain, 1, now, 0.02);
        break;
      }
      case 'MEGAPHONE':
      {
        // A new curve is an allocation copied to the audio thread, and this runs
        // every frame: it is rebuilt only when the knob has moved it.
        const drive = 6 + knob * 40;
        if (drive !== this.megaDrive) {
          this.megaShaper.curve = driveCurve(drive);
          this.megaDrive = drive;
        }
      }
        ramp(this.megaGain.gain, 0.9);
        glide(this.dry.gain, 0, now, 0.02);
        glide(this.wet.gain, 1, now, 0.02);
        break;
      default:
        // No effect: the dry path carries the microphone sound on its own.
        glide(this.dry.gain, 1, now, 0.02);
        glide(this.wet.gain, 0, now, 0.02);
        break;
    }
    return type;
  }

  /** MIC REVERB and its PARAMETER knob (manual p35). */
  setReverb(on, parameter = 0.5) {
    const now = this.ctx.currentTime;
    const amount = on ? 0.15 + clamp(parameter, 0, 1) * 0.85 : 0;
    this.reverbRouter.select(on ? this.reverbBranch : null);
    glide(this.reverbGain.gain, amount, now, 0.05);
    return amount;
  }

  /** Peak of the input tap, for talkover's gate and the panel's readout. */
  readLevel() {
    if (!this.levelData || this.levelData.length !== this.meter.fftSize) {
      this.levelData = new Float32Array(this.meter.fftSize);
    }
    this.meter.getFloatTimeDomainData(this.levelData);
    let peak = 0;
    for (let i = 0; i < this.levelData.length; i += 1) {
      const value = Math.abs(this.levelData[i]);
      if (value > peak) peak = value;
    }
    return clamp(peak, 0, 1);
  }
}

/** The PITCH shift's delay window and ramp rate (the model's figures, p35). */
const PITCH_BASE_SECONDS = 0.03;
const PITCH_RATE_HZ = 12;
// A fifth either way. The ramp depth is `shift / PITCH_RATE_HZ`, which stays
// under the base delay so the ramp never asks the delay line for a negative
// time; the cost is a wrap click twelve times a second.
const PITCH_RANGE = 0.25;

/** A soft-clipping transfer curve for MEGAPHONE's drive. */
function driveCurve(amount = 12) {
  const samples = 1024;
  const curve = new Float32Array(samples);
  const k = Math.max(1, amount);
  for (let i = 0; i < samples; i += 1) {
    const x = (i / (samples - 1)) * 2 - 1;
    curve[i] = ((1 + k) * x) / (1 + k * Math.abs(x));
  }
  return curve;
}
