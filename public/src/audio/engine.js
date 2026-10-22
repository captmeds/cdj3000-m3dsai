// Portions (c) Dinkum, MIT, see THIRD-PARTY-NOTICES.md. Other parts Copyright (c) 2026 M3DS AI. All rights reserved. See LICENSE.
import { assertLive } from '../core/guard.js';
import { clamp } from '../core/units.js';
import { describeTrack, TrackIngest } from './library.js';
import { renderToneTrack, renderBeatProbe } from './probe-signal.js';
import { TrackLoader } from './track-loader.js';
import { toBlocks, trackBytes, wantedBlocks } from './blocks.js';
import { diagnostics } from '../core/diagnostics.js';
import { BeatFxRack, MicChannel, SoundColorFx } from './effects.js';
import { acquireMic, releaseMic } from './mic.js';
import { glide } from './params.js';

const SMOOTH = 0.008;   // seconds for gain ramps
const DRIFT_LIMIT = 0.03; // seconds of allowed divergence between model and DSP
const METER_WINDOW = 2048; // samples each meter reads per frame
/**
 * How much the worklet keeps of tracks that are on neither deck and cannot be read
 * again from a file — files only the browser's whole-file
 * decoder could read — so a track picked again from the list needs no second render
 * or decode. Past it the least recently played is dropped, and choosing it again
 * renders (or decodes) it again. A file the track worker opened costs nothing while it
 * is off the decks: its blocks go, and it is opened again when a deck takes it.
 */
export const SPARE_PCM_BYTES = 64 * 1024 * 1024;
/** Files kept ready to open again after they leave the decks: their analysis, and the file. */
export const SPARE_FILES = 32;
/** How often the blocks each deck wants are worked out while nothing jumps. */
const RESIDENCY_MS = 100;
/**
 * The most the browser's whole-file decoder is trusted to hold. It decodes into 32-bit
 * floats, all at once — 21 MB a minute of 44.1 kHz stereo — so a long file there is
 * hundreds of megabytes before a single block is made: this is 21 minutes of 44.1 kHz
 * stereo, 20 of 48 kHz, 42 of mono. Only files the track worker cannot read come this
 * way (AAC and ALAC on a Safari without WebCodecs).
 */
export const WHOLE_DECODE_BYTES = 448 * 1024 * 1024;

/**
 * AudioEngine — the wire between the rig model and the Web Audio graph.
 *
 * The model is the authority on what the deck is doing; the engine pushes those
 * numbers into the graph every animation frame and closes the loop on position:
 * the deck worklet reports where it actually is, and any real divergence from the
 * model (or a jump the model made, like a cue or a loop) is corrected by an
 * explicit seek. Signals never depend on the audio clock for musical decisions,
 * only for sample playback.
 *
 *   deck worklet -> TRIM -> EQ(HI/MID/LOW) -> SOUND COLOUR FX -> meter -+-> fader
 *                                                          +-> CUE A bus
 *                                                          +-> CUE B bus
 *                                                          +-> BEAT FX send (CH1-4)
 *   fader -> BEAT FX balance -> crossfader -> master sum -> TALKOVER duck
 *   -> BEAT FX balance (MASTER) -> master bus <- BEAT FX return <- the rack
 *   master bus -> BALANCE -> master gain -> limiter -> MASTER ATT.
 *   -> MASTER MONO/STEREO -> analyser + out
 *   master gain -> DIGITAL MASTER OUT: REFERENCE LEVEL -> limiter -> MONO/STEREO
 *   SOUND CHECK tone -> MASTER LEVEL and BOOTH LEVEL, by the OUTPUT item
 *   fader -> MULTI I/O SEND bus -> EFX-1000 (when the unit is in the rig) -> RETURN bus -> master sum
 *   EFX-1000 out -> a channel's input whose selector is on RETURN (the Return method)
 *   master sum -> BEAT FX send (MASTER)
 *   MIC -> LEVEL -> LOW CUT -> MIC EQ -> MIC FX -> REVERB -+-> BEAT FX send (MIC)
 *                                                         +-> BEAT FX balance -> master bus
 *   master gain -> BOOTH EQ(HI/LOW) -> BOOTH LEVEL -> BOOTH ATT. -> MONO/STEREO
 *   master gain -> CUE A MASTER / CUE B MASTER sends into the cue buses
 *   cue A -> left, cue B -> right and the master monitor -> right, under MONO SPLIT
 *
 * BEAT FX is a send/return around the path the CH SELECT button picked, not an
 * insert across the master sum (manual p47 item 10, p56 footnotes 1-2). One rack
 * is the wet side of the pair; each of the six positions has its own send into it
 * and the rack's return joins the master past the talkover, so switching CH SELECT
 * switches which tap is open and nothing is rebuilt. A channel's send taps the
 * node its meter and its two cue sends tap — post-EQ, post SOUND COLOR FX,
 * pre-fader — which is what makes the effect still have sound with the channel
 * fader at [0] (footnote 2) and what keeps the cue from hearing the effect
 * (footnote 1). LEVEL/DEPTH's balance on the original sound is a gain on the
 * selected path after the channel's fader (`Mixer.beatFxBalance`, manual p48 item
 * 12, p52-56), so the cue keeps hearing the channel while the balance is down.
 *
 * The TRIM node carries the input selector switch as well as the knob, because the
 * switch gates the whole channel and the deck chain's head is where every source
 * would enter; the meter taps after it, which is what makes a channel with nothing
 * plugged into its selected position read silent (manual p24, p25).
 *
 * Three settings-screen items reach into this graph (manual p76, p84, p87) and each
 * one is a real node rather than a readout: BALANCE as a pair of gains on the two
 * sides of the master output, the DIGITAL MASTER OUT reference level as the gain of
 * that output's own branch, and SOUND CHECK as an oscillator or a white-noise source
 * that enters at the MASTER LEVEL and BOOTH LEVEL nodes. `attachSettings` hands the
 * model in; without it the graph keeps its unity defaults and stays silent.
 */
export class AudioEngine {
  constructor(rig) { assertLive('engine');
    this.rig = rig;
    this.ctx = null;
    this.ready = false;
    this.chains = new Map();
    this.reports = new Map();
    /** Which monitor feeds are connected to the output right now (`gateOutput`). */
    this.outputGates = new Map();
    this.lastPositions = new Map();
    // Each meter reads the last METER_WINDOW samples once a frame. The window is
    // longer than a frame (2048 samples is 43-46 ms, a frame 17 ms), so every
    // sample is seen at least once and a transient between two frames is not missed.
    this.meterData = new Float32Array(METER_WINDOW);
    /** The settings screen's model, handed in by the panel (manual p75-p88). */
    this.settings = null;
    this.testToneSource = null;
    this.testToneSourceKind = null;
    this.testNoiseBuffer = null;
    /**
     * Every track the rig can put on a deck without loading it again, by the id
     * `installTrack` gave it: `{ id, meta, kind, file, via, bytes, used, open, wantKey }`.
     * `meta` is its shape (`frames`, `rate`, `channels`). A `stream` is a file the track
     * worker reads blocks from as the decks need them; a `whole` track (a
     * file only the browser's decoder could read) was sent to the worklet whole, by the
     * worker (`via: 'feed'`) or from here (`via: 'node'`). The page keeps no samples:
     * they went to the worklet, which reports what it holds (`residentBytes`).
     */
    this.tracks = new Map();
    this.nextPcmId = 1;
    // Recency for the budget: a counter, bumped whenever a deck takes a track.
    this.useCount = 0;
    this.spareBudget = SPARE_PCM_BYTES;
    this.spareFiles = SPARE_FILES;
    this.reportedBytes = 0;
    // Block-store messages relayed through the page before the graph was built.
    this.relayed = [];
    this.residencyAt = -Infinity;
    // Opening, decoding and analysing tracks, on a worker (src/audio/track-worker.js).
    this.loader = new TrackLoader({
      connect: () => this.connectFeed(),
      relay: (message) => this.relayToWorklet(message),
      log: (level, event, detail) => diagnostics.log(level, event, detail),
      onRestart: () => this.loaderRestarted(),
    });
  }

  // ------------------------------------------------- headphones output device (extra)

  /**
   * Whether the headphone bus can go to its own output device: needs a media-stream
   * destination and HTMLMediaElement.setSinkId (Chrome/Edge/Firefox; not Safari).
   */
  phonesOutputSupported() {
    return typeof this.ctx?.createMediaStreamDestination === 'function'
      && typeof HTMLMediaElement !== 'undefined' && typeof HTMLMediaElement.prototype.setSinkId === 'function';
  }

  /** AUDIO panel (extra): the master can be moved with AudioContext.setSinkId (Chrome/Edge 110+). */
  masterOutputSupported() { return typeof this.ctx?.setSinkId === 'function'; }

  /** Send the master (the context's destination) to `deviceId`, '' = system default. */
  async setMasterOutput(deviceId) {
    if (!this.masterOutputSupported()) return { ok: false, deviceId: null, error: 'this browser cannot move the master to another device (no AudioContext.setSinkId, e.g. Safari): it plays on the system default output' };
    try { await this.ctx.setSinkId(deviceId || ''); this.masterDevice = deviceId || null; return { ok: true, deviceId: this.masterDevice }; }
    catch (error) { return { ok: false, deviceId: null, error: `could not open that output (${error && error.name ? error.name : 'error'})` }; }
  }

  /** Delay the master path to the speakers by `ms` (0-300), gliding over 80 ms. */
  setMasterDelay(ms) {
    if (!this.masterDelay) return 0;
    const seconds = Math.max(0, Math.min(300, Number(ms) || 0)) / 1000;
    const p = this.masterDelay.delayTime; const t = this.ctx.currentTime;
    p.cancelScheduledValues(t); p.setValueAtTime(p.value, t); p.linearRampToValueAtTime(seconds, t + 0.08);
    this.masterDelayMs = seconds * 1000;
    return this.masterDelayMs;
  }

  /** What the browser says about output latency, in ms (null where it does not say). */
  latencyInfo() {
    const ctx = this.ctx; const ms = (v) => (Number.isFinite(v) ? Math.round(v * 1000) : null);
    return { output: ms(ctx && ctx.outputLatency), base: ms(ctx && ctx.baseLatency) };
  }

