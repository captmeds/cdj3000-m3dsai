> Historical v0.2.0 rewrite audit. The v0.3.2 exact-theme restoration intentionally reuses MIT-licensed Dinkum visual portions, with the full theme notice restored. Statements below about no inherited implementation describe the audited v0.2.0 release, not the later restored visual layer. The independently rewritten engine is unchanged.

# Full replacement audit — final release gate complete

## Final decision, 2026-10-23

At release source `3f50c7e`, no known inherited Dinkum implementation or imported artwork remains identified on the documented engineering evidence. All 39 imported source paths have replacement/removal dispositions. The Dinkum application-source section has therefore been removed from both shipped and repository notices, together with two obsolete attribution comments. All separate codec/vendor licences, hardware-manual links and trademark disclosures remain; the proprietary LICENSE bytes are unchanged. Historical exposure disclosures below remain applicable. This is an engineering provenance finding, not legal certification or a claim that the app has no third-party components.

The refreshed `rewrite-release-inventory.json` hashes all **219 public files** at `3f50c7e`. The reproducible release audit compares all paths against the initial mirror: **three exact blobs, all explicitly retained vendor bundles; zero unexpected blobs; zero identical complete functions of at least 40 tokens across 1,035 original and 1,754 current functions; two embedded image payloads with zero imported matches; zero source maps or parse errors**. The original 200-file independent inventory remains historical evidence. Re-run `node tools/audit-release-provenance.mjs <report.json>` to verify current source without printing imported bodies.

## Functional evidence and limits

- **303 unit tests pass with zero skips**, including physical output gating, power-generation cancellation, coherent model/DSP timestamps, codec/loading recordings, the provenance regression and the final licence checks.
- All **69 distinct browser test files** are covered by the completed serialized Chromium/WebKit campaign and targeted integration reruns. The initial frozen production build `d81f667` executed 68 files: 65 returned zero; opt-in branding, native touch targeting and the obsolete structural-ready cold assertion needed follow-up. Its help-menu log also exposed a phone bounds failure that the original test did not assert. None of those initial failures is represented as an initial pass.
- Final integration at the rebuilt `7a45205` public artifact passed full 14-case scroll rig, strengthened six-case Help, accessible Help, 18 toolbar layouts, compact cue setup, incoming app subscriptions, music ownership/quota, multiplayer, phone and opt-in. The preparation rerun exposed an internal insert-send entry incorrectly counted as a physical output; `031b637` separates internal topology accounting without changing the actual signal graph.
- Final immutable engine artifact `fa2c55c` has public runtime bytes identical to `031b637`: **14/14 set preparation, 6/6 cold audio, 2/2 actual-PCM cue signal and 12/12 full rig pass**. The cold recall poll waits for sampler construction before measuring its unchanged strict suspended-clock/no-output/no-device/no-preview invariants. Chromium finger hit adjustment was recorded selecting a nearby CALL/DELETE button; the scroll fixture now verifies a genuinely inert native start target with 32px control clearance, preserving its gesture and >30px threshold.
- Moments includes actual 9:16 video export, master/cue isolation and a real 30-second Chromium recording/export. All 14 sync scenarios passed; largest measured absolute offset was approximately 0.058ms. Full native browser logs, screenshots, PCM and video artifacts are in the local `work/rewrite/final-matrix-v5`, `final-integration` and `final-engine-native` evidence directories.
- Hosted **Linux CI is not green**: GitHub billing/spending restrictions prevent jobs from starting. Earlier Linux failures and subsequent local fixes are recorded below; local native results are not a replacement claim of Linux verification. Physical audio devices, acoustic listening and physical MIDI remain unverified.

Main `f1348f5` and its v0.1.5 membership release are preserved, including the existing-user grandfather ledger, live gate configuration, subscription routes and both app domains. Only disposable local fixture databases received migration 009 during this rewrite. No production schema migration, payment or paid-storage activation was performed. Release packaging/deployment is recorded in HANDOFF.md after publishing.

## Published release

v0.2.0 is live at100% as Cloudflare `41f7ceac-830a-48a1-acbf-676be7c9cee3`, on both app domains. PR #48 merged as `5f892dbe`; the final Worker-only notice encoding correction is `5315a3a`. The public219-file audit inventory remains byte-current at its recorded `3f50c7e` source. Frozen asset build `16e0a281-mvk6x2o7` passed final cold6/full-rig12 packaging smoke and was deployed unchanged using a generated canonical-config copy with build disabled; all existing bindings/routes/vars/secrets were preserved.

