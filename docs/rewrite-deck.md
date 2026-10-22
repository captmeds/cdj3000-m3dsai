# Independent deck orchestration

This independently authored replacement of `public/src/core/deck.js` integrates the original transport, tempo, loop, cue bank, beat jump, grid timing and media models. It preserves the public method names, getters, exported settings values, track loading, display snapshots, cue storage, browsing, settings, sync and vinyl/slip interactions.

## Sources and exposure

The author did not read or print the former deck implementation bodies or their diffs. Acorn inspected only import declarations, declaration names and class signatures; execution of an unchanged local frozen module supplied public outputs, own-state snapshots and a few proxy call/property traces. The temporary frozen module is removed before delivery. Its unchanged Git blob was `99f2a7d1aeef4c81d8f162fcf2f088eb6073935b`. Exported machine-readable constants, default-state data and UI explanatory strings were observed as output contracts. These output values are retained for compatibility; no former method body was transformed or reused.

The first 52-state recording and its recorder were committed as `2438a04` before replacing the module. Additional atomic, cumulative and loading-flow recordings were produced afterward by executing that same unchanged frozen file. Those later recordings are not claimed to have been committed before authorship. Their gzip compression is lossless. A subsequent parent audit reported incidental identical token sequences in the short `search` and `touchWaveform` methods; both were re-expressed from their recorded contracts without exposing the earlier bodies.

Existing tests and public consumers in `ui/app.js`, `ui/deck-panel.js`, `audio/engine.js`, `core/rig.js`, `core/settings-file.js` and the original supporting modules established integration contracts. The manufacturer CDJ-3000 instruction manual was consulted through the [89-page manufacturer-authored PDF mirrored by eProdance](https://www.eprodance.cz/user/documents/related_files/CDJ3000/CDJ-3000_manual_EN.pdf): playback/jog/cues/loops p46–65, sync/Instant Doubles/grid/key p66–70 and utility/settings p73–82. The official AlphaTheta and Pioneer documentation pages returned HTTP 403 to the retrieval tool. This is an application adaptation, not hardware certification.

## Behavioural evidence

`tests/rewrite-deck.test.mjs` compares every recorded result, serialized own property and display-state field, with numeric tolerance of 1.1e-8 for rounded recordings:

- 52 sequential baseline snapshots, captured before replacement.
- 1,288 atomic cases: public methods with unloaded/loaded and paused/playing and emergency-loop variants.
- 2,160 cumulative snapshots: twelve deterministic 180-operation runs covering load/eject, cue, loop, grid, tempo, sync, slip, reverse and jog interactions, including malformed cue indexes.
- 23 loading/persistence/active-loop/Instant Doubles/slip-display flows, including unavailable, synchronous, asynchronous and throwing media providers.
- 289 boundary and getter records cover invalid and limit setter values, playlist getters and ingest state.
- The complete prior public signature inventory is asserted.

The panel owns asynchronous file decoding/preparation. Its synchronous installed-track provider can return a ready track; a Promise from this provider continues to return no track from the model, matching the recorded boundary. Prepared cues are applied by the existing original `prepared-performance.js` adapter. No PCM decoder, waveform generator or analyser is duplicated here.

Compatibility includes the recorded super-fast-search non-finite result when the external `duration` property is absent. This rewrite does not quietly redefine that historical edge. It also preserves hot-cue setting as a point; saved loops remain supported through the cue bank's loop API.

## Attribution and limits

The per-file Dinkum header is removed because this file has been replaced in full. The global third-party notices remain unchanged; this is not an app-wide provenance or asset audit. The licence assertion now checks the replacement's original-file header and this provenance document; no behavioural test was deleted or skipped. No deployment, external provider or physical jog/audio/MIDI validation is claimed.

## Validation checkpoint

All 182 unit entries pass with `--test-concurrency=1`, and the production build passes. The default-concurrency run had 181/182 passing, with only the unchanged EFX wall-clock cost test failing under concurrent browser load; no threshold was changed. Native hotcue and prepared-performance browser checks cover Chromium and WebKit at six viewports. Detailed final results are reported with the delivered commit; the broader integration audit remains owned by the parent branch.

Source-browser validation with the pre-existing engine: native hotcue checks 12/12 and prepared cue/loop checks 12/12 passed across Chromium/WebKit and six viewports. All 14 sync-precision scenarios passed (maximum observed absolute phase error 0.065 ms; maximum absolute measured drift 0.010 ms). The unmodified track-preparation browser test passed 11/12 initially but failed a cancellation assertion, then failed that same assertion at the first viewport on a rerun. A control server using the frozen original deck and otherwise identical files passed 12/12. No blanket preparation-green or reproduced baseline-failure claim is made; the parent assigned deterministic in-flight cancellation verification to the engine workstream.