  /** A short 440 Hz test tone on the master output or the headphones bus. */
  playTestTone(target = 'master', seconds = 0.7) {
    const ctx = this.ctx; if (!ctx) return false;
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    const osc = ctx.createOscillator(); const g = ctx.createGain();
    osc.frequency.value = target === 'phones' ? 660 : 440;
    const t = ctx.currentTime; g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.15, t + 0.03); g.gain.setValueAtTime(0.15, t + seconds - 0.05); g.gain.linearRampToValueAtTime(0, t + seconds);
    osc.connect(g).connect(target === 'phones' ? this.phonesBus : ctx.destination);
    osc.start(t); osc.stop(t + seconds + 0.02);
    this.lastTestTone = target;
    return true;
  }

  /** The audio outputs the browser lists (labels may be blank until a device permission). */
  async listOutputDevices() {
    if (!navigator.mediaDevices?.enumerateDevices) return [];
    const devices = await navigator.mediaDevices.enumerateDevices();
    return devices.filter((d) => d.kind === 'audiooutput').map((d, i) => ({ deviceId: d.deviceId, label: d.label || `Output ${i + 1}` }));
  }

  /**
   * Send the headphone mix (CUE A/B with MIX, MONO SPLIT and CUE MASTER, as the
   * mixer computes it) to `deviceId`, or back to the default output with null/''.
   * The master stays on the default output. Returns { ok, deviceId, error }.
   */
  async setPhonesOutput(deviceId) {
    const ctx = this.ctx;
    if (!deviceId || deviceId === 'default-shared') {
      if (this.phonesDevice) {
        try { this.phonesBus.disconnect(); } catch {}
        this.phonesBus.connect(ctx.destination);
        if (this.phonesElement) { this.phonesElement.pause(); this.phonesElement.srcObject = null; }
      }
      this.phonesDevice = null;
      return { ok: true, deviceId: null };
    }
    if (!this.phonesOutputSupported()) return { ok: false, deviceId: null, error: 'this browser cannot pick an output device (no setSinkId, e.g. Safari): headphones stay on the default output' };
    try {
      if (!this.phonesStream) this.phonesStream = ctx.createMediaStreamDestination();
      if (!this.phonesElement) { this.phonesElement = new Audio(); this.phonesElement.autoplay = true; }
      await this.phonesElement.setSinkId(deviceId);
      this.phonesElement.srcObject = this.phonesStream.stream;
      try { this.phonesBus.disconnect(); } catch {}
      this.phonesBus.connect(this.phonesStream);
      await this.phonesElement.play().catch(() => {});
      this.phonesDevice = deviceId;
      return { ok: true, deviceId };
    } catch (error) {
      try { this.phonesBus.disconnect(); } catch {}
      this.phonesBus.connect(ctx.destination);
      this.phonesDevice = null;
      return { ok: false, deviceId: null, error: `could not open that output (${error && error.name ? error.name : 'error'}): headphones stay on the default output` };
    }
  }

  // ------------------------------------------------ MULTI I/O + BLUETOOTH (browser extra)

  /** Audio inputs the browser lists (labels blank until a capture permission). */
  async listInputDevices() {
    if (!navigator.mediaDevices?.enumerateDevices) return [];
    const devices = await navigator.mediaDevices.enumerateDevices();
    return devices.filter((d) => d.kind === 'audioinput').map((d, i) => ({ deviceId: d.deviceId, label: d.label || `Input ${i + 1}` }));
  }

  /** A raw capture (no echo cancellation, noise suppression or AGC: the mixer processes it). */
  async captureInput(deviceId) {
    const media = navigator.mediaDevices;
    if (!media || typeof media.getUserMedia !== 'function') return { ok: false, error: 'this browser cannot capture audio (no getUserMedia)' };
    try {
      const audio = { echoCancellation: false, noiseSuppression: false, autoGainControl: false, ...(deviceId ? { deviceId: { exact: deviceId } } : {}) };
      const stream = await media.getUserMedia({ audio });
      return { ok: true, stream, source: this.context().createMediaStreamSource(stream), label: stream.getAudioTracks()[0]?.label || '' };
    } catch (error) {
      return { ok: false, error: error && error.name === 'NotAllowedError' ? 'permission to use the audio input was refused' : `could not open that input (${error && error.name ? error.name : 'error'})` };
    }
  }

  stopCapture(cap) { if (cap) { try { cap.source.disconnect(); } catch {} for (const t of cap.stream.getTracks()) t.stop(); } return null; }

  /**
   * MULTI I/O SEND (DJM-A9 p42-45): the insert's SEND bus (SEND CH, SEND LEVEL and the
   * auto-off rules are the mixer's) goes out on `deviceId`, or nowhere with ''/null.
   */
  async setSendOutput(deviceId) {
    if (!this.insertSendSum) return { ok: false, error: 'start the audio first' };
    if (!deviceId) { if (this.sendElement) { this.sendElement.pause(); this.sendElement.srcObject = null; } if (this.sendStream) { try { this.insertSendSum.disconnect(this.sendStream); } catch {} } this.sendDevice = null; return { ok: true, deviceId: null }; }
    if (!this.phonesOutputSupported()) return { ok: false, error: 'this browser cannot pick an output device (no setSinkId, e.g. Safari): SEND has nowhere to go' };
    try {
      if (!this.sendStream) this.sendStream = this.ctx.createMediaStreamDestination();
      if (!this.sendElement) { this.sendElement = new Audio(); this.sendElement.autoplay = true; }
      await this.sendElement.setSinkId(deviceId);
      this.sendElement.srcObject = this.sendStream.stream;
      try { this.insertSendSum.disconnect(this.sendStream); } catch {}
      this.insertSendSum.connect(this.sendStream);
      await this.sendElement.play().catch(() => {});
      this.sendDevice = deviceId;
      return { ok: true, deviceId };
    } catch (error) { this.sendDevice = null; return { ok: false, error: `could not open that output (${error && error.name ? error.name : 'error'})` }; }
  }

  /** MULTI I/O RETURN (p42-45): an input device comes back into the RETURN bus. */
  async setReturnInput(deviceId, enabled = true) {
    this.returnCapture = this.stopCapture(this.returnCapture);
    if (!enabled) { this.returnDevice = null; return { ok: true }; }
    if (!this.insertReturnIn) return { ok: false, error: 'start the audio first' };
    const cap = await this.captureInput(deviceId);
    if (!cap.ok) return cap;
    cap.source.connect(this.insertReturnIn);
    this.returnCapture = cap; this.returnDevice = deviceId || 'default';
    return { ok: true, label: cap.label };
  }

  // ------------------------------------------------------- EFX-1000 (in the rig)

  /**
   * Patch the EFX-1000 between the DJM-A9's MULTI I/O SEND and RETURN terminals: the
   * send bus feeds the unit, its output is the RETURN feed (insert return + channel
   * inputs on RETURN). `onMeter` gets the unit's peak levels.
   */
  async attachEfx1000({ onMeter = null } = {}) {
    if (this.efx) return this.efx;
    if (!this.ctx || !this.insertSendSum) return null;
    await this.ctx.audioWorklet.addModule(new URL('./worklet/efx1000-processor.js', import.meta.url));
    const node = new AudioWorkletNode(this.ctx, 'efx1000', { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [2], channelCount: 2, channelCountMode: 'explicit' });
    node.port.onmessage = (e) => { if (e.data && e.data.type === 'meter') { this.efxMeter = e.data.meter; if (onMeter) onMeter(e.data.meter); } };
    this.efx = { node, last: '', anchor: null };
    this.patchFxLoop();
    return this.efx;
  }

  /**
   * Patch the RMX-1000 into the same MULTI I/O loop (RMX-1000 p6: DJ mixer SEND to the
   * unit's INPUT, its OUTPUT to RETURN). `onMeter` gets its INPUT / OUTPUT peaks.
   */
  async attachRmx1000({ onMeter = null } = {}) {
    if (this.rmx) return this.rmx;
    if (!this.ctx || !this.insertSendSum) return null;
    await this.ctx.audioWorklet.addModule(new URL('./worklet/rmx1000-processor.js', import.meta.url));
    const node = new AudioWorkletNode(this.ctx, 'rmx1000', { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [2], channelCount: 2, channelCountMode: 'explicit' });
    node.port.onmessage = (e) => { if (e.data && e.data.type === 'meter') { this.rmxMeter = e.data.meter; if (onMeter) onMeter(e.data.meter); } };
    this.rmx = { node, last: '', anchor: null };
    this.patchFxLoop();
    return this.rmx;
  }

  /** Push the RMX-1000's parameters (when changed), its one-shot events and the beat anchor. */
  updateRmx1000(params, events = [], anchor = null) {
    const rmx = this.rmx; if (!rmx) return false;
    const text = JSON.stringify(params);
    if (text !== rmx.last) { rmx.last = text; rmx.node.port.postMessage({ type: 'params', params }); }
    if (events.length) {
      // Bank samples are copied, not moved: the model keeps its own copy.
      rmx.node.port.postMessage({ type: 'events', events: events.map((e) => (e.type === 'bank' ? { ...e, slots: e.slots.map((d) => (d ? d.slice() : null)) } : e)) });
    }
    if (anchor !== null && Number.isFinite(anchor) && (rmx.anchor === null || Math.abs(anchor - rmx.anchor) > 0.004)) { rmx.anchor = anchor; rmx.node.port.postMessage({ type: 'anchor', time: anchor }); }
    return true;
  }

  /**
   * The FX LOOP patch (browser extra; the cables between the DJM-A9's SEND/RETURN and
   * the units): 'EFX', 'RMX', 'EFX>RMX' or 'RMX>EFX'. A unit that is not attached yet
   * drops out of the chain, so the loop is never broken.
   */
  setFxLoop(order) {
    if (!['EFX', 'RMX', 'EFX>RMX', 'RMX>EFX'].includes(order)) return this.fxLoop;
    this.fxLoop = order; this.patchFxLoop(); return order;
  }
  patchFxLoop() {
    if (!this.insertSendSum || !this.efxReturnBus) return [];
    const units = { EFX: this.efx && this.efx.node, RMX: this.rmx && this.rmx.node };
    for (const n of [this.insertSendSum, units.EFX, units.RMX]) if (n) { try { n.disconnect(); } catch { /* not connected */ } }
    // The send keeps its patch gain and any SEND device it already fed.
    this.insertSendSum.connect(this.insertPatch);
    if (this.sendStream && this.sendDevice) this.insertSendSum.connect(this.sendStream);
    const chain = (this.fxLoop || 'EFX>RMX').split('>').map((k) => units[k]).filter(Boolean);
    let from = this.insertSendSum;
    for (const node of chain) { from.connect(node); from = node; }
    if (chain.length) from.connect(this.efxReturnBus);
    this.fxChain = (this.fxLoop || 'EFX>RMX').split('>').filter((k) => units[k]);
    return this.fxChain;
  }

  /** Push the unit's parameters (only when they changed) and the beat anchor (ctx seconds). */
  updateEfx1000(params, anchor = null) {
    const efx = this.efx; if (!efx) return false;
    const text = JSON.stringify(params);
    if (text !== efx.last) { efx.last = text; efx.node.port.postMessage({ type: 'params', params }); }
    if (anchor !== null && Number.isFinite(anchor) && (efx.anchor === null || Math.abs(anchor - efx.anchor) > 0.004)) { efx.anchor = anchor; efx.node.port.postMessage({ type: 'anchor', time: anchor }); }
    return true;
  }

  // ------------------------------------------------ MULTIPLAYER (browser extra)

  /** The deck's own audio before the mixer (what a guest sends to the host). */
  deckStream(deckId) {
    const chain = this.chains.get(deckId); if (!chain) return null;
    if (!chain.outStream) { chain.outStream = this.ctx.createMediaStreamDestination(); chain.node.connect(chain.outStream, 0); }
    return chain.outStream.stream;
  }

  /** The final mix (what the host sends back to a guest). */
  masterStream() {
    if (!this.masterFormat) return null;
    if (!this.mpMaster) { this.mpMaster = this.ctx.createMediaStreamDestination(); this.masterFormat.connect(this.mpMaster); }
    return this.mpMaster.stream;
  }

  /** A guest's deck arriving over WebRTC replaces this deck's audio on the host's channel. */
  setRemoteDeck(deckId, stream) {
    this.remoteDecks = this.remoteDecks || {}; this.remoteSources = this.remoteSources || {};
    const old = this.remoteSources[deckId]; if (old) { try { old.disconnect(); } catch {} }
    delete this.remoteSources[deckId]; this.remoteDecks[deckId] = false;
    const chain = this.chains.get(deckId);
    if (!stream || !chain || !stream.getAudioTracks().length) return false;
    let src; try { src = this.ctx.createMediaStreamSource(stream); } catch { return false; } src.connect(chain.extIn);
    this.remoteSources[deckId] = src; this.remoteDecks[deckId] = true;
    return true;
  }

  /** Guest: mute the local speakers (the host's mix is played instead). */
  setLocalOutputMuted(muted) { if (this.localOut) this.localOut.gain.setTargetAtTime(muted ? 0 : 1, this.ctx.currentTime, 0.02); this.localMuted = Boolean(muted); return this.localMuted; }

  /** BLUETOOTH input (DJM-A9 p59): a capture device feeds every channel whose INPUT
   *  SELECTOR is on BLUETOOTH. */
  async setBluetoothInput(deviceId, enabled = true) {
    if (this.btCapture) this.btCapture = this.stopCapture(this.btCapture);
    this.externalIn = { ...(this.externalIn || {}), bluetooth: false };
    if (!enabled) { this.btDevice = null; return { ok: true }; }
    const cap = await this.captureInput(deviceId);
    if (!cap.ok) return cap;
    for (const chain of this.chains.values()) if (chain.extIn) cap.source.connect(chain.extIn);
    this.btCapture = cap; this.btDevice = deviceId || 'default'; this.externalIn.bluetooth = true;
    return { ok: true, label: cap.label };
  }

  /**
   * Hand the mixer's settings model in. The panel owns the instance — it is the
   * screen's model — so it is attached rather than built here; until it is, the graph
   * runs its unity defaults (balance centred, the digital branch at its reference
   * level, the sound check silent).
   */
  attachSettings(settings) {
    this.settings = settings ?? null;
    return this.settings;
  }

  /** The audio context, created on first use. It exists before the graph does, so a
   *  gesture can unlock it synchronously while the worklet is still loading. */
  context() {
    if (!this.rawCtx) {
      const Ctor = window.AudioContext || window.webkitAudioContext;
      this.rawCtx = new Ctor({ latencyHint: 'interactive' });
    }
    return this.rawCtx;
  }

  /**
   * Start sound from inside a user gesture, synchronously. Mobile Safari only lets a
   * page start audio in the handler of a gesture it trusts — the finger lifting, not
   * landing — and only before the handler awaits anything, so the resume and a silent
   * one-sample buffer are issued here, directly. The audio session is marked as
   * playback so the ring/silent switch does not mute the rig. Safe to call on every
   * gesture: it does nothing once the context is running.
   */
  unlock() {
    try {
      if (navigator.audioSession) navigator.audioSession.type = 'playback';
    } catch { /* an older browser without the audio session API */ }
    const ctx = this.context();
    if (ctx.state === 'running') return ctx.state;
    ctx.resume().catch(() => {});
    const source = ctx.createBufferSource();
    source.buffer = ctx.createBuffer(1, 1, ctx.sampleRate);
    source.connect(ctx.destination);
    source.start(0);
    return ctx.state;
  }

  /**
   * Build the graph, once: every caller awaits the same promise, so two gestures in
   * quick succession cannot load the worklet module twice or build two graphs.
   */
  init() {
    if (!this.initPromise) {
      this.loader.start();
      this.initPromise = this.build().catch((error) => {
        // A graph that failed to build is retried by the next gesture rather than
        // leaving the rig silent for the rest of the session.
        this.initPromise = null;
        diagnostics.error('audio.init', error);
        throw error;
      });
    }
    return this.initPromise;
  }

  async build() {
    const ctx = this.context();
    const started = performance.now();
    await ctx.audioWorklet.addModule(new URL('./worklet/deck-processor.js', import.meta.url));
    this.ctx = ctx;
    this.buildMaster();
    await this.beatFx.ready;
    for (const deck of this.rig.decks) this.buildDeckChain(deck);
    this.handFeed();
    this.ready = true;
    this.watchContext(ctx);
    diagnostics.log('info', 'audio.ready', {
      sampleRate: ctx.sampleRate,
      baseLatencyMs: Number.isFinite(ctx.baseLatency) ? Math.round(ctx.baseLatency * 1000) : null,
      ms: Math.round(performance.now() - started),
    });
    return ctx;
  }

  /**
   * Log what the audio context does on its own: a system that suspends it (a call, the
   * screen locking), Safari's `interrupted`, and a render thread that stops. None of
   * these is visible on screen, and all of them are heard.
   */
  watchContext(ctx) {
    diagnostics.gauge('audio.state', ctx.state);
    const report = () => {
      diagnostics.gauge('audio.state', ctx.state);
      diagnostics.log(ctx.state === 'running' ? 'info' : 'warn', 'audio.state', { state: ctx.state, at: Math.round(ctx.currentTime * 1000) / 1000 });
    };
    if (typeof ctx.addEventListener === 'function') ctx.addEventListener('statechange', report);
  }

  async resume() {
    if (!this.ctx) await this.init();
    if (this.ctx.state !== 'running') await this.ctx.resume();
    return this.ctx.state;
  }

  buildMaster() {
    const ctx = this.ctx;
    this.masterSum = ctx.createGain();
    // TALKOVER (manual p34) attenuates everything other than the microphone, so
    // it sits on the channel path and the MIC channel joins past it. ADVANCED
    // attenuates only the mid range — a peaking cut — and NORMAL attenuates the
    // whole of it, which is the duck gain (manual p80).
    this.talkoverMid = ctx.createBiquadFilter();
    this.talkoverMid.type = 'peaking';
    this.talkoverMid.frequency.value = 1000;
    this.talkoverMid.Q.value = 0.9;
    this.talkoverMid.gain.value = 0;
    this.talkoverDuck = ctx.createGain();
    this.masterSum.connect(this.talkoverMid).connect(this.talkoverDuck);

    // LEVEL/DEPTH's balance on the master's own sound while CH SELECT is MASTER
    // (`Mixer.beatFxMasterDryGain`, manual p48 item 12, p52-56), and the node the
    // effect's return joins: the master sum past the talkover. The return cannot
    // join `masterSum` itself, because the MASTER send taps that node — it would
    // be a cycle with no delay in it, which Web Audio mutes — and the talkover
    // ducks the channels rather than the effect (manual p34).
    this.masterBeatFxDry = ctx.createGain();
    this.masterBus = ctx.createGain();
    this.talkoverDuck.connect(this.masterBeatFxDry).connect(this.masterBus);

    // BEAT FX is a send/return around the path the CH SELECT button picked, not an
    // insert across the master sum (manual p47 item 10, p56 footnotes 1-2). The
    // rack is the wet side of the pair; one send per position feeds it and its
    // return joins the master, so switching CH SELECT switches which tap is open
    // and nothing is rebuilt. This is the MASTER send; the per-channel ones live
    // in `buildDeckChain` and the microphone's below.
    this.beatFx = new BeatFxRack(ctx);
    this.beatFxSendMaster = ctx.createGain();
    this.beatFxSendMaster.gain.value = 0;
    this.beatFxReturn = ctx.createGain();
    this.masterSum.connect(this.beatFxSendMaster).connect(this.beatFx.input);
    this.beatFx.output.connect(this.beatFxReturn).connect(this.masterBus);

    // The microphone is its own channel (manual p34-35) and lands on the master
    // past the talkover, so CH SELECT set to MIC runs the effect on the microphone
    // sound (manual p47 item 10) and the microphone is not ducked by its own
    // talkover.
    this.micChannel = new MicChannel(ctx);
    this.micBeatFxDry = ctx.createGain();
    this.micBeatFxSend = ctx.createGain();
    this.micBeatFxSend.gain.value = 0;
    this.micChannel.output.connect(this.micBeatFxDry).connect(this.masterBus);
    this.micChannel.output.connect(this.micBeatFxSend).connect(this.beatFx.input);
    this.micCapture = null;
    this.micStatus = { state: 'idle', reason: '' };

    // BALANCE (manual p76): "Sets the output balance. Setting values: L128 to 0* to
    // R127", adjustable with the X-PAD. A balance is not a pan: the side the control
    // is turned away from is attenuated and the other stays at unity, so this is a
    // splitter, one gain per side and a merger — a StereoPannerNode's equal-power law
    // would dip the centre by 3 dB, which is not what a balance does. The block
    // diagram puts BALANCE between the master sum and MASTER LEVEL (manual p93), so it
    // sits ahead of `masterGain` and the verified master chain below is untouched.
    // `masterBus` is the master sum past the talkover, with the BEAT FX return
    // already in it.
    this.balanceSplit = ctx.createChannelSplitter(2);
    this.balanceLeft = ctx.createGain();
    this.balanceRight = ctx.createGain();
    this.balanceMerge = ctx.createChannelMerger(2);
    this.balanceSplit.connect(this.balanceLeft).connect(this.balanceMerge, 0, 0);
    this.balanceSplit.connect(this.balanceRight).connect(this.balanceMerge, 0, 1);
    this.masterBus.connect(this.balanceSplit);

    // MULTI I/O's insert method (manual p42-45): the SEND bus carries the channels
    // the SEND CH switch opened, the RETURN bus comes back into the master sum, and
    // the loop between the two terminals is a patch gain of zero because a browser
    // has no external unit plugged in. The patch keeps the send bus inside the
    // rendered graph — a branch that reaches no destination is not processed — so
    // its level is real and measurable rather than dead code.
    this.insertSendSum = ctx.createGain();
    this.insertPatch = ctx.createGain();
    this.insertPatch.gain.value = 0;
    this.insertReturnIn = ctx.createGain();
    this.insertReturn = ctx.createGain();
    this.insertSendSum.connect(this.insertPatch).connect(this.insertReturnIn);
    this.insertReturnIn.connect(this.insertReturn).connect(this.masterSum);
    // The EFX-1000's output is what the RETURN terminals carry (attachEfx1000): it feeds
    // the insert return and every channel input set to RETURN (DJM-A9 p42-45).
    this.efxReturnBus = ctx.createGain();
    this.efxReturnBus.connect(this.insertReturnIn);

    this.masterGain = ctx.createGain();
    this.masterLimiter = ctx.createDynamicsCompressor();
    this.masterLimiter.threshold.value = -1.5;
    this.masterLimiter.knee.value = 0;
    this.masterLimiter.ratio.value = 20;
    this.masterLimiter.attack.value = 0.002;
    this.masterLimiter.release.value = 0.12;
    // MASTER OUT: ATT. and MONO/STEREO (manual p76). Mono is the down-mix a node
    // performs when it is told to have one channel: 0.5 x (L + R).
    this.masterAtten = ctx.createGain();
    this.masterFormat = ctx.createGain();
    this.masterFormat.channelCount = 2;
    this.masterFormat.channelCountMode = 'explicit';
    // The master meter is a left/right pair: an analyser down-mixes whatever it
    // is given to mono, so each side gets its own behind a splitter.
    this.masterSplit = ctx.createChannelSplitter(2);
    this.masterAnalysers = [ctx.createAnalyser(), ctx.createAnalyser()];
    for (const [side, analyser] of this.masterAnalysers.entries()) {
      analyser.fftSize = METER_WINDOW;
      this.masterSplit.connect(analyser, side);
    }

    this.cueSumA = ctx.createGain();
    this.cueGainA = ctx.createGain();
    this.cueSumB = ctx.createGain();
    this.cueGainB = ctx.createGain();
    this.headphoneMaster = ctx.createGain();
    // CUE A MASTER / CUE B MASTER (manual p32): the master monitor signal joins
    // that section's cue bus, so it is scaled by that section's MIX and LEVEL
    // along with the cued channels.
    this.cueMasterA = ctx.createGain();
    this.cueMasterB = ctx.createGain();

    this.balanceMerge.connect(this.masterGain).connect(this.masterLimiter);
    this.masterLimiter.connect(this.masterAtten).connect(this.masterFormat);
    this.masterLimiter.connect(this.masterSplit);
    // HEADPHONE LATENCY (AUDIO panel, off by default): headphones cannot be made earlier,
    // so the only way to line a late (Bluetooth) headphone up with the speakers is to
    // delay the speakers by the same amount. 0 = no delay. Recording taps masterFormat,
    // before this, so a recording is never delayed.
    this.masterDelay = ctx.createDelay(0.35);
    this.masterDelay.delayTime.value = 0;
    // localOut (Multiplayer guest): the guest hears the host's final mix instead of its own.
    this.localOut = ctx.createGain();
    this.masterFormat.connect(this.masterDelay).connect(this.localOut).connect(ctx.destination);
    // A browser exposes one output. Both headphone monitor sections and the
    // master monitor are summed into it, so each section's MIX knob decides what
    // you hear rather than where it goes.
    // HEADPHONES OUT (browser extra): every headphone path ends at `phonesBus`, which
    // goes to the default output until a separate device is picked (setPhonesOutput).
    this.phonesBus = ctx.createGain();
    this.phonesBus.connect(ctx.destination);
    this.phonesDevice = null;
    this.cueSumA.connect(this.cueGainA).connect(this.phonesBus);
    this.cueSumB.connect(this.cueGainB).connect(this.phonesBus);
    this.masterGain.connect(this.headphoneMaster).connect(this.phonesBus);
    this.masterGain.connect(this.cueMasterA).connect(this.cueSumA);
    this.masterGain.connect(this.cueMasterB).connect(this.cueSumB);

    // MONO SPLIT (manual p31): cue in one ear, master in the other. Section A's
    // cue bus takes the left channel and section B's the right, and the master
    // monitor joins the right; the merger's inputs are mono, so each bus folds
    // into the one channel it is put in. The master monitor is stereo, so it is
    // taken apart by a splitter and folded back to one feed at half of each side.
    this.splitMerger = ctx.createChannelMerger(2);
    this.splitLeft = ctx.createGain();
    this.splitRight = ctx.createGain();
    this.splitMaster = ctx.createGain();
    this.masterSplitter = ctx.createChannelSplitter(2);
    this.masterSplitHalfL = ctx.createGain();
    this.masterSplitHalfR = ctx.createGain();
    this.masterSplitHalfL.gain.value = 0.5;
    this.masterSplitHalfR.gain.value = 0.5;
    this.cueSumA.connect(this.splitLeft).connect(this.splitMerger, 0, 0);
    this.cueSumB.connect(this.splitRight).connect(this.splitMerger, 0, 1);
    this.masterGain.connect(this.masterSplitter);
    this.masterSplitter.connect(this.masterSplitHalfL, 0);
    this.masterSplitter.connect(this.masterSplitHalfR, 1);
    this.masterSplitHalfL.connect(this.splitMaster);
    this.masterSplitHalfR.connect(this.splitMaster);
    this.splitMaster.connect(this.splitMerger, 0, 1);
    this.splitMerger.connect(this.phonesBus);

    // BOOTH LEVEL, the 2-band BOOTH EQ and the booth's own output switches sit on
    // the booth feed. A browser has no second output, so the feed reaches the one
    // output through a monitor gain that stays shut unless the engine's booth
    // monitor is switched on.
    this.boothGain = ctx.createGain();
    this.boothLow = ctx.createBiquadFilter();
    this.boothLow.type = 'lowshelf';
    this.boothLow.frequency.value = 100; // BOOTH EQ LOW: 100 Hz (manual p90)
    this.boothHigh = ctx.createBiquadFilter();
    this.boothHigh.type = 'highshelf';
    this.boothHigh.frequency.value = 10000; // BOOTH EQ HI: 10 kHz (manual p90)
    this.boothAtten = ctx.createGain();   // BOOTH OUT: ATT. (manual p77)
    this.boothFormat = ctx.createGain();  // BOOTH OUT: MONO/STEREO (p77)
    this.boothFormat.channelCount = 2;
    this.boothFormat.channelCountMode = 'explicit';
    this.boothMonitor = ctx.createGain();
    this.boothMonitorOn = false;
    this.boothMonitor.gain.value = 0;
    this.masterGain.connect(this.boothLow).connect(this.boothHigh).connect(this.boothGain);
    this.boothGain.connect(this.boothAtten).connect(this.boothFormat).connect(this.boothMonitor);
    this.boothMonitor.connect(ctx.destination);

    // DIGITAL MASTER OUT (manual p76, p77): the terminal has its own reference level,
    // peak limiter and mono/stereo method, which is why MASTER OUT's ATT. and
    // MONO/STEREO do not apply to it. The branch therefore taps the MASTER LEVEL node
    // rather than the analogue attenuator, and it ends at a monitor gain that stays
    // shut unless it is switched onto the one output a browser has — the same adapter
    // the booth feed uses. A branch that reaches no destination is not processed, so
    // the monitor keeps the digital path inside the rendered graph.
    this.digitalRef = ctx.createGain();     // DIGITAL MASTER OUT: REFERENCE LEVEL (p76)
    this.digitalLimiter = ctx.createDynamicsCompressor(); // DIGITAL MASTER OUT: PEAK LIMITER (p77)
    this.digitalLimiter.threshold.value = -1.5;
    this.digitalLimiter.knee.value = 0;
    this.digitalLimiter.ratio.value = 20;
    this.digitalLimiter.attack.value = 0.002;
    this.digitalLimiter.release.value = 0.12;
    this.digitalFormat = ctx.createGain();  // DIGITAL MASTER OUT: MONO/STEREO (p77)
    this.digitalFormat.channelCount = 2;
    this.digitalFormat.channelCountMode = 'explicit';
    this.digitalMonitor = ctx.createGain();
    this.digitalMonitorOn = false;
    this.digitalMonitor.gain.value = 0;
    this.masterGain.connect(this.digitalRef).connect(this.digitalLimiter);
    this.digitalLimiter.connect(this.digitalFormat).connect(this.digitalMonitor);
    this.digitalMonitor.connect(ctx.destination);

    // SOUND CHECK (manual p84, p87): the signal generator for checking connected
    // devices. NOISE is white noise and SINE is a sine wave at the frequency the X-PAD
    // sets; STEREO picks the channel, VOLUME the level and OUTPUT where the signal
    // goes; the TAP button starts and stops it (p87). The block diagram sends
    // SOUNDCHECK to the MASTER LEVEL and the BOOTH LEVEL points (manual p93), so the
    // tone enters at those two nodes and is still shaped by each output's limiter,
    // ATT. switch and format. The source itself is built when the signal runs, because
    // an oscillator and a buffer source are single-use nodes.
    this.testTone = ctx.createGain();       // SOUND CHECK: VOLUME (p84)
    this.testToneLeft = ctx.createGain();   // SOUND CHECK: STEREO (p84)
    this.testToneRight = ctx.createGain();
    this.testToneMerge = ctx.createChannelMerger(2);
    this.testToneMaster = ctx.createGain(); // SOUND CHECK: OUTPUT → MASTER (p84)
    this.testToneBooth = ctx.createGain();  // SOUND CHECK: OUTPUT → BOOTH (p84)
    this.testToneLeft.gain.value = 0;
    this.testToneRight.gain.value = 0;
    this.testToneMaster.gain.value = 0;
    this.testToneBooth.gain.value = 0;
    this.testTone.connect(this.testToneLeft).connect(this.testToneMerge, 0, 0);
    this.testTone.connect(this.testToneRight).connect(this.testToneMerge, 0, 1);
    this.testToneMerge.connect(this.testToneMaster).connect(this.masterGain);
    this.testToneMerge.connect(this.testToneBooth).connect(this.boothGain);
  }

  /** Route the booth feed to the single browser output (an adapter, not hardware). */
  setBoothMonitor(on) {
    this.boothMonitorOn = Boolean(on);
  }

  /** Route the DIGITAL MASTER OUT feed to the single output (an adapter, not hardware). */
  setDigitalMasterMonitor(on) {
    this.digitalMonitorOn = Boolean(on);
  }

  /**
   * What the DIGITAL MASTER OUT item can and cannot do here, for the screen to print:
   * the reference level and the limiter are the graph's, and the sampling rate is the
   * one the browser chose, which is the item a page cannot set (manual p76).
   */
  digitalMasterStatus() {
    return {
      referenceDb: this.settings ? this.settings.get('digital.reference') : null,
      monitor: this.digitalMonitorOn,
      // An AudioContext's rate is the browser's and the operating system's choice; a
      // page cannot ask for 96 kHz, and the graph is resampled to the device instead.
      samplingRateHz: this.ctx ? this.ctx.sampleRate : null,
      samplingRateEmulable: false,
    };
  }

  buildDeckChain(deck) {
    const ctx = this.ctx;
    const node = new AudioWorkletNode(ctx, 'deck-processor', {
      numberOfInputs: 0,
      // Output 0 is the deck's own signal; output 1 is the Touch Cue preview, which
      // only the rig's deck node asks for (renderProbe keeps a single output).
      numberOfOutputs: 2,
      outputChannelCount: [2, 2],
    });
    const trim = ctx.createGain();
    const low = ctx.createBiquadFilter();
    low.type = 'lowshelf';
    low.frequency.value = 250;
    const mid = ctx.createBiquadFilter();
    mid.type = 'peaking';
    mid.frequency.value = 1000;
    mid.Q.value = 0.9;
    const high = ctx.createBiquadFilter();
    high.type = 'highshelf';
    high.frequency.value = 4000;
    const colorFx = new SoundColorFx(ctx);
    const meter = ctx.createAnalyser();
    meter.fftSize = METER_WINDOW;
    const fader = ctx.createGain();
    // LEVEL/DEPTH's balance on this channel's own sound while CH SELECT is on it
    // (`Mixer.beatFxDryGain`, manual p48 item 12, p52-56). It sits after the fader
    // — the cue tap below is pre-fader, so the cue keeps hearing the channel rather
    // than the balance — and before the crossfader, so the crossfader still decides
    // whether the channel reaches the master.
    const beatFxDry = ctx.createGain();
    const crossfader = ctx.createGain();
    const cueSendA = ctx.createGain();
    const cueSendB = ctx.createGain();
    // BEAT FX's send out of this channel (manual p47 item 10, p56 footnote 2). The
    // tap is ahead of the fader, so the effect still has sound with the fader at
    // [0]; only the channel CH SELECT picked is open (`Mixer.beatFxSendGain`).
    const beatFxSend = ctx.createGain();
    beatFxSend.gain.value = 0;
    // MULTI I/O's send tap (manual p42-45): it leaves the channel after its fader
    // and before the crossfader, so it carries the sound the external unit is meant
    // to process even while the insert has replaced the channel's own path.
    const insertSend = ctx.createGain();

    // deckGate / extIn (browser extra, DJM-A9 p24-25, p59): the INPUT SELECTOR picks the
    // deck or an external capture (BLUETOOTH) at the channel's input, ahead of TRIM.
    const deckGate = ctx.createGain();
    const extIn = ctx.createGain(); extIn.gain.value = 0;
    node.connect(deckGate).connect(trim);
    extIn.connect(trim);
    // The RETURN position of the input selector (DJM-A9 p24, p43): the EFX-1000's output.
    const returnIn = ctx.createGain(); returnIn.gain.value = 0;
    if (this.efxReturnBus) this.efxReturnBus.connect(returnIn);
    returnIn.connect(trim);
    trim.connect(low).connect(mid).connect(high).connect(colorFx.input);
    // The meter and the two cue sends tap the channel at the same node the BEAT FX
    // send taps: after the EQ/ISO and SOUND COLOR FX, before the fader. All three
    // are on the *send* side of the insert — the meter because the manual reads the
    // channel level before the fader (manual p25 items 2-3), the cue because it
    // taps there too (p25 items 6-7) — so none of them is downstream of the
    // effect's return, and the cue never hears the effect (p56 footnote 1).
    colorFx.output.connect(meter);
    meter.connect(fader).connect(beatFxDry).connect(crossfader).connect(this.masterSum);
    fader.connect(insertSend).connect(this.insertSendSum);
    colorFx.output.connect(cueSendA).connect(this.cueSumA);
    colorFx.output.connect(cueSendB).connect(this.cueSumB);
    colorFx.output.connect(beatFxSend).connect(this.beatFx.input);
    // LINK CUE's Touch Cue (CDJ-3000 p.48, DJM-A9 p.31) is a second read head in the
    // worklet, so it takes the node's second output. It joins the cue sum, which is
    // what the headphones carry: the preview is heard without moving the transport.
    const touchCue = ctx.createGain();
    touchCue.gain.value = 0;
    node.connect(touchCue, 1);
    touchCue.connect(this.cueSumA);

    const chain = {
      deck, node, deckGate, extIn, returnIn, trim, low, mid, high, colorFx, meter, fader, beatFxDry, beatFxSend,
      crossfader, insertSend, cueSendA, cueSendB, touchCue, monitor: null, loop: null, seq: 0,
      // The track this deck's processor is playing (`bindTrack`).
      pcmId: null,
      // Underruns the processor has reported, and when one was last logged.
      underruns: 0,
      underrunLogged: -Infinity,
    };
    node.port.onmessage = (event) => {
      const report = event.data;
      if (report.type !== 'position') return;
      this.reportedBytes = report.residentBytes;
      if (report.underruns > chain.underruns) this.underran(chain, report);
      // A report posted before the worklet received the latest correction describes
      // where the DSP was, not where it is: judging drift by it would correct again.
      if (report.seq === chain.seq) {
        this.reports.set(deck.id, { seconds: report.seconds, rate: report.rate, at: report.at });
      }
    };
    // An exception in the processor stops that deck's sound for good; say so.
    node.onprocessorerror = (event) => diagnostics.error('audio.processor', (event && event.message) || 'processor error', { deck: deck.id });
    this.chains.set(deck.id, chain);
    return chain;
  }

  // ------------------------------------------------------------------ loading

  /**
   * A fresh channel between the track worker and the worklet: the worker's end is
   * returned, and the worklet's goes to the first deck's processor, now or as soon as
   * the graph is built. Messages sent before then wait in the port.
   */
  connectFeed() {
    const channel = new MessageChannel();
    this.pendingFeed = channel.port1;
    this.handFeed();
    return channel.port2;
  }

  handFeed() {
    const chain = this.chains.values().next().value;
    if (!chain) return;
    if (this.pendingFeed) {
      const port = this.pendingFeed;
      this.pendingFeed = null;
      try {
        chain.node.port.postMessage({ type: 'feed', port }, [port]);
      } catch (error) {
        // A browser that will not hand a port to the worklet: the worker sends its
        // blocks through the page instead.
        diagnostics.error('tracks.feed', error);
        this.loader.useRelay();
      }
    }
    for (const message of this.relayed.splice(0)) this.relayToWorklet(message);
  }

  /** A block-store message the worker sent through the page, on to the worklet. */
  relayToWorklet(message) {
    const chain = this.chains.values().next().value;
    if (!chain) {
      this.relayed.push(message);
      return;
    }
    chain.node.port.postMessage(message, message.type === 'blocks' ? message.list.map((block) => block.buffer) : []);
  }

  /** The worker was replaced, and the files it had open went with it: each is opened
   *  again by the next residency pass that finds it on a deck. */
  loaderRestarted() {
    for (const entry of this.tracks.values()) {
      entry.open = false;
      entry.wantKey = null;
    }
  }

  /**
   * Load a file onto a deck: `{ track, meta }`. The track worker opens it, decodes it
   * once for the analysis and keeps the worklet supplied with its blocks from then on
   * (`src/audio/sources.js` says which files it reads, and how). A file it cannot read,
   * or fails partway through, goes to the browser's own whole-file decoder instead, if it is short enough to
   * decode whole (`WHOLE_DECODE_BYTES`); a longer one is refused with a reason
   * rather than risking the tab. `onProgress(fraction, stage)` follows the load.
   */
  async loadFile(deckId, file, { name, artist, onProgress = () => {} } = {}) {
    await this.init();
    const id = this.nextPcmId++;
    let result;
    let entry;
    try {
      result = await this.loader.open(id, file, { analyse: true, onProgress: (fraction) => onProgress(fraction, 'LOADING') });
      entry = { id, meta: result.meta, kind: 'stream', file, via: 'feed', bytes: 0, used: 0, open: true, wantKey: null };
    } catch (error) {
      // A file the worker cannot read, or could not finish — a codec it has no decoder
      // for, a corrupt frame WebCodecs gives up on where the browser's own decoder
      // skips it, a worker that died — gets the browser's whole-file decoder.
      diagnostics.log(error.unsupported ? 'info' : 'warn', 'load.whole-decode', { file: file.name, reason: error.message });
      result = await this.decodeWhole(id, file, onProgress, error.probe);
      entry = this.wholeEntry(id, result);
    }
    // Analysis cache (browser extra): BPM, first beat and key per file content hash, so a
    // file analysed once reads the same every time it is loaded.
    const hash = await fileHash(file).catch(() => null);
    const cached = hash ? readAnalysisCache(hash) : null;
    const track = this.installTrack(deckId, { name, artist, cached }, result.analysis, entry);
    if (hash && !cached) writeAnalysisCache(hash, track);
    track.analysisCached = Boolean(cached);
    return { track, meta: result.meta };
  }

  /**
   * The path for a file only the browser can decode: whole, and only if it fits
   * WHOLE_DECODE_BYTES. `probe` is what the track worker read from the container when
   * it could read that but not the codec — rate, channels and length — which makes the
   * size check exact and lets the file decode at its own rate, through an offline
   * context made for it: a 44.1 kHz file on a 48 kHz device is not resampled twice (by
   * the browser here, and again by the worklet's reads) and is 8% smaller. Without a
   * probe, the length is the media element's and the rate the device's.
   */
  async decodeWhole(id, file, onProgress, probe = null) {
    const rate = probe && probe.rate > 0 ? probe.rate : this.ctx.sampleRate;
    const channels = probe && probe.channels > 0 ? Math.min(2, probe.channels) : 2;
    const seconds = probe && probe.seconds > 0 ? probe.seconds : await mediaDuration(file);
    // A length the browser will not tell is estimated from the size at 128 kbps.
    const estimate = Number.isFinite(seconds) && seconds > 0 ? seconds : file.size / 16000;
    const limit = WHOLE_DECODE_BYTES / (rate * channels * 4);
    if (estimate > limit) {
      const error = new Error(`too long to decode here (${Math.round(estimate / 60)} min; this browser decodes files in this format whole, up to ${Math.floor(limit / 60)} min)`);
      error.tooLong = true;
      throw error;
    }
    onProgress(0, 'DECODING');
    const buffer = await decodingContext(rate, this.ctx).decodeAudioData(await file.arrayBuffer());
    if (buffer.length === 0) throw new Error('no audio samples in the file');
    onProgress(0, 'ANALYSING');
    return this.loader.ingestBuffer(id, buffer);
  }

  /** The registry entry of a track sent whole; blocks the page made itself are sent here. */
  wholeEntry(id, result) {
    const { meta } = result;
    let via = 'feed';
    if (result.blocks) {
      via = 'node';
      const port = this.chains.values().next().value.node.port;
      port.postMessage({ type: 'blocks', id, first: 0, list: result.blocks }, result.blocks.map((block) => block.buffer));
    }
    return { id, meta, kind: 'whole', file: null, via, bytes: trackBytes(meta.frames, meta.channels), used: 0, open: true, wantKey: null };
  }

  /**
   * Put a track the worklet has (or is being sent) on a deck. `about` is what is known
   * of it besides its samples — name, artist, tempo and key — and `analysis`
   * the worker's. A file has no tempo of its own, so the grid is the measured one when
   * it can be trusted and the library's fallback when it cannot (`describeTrack`).
   *
   * The deck's processor is pointed at the track by `bindTrack` — here, and on any
   * later frame whose model holds a different track. The model deciding and the engine
   * following is what keeps what is heard and what is shown the same track whichever
   * path changed it: a load, a track search, CONTINUE, INSTANT DOUBLES. A load the deck
   * refuses (LOAD LOCK) leaves the track registered and unplayed, and the budgets drop
   * it in time.
   */
  installTrack(deckId, about, analysis, entry) {
    const { meta } = entry;
    const track = describeTrack({ ...about, sampleRate: meta.rate, duration: meta.frames / meta.rate }, analysis);
    if (about.cached) Object.assign(track, about.cached);
    track.pcmId = entry.id;
    entry.used = ++this.useCount;
    this.tracks.set(entry.id, entry);
    const deck = this.rig.deck(deckId);
    deck.loadTrack(track);
    this.bindTrack(this.chains.get(deckId), deck, this.ctx.currentTime);
    this.trimResident();
    return track;
  }

  eject(deckId) {
    this.rig.deck(deckId).eject();
    const chain = this.chains.get(deckId);
    if (chain && this.ctx) this.bindTrack(chain, this.rig.deck(deckId), this.ctx.currentTime);
  }

  /** Whether this track can go on a deck again without loading it again. */
  holds(track) {
    return Boolean(track && track.pcmId && this.tracks.has(track.pcmId));
  }

  /** Bytes of samples the worklet holds, as it last reported. */
  get residentBytes() {
    return this.reportedBytes;
  }

  /**
   * Point a deck's processor at the track its model holds, if it is not on it
   * already. The processor starts the new track at the model's position with a fresh
   * correction number, so a report from the old track is never read as drift on the
   * new one, and its loop is cleared so the model's is sent again.
   */
  bindTrack(chain, deck, now) {
    const want = deck.track && deck.track.pcmId ? deck.track.pcmId : null;
    if (want === chain.pcmId) return false;
    chain.pcmId = want;
    chain.loop = null;
    if (want === null) {
      chain.node.port.postMessage({ type: 'eject' });
      this.reports.delete(deck.id);
    } else {
      const entry = this.tracks.get(want);
      if (!entry) {
        diagnostics.log('error', 'audio.track-not-resident', { deck: deck.id, id: want, name: deck.track.name });
        chain.node.port.postMessage({ type: 'eject' });
        this.lastPositions.set(deck.id, deck.position);
        return true;
      }
      entry.used = ++this.useCount;
      chain.seq += 1;
      chain.node.port.postMessage({ type: 'select', id: want, seconds: deck.position, seq: chain.seq, ...entry.meta, at: now, speed: deck.playhead.effectiveRate });
      // Seeded at the deck's own rate: a playing deck (INSTANT DOUBLES) moves on from
      // here before the processor's first report comes back, and a seed at rest would
      // read that as drift and correct it.
      this.reports.set(deck.id, { seconds: deck.position, rate: deck.playhead.effectiveRate, at: now });
    }
    this.lastPositions.set(deck.id, deck.position);
    this.residencyAt = -Infinity; // the next pass runs now
    this.trimResident();
    return true;
  }

  /**
   * Keep each open file's blocks where the decks need them (`wantedBlocks`): a file on
   * a deck is opened if it is not, told the blocks its decks want when that changes,
   * and closed when no deck has it. Worked out every RESIDENCY_MS, and at once after a
   * track change or a jump, which is when a deck most needs blocks it has not got.
   */
  updateResidency(now) {
    if (now - this.residencyAt < RESIDENCY_MS) return;
    this.residencyAt = now;
    const views = new Map();
    for (const deck of this.rig.decks) {
      const id = deck.track && deck.track.pcmId;
      if (!id) continue;
      if (!views.has(id)) views.set(id, []);
      views.get(id).push(this.deckView(deck));
    }
    for (const entry of this.tracks.values()) {
      if (entry.kind !== 'stream') continue;
      const onDecks = views.get(entry.id);
      if (!onDecks) {
        if (entry.open) {
          this.loader.close(entry.id);
          entry.open = false;
          entry.wantKey = null;
        }
        continue;
      }
      if (!entry.open) {
        entry.open = true;
        this.loader.open(entry.id, entry.file, { analyse: false, meta: entry.meta }).catch((error) => {
          entry.open = false;
          diagnostics.error('tracks.reopen', error, { id: entry.id });
        });
      }
      const want = wantedBlocks(entry.meta, onDecks);
      const key = want.join(',');
      if (key !== entry.wantKey) {
        entry.wantKey = key;
        this.loader.want(entry.id, want);
      }
    }
  }

  /**
   * Where a deck is and where it can go without playing there: its playhead and the
   * points a button press jumps to — the cue point, the Hot Cues, the loop, the memory
   * cues, the slip playhead it returns to, a Touch Cue being held.
   */
  deckView(deck) {
    const points = [deck.cuePoint];
    for (let slot = 0; slot < deck.cues.values.length; slot += 1) {
      const at = deck.cues.at(slot);
      if (at !== null) points.push(at);
    }
    if (deck.loops.in !== null) points.push(deck.loops.in);
    if (deck.playhead.slipping) points.push(deck.playhead.slipPosition);
    const mixer = this.rig.mixer;
    if (mixer.linkCue && mixer.linkCue.armedFor(deck.id) && mixer.linkCue.monitoring !== null) points.push(mixer.linkCue.monitoring);
    for (const memory of deck.cues.memory) points.push(memory.at);
    return { position: deck.position, reverse: deck.playhead.direction < 0, points };
  }

  /**
   * Let go of tracks off the decks past the budgets: whole tracks past SPARE_PCM_BYTES,
   * least recently played first, and files past SPARE_FILES. A track on a deck is
   * never let go.
   */
  trimResident() {
    const onDeck = new Set(this.rig.decks.map((deck) => (deck.track && deck.track.pcmId) || null));
    const spares = [...this.tracks.values()].filter((entry) => !onDeck.has(entry.id)).sort((a, b) => b.used - a.used);
    let bytes = 0;
    let files = 0;
    for (const entry of spares) {
      const keep = entry.kind === 'whole' ? (bytes += entry.bytes) <= this.spareBudget : (files += 1) <= this.spareFiles;
      if (keep) continue;
      this.release(entry);
      diagnostics.log('info', 'audio.track-dropped', { id: entry.id, kind: entry.kind, mb: Math.round(entry.bytes / 1048576) });
    }
    diagnostics.gauge('audio.residentMB', Math.round(this.residentBytes / 1048576));
  }

  /** Forget a track: its blocks leave the worklet by the way they came. */
  release(entry) {
    this.tracks.delete(entry.id);
    if (entry.via === 'node') this.chains.values().next().value?.node.port.postMessage({ type: 'forget', id: entry.id });
    else this.loader.close(entry.id);
  }

  /** The worklet played through blocks it did not have: counted, and logged once a second per deck. */
  underran(chain, report) {
    const now = typeof performance !== 'undefined' ? performance.now() : 0;
    diagnostics.count('audio.underruns', report.underruns - chain.underruns);
    chain.underruns = report.underruns;
    if (now - chain.underrunLogged < 1000) return;
    chain.underrunLogged = now;
    diagnostics.log('warn', 'audio.underrun', { deck: chain.deck.id, at: Math.round(report.seconds * 100) / 100, quanta: report.underruns });
  }

  // --------------------------------------------------------------- per frame

  update(dt) {
    if (!this.ready) return;
    const now = this.ctx.currentTime;
    for (const deck of this.rig.decks) {
      const chain = this.chains.get(deck.id);
      if (!chain) continue;

      const rate = deck.playhead.effectiveRate;
      // The track the model holds is the track the processor plays, whatever path
      // changed it (`bindTrack`). A deck that just changed track starts from the
      // model's position, so there is no jump or drift to judge this frame.
      const rebound = this.bindTrack(chain, deck, now);
      // Speed is set directly: a scratch has to follow the platter without lag.
      chain.node.parameters.get('rate').value = Math.abs(rate) > 1e-6 ? rate : 0;
      // Written directly, in step with `rate`: the worklet reads it as relative to
      // the speed, so a smoothed value would lag a tempo move and wobble the pitch.
      chain.node.parameters.get('pitchShift').value = deck.pitchShift;

      const loop = deck.loops.active ? { in: deck.loops.in, out: deck.loops.out } : null;
      const loopMoved = !sameLoop(chain.loop, loop);
      if (loopMoved) {
        chain.node.port.postMessage({ type: 'loop', loop });
        chain.loop = loop;
      }
      // Distances are taken round the loop only while it stays put: a loop that
      // moved this frame (beat jump or loop move while looping) can land the
      // playhead a whole loop length away, and that is a jump to send.
      const around = loopMoved ? null : loop;
      if (rebound) continue;

      // Jumps (cue, hot cue, beat jump, loop in/out, sync phase, needle drop) and
      // slow drift both get corrected the same way: tell the DSP where the model is.
      const previous = this.lastPositions.get(deck.id);
      const expected = previous === undefined ? deck.position : previous + rate * dt;
      const seeked = (deck.seekCount || 0) !== (chain.seekCount || 0);
      chain.seekCount = deck.seekCount || 0;
      if (seeked || this.loopDistance(deck.position, expected, around) > 0.05) {
        this.correctPosition(chain, deck, rate, now);
      } else {
        // A report is a snapshot the worklet posts every 32 render quanta (~90 ms),
        // so it is carried forward to now at the rate it was taken at before it is
        // compared. Compared raw, it lags the model by up to a report interval —
        // more than DRIFT_LIMIT — and every frame would re-seek the DSP, which is
        // heard as a constant crackle over the music.
        const report = this.reports.get(deck.id);
        if (report && this.loopDistance(this.predictedPosition(report, now), deck.position, around) > DRIFT_LIMIT) {
          // Drift, not a jump: the DSP and the model disagree by more than the limit
          // with nobody having moved the deck. Each one is heard as a short crossfade,
          // so a count that climbs is the audio thread falling behind (or a clock bug).
          diagnostics.count('audio.driftCorrections');
          this.correctPosition(chain, deck, rate, now);
        } else if (report && !loop && Math.abs(report.rate - rate) < 1e-9) {
          // Where the sound is relative to the model, smoothed (BEAT SYNC phase lock):
          // a speed change reaches the DSP a frame after the model counts it, so a
          // bend leaves the sound a millisecond or so off the model, under DRIFT_LIMIT.
          const offset = this.predictedPosition(report, now) - deck.position;
          deck.audioOffset = Number.isFinite(deck.audioOffset) ? deck.audioOffset + (offset - deck.audioOffset) * 0.25 : offset;
        }
      }
      this.lastPositions.set(deck.id, deck.position);
    }
    this.updateResidency(performance.now());
    this.applyMixer();
    this.applySettings();
    this.applyBeatFx();
    this.readMeters();
  }

  /**
   * Connect a monitor feed to the output only while it is heard. Everything the
   * browser renders is whatever the output pulls, so a feed muted by a gain of zero
   * still computes all of its upstream — the DIGITAL MASTER OUT branch's whole peak
   * limiter, the booth EQ, the headphone buses — and together those were a quarter
   * of the graph's render time with every one of them silent. Disconnecting waits
   * 100 ms, past the gain's own fade, so a feed is never cut while it is heard.
   * Every feed is built connected, so the first call for each settles it.
   */
  gateOutput(node, heard, target = this.ctx.destination) {
    let gate = this.outputGates.get(node);
    if (!gate) {
      gate = { connected: true, timer: null };
      this.outputGates.set(node, gate);
    }
    if (heard) {
      clearTimeout(gate.timer);
      gate.timer = null;
      if (!gate.connected) {
        node.connect(target);
        gate.connected = true;
      }
      return;
    }
    if (!gate.connected || gate.timer) return;
    gate.timer = setTimeout(() => {
      gate.timer = null;
      try { node.disconnect(target); } catch {}
      gate.connected = false;
    }, 100);
  }

  /** Move the DSP's read head to the model's position, and discard reports in flight. */
  correctPosition(chain, deck, rate, now) {
    // A jump can land where no block is held yet: the blocks are worked out this frame.
    this.residencyAt = -Infinity;
    chain.seq += 1;
    // `at` and `speed` let the processor move the head on by the time the message spent
    // reaching the audio thread (BEAT SYNC precision pass): a seek lands where the model
    // is when it is applied, not where it was when it was sent.
    chain.node.port.postMessage({ type: 'position', seconds: deck.position, seq: chain.seq, at: now, speed: rate });
    deck.audioOffset = 0;
    this.reports.set(deck.id, { seconds: deck.position, rate, at: now });
  }

  /** Where the DSP is now: its last report advanced at its rate for the time since. */
  predictedPosition(report, now) {
    return report.seconds + report.rate * (now - report.at);
  }

  /**
   * How far apart two positions are. Inside an active loop the distance is taken
   * round the loop: the worklet wraps a loop itself, sample accurately, so one side
   * having wrapped a moment before the other — the model's wrap between two frames,
   * or a report from just past the out point while the model is just short of it —
   * is the same place, not a jump or drift to correct.
   */
  loopDistance(a, b, loop) {
    const d = a - b;
    const length = loop ? loop.out - loop.in : 0;
    if (!(length > 0)) return Math.abs(d);
    const r = ((d % length) + length) % length;
    return Math.min(r, length - r);
  }

  /**
   * The settings screen's three audio items (manual p76, p84, p87), applied from the
   * model the panel attached. Everything here is a real node: BALANCE's two side gains,
   * the DIGITAL MASTER OUT reference level's gain, and the SOUND CHECK source with its
   * volume, its channel pair and its two output sends.
   */
  applySettings(now = this.ctx.currentTime) {
    const settings = this.settings;
    if (!settings) return;
    const balance = settings.balanceGains();
    glide(this.balanceLeft.gain, balance.left, now, SMOOTH);
    glide(this.balanceRight.gain, balance.right, now, SMOOTH);
    // DIGITAL MASTER OUT: REFERENCE LEVEL (p76) is a gain, and the PEAK LIMITER's OFF
    // position is a ratio of one, which is a compressor that does not compress — the
    // only way to open a DynamicsCompressor without rebuilding the graph.
    glide(this.digitalRef.gain, settings.digitalReferenceGain, now, SMOOTH);
    glide(this.digitalLimiter.ratio, settings.digitalLimiterOn ? 20 : 1, now, SMOOTH);
    this.digitalFormat.channelCount = settings.digitalMasterMono ? 1 : 2;
    glide(this.digitalMonitor.gain, this.digitalMonitorOn ? 1 : 0, now, SMOOTH);
    this.gateOutput(this.digitalMonitor, this.digitalMonitorOn);

    // SOUND CHECK (manual p84, p87). The TAP button starts and stops the signal, so a
    // change of `running` builds or tears the source down; a change of the frequency or
    // the signal type while it runs is followed without a click.
    const sends = settings.soundCheckSends();
    glide(this.testToneMaster.gain, sends.master, now, SMOOTH);
    glide(this.testToneBooth.gain, sends.booth, now, SMOOTH);
    const channels = settings.soundCheckChannels();
    glide(this.testToneLeft.gain, channels.left, now, SMOOTH);
    glide(this.testToneRight.gain, channels.right, now, SMOOTH);
    glide(this.testTone.gain, settings.soundCheckVolumeGain, now, SMOOTH);
    const running = settings.soundCheck.running;
    const kind = settings.get('soundCheck.source');
    if (running && (this.testToneSourceKind !== kind || !this.testToneSource)) {
      this.stopTestTone();
      this.startTestTone(kind);
    } else if (!running && this.testToneSource) {
      this.stopTestTone();
    }
    if (this.testToneOscillator) {
      glide(this.testToneOscillator.frequency, settings.soundCheckFrequencyHz, now, SMOOTH);
    }
  }

  /**
   * Build the SOUND CHECK source (manual p84): SINE is an oscillator and NOISE is a
   * looping buffer of white noise, because a Web Audio noise source is a buffer rather
   * than a node type. Both are single-use, which is why they are built when the signal
   * starts and thrown away when it stops.
   */
  startTestTone(kind = 'NOISE') {
    if (!this.ctx) return null;
    this.testToneSourceKind = kind;
    if (kind === 'SINE') {
      const oscillator = this.ctx.createOscillator();
      oscillator.type = 'sine';
      oscillator.frequency.value = this.settings ? this.settings.soundCheckFrequencyHz : 1000;
      oscillator.connect(this.testTone);
      oscillator.start();
      this.testToneOscillator = oscillator;
      this.testToneSource = oscillator;
      return oscillator;
    }
    if (!this.testNoiseBuffer) this.testNoiseBuffer = buildNoiseBuffer(this.ctx);
    const source = this.ctx.createBufferSource();
    source.buffer = this.testNoiseBuffer;
    source.loop = true;
    source.connect(this.testTone);
    source.start();
    this.testToneOscillator = null;
    this.testToneSource = source;
    return source;
  }

  /** TAP pressed a second time: the signal stops (manual p87). */
  stopTestTone() {
    const source = this.testToneSource;
    this.testToneSource = null;
    this.testToneSourceKind = null;
    this.testToneOscillator = null;
    if (!source) return null;
    try {
      source.stop();
    } catch {
      // A source that never started, or one already stopped: nothing to do.
    }
    source.disconnect();
    return source;
  }

  applyMixer() {
    const now = this.ctx.currentTime;
    const mixer = this.rig.mixer;
    const { a, b } = mixer.crossfaderGains();
    for (const deck of this.rig.decks) {
      const chain = this.chains.get(deck.id);
      if (!chain) continue;
      const channel = mixer.channels[deck.mixerChannel];
      if (!channel) continue;
      // The input selector switch gates the channel at the TRIM node (manual p24,
      // p25): the deck's own audio is the only real source in a browser, so a
      // position with nothing plugged into it leaves the channel silent, and the
      // meter, which taps after the colour FX, reads that silence.
      // The CDJ's OUTPUT ATT. (CDJ-3000 p.77) sits ahead of the mixer's TRIM.
      const att = deck && !deck.midiControlActive && Number.isFinite(deck.outputAttDb) ? 10 ** (deck.outputAttDb / 20) : 1;
      const ext = (channel.inputSource === 'Bluetooth' && this.externalIn && this.externalIn.bluetooth) || Boolean(this.remoteDecks && this.remoteDecks[deck.id]);
      const ret = !ext && channel.inputSource === 'RETURN' && Boolean(this.efx || this.rmx);
      if (chain.deckGate) { glide(chain.deckGate.gain, ext || ret ? 0 : 1, now, SMOOTH); glide(chain.extIn.gain, ext ? 1 : 0, now, SMOOTH); }
      if (chain.returnIn) glide(chain.returnIn.gain, ret ? 1 : 0, now, SMOOTH);
      glide(chain.trim.gain, channel.trimGain * (ext || ret ? 1 : channel.inputSourceGain * att), now, SMOOTH);
      glide(chain.low.gain, channel.eq.low, now, SMOOTH);
      glide(chain.mid.gain, channel.eq.mid, now, SMOOTH);
      glide(chain.high.gain, channel.eq.high, now, SMOOTH);
      glide(chain.fader.gain, channel.faderGain, now, SMOOTH);
      // MULTI I/O (manual p42-45): the send leaves the channel after its fader, and
      // the insert method's replacement cuts the channel's own path into the master
      // at the crossfader node — which is past the send tap, so the external unit
      // still gets the sound it is meant to process.
      glide(chain.insertSend.gain, mixer.insertSendGain(channel.index), now, SMOOTH);
      // BEAT FX (manual p47 item 10, p56 footnotes 1-2): this channel's send is open
      // only while CH SELECT is on it, and LEVEL/DEPTH's balance on the channel's own
      // sound rides `beatFxDry` while the effect is armed on it.
      glide(chain.beatFxSend.gain, mixer.beatFxSendGain(channel.index), now, SMOOTH);
      glide(chain.beatFxDry.gain, mixer.beatFxDryGain(channel.index), now, SMOOTH);
      const cross = channel.crossfaderAssign === 'A' ? a : channel.crossfaderAssign === 'B' ? b : 1;
      const replaced = mixer.insertReplacesChannel(channel.index) ? 0 : 1;
      glide(chain.crossfader.gain, cross * replaced, now, SMOOTH);
      // CUE A and CUE B are separate buttons, so each headphone section has its
      // own send out of the same channel (manual p25 items 6-7).
      glide(chain.cueSendA.gain, channel.cueA ? 1 : 0, now, SMOOTH);
      glide(chain.cueSendB.gain, channel.cueB ? 1 : 0, now, SMOOTH);
      chain.colorFx.setParameters(mixer.colorFxType, channel.colorFx, mixer.colorFxParameter, {}, mixer.colorFxEnabled);
      // LINK CUE's Touch Cue (DJM-A9 p.31, CDJ-3000 p.48): the armed deck's second
      // read head plays the held point. The model holds the position; the graph only
      // follows it, so nothing here invents a transport move.
      const monitored = mixer.linkCue.armedFor(deck.id) ? mixer.linkCue.monitoring : null;
      if (chain.monitor !== monitored) {
        chain.monitor = monitored;
        chain.node.port.postMessage(
          monitored === null ? { type: 'monitorRelease' } : { type: 'monitor', seconds: monitored },
        );
      }
      glide(chain.touchCue.gain, monitored === null ? 0 : 1, now, SMOOTH);
    }
    glide(this.masterGain.gain, mixer.masterLevel, now, SMOOTH);
    // MASTER OUT: ATT. and MONO/STEREO (manual p76). Mono is one channel of
    // channelCount on a node that takes exactly that many channels, which is the
    // down-mix the Web Audio mixer performs for a mono node.
    glide(this.masterAtten.gain, mixer.masterAttenuationGain, now, SMOOTH);
    this.masterFormat.channelCount = mixer.masterMono ? 1 : 2;
    // The booth shelves are BiquadFilter gains, so they take dB straight from the
    // model (`boothEq`); `boothEqGains` is the linear form for gain nodes.
    glide(this.boothLow.gain, mixer.boothEq.low, now, SMOOTH);
    glide(this.boothHigh.gain, mixer.boothEq.high, now, SMOOTH);
    // BOOTH OUT: LEVEL and the mute land on the gain node, ATT. on the next one
    // (manual p33, p77) — writing the whole product here would attenuate twice.
    glide(this.boothGain.gain, mixer.boothGainLevel, now, SMOOTH);
    glide(this.boothAtten.gain, mixer.boothAttenuationGain, now, SMOOTH);
    this.boothFormat.channelCount = mixer.boothMono ? 1 : 2;
    glide(this.boothMonitor.gain, this.boothMonitorOn ? 1 : 0, now, SMOOTH);
    this.gateOutput(this.boothMonitor, this.boothMonitorOn);
    // MULTI I/O's return (manual p42-45): what the RETURN terminals hand into the
    // master sum. The terminals themselves carry nothing in a browser — there is no
    // external unit — so this gain is what the loop is worth, and it is zero while
    // nothing is inserted.
    glide(this.insertReturn.gain, mixer.insertReturnGain, now, SMOOTH);
    // BEAT FX's other two sends and the balance on their own sound (manual p47 item
    // 10, p48 item 12, p52-56): the master sum's send and the microphone's.
    glide(this.beatFxSendMaster.gain, mixer.beatFxSendMaster, now, SMOOTH);
    glide(this.masterBeatFxDry.gain, mixer.beatFxMasterDryGain, now, SMOOTH);
    glide(this.micBeatFxSend.gain, mixer.beatFxSendMic, now, SMOOTH);
    glide(this.micBeatFxDry.gain, mixer.beatFxMicDryGain, now, SMOOTH);

    const phonesA = mixer.headphoneGains('A');
    const phonesB = mixer.headphoneGains('B');
    // MONO SPLIT (manual p31) replaces the summed monitor path while it is lit:
    // section A's cue bus to the left, section B's to the right, and the master
    // monitor into the right as well.
    const split = mixer.monoSplitGains();
    glide(this.splitLeft.gain, split.left.cueA, now, SMOOTH);
    glide(this.splitRight.gain, split.right.cueB, now, SMOOTH);
    glide(this.splitMaster.gain, split.right.master, now, SMOOTH);
    glide(this.cueGainA.gain, split.active ? 0 : phonesA.cue, now, SMOOTH);
    glide(this.cueGainB.gain, split.active ? 0 : phonesB.cue, now, SMOOTH);
    const monitor = mixer.monitorGains();
    glide(this.headphoneMaster.gain, split.active ? 0 : monitor.master, now, SMOOTH);
    // Each monitor feed reaches the output only while it can be heard (gateOutput): a
    // cue bus with nothing cued into it, a headphone master at MIX's cue end, MONO
    // SPLIT unlit, the booth and digital feeds not switched onto this output.
    const touching = [...this.chains.values()].some((chain) => chain.monitor !== null);
    const cuedA = mixer.channels.some((channel) => channel.cueA) || mixer.cueMasterSend('A') > 0 || touching;
    const cuedB = mixer.channels.some((channel) => channel.cueB) || mixer.cueMasterSend('B') > 0;
    this.gateOutput(this.cueGainA, !split.active && phonesA.cue > 0 && cuedA, this.phonesBus);
    this.gateOutput(this.cueGainB, !split.active && phonesB.cue > 0 && cuedB, this.phonesBus);
    this.gateOutput(this.headphoneMaster, !split.active && monitor.master > 0, this.phonesBus);
    this.gateOutput(this.splitMerger, split.active, this.phonesBus);
    // CUE A MASTER / CUE B MASTER (manual p32): the master monitor signal joins
    // that section's cue bus, in front of the MIX and LEVEL law above.
    glide(this.cueMasterA.gain, mixer.cueMasterSend('A'), now, SMOOTH);
    glide(this.cueMasterB.gain, mixer.cueMasterSend('B'), now, SMOOTH);
    this.applyMic(now);
  }

  /**
   * The MIC section (manual p34-35, p80) plus the talkover that ducks everything
   * other than it. Without a capture the chain has no input, so this applies the
   * model's values to a silent path — the panel reports the missing microphone.
   */
  applyMic(now = this.ctx.currentTime) {
    const mic = this.rig.mixer.mic;
    this.micChannel.setLevels(mic.inputGains());
    this.micChannel.setLowCut(mic.lowCut);
    this.micChannel.setEq(mic.eq);
    this.micChannel.setFx(mic.fx, mic.fxParameter, this.rig.mixer.micEchoSeconds);
    this.micChannel.setReverb(mic.reverb, mic.reverbParameter);
    // ADVANCED ducks the mid range only, NORMAL the whole signal (manual p80).
    const advanced = mic.talkoverMode === 'ADVANCED';
    glide(this.talkoverMid.gain, advanced ? mic.duckDb : 0, now, SMOOTH);
    glide(this.talkoverDuck.gain, advanced ? 1 : mic.duckGain, now, SMOOTH);
  }

  /**
   * Ask for a microphone. Nothing is acquired until this runs, and it runs from
   * the MIC button (manual p35). A refusal is not an error: the mixer keeps the
   * model alone and `micStatus` carries the reason the panel prints.
   */
  async openMic() {
    await this.init();
    if (this.micCapture) return this.micStatus;
    const capture = await acquireMic(this.ctx);
    this.micCapture = capture;
    this.micStatus = { state: capture.state, reason: capture.reason };
    this.rig.mixer.mic.setCapture(capture.state, capture.reason);
    // A browser hands over one stream, so it lands on MIC 1, the XLR input.
    if (capture.source) capture.source.connect(this.micChannel.mic1);
    return this.micStatus;
  }

  /** Drop the capture and go back to the model alone. */
  closeMic() {
    this.micCapture = releaseMic(this.micCapture);
    this.micStatus = { state: 'idle', reason: '' };
    this.rig.mixer.mic.setCapture('idle');
    return this.micStatus;
  }

  applyBeatFx() {
    const fx = this.rig.mixer.beatFx;
    if (this.beatFx.type !== fx.type) this.beatFx.setType(fx.type);
    // Heard or not decides whether the unit is in the graph at all (BeatFxRack.setEngaged).
    this.beatFx.setEngaged(fx.mix > 0);
    // QUANTIZE's screen state is the grid information arriving from the player the
    // CH SELECT button is on (manual p47 item 6, p49): with the grid it reads
    // locked, without it unavailable, and with the button out off. The state is
    // the model's, so it is set here, in the same frame the rack is aligned to it.
    const grid = this.gridState();
    fx.setQuantizeGrid(grid.available);
    // The X-PAD slide is folded into the timing in the model, so the rack only
    // has to be told what the effect time is (manual p47 item 3).
    this.beatFx.setTiming(fx.xpadEffectSeconds);
    this.beatFx.setDepth(fx.depth);
    this.beatFx.setXpad(fx.xpadPosition, fx.xpadTarget);
    this.beatFx.setBands(fx.frequencyBands);
    this.beatFx.setMix(fx.mix);
    // QUANTIZE (manual p47 item 6, p49): while the screen's state is locked the
    // rack's moving units are started on the player's next beat; in the other two
    // states they free-run.
    this.beatFx.alignToGrid({
      state: fx.quantizeState,
      bpm: grid.bpm,
      beatPhase: grid.beatPhase,
      gridSource: fx.channel,
      beats: fx.fraction,
    });
  }

  readMeters() {
    const mixer = this.rig.mixer;
    for (const deck of this.rig.decks) {
      const chain = this.chains.get(deck.id);
      if (!chain) continue;
      chain.meter.getFloatTimeDomainData(this.meterData);
      const peak = peakOf(this.meterData);
      if (mixer.channelMeters[deck.mixerChannel] !== undefined) {
        mixer.channelMeters[deck.mixerChannel] = peak;
      }
    }
    const [left, right] = this.masterAnalysers.map((analyser) => {
      analyser.getFloatTimeDomainData(this.meterData);
      return peakOf(this.meterData);
    });
    mixer.masterMeter = { left, right };
    // The MIC input tap is what talkover's gate reads and what the panel shows
    // for the microphone (manual p34). Without a capture it stays at zero.
    mixer.mic.setSignal(this.micChannel.readLevel());
    // The unit's limiter is always in circuit, so the master clips only when it
    // runs out of headroom: the indicator follows the limiter and holds for two
    // seconds the way the hardware's peak hold does (manual p18).
    const now = this.ctx.currentTime;
    if (this.masterLimiter.reduction < -0.5) this.clipHoldUntil = now + 2;
    mixer.peakHold = now < (this.clipHoldUntil || 0);
    return mixer.masterMeter;
  }

  /**
   * The grid BEAT FX's QUANTIZE works against (manual p49). The manual's own list
   * of the states where the information stops arriving is the player being off
   * air, scratching or playing in reverse, so `available` follows those; CH SELECT
   * set to MASTER or MIC has no channel of its own, so the master deck's player is
   * the one the unit listens to. `bpm` and `beatPhase` are that player's own beat:
   * its tempo and how far into the current beat it is (0..1), which is what the
   * moving units are started on.
   */
  gridState() {
    const channel = this.rig.mixer.beatFx.channel;
    // CF.A / CF.B (p.47 item 10, p.49): the grid comes from a player on a channel
    // assigned to that crossfader side, a playing one first.
    const side = channel === 'CF.A' ? 'A' : channel === 'CF.B' ? 'B' : null;
    const onSide = side ? this.rig.decks.filter((d) => {
      const ch = this.rig.mixer.channels[d.mixerChannel];
      return ch && ch.crossfaderAssign === side;
    }) : [];
    const deck = this.rig.decks.find((candidate) => `CH${candidate.mixerChannel + 1}` === channel)
      || onSide.find((d) => d.playing) || onSide[0]
      || this.rig.masterDeck;
    const available = Boolean(deck && deck.loaded && deck.playing
      && !deck.playhead.scratching && deck.playhead.direction >= 0);
    return {
      available,
      bpm: available ? deck.bpm : null,
      beatPhase: available ? deck.phase : 0,
    };
  }

  // ---------------------------------------------------------------- self test

  /**
   * Render the deck worklet offline and measure what came out. This is the test
   * that proves the DSP path end to end: it needs no speakers and no user
   * gesture, so it runs in a headless browser.
   */
  async renderProbe({ seconds = 1, rate = 1, pitchRatio = 1, bpm = 128, seed = 1, signal = 'beats', toneHz = 220 } = {}) {
    const sampleRate = 44100;
    const offline = new OfflineAudioContext(2, Math.ceil(sampleRate * seconds), sampleRate);
    await offline.audioWorklet.addModule(new URL('./worklet/deck-processor.js', import.meta.url));
    // A steady tone makes the output pitch readable from its zero-crossing rate;
    // a click on every beat is the signal for level and behaviour checks.
    const rendered = signal === 'tone'
      ? renderToneTrack({ sampleRate, seconds: Math.max(2, seconds + 1), frequency: toneHz })
      : renderBeatProbe({ sampleRate, bpm, bars: 8 });
    // The track goes in with the node, not after it: an offline render can finish
    // before a port message reaches the processor.
    const node = new AudioWorkletNode(offline, 'deck-processor', {
      numberOfInputs: 0,
      numberOfOutputs: 1,
      outputChannelCount: [2],
      processorOptions: {
        messages: [
          { type: 'blocks', id: 'probe', first: 0, list: toBlocks(rendered.channels) },
          { type: 'select', id: 'probe', seconds: 0, frames: rendered.channels[0].length, rate: sampleRate, channels: Math.min(2, rendered.channels.length) },
        ],
      },
    });
    node.parameters.get('rate').value = rate;
    // The probe takes the absolute pitch its measurements are quoted in; the worklet
    // takes it relative to the speed.
    node.parameters.get('pitchShift').value = rate !== 0 ? pitchRatio / Math.abs(rate) : 1;
    node.connect(offline.destination);
    const buffer = await offline.startRendering();
    const data = buffer.getChannelData(0);
    const analysis = analysePitch(data, sampleRate, { min: 80, max: 800 });
    return {
      rate,
      pitchRatio,
      signal,
      rms: rmsOf(data),
      peak: peakOf(data),
      zeroCrossingRate: zeroCrossingRate(data, sampleRate),
      measuredHz: analysis.frequency,
      peaks: analysis.peaks,
      seconds,
    };
  }
}