All ten final public live checks passed (health/login/protection/notices/LICENSE on each domain), including byte-identical audited notices and explicit `text/plain; charset=utf-8`. An existing public-asset dispatch had shadowed the notice encoding handler; moving the handler before that dispatch is tested failing-before/passing-after for GET/HEAD and unchanged ordinary-asset passthrough. Final full unit count is303 with no skips. Authenticated production playback and physical hardware remain unverified; the native audio/video/sync evidence above is local. Rollback `4c740d34-ad16-4d20-aa71-dd5528253d2a` preserves the preceding configured membership release; emergency billing-safe enforcement-off `87cea43a-de57-4d21-a3cd-6d9c9bd698a1` remains available. GitHub Linux billing restriction remains unresolved.

## Historical checkpoint records

The following sections document earlier source snapshots and pending gates. The final decision above supersedes their current-status wording, while retaining provenance and exposure history.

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


## Later source checkpoint — functional decision still pending

Read-only provenance refresh at `881f2984bd8f8c5c5a7ed368f61b97db7e84a197` used
`node tools/audit-release-provenance.mjs <report-path>` against initial mirror `e4e02fdd`.
The 219-file public tree contains 139 non-vendor JavaScript files. The cross-path comparison
of 1,035 original and 1,754 current complete functions (at least 40 tokens) found zero matches
and zero parse errors. Only the three documented vendor blobs match imported bytes. Neither
of two decoded embedded image payloads matches an imported blob; no public source maps were
found. These findings extend the source record, not the runtime validation gate.

Original Mix Moments additions (`93bfb1`) and the optional public subscription module
(`caea20b`) were retained through later merges. The independent app, stylesheet and bootstrap
were preserved in the Moments merge; the membership merge changed bootstrap branding/domain
metadata and its subscription link while preserving the independent app and stylesheet.
See the later-extension section in `rewrite-independent-audit.md` for the checked boundaries.

The 68-file fresh native matrix is still in progress against frozen source `d81f667`.
Subsequent test-only readiness and expected-brand-label corrections are not represented as
passed by that run until their required reruns complete. Earlier successful partial runs are
not a complete pass for this candidate. Hosted CI has a separately reported billing block;
local validation must not be described as a successful hosted run.

Before a notice decision, record the completed immutable-source matrix and reruns, final
build evidence and remaining limitations, then regenerate `rewrite-release-inventory.json`
(currently source `c44d20a`) at the frozen release revision. Preserve historical inventories
and exposure disclosures. The Dinkum section remains pending this functional decision;
separately licensed codec notices remain required. No deployment is established here.

## Incoming main preservation review — PR53 not integrated at this checkpoint

While the source audit above was recorded, main advanced from `4d594be` to `f1348f5`.
Read-only inspection of that new release identifies app-membership enforcement additions:
`worker/app-billing.js`, one-time `migrate-009.sql`, account-bound billing routes, stricter
provider reconciliation and `APP_BILLING_ENABLED=1`. The incoming handoff records eight
existing accounts grandfathered and a permanent launch marker; this review did not query
or mutate production data or submit payment. Preserve those live records, provider secrets,
portal configuration, routes and enforcement configuration when integrating current main.
Paid music storage remains a separate disabled feature.

The independent rewrite branch has not changed the incoming worker billing files or Wrangler
configuration relative to `4d594be`; accept the current main implementation there. Reconcile
handoff/changelog/version conflicts without restoring any imported bootstrap implementation:
the incoming index change is a version update, so preserve the independently authored document.
The public subscription module adds a grandfathered-user redirect and should retain that behavior.

Local authenticated test databases need the new tables and deterministic legacy/new-user
classification before exercising activated access checks. Existing CI currently initializes
through migration 008 only. Apply the launch snapshot explicitly in disposable fixture setup
at the intended pre-registration point; never turn migration 009 into an automatic ordinary
build/deploy step or reset the production launch marker. Run the incoming billing tests and
native registration/access coverage after integration. The current provenance report predates
that integration and must be refreshed afterward; no final gate or notice decision is made here.
