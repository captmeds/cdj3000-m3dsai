# Independent interface replacement

This branch replaces `public/src/ui/app.js`, `deck-panel.js`, `mixer-panel.js`, and `styles.css` in full. It also independently authors the application document and replaces the inherited social preview image. It does not deploy, change billing, or remove the global third-party notices.

## Separation and inputs

The four original implementation bodies and old stylesheet were not opened, printed, or used in diffs. Acorn was used only to list imports, exported declarations, method names, and parameter signatures. Existing original M3DS control, fitting, orientation, sampler, effects-panel, preparation, cue-setup, recording, MIDI mapping, cloud, and settings modules were inspected and reused through their public interfaces. The functional controls and permissible settings come from those public model tables, the operating descriptions already recorded in the repository documentation, the existing tests, and black-box executions.

`tests/fixtures/interface/contract.json` was recorded from the running reference and committed as `d26b009` before changing the four targets. It contains API names, functional control identifiers/labels, utility value lists, and dimensions, not DOM/SVG artwork or implementation source. The reference was later executed from a temporary `git archive d26b009 public` snapshot to record the engine-call shapes in `engine-calls.json` and `frame-calls.json`. These later recordings resolved orchestration questions; they were obtained after the first replacement draft, and are not represented as pre-replacement recordings. Neither runtime function bodies nor canvas pixels were copied into the new implementation.

Before `index.html` was added to this lane's rewrite scope, its head/tail were read to discover script/style entry points and required element IDs. Consequently, the new document is independently authored but the old document was **not unread**. No equivalent exposure occurred for the four originally assigned implementation targets. The unchanged original EFX/RMX panel source was read; those are independently authored M3DS modules, not the Dinkum-derived target implementations.

## Visual work and retained original components

The player and mixer markup, styling, waveform/jog canvas drawing, toolbar document, dialogs, and arrangement rules were independently authored. Named views isolate their actual panel; ALL arranges all seven real devices; the original move/resize workspace still moves those same nodes.

Original M3DS EFX/RMX styles had lived inside the old combined stylesheet. To preserve these already-original components, only newly added lines were extracted from verified creation commits `3b0ac61` (EFX) and `605ed1a` (RMX), without printing or retaining removed/context lines. The unrelated leading EFX diff fragments were excluded. The extracted styles are now separate `efx-styles.css` and `rmx-styles.css`, with a small independently authored adaptation to the current original M3DS control kit. This is reuse of M3DS work, not a claim that those components were rewritten in this lane. Their hardware-shaped artwork remains the independently authored artwork from those original commits.

## Asset audit

`tests/fixtures/interface/asset-history.json` records every raster/SVG asset under `public/` and its last commit metadata. The upstream-derived `public/og-image.png` was still from `bf9979e`; it is replaced with a fresh raster render of the new, authored geometric `public/brand/djpro3000-share.svg`. No old preview pixels were read or reused.

The app icons were replaced by the owner-logo change `c7e9825` and are retained. Later supplied M3DS and Deck Society logos/wallpapers are retained with their original paths; their independent provenance is history-based, not a claim that this agent created the supplied images. The default supplied M3DS tile, wallpaper picker, custom-upload persistence, and explicit Deck Society selection remain available. Vendor assets and third-party notices are unchanged.

## Verification checkpoint

The initial production build succeeds. Existing unit tests are retained in full. Verified native checks on the independently authored interface include:

- Eight hot-cue writes, recall/play, and loop recall: six sizes in Chromium and WebKit, 12/12.
- All top toolbar entries visible/hittable and named views/headphone setup: nine sizes in both engines, 18/18.
- Headphone setup menu, compact dialog, and persistent close: seven sizes in both engines, 14/14.
- Gear move/keyboard/persistence/reset, live power, and restore: Chromium six sizes and WebKit runs in progress at this checkpoint.
- Full-rig Chromium six sizes passes, including measured CH3→EFX→RMX→IGNITE→master continuity around 0.0354 RMS at every stage. An earlier WebKit cold-power run timed out; an independent native WebKit cold-power probe passed, so the full rerun remains required.
- An independent QA agent reports prepared cue workflows 12/12 and sampler project/PCM/CH3/cue/send/IGNITE in both engines passing after restoring `settingsFile.loadText`.
- Native EFX link/fader, wallpaper, utility and final unit reruns are in progress at this checkpoint; final integration must record their actual outcomes.