/**
 * A looping buffer of white noise, the NOISE position of SOUND CHECK's SOURCE item
 * (manual p84). Two seconds is long enough that the loop is not audible as a pitch.
 */
function buildNoiseBuffer(ctx) {
  const seconds = 2;
  const buffer = ctx.createBuffer(2, Math.ceil(ctx.sampleRate * seconds), ctx.sampleRate);
  for (let channel = 0; channel < buffer.numberOfChannels; channel += 1) {
    const data = buffer.getChannelData(channel);
    for (let i = 0; i < data.length; i += 1) data[i] = Math.random() * 2 - 1;
  }
  return buffer;
}

/**
 * A context to decode a file at `rate`: an offline one of that rate (one frame long —
 * only its decoder is used), or the device's context where the browser will not make one.
 */
function decodingContext(rate, fallback) {
  if (rate === fallback.sampleRate || typeof OfflineAudioContext !== 'function') return fallback;
  try {
    return new OfflineAudioContext(1, 1, rate);
  } catch {
    return fallback;
  }
}

/**
 * A file's length in seconds as the browser's media element reads it from the
 * header, without decoding it; NaN when it cannot say within a few seconds.
 */
function mediaDuration(file, timeoutMs = 4000) {
  if (typeof document === 'undefined') return Promise.resolve(Number.NaN);
  return new Promise((resolve) => {
    const audio = document.createElement('audio');
    const url = URL.createObjectURL(file);
    let timer = null;
    const done = (value) => {
      clearTimeout(timer);
      audio.removeAttribute('src');
      audio.load();
      URL.revokeObjectURL(url);
      resolve(value);
    };
    timer = setTimeout(() => done(Number.NaN), timeoutMs);
    audio.preload = 'metadata';
    audio.onloadedmetadata = () => done(audio.duration);
    audio.onerror = () => done(Number.NaN);
    audio.src = url;
  });
}

