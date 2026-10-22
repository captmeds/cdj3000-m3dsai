# Full replacement audit — provenance review complete, regression gate running

The Dinkum notice remains during the final integrated regression gate. The independent provenance review at `9f228a2` identifies no known remaining Dinkum implementation or imported artwork; see `rewrite-independent-audit.md` and its complete hashed inventory. This is an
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
| core/deck.js | Isolated writer `64c80ab` / integrated `c4e4446`, boundary refinement `35c70cf`; `rewrite-deck.md`, 3,812 recorded states |
| audio/engine.js, audio/worklet/deck-processor.js | Isolated writer `fb6a8c5` / integrated `b8a93c9`, timing/routing/stream follow-ups through `bb69b32`; `rewrite-engine.md` |
| ui/app.js, deck-panel.js, mixer-panel.js, styles.css | Isolated writer `964b632` / integrated `856acaa`, native clock/quality/cue follow-ups through `9f228a2`; `rewrite-interface.md` |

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
body was opened as a template for the audit corrections. The three major replacement writers received
no parent source history and used separate worktrees. Fresh residual target-body-isolated replacements (`22e99d`, integrated `17f2a7f`) resolve the earlier S2/S3 executable-range findings; their exact exposure and recording basis are in `rewrite-residual-contracts.md`.

## Assets and static files

The original app icons/favicon were replaced by owner branding in `c7e9825`. Later `brand/` assets are
owner-supplied logos or separately introduced wallpaper assets. The old imported `og-image.png` was replaced by the interface lane with freshly rendered original `brand/djpro3000-share.svg` geometry; bootstrap HTML was also independently rewritten. The reviewer mechanically checked decoded embedded image payloads as well as file blobs. Robots, sitemap, manifest and headers have S1
replacement evidence; proprietary licence, release metadata and product documentation are M3DS text.

## Integrated engineering finding

The read-only review in `rewrite-independent-audit.md` covers every imported path, all 200 shipped public files, cross-path source/asset blobs and embedded images. Only three intentionally retained separately licensed vendor bundles match original imported blobs. No complete function of 40 or more tokens matches across any old/current JavaScript path. All 1,499 overlapping lexical windows in 13 files have explicit provenance dispositions; these counts are not a percentage or evidence that common public data needs cosmetic changes.

On the combined replacement, exposure, recording and inventory evidence, no known inherited Dinkum implementation or imported artwork remains identified. This is an engineering finding, not legal certification or a claim that the application contains no third-party code. Historical S2/S3 exposure and corrected overclaims remain disclosed. The Dinkum section will be removed after final integrated functional validation; codec notices remain.

## Final validation gate

At integrated source `9f228a2`, all unit files and the production build pass. The complete serialized Chromium/WebKit browser matrix is running against that immutable build. Final counts, failures/fixes and the notice decision will be appended once this run completes. No production deployment is established by this checkpoint.

## Intervening release and refreshed provenance check

Main advanced to `cbda8f8` (v0.1.2 Performance workspace) during final validation. Merge
`5aa72c2` preserved the independent app.js, styles.css and index.html blobs exactly from
its first parent. Original Performance addons were retained and independently wired to
the replacement interface in `c12a3f0`/`d7ea3de`; toolbar wrap refinements follow.

Read-only provenance extension at `d7ea3de` hashed all 208 shipped public files across
paths against the original mirror: only the three separately licensed vendor bundles
match. Cross-path Acorn scan compared 1,035 original and 1,695 current complete functions
of at least 40 tokens: zero matches and zero parse errors. The same 1,499 lexical windows
in the same 13 files retain their documented dispositions. Two embedded image payloads
have no imported matches; no source maps are shipped. Six original Performance addons
were introduced in M3DS feature commits `6032047`, `2b98169`, `437731e`, `57b106a`,
`6c49cd0` and `0684ea4`; absent in their parents and in the imported mirror. These checks
update the engineering record; the functional gate and final release inventory remain pending.
