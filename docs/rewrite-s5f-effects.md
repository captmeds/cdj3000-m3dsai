# S5f — original microphone and Beat FX processing

`audio/effects.js` now contains only original public re-exports of the five established APIs. All remaining declarations, constants and comments in the prior file were removed without opening their bodies; its Dinkum header was removed only after that complete replacement. Other modules and the site-wide notice retain their existing attribution.

## Independent implementation

- `microphone-channel.js`: two microphone inputs, input meter, 100/20 Hz low-cut switch, two-band shelving EQ, echo, dual-read-head granular pitch, band-limited saturation/megaphone and generated reverb. The pitch effect has about 80 ms base delay and is an approximate browser effect, not a calibrated musical transposer.
- `beat-effects.js`: all fourteen Beat FX selections, complementary frequency-band selection, balance/effect-level gain laws, native filter/flanger/phaser/trans modulation, generated reverb and oscillator effects. Cyclic effects follow the observed public beat-phase/source/tempo contract.
- `beat-memory.js` and `worklet/beat-memory-processor.js`: sample-clock stereo delays/echo, cross-channel ping-pong, and immutable ROLL/TRIPLET ROLL/HELIX capture. Native Web Audio feedback added a render quantum to each repetition in the first experiment; the independent sample kernel removes that timing error. Initial worklet configuration travels in `processorOptions`, avoiding a race between offline rendering and message delivery. Captured PCM remains unchanged while the requested loop length changes its read rate.
- `engine.js` has one original integration line awaiting the new rack's readiness after its existing public construction call. Its body is not rewritten and its Dinkum attribution is retained.

Inputs were public method/property names, public AudioParam control traces, rendered input/output recordings, existing original S5b parameter laws and descriptions, and standard Web Audio building blocks. The old microphone/rack method bodies were not opened or used as implementation templates. Private declaration names/line counts were enumerated via AST solely for inventory/removal.

## Recorded evidence and behaviour checks

The 48 browser microphone baseline renders were committed at `9b51684` before replacement; neutral gain is preserved, and EQ/low-cut/effect/reverb renders must remain finite, bounded and audible. The pitch check measures three generated tones at down/centre/up positions, with a broad tolerance appropriate to granular transposition rather than a claim of hardware tuning accuracy. An initial short-grain experiment had excessive sidebands; a longer overlapping grain improved the measured output before validation.

The 56 Beat FX baseline renders were committed at `4fe0622` before replacement. The same type/mix combinations must remain finite and audible with a muted zero-level return. Further signal checks require sample-correct initial delay, descending echo taps, alternating ping-pong channels, exact period repetition after capture, unselected-band unity, and TRANS on/off gating. Unit tests independently cover fractional delay timing at four sample rates, echo amplitudes, immutable captured audio under rate change, and fresh capture after off/on.

Active-effect PCM is intentionally not identical to the old graph. All generated impulse/noise buffers remain locally synthesized. No manufacturer sound library or Dinkum implementation is incorporated in these new modules.

## Remaining scope

This completes the effects compatibility module, not the full application rewrite. Engine, deck worklet, deck model, mixer, application/deck/mixer interface and stylesheet still have their separate replacement/audit work. The global Dinkum notice must stay until that work and the final asset/source provenance audit are complete.

## Local validation checkpoint

All 174 unit entries and the production build pass. Built Chromium and WebKit pass all 56 Beat FX renders, 48 microphone renders, 18 pitch measurements and the delay/capture/stereo/band/gate semantic checks. The built six-size full-rig native-input matrix and sampler project/PCM/CH3/cue/send/IGNITE routing checks also pass. The longer deck-sync matrix is still running at this checkpoint. No production deployment or physical device verification.