function sameLoop(a, b) {
  if (a === b) return true;
  if (!a || !b) return false;
  return Math.abs(a.in - b.in) < 1e-4 && Math.abs(a.out - b.out) < 1e-4;
}

function rmsOf(data) {
  let sum = 0;
  for (let i = 0; i < data.length; i += 1) sum += data[i] * data[i];
  return Math.sqrt(sum / data.length);
}

function peakOf(data) {
  let peak = 0;
  for (let i = 0; i < data.length; i += 1) {
    const value = Math.abs(data[i]);
    if (value > peak) peak = value;
  }
  return clamp(peak, 0, 4);
}

/** Zero crossings per second — a cheap proxy for perceived pitch. */
function zeroCrossingRate(data, sampleRate) {
  let crossings = 0;
  for (let i = 1; i < data.length; i += 1) {
    if ((data[i - 1] < 0 && data[i] >= 0) || (data[i - 1] >= 0 && data[i] < 0)) crossings += 1;
  }
  return crossings / (data.length / sampleRate);
}

/**
 * Dominant frequency of a steady signal, measured with a Goertzel sweep over a
 * 1 Hz grid. Zero-crossing counting is not good enough here: an overlap-add
 * stretch adds amplitude ripple, and the ripple's dips register as extra
 * crossings, which reads as a pitch that is sharp by ten percent.
 */
