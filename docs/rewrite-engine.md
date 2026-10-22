# Independent engine and deck processor

The two allocated files `public/src/audio/engine.js` and
`public/src/audio/worklet/deck-processor.js` are complete original replacements.
They do not import, execute, wrap, or retain the previous implementations. The
mixer activation dependency was cherry-picked as `836904f` from `7042355`.
No deployment or global attribution removal is part of this change.

## Evidence and independence

The author did not open or print either previous target implementation body, or
view a diff containing those bodies. Initial discovery printed import/export
lines and method signatures only. Other inputs were the existing public callers,
original audio dependencies and model APIs, tests, manual-derived interface
contracts already recorded in those modules, and black-box execution. No new
manufacturer PDF was available in this checkout, and no claim of a fresh PDF
review is made.

Before replacement, commits `2de129d` and `ca763a7` recorded constructor/parameter
metadata, runtime graph field names, track descriptors, worker messages, PCM
ramps, forward/reverse/half/double-speed playback, and position reports under
`tests/fixtures/engine/`. A real Chromium browser executed the old engine; a Node
VM executed the old processor. No function bodies were serialized. The initial
PCM block arrays in the browser recording appear with zero length because the
old engine transferred their buffers; the independent PCM recording separately
uses intact blocks and verifies their samples.

Further API edge checks executed the frozen `836904f` engine from a temporary
`.frozen-engine.js` alongside its imports, without displaying its source. Each
copy was removed after execution. These checks established the WAV raw-byte
input, pitch-analysis result shape, analysis-cache version and selected fields,
bounded file hashing, signed report extrapolation, absolute loop distance,
probe statistics, and native fallback decode behavior. A digest interception
printed runtime input bytes, not source. The fallback test showed that WebKit on
this machine uses a 96 kHz default live context; decoding at an arbitrary offline
sample rate changed its established FLAC analysis golden and was corrected.

The record scripts are historical tools. Run them only against the intended
frozen reference checkout; running them against the new source overwrites the
reference fixtures and is not a validation step.

## Implementation

The page engine owns graph initialization and device/capture lifecycles. Creation
is lazy. Cold output listing and route changes never create or resume an audio
context. The original BeatFxRack readiness promise is awaited before readiness
is published. Channels retain their pre-fader cue paths and separate dry,
Beat FX, insert, external-input, return, meter, and touch-cue branches. Master,
booth, digital, stereo headphones and split-mono outputs expose the established
node names used by sampler, recorder, remote-deck and diagnostic integrations.
Split mono explicitly downmixes cue into left and master into right.

The processor reads 32,768-frame interleaved Int16 blocks at the source rate.
Track selection, timed position changes, loops, drop/forget, relayed worker
blocks, offline initialization messages, `rate`, `pitchShift`, and `level` are
supported. Audible speed comes from `playhead.effectiveRate`; compensation is
multiplicative and is bypassed during scratching. Ordinary playback uses cubic
Hermite interpolation. Pitch compensation uses overlapping raised-cosine grains
with a short correlation search. Position reporting uses the audio clock and
tracks missing blocks and resident bytes. Touch cue has its own output and
continues independently while ordinary transport is paused.

The graph forwards worker blocks to each deck rather than sharing a mutable
processor-global store. This deliberately trades additional worklet storage for
independent node ownership. Retained spare-track budgets and stream window
requests remain bounded by the original blocks API. Active streaming tracks
reopen after a worker restart. This implementation does not claim identical
waveforms or perceptual quality for arbitrary music, extreme transposition,
rapid scratch changes, or high-rate alias rejection.

## Validation

- All 176 pre-existing unit entries plus eight new engine/processor tests pass
  (184 total). No existing tests were removed or weakened.
- New tests compare all frozen PCM ramp/report cases, cross a PCM block boundary,
  wrap a loop, drop and restore missing data, check paused touch cue isolation,
  hold a 440 Hz tone at pitch during 1.25× transport, verify cold output safety,
  verify WAV bytes and the pitch-analysis public object, retain bounded hashing/cache data, and reopen active tracks after worker restart.
- Source native Chromium and WebKit: `e2e_full_rig.py` passes all six sizes,
  including actual CH3 → EFX → RMX → IGNITE → master PCM signal measurements;
  `e2e_cue_signal.py` passes actual master/cue isolation and split-channel spectra;
  `e2e_audio_devices.py`, `e2e_audio_panel.py`, `e2e_djm_io.py`, and
  `e2e_utility_items.py` pass. DJM I/O includes a fake-device live RETURN capture
  and Bluetooth input signal, not a physical-device claim.
- Three 8-second real offline sync scenarios (base 128/125, half 174/87 and
  fractional 127.93/124.37) pass in both browsers, max measured phase error
  0.056 ms. An earlier longer exploratory run found an initial binding offset;
  selecting a playing track with its audible speed corrected it. The final
  complete long-duration sync suite belongs to the integration regression.

The production build passes, and `e2e_s3_load.py` matches every unchanged Darwin codec/load golden in both browsers, including native WebKit FLAC fallback.

The root integration task runs the full production-build regression and final
attribution audit. Physical sinks, physical MIDI hardware, acoustic listening,
production deployment, and current Linux CI success are not established here.
