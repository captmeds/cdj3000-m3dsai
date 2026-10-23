# Residual S2/S3 contract replacements

This isolated writer on `feature/rewrite-residual-contracts` replaces every body listed below after the integration audit found executable lexical windows in earlier non-isolated S2/S3 work. It does not retrospectively describe those earlier stages as isolated, remove global attribution, or establish authorship from a token-match count.

## Source exposure

The writer read `/Users/neo/AGENTS.md`, `HANDOFF.md`, and `docs/rewrite-final-audit.md`, existing S2/S3 recorder/test callers, current caller modules, and public constants. An Acorn traversal emitted signatures and created masked working views with all targeted bodies removed **before any module text was displayed**. The original target bodies and historical diffs were never opened, printed, or used as templates. The overlap-ranges JSON supplied locations/token counts only. A frozen current module tree was copied mechanically for runtime execution; no function `toString` or source output was used. Errors were handled through message-only probes. Untargeted previously rewritten method bodies, dependency APIs and data tables were read and reused; this is target-body isolation, not a claim of no exposure to any application source. Own replacement bodies were formatted after implementation.

## Replaced surface and contract basis

- `audio/library.js`: `analysePcm`, `TrackAnalyser.constructor`, every listed `TrackIngest` constructor/end/push/complete/finish/finishPart body, and `describeTrack`. Basis: S3 deterministic PCM hashes, whole/segmented waveform/grid/key recordings, runtime constructor state, alignment errors, padding, and metadata boundary observations. Known BPM uses a nearby measured grid without the confidence requirement used for unknown BPM. Segments preserve waveform warmup and one-hop analysis tail.
- `audio/segments.js`: `planSegments` and `decodeSegment`. Basis: S3 cut tables; source public `chunks(start)` contract; frozen runtime chunk/progress/block traces and full SHA-256 analysis-array recordings. Progress is throttled after more than 100 ms and ends with the requested frame count.
- `audio/track-loader.js`: `open`, `useRelay`, `want`, `close`, `job`, `expect`, `receive`. Basis: fake-worker S3 message traces, runtime pending-entry keys, relay-before-ready initialization, error properties and logging contracts. Existing restart/fallback/inline processing remains reused.
- `core/diagnostics.js`: constructor. Basis: own-property runtime state and S2 frame/report/error recordings, preserving maps, typed rings and clock initialization.
- `core/media.js`: constructor, `push`, `untag`, `toggleTag`, `isTagged`, `clearTags`, `setStore`, `readLibrary`. Basis: S3 browse/persistence recordings and runtime property descriptors, entry normalization, counter behavior and array-reference observations. Clearing tags replaces the array and returns its prior count.
- `ui/controls.js`: `meterBar`, `createSlider`. Basis: rendered DOM/MIDI observations, S2 controls specifications, and real held mouse/touch interactions against the frozen runtime. Sliders retain relative dragging and do not jump on pointer down. Meter hot markers are initialized on `set`, matching the observable DOM contract.
- `ui/quality.js`: `ratioFor`, `RefreshEstimate` constructor/add and `QualityGovernor` constructor. Basis: S2 frame-stream recordings, constructor-state observations, refresh-window probes, public ladder/timing constants and unchanged governor callers.

The replacements express these contracts anew; no renamed-source or cosmetic-only transformation was used. Public option tables, field names and imported API names remain compatibility facts. No target body remains delegated to the frozen code.

## Validation

- Existing complete Node suite: 198 entries passed, no skips (including the new residual recording check).
- Existing S2 diagnostics/quality and S3 segment/loader/library/media golden checks passed unchanged.
- New `tests/fixtures/residual/record-contracts.mjs` and frozen `contracts-golden.json`: constructor boundaries, short/aligned segment errors, streamed PCM blocks and SHA-256 analysis arrays, metadata normalization and 60 known/unknown BPM confidence/beat combinations. The reference recording was made before replacement or by executing the untouched frozen runtime.
- Existing Chromium and WebKit S2 controls, S3 codec decode and S3 file-load goldens passed.
- New `e2e_residual_controls.py`: both browsers at six sizes, native mouse held for 120 ms on each side of a drag, native touch tap, meter DOM contract. Both passed. A temporary differential runner also compared full slider DOM/events against the frozen runtime.
- Production build passed. Final integrated browser regression and source-overlap review remain the integration owner's responsibility; no deployment, physical-device claim, or notice removal occurs here.

### Cross-platform numeric comparison correction

Linux CI run `39834156325` reached the residual recording and reported differences below `8e-18` in plain fractional FFT chroma weights. The array hashes and discrete contracts in the displayed diff were unchanged. The residual test now permits at most `Number.EPSILON * max(1, |actual|, |expected|)` for finite, noninteger chroma coefficients within decoded analysis parts only: one binary64 epsilon on the unit signal scale. It does not round fixtures, regenerate recordings, normalize every numeric field, or relax integer chroma values. Structures, array lengths, hashes, strings, metadata, counts and all other numeric fields retain exact deep equality. Comparison guards exercise accepted roundoff and rejected material coefficient, integer, hash and structural changes. Product source and frozen fixtures are unchanged by this correction; a fresh Linux CI result is still required.

Local correction validation: the complete 198-entry suite passes with both Node `v26.11.1` and cached Node `v24.21.0`, with zero skips. No browser contexts were opened for this test-only change.