export function analysePitch(data, sampleRate, { min = 80, max = 800, step = 1, window = 16384, top = 5 } = {}) {
  const slice = data.length > window ? data.subarray(0, window) : data;
  const powers = [];
  for (let frequency = min; frequency <= max; frequency += step) {
    const omega = (2 * Math.PI * frequency) / sampleRate;
    const coefficient = 2 * Math.cos(omega);
    let s1 = 0;
    let s2 = 0;
    for (let i = 0; i < slice.length; i += 1) {
      const s0 = slice[i] + coefficient * s1 - s2;
      s2 = s1;
      s1 = s0;
    }
    powers.push({ frequency, power: s1 * s1 + s2 * s2 - coefficient * s1 * s2 });
  }
  const sorted = [...powers].sort((a, b) => b.power - a.power);
  const loudest = sorted.slice(0, top).map((bin) => ({
    frequency: bin.frequency,
    db: +(10 * Math.log10(bin.power / sorted[0].power + 1e-12)).toFixed(1),
  }));
  const best = sorted[0];
  return {
    frequency: best ? best.frequency : min,
    power: best ? best.power : 0,
    peaks: loudest,
    strength: 0,
  };
}

// ------------------------------------------------------------ analysis cache (extra)
const ANALYSIS_CACHE_VERSION = 1;
const ANALYSIS_FIELDS = ['bpm', 'gridOffset', 'gridDetected', 'detectedBpm', 'key', 'keyName', 'keySemitone', 'keyDetected'];

