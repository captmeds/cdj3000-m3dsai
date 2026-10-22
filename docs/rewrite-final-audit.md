# Full replacement audit — integration in progress

The notice is retained until the final engine, deck, interface and asset integration passes. This is an
engineering provenance record, not an assertion that token similarity alone establishes authorship.

## Imported surface

The initial mirror is commit `e4e02fdd36b617a6a487045c14d737cdeaa47885`. Its 39 `src/` files moved under
`public/src/` in `bf9979e`. The audit tracks every one, including files whose attribution was removed
in earlier stages. It also covers bootstrap HTML, static assets and newly added modules. Third-party
codec libraries remain separately licensed and their notices remain.

| Imported files (under public/src) | Replacement evidence |
| --- | --- |
| audio/mic.js, params.js; core/beatjump.js, units.js; ui/orient.js, redraw.js | S1 `5ee486f`, x14 recordings/specification tests |
| core/diagnostics.js; ui/controls.js, diagnostics-hud.js, fit.js, quality.js | S2 `f5baa98`, x16 and native controls tests |
| audio/blocks.js, file-headers.js, library.js, segments.js, sources.js, track-loader.js, track-worker.js; core/media.js | S3 `780ee73`, x17 and codec/loading browser goldens |
| audio/demo-track.js | Removed from shipped product in `cfdd307`; original fixture synthesis is test-only |
| core/tempo.js, loop.js | S4a `c1966de`, recorded state fixtures |
| core/transport.js | S4b `6cf3ff9` plus finite-tick correction `edf2871` |
| core/hotcues.js | S4c `9f458d1`, full-state recordings |
| core/waveform.js | S4d `0292e59`, streaming recordings |
| core/beatgrid.js | S4e/f/g; now original re-export of grid-timing and tempo-grid |
| core/rig.js | S4h `19112f2`, scenarios and randomized digests |
| core/midi.js | S5a `ccb821c`; constructor reviewed again below |
| core/fx.js | S5b `6832706`, recorded public tables/state contracts |
| core/settings.js | S5c `8f41b07`; seven methods replaced again after this audit |
| core/mixer.js | S5d original replacement activated `7042355`; microphone serializer reviewed again below |
| audio/effects.js | S5e/f `4989e33`, `186d2b7`; original effects modules and sample-clock memory worklet |
| core/deck.js | Isolated writer replacement and regressions pending integration |
| audio/engine.js, audio/worklet/deck-processor.js | Isolated writer replacement and regressions pending integration |
| ui/app.js, deck-panel.js, mixer-panel.js, styles.css | Isolated writer replacement, native regressions and asset review pending integration |

S2/S3 were not strict isolated clean-room work. Their earlier labels are retained as history, not
upgraded retrospectively. Later replacements use independent manuals/public behavior and preserve
exposure disclosures in the stage documents. New M3DS modules are additions outside the initial
39-file source surface; their dependency calls do not independently rewrite those dependencies.

## Whole-method audit correction

`tools/audit-legacy-overlap.py` inventories matching lexical windows without printing old source.
`tools/audit-legacy-functions.mjs` additionally detects identical complete function token streams
of at least 40 tokens. Common public names, serialization field names, manual option tables and
short syntax sequences remain possible matches; they are reviewed against their provenance.
Neither tool is a proof of independence or a substitute for the file inventory.

The whole-function scan identified seven settings methods previously marked complete. They were
reimplemented from fresh runtime/proxy observations and frozen recordings; see the S5c correction.
It also identified state initialization in HelperPool, Stream and MidiSettings, and MicSection's
serializer. These were independently expressed from observed constructor states and JSON contracts.
The 176 existing unit entries pass, with no skips, including every settings/mixer digest.

Root had already seen the S3 current replacement source while checking provenance, including the
HelperPool state initialization; this is an exposure disclosure, not a claim of isolation. A failed
runtime probe also displayed one current settings binding line in a stack trace. No legacy method
body was opened as a template for the audit corrections. The three remaining major writers receive
no parent source history and use separate worktrees.

## Assets and static files

The original app icons/favicon were replaced by owner branding in `c7e9825`. Later `brand/` assets are
owner-supplied logos or separately introduced wallpaper assets. The old `og-image.png` remained from
the imported mirror and requires replacement, independent of source attribution. The interface lane
owns this replacement and bootstrap HTML review. Robots, sitemap, manifest and headers have S1
replacement evidence; proprietary licence, release metadata and product documentation are M3DS text.

Final source hashes, remaining overlap dispositions, full regression results and the notice decision
will be recorded after integration. No zero-percent claim is made by this checkpoint.