The snapshot's method-name inventory includes old drawing/internal helpers that have no one-to-one implementation in the new composition. Passing selected regressions is not a claim of exhaustive app-wide behavioral equivalence. The root integration still needs the full browser matrix, final provenance audit, and combined deck/engine checks. No physical MIDI, hardware listening, authenticated production UI, deployment or CI success is asserted here.

## Follow-up verification

The full 176-entry unit suite passes. Native gear-workspace, EFX MIDI/fader extras, and supplied-wallpaper runs pass all six sizes in both engines (12/12 each). The native utility run passes in both engines, including all five PRO DJ LINK items. An actual-application frame regression exposed that `engine.update` does not advance the rig. The coordinator now advances the rig from the running AudioContext delta before updating DSP; cold/suspended frames reset that baseline. Native PLAY/display/PAUSE/cue-capture/suspended-clock checks pass on phone and desktop in both Chromium and WebKit. No audio resume was added to MASTER OFF to mask the separately observed WebKit interrupted-state contention.

An independently authored PERFORMANCE dialog makes grid/BPM/offset editing, key shift, loop/cue/memory operations, filter/tag/playlist actions and display settings available without importing any old panel implementations. The original model APIs perform these operations. The new composition does not reproduce the old internal canvas drawing helper method inventory.

Final lane checks: the isolated-view regression passes six sizes in both engines (12/12), using native touch on phone layouts and held mouse presses elsewhere, including ALL. The live-clock test additionally verifies decoded waveform pixels and real Grid BPM/key-shift dialog edits; all four phone/desktop browser cases pass. Overview data is drawn from the original waveform API's `overview.all`, with a separately authored zoomed detail strip from `detail.low/mid/high`. Mixer utility now exposes range items as numeric editors, enums through their typed public option values, and owner/MY SETTINGS/Beat FX actions through the corresponding original model methods. Further integrated whole-app checks remain the root lane's responsibility.

Additional compatibility checks: actual elapsed deck position now tracks `AudioContext.currentTime × effectiveRate` within 80 ms in the native clock test (4/4 pass). Native MIDI mapping passes both engines, including per-device persistence under `cdj:midilearn:devices`, soft takeover and relative jog mapping. The storage adapter now supports both keyed model stores and the quality governor's single-value store. Settings files preserve and restore EFX/RMX snapshots and both MIDI map formats in addition to sampler preferences. Real EFX/RMX panel gestures lazily start their DSP only while the rig is not powered off; MASTER OFF itself never resumes audio.

Adaptive quality follow-up: the authored application now observes actual RAF timestamps and consecutive frame intervals, loaded-track/sampler, gesture and visibility state. Paint scheduling consumes the governor's selected draw interval; player display/jog backing dimensions consume its pixel ratio without changing logical drawing coordinates. The existing diagnostics begin/end-frame API is sampled by that same loop. The audio-clock calculation remains independent of paint scheduling. `e2e_app_quality.py` wraps the real instance and records actual RAF/render timestamps, loads decoded audio, and checks both inputs and backing pixels. Its reduced-level interval is deliberately set to 120 ms on that instance to distinguish a chosen budget from renderer cost on either browser; this does not change product quality levels. Chromium and WebKit passed (full 78/58 paints versus reduced 10, full 1920×1080 versus reduced 960×540).

Touch Cue follow-up: a compact numeric preview position and held `HOLD TOUCH CUE` button are independently authored in each player browser strip. Pointer capture, pointer cancellation, focus/window blur, visibility loss, and native Space/Enter release end preview; keyboard handling prevents the global transport shortcut from starting main playback. The coordinator exposes live `touchPreview.active/deckId/seconds` with start/stop, calls the deck's public touch-cue API, and arms the existing Link Cue monitoring path in seconds. It does not seek or start the main transport. Power-off/unloaded state clears active preview. No previous UI body or artwork was inspected for this follow-up.

`e2e_touch_preview.py` loads actual decoded audio and holds the native UI while measuring master and CUE Web Audio buses. Chromium desktop mouse, Chromium phone native held touch, WebKit desktop mouse, and WebKit phone native tap followed by held keyboard all passed: master RMS zero, CUE RMS about 0.194, main position fixed at 0.4 seconds, preview point 3 seconds, and CUE silent after release. Playwright WebKit has only native touchscreen tap, so its sustained PCM measurement uses native keyboard hold; this is disclosed rather than presenting a synthetic DOM event as held native touch. This validates internal audio buses, not physical headphone hardware. Production build passed.
