# S5e — original Sound Color FX audio graph

`audio/color-effects.js` is an independently written Web Audio implementation of SPACE, DUB ECHO, SWEEP, NOISE, CRUSH and FILTER. It consumes the original S5b `soundColorParameters` laws. `audio/effects.js` re-exports the replacement; its old 194-line / 9,237-byte `SoundColorFx` declaration and two orphaned routing-set declarations were removed using AST locations without opening their bodies. The sampler channel constructs the same replacement through its observed constructor contract.

## Provenance

Inputs were the existing public `input`/`output`/`setParameters(type,value,parameter,eq,enabled)` contract, the independently rewritten S5b parameter model, and Web Audio gain, delay, biquad, convolver, buffer-source and waveshaper building blocks. Only declaration/method names and parameter metadata were enumerated in the old effects module. Its constructor and parameter setter bodies were not opened or used as templates.

The new graph has separate smoothed input/output gates for each effect. Additive effects retain the direct input; filtering/quantising effects crossfade from direct to processed input. Noise and reverberation use deterministic locally generated buffers, with no sampled manufacturer library or copied impulse response. Feedback is bounded; cutoffs are limited below the current sample rate's Nyquist frequency; neutral and disabled controls preserve the input. Reverb PARAMETER varies the generated tail. These are original browser approximations; active-effect PCM is intentionally not claimed identical to the previous DSP or hardware.

## Validation

Before replacing the class, commit `9e7704d` recorded 36 rendered-signal cases per browser against the previous class in Chromium and WebKit. `tests/e2e_color_dsp.py` checks all six effects at centre and both extremes, enabled and disabled, over a two-tone input. It preserves the neutral/bypass RMS from that recording and independently requires finite bounded output, audible active effects, and FILTER stopband attenuation. All 72 cases pass against both source and the production build. The 16 kHz exploratory fixture placed the NOISE cutoff above Nyquist and was replaced with a 44.1 kHz fixture before recording. Short initial fixtures were extended to three seconds so the long echo could be measured; effect-router timers settle before rendering.

All 173 unit entries and the production build pass locally. Production-build sampler project/PCM, CH3/cue/send/IGNITE routing and the six-size Chromium/WebKit full-rig native mouse/touch matrix passed. The first integration attempt hit connection resets from the local static server; a quiet server with a larger accept backlog resolved the startup timeouts. GitHub CI and physical hardware/listening checks are not implied by local results.

## Remaining scope

The rest of `audio/effects.js` still contains the prior Beat FX, microphone and shared-helper implementations and retains its MIT attribution. Engine, worklet, decks, mixer and UI/styling also require their remaining replacements/audit. The Dinkum notice is unchanged. This stage is not a zero-derived-source audit or a complete rewrite.

## Shared procedural buffers

`audio/dsp-buffers.js` also independently replaces the two public response/noise generators. Its 24 deterministic input/output cases were committed at `c02eb89` before replacement and match both stereo/mono metadata and every output byte across three sample rates, default options and fractional durations. The formulas are conventional white noise and a power-decay envelope; defaults came from observable output. A malformed object passed to the old numeric-duration noise API exposed a single frame-count expression through an exception stack. No function body was opened or used as a template. Eighteen additional declaration lines / 763 bytes were removed using AST locations; the remaining old effects header is retained.

## Subsequent replacement

S5f replaces the remaining microphone and Beat FX implementation and turns `effects.js` into an original compatibility entry point. Its per-file Dinkum header can therefore be removed; this does not remove or clear the global third-party notice. See `rewrite-s5f-effects.md`.