/** SHA-256 over the file's size, first 2 MB and last 1 MB: a content hash that stays cheap on long files. */
export async function fileHash(file) {
  if (!file || typeof file.slice !== 'function' || !globalThis.crypto?.subtle) return null;
  const head = await file.slice(0, 2 * 1024 * 1024).arrayBuffer();
  const tail = file.size > 3 * 1024 * 1024 ? await file.slice(file.size - 1024 * 1024).arrayBuffer() : new ArrayBuffer(0);
  const size = new TextEncoder().encode(`${file.size}:`);
  const all = new Uint8Array(size.length + head.byteLength + tail.byteLength);
  all.set(size, 0); all.set(new Uint8Array(head), size.length); all.set(new Uint8Array(tail), size.length + head.byteLength);
  const digest = await crypto.subtle.digest('SHA-256', all);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export function readAnalysisCache(hash) {
  try {
    const raw = JSON.parse(localStorage.getItem(`cdj:analysis:${hash}`) || 'null');
    if (!raw || raw.v !== ANALYSIS_CACHE_VERSION || !Number.isFinite(raw.bpm) || raw.bpm <= 0) return null;
    const out = {};
    for (const field of ANALYSIS_FIELDS) if (field in raw) out[field] = raw[field];
    return out;
  } catch { return null; }
}

export function writeAnalysisCache(hash, track) {
  try {
    const out = { v: ANALYSIS_CACHE_VERSION };
    for (const field of ANALYSIS_FIELDS) out[field] = track[field] ?? null;
    localStorage.setItem(`cdj:analysis:${hash}`, JSON.stringify(out));
  } catch { /* storage full or blocked: the analysis simply runs again next time */ }
}

// ---------------------------------------------------------------- mix recording (extra)

/** The container a browser's MediaRecorder can write, best first: webm/opus (Chrome, Firefox), mp4/aac (Safari). */
export function recordingMimeType() {
  if (typeof MediaRecorder === 'undefined') return null;
  for (const type of ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4;codecs=mp4a.40.2', 'audio/mp4', 'audio/ogg;codecs=opus']) {
    if (typeof MediaRecorder.isTypeSupported !== 'function' || MediaRecorder.isTypeSupported(type)) return type;
  }
  return '';
}

/**
 * Records what the MASTER OUT carries (after MASTER LEVEL, the limiter, MASTER OUT ATT. and
 * MONO/STEREO) — not the headphones, booth or the test tone's booth path.
 */
export class MixRecorder {
  constructor(engine) { this.engine = engine; this.recorder = null; this.chunks = []; this.startedAt = 0; this.mime = null; this.wav = null; }
  /** MediaRecorder (webm/opus or mp4) where the browser has it, else a 16-bit WAV capture. */
  get supported() { return Boolean(this.engine.ctx) && (recordingMimeType() !== null || typeof this.engine.ctx.createScriptProcessor === 'function'); }
  get recording() { return Boolean((this.recorder && this.recorder.state === 'recording') || this.wav); }
  elapsed(now = performance.now()) { return this.recording ? (now - this.startedAt) / 1000 : 0; }
  start() {
    if (this.recording) return true;
    const ctx = this.engine.ctx;
    if (!ctx || !this.supported) return false;
    this.startedAt = performance.now();
    if (recordingMimeType() !== null && typeof ctx.createMediaStreamDestination === 'function') {
      if (!this.dest) { this.dest = ctx.createMediaStreamDestination(); this.engine.masterFormat.connect(this.dest); }
      this.mime = recordingMimeType();
      this.chunks = [];
      this.recorder = new MediaRecorder(this.dest.stream, this.mime ? { mimeType: this.mime, audioBitsPerSecond: 256000 } : undefined);
      this.recorder.ondataavailable = (event) => { if (event.data && event.data.size) this.chunks.push(event.data); };
      this.recorder.start(1000);
      return true;
    }
    // WAV fallback: a ScriptProcessor taps the master out and keeps 16-bit frames.
    this.mime = 'audio/wav';
    const node = ctx.createScriptProcessor(4096, 2, 2);
    const mute = ctx.createGain(); mute.gain.value = 0;
    const parts = [];
    node.onaudioprocess = (event) => {
      const l = event.inputBuffer.getChannelData(0); const r = event.inputBuffer.numberOfChannels > 1 ? event.inputBuffer.getChannelData(1) : l;
      const out = new Int16Array(l.length * 2);
      for (let i = 0; i < l.length; i += 1) { out[2 * i] = Math.max(-1, Math.min(1, l[i])) * 32767; out[2 * i + 1] = Math.max(-1, Math.min(1, r[i])) * 32767; }
      parts.push(out);
    };
    this.engine.masterFormat.connect(node); node.connect(mute).connect(ctx.destination);
    this.wav = { node, mute, parts, rate: ctx.sampleRate };
    return true;
  }
  /** Stops and resolves with { blob, seconds, extension }. */
  stop() {
    if (!this.recording) return Promise.resolve(null);
    const seconds = this.elapsed();
    if (this.wav) {
      const { node, mute, parts, rate } = this.wav; this.wav = null;
      try { this.engine.masterFormat.disconnect(node); } catch {} node.disconnect(); mute.disconnect(); node.onaudioprocess = null;
      return Promise.resolve({ blob: encodeWav(parts, rate), seconds, extension: 'wav' });
    }
    return new Promise((resolve) => {
      this.recorder.onstop = () => {
        const type = this.recorder.mimeType || this.mime || 'audio/webm';
        const blob = new Blob(this.chunks, { type });
        this.chunks = [];
        resolve({ blob, seconds, extension: type.includes('mp4') ? 'm4a' : type.includes('ogg') ? 'ogg' : 'webm' });
      };
      this.recorder.stop();
    });
  }
}

/** Interleaved 16-bit stereo frames as a WAV file. */
export function encodeWav(parts, rate) {
  const samples = parts.reduce((n, p) => n + p.length, 0);
  const header = new DataView(new ArrayBuffer(44));
  const str = (o, t) => { for (let i = 0; i < t.length; i += 1) header.setUint8(o + i, t.charCodeAt(i)); };
  str(0, 'RIFF'); header.setUint32(4, 36 + samples * 2, true); str(8, 'WAVE'); str(12, 'fmt ');
  header.setUint32(16, 16, true); header.setUint16(20, 1, true); header.setUint16(22, 2, true); header.setUint32(24, rate, true);
  header.setUint32(28, rate * 4, true); header.setUint16(32, 4, true); header.setUint16(34, 16, true); str(36, 'data'); header.setUint32(40, samples * 2, true);
  return new Blob([header.buffer, ...parts], { type: 'audio/wav' });
}
