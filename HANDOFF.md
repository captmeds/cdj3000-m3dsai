# HANDOFF: DJPRO3000 / cdj3000.m3dsai.com (to Codex)

Written 2026-10-21 15:20 WIB by Grok Bot (the Delivery executor). This brief is meant to be
self-contained. All times are WIB (UTC+7).

## 1. Live state — current Codex checkpoint
- **Live: `live-v85-dd5a582d`, v0.0.94**, Cloudflare `dd5a582d-f305-4706-898c-df6c01cffdc5` at 100%. Release commit `4c0738d` (PR #36). Original onset preprocessing is live; the larger analysis/rig rewrite is not complete.
- **Rollback:** `aa03b2e2-3c37-4e34-9a22-8309cac0a3b2`, v0.0.93 (`live-v84-aa03b2e2`). Do not roll back before the MpRoom migration.
- Main includes the deployed CRM/consent reconciliation from `cleanroom` (`653baec`); no production D1 migration or CRM backfill was performed by Codex.
- Next free release tag is **v86**; check remote tags and `wrangler deployments status` immediately before every deploy. Preserve any intervening deployment.
- Local validation: 164 unit entries, production build/dry run, all 416 onset preprocessing/segment/threshold states and all 29 unchanged onset/tempo cases pass. Built Chromium/WebKit real-file load/codec goldens and all 14 sync scenarios pass. GitHub run `39711074099` had no started steps because account billing/spending blocked both runtime jobs; no fresh Linux CI green.
- Live checks: Cloudflare at 100%, healthz `ok`, login 200, protected app 302. Functional loading/sync verification was local; no new physical audio/MIDI or authenticated production analysis claim.

## Current continuation priorities
Completed and live: EFX real-input/framing repair, MIDI THRU/fader extras; original shared sampler engine/clock and CH3 strip; DJS core; RMX-IGNITE core adaptation; RMX-1000 adaptation; strict clean-room S4b transport. All runtime changes are merged and tagged.

Track preparation is live in v0.0.88: PREP LIBRARY uses new original tempo/phase/key analysis, manual grid/key corrections, local metadata search/filter/sort and up to 100 MB browser cache. MY MUSIC has filename search and PREPARE TRACK for an owned cloud MP3. Existing normal deck loading still uses the legacy analyser; this does not complete the old onset/key/library or rig rewrites. See `docs/track-preparation.md`. Paid storage remains disabled.

Headphone setup and prepared hot cues/loops are live in v0.0.89. HEADPHONE SETUP supports distinct stereo sinks where available or split mono, with explicit apply/tests, exclusive cue selection, disconnect muting and MASTER OFF protection. Reapply separate routes after reload to enable the remembered headphone level. PREP LIBRARY stores eight named local cue/loop slots and restores them on LOAD A/B; capture only accepts the matching prepared deck. Physical devices still require a listening check. See `docs/cue-prepared-performance.md`.

Continue in stages:
1. **Full DJS build:** local rig master takeover is live in v0.0.87; physical MIDI verification and hardware-specific gaps remain. v0.0.84 delivers MIDI tracks/clock input, Through/capture, insert FX/LFO, USER assignments, scene tools, recording/render and tempo controls as browser adaptations. Actual scope is in `docs/djs1000-plan.md`; its original 78-row target totals are NOT completed totals.
2. **IGNITE remaining adaptations:** manufacturer bank formats/full browse, full utility UI, manufacturer MIDI implementation/clock input. Portable original local bank files are live in v0.0.86. See `docs/rmx-ignite-plan.md`. Existing local slots persist on this device; no audio upload.
3. **RMX-1000 follow-up:** physical MIDI validation remains. Portable/local bank persistence is live in v0.0.86; audio remains local. See `docs/rmx1000-manual-gap.md`.
4. **Strict rewrite S4–S7:** onset preprocessing/streaming is original in S4f, live v0.0.94; remaining `GridStream`, tempo correlation/ranking and grid offset/refinement in beatgrid still need replacement, as do rig and S5–S7. Hot cues, waveform and BeatGrid/TapTempo timing classes are live (S4c/d/e). Preserve the MIT notice until an audit establishes zero derived source. New sampler adapters still reuse licensed SoundColorFx. See `docs/rewrite-s4f.md` and `docs/sampler-provenance.md`.
5. **CI:** current jobs cannot start because GitHub account billing/spending is blocked. The prior audio-return probe and overall timeout failures were repaired and locally verified. Do not claim current CI green or remove/quarantine tests.
6. Maschine MK2 stays ON HOLD. External m3ds-os full manual gap matrices were unavailable; do not invent their counts. No agents sent emails or messages to Grok.

The branch table and task details below are the original takeover snapshot; this checkpoint and the progress log override stale live/next-task statements.

## 2. Repo layout
| Path | Contents |
|---|---|
| `public/` | Readable source (what git keeps). `public/src/core/*` is the model, `audio/*` the engine and AudioWorklets, `ui/*` the panels. Also `help.json` (en and id), `CHANGELOG.json`, `version.json`. |
| `build/build.mjs` | `public/` → `dist/` (minify, obfuscate, CFF). Source maps go to `build/.maps`, which is git-ignored. Hot files are minify-only (HOT list). |
| `worker/` | Cloudflare Worker: auth gate, `/auth/*`, `/healthz`, cloud settings API, Durable Objects `LinkRoom`, `LinkBudget`, `MpRoom`. |
| `tests/` | Unit tests are `*.test.mjs` (node:test). Browser e2e tests are `e2e_*.py` (Playwright: Chromium and WebKit). Fixtures in `tests/fixtures`. |
| `schema.sql`, `migrate-00N.sql` | D1 schema and migrations. |
| `ROLLBACK_VERSION.txt` | The rollback version ID for the current live release. |

The app version lives in three places: `public/version.json`, the `app-version` meta in `public/index.html`, and a `public/CHANGELOG.json` entry.

## 3. Run, test, deploy
```bash
npm ci
npm run build                          # dist/
node --test tests/*.test.mjs           # unit (all must pass)
# Static app for most e2e:
(cd public && python3 -m http.server 8766)
# Worker for auth/multiplayer/optin/phone e2e (local D1):
npx -y wrangler@4.86.0 dev -c wrangler.ci.json --local --port 8797
APP_URL=http://localhost:8766/index.html python tests/e2e_<name>.py    # BASE=http://localhost:8797 for worker tests
```
- **Playwright pin:** use `playwright==1.58.0` (as CI). On the Mac: `~/.venvs/cdj-pw158/bin/python tests/e2e_<name>.py`. `tests/browser_support.py` refuses other versions; Playwright 1.60 WebKit produced false touch failures.
- **e2e:** every UI change runs in Chromium AND WebKit, at the 6 sizes 390×844, 430×932, 844×390, 820×1180, 1180×820 and 1440×900.
- **Real-click rule (new):** button tests must use real `page.mouse.down()` → wait about 120 ms → `up()` at the element's centre, and real touch on phones.
  - Do not use `dispatchEvent`, and do not use instant clicks only.
  - See `tests/e2e_efx_click.py` on `fix/efx-buttons`.
  - Instant clicks hid a bug that broke every EFX button for real users.
- **Deploy** (from a clean tree, rebased on origin/main):
```bash
git fetch && git rebase origin/main && npm run build && node --test tests/*.test.mjs
npx -y wrangler@4.86.0 deployments status          # note the current live version = rollback
set -e; git fetch -q && git merge-base --is-ancestor origin/main HEAD && [ -z "$(git status --porcelain)" ] \
  && npx -y wrangler@4.86.0 deploy --message "vX.Y.Z ...; rollback <id>"
curl -s -o /dev/null -w '%{http_code}' https://cdj3000.m3dsai.com/auth/login   # 200
curl -s https://cdj3000.m3dsai.com/healthz                                     # ok (other paths 302 to auth: expected)
echo <previous-live-id> > ROLLBACK_VERSION.txt; git commit -am "live vNN = <id>; rollback <prev>"
git tag live-vNN-<8hex>; git push origin HEAD:main --tags        # never force-push
```
- **Rollback:** `aa03b2e2-3c37-4e34-9a22-8309cac0a3b2`, v0.0.93 (`live-v84-aa03b2e2`). Do not roll back before the MpRoom migration.
- **Worker secrets** (names only, never write the values anywhere): `BOOT_HMAC`, `CRM_API_KEY`, `CRM_CONSENT_KEY`, `MAIL_RELAY_SECRET`, `MAIL_RELAY_URL`.

## 4. D1 and Durable Objects
- D1 `cdj3000-users` (binding `DB`). Apply migrations in order (`migrate-002`…`005`), and never drop data.
- DO migrations: `v1-link-room` (LinkRoom, LinkBudget), then `v2-mp-room` (MpRoom).
  - **Never roll back to a version older than the `v2-mp-room` migration.** Cloudflare can't un-migrate a DO class, so pick a rollback target after it.

## 5. Branches (`git branch -a`, 15:20 WIB)
| Branch | Status |
|---|---|
| `main` (951741c) | = live-v66 (except the CRM caveat in §1) |
| `fix/efx-buttons` (48a2102) | **EFX button fix. Not deployed and not yet verified by the new real-click e2e.** |
| `wip/efx-thru-fader` (d8f0306) | EFX MIDI THRU + fader effect (approved). Based on 2de93e4. 63/63 unit and `e2e_efx_link.py` green there. Needs a rebase, the version bump and the gap doc. |
| `wip/rmx1000` (9c527a5) | RMX-1000 model, DSP, panel, MIDI map, settings, mobile tab. 20 unit tests. Based on 2de93e4. Unfinished. |
| `wip/rewrite-s4-transport` (6cf3ff9) | Clean-room `transport.js`. Needs the full unit run, e2e, a rebase and a deploy. Open choice: the scratch stop threshold (now 1e-5). |
| `wip/djs1000` (243e8b6) | `docs/djs1000-plan.md` (see §7). |
| `fix/cdj-crm-signup-sync` | The CRM worker's branch; probably what is live as 229f4b81. Merge it into main. |
| `feat/protect`, `feat/r2-usb-export` | Older remote feature branches; check them before deleting anything (don't delete without the owner). |
| Local only on the owner's Mac | `cleanroom`, `cleanroom2`, `prov/*`, `feat/m*`, `feat/r*`, `s2deploy`, `deploy/manuals`, `master` (history). |

`~/dev/cdj-clean` (branch `cleanroom`) on the Mac has **no uncommitted changes** (checked 15:15 WIB). It is 4 commits ahead of origin/main, last commit `653baec fix(crm): require matching consent acknowledgement…`, and has a stash `protect-wip` from feat/protect. Push it to a `wip/` branch, or confirm with the CRM worker.

## 6. Original task details (15:20 takeover snapshot)
1. **EFX-1000 buttons do nothing (live bug, owner on a Mac desktop with Safari/Chrome and a mouse or trackpad).** Fix on `fix/efx-buttons`.
   - **Root cause 1:** `createButton` (`public/src/ui/controls.js`) used the LED flag `lit` as the "pressed" flag. The EFX panel re-renders its LEDs from the model every frame, so between a real mouse down and up the LED was reset and the release was ignored. It always hit the beat buttons 1/8…8/1, and every button whose lamp the model had off. Playwright's instant clicks slipped between frames, so the old tests passed. Fix: a separate `pressed` flag.
   - **Root cause 2:** the view presets (`fit.js frameOn`) fit by width only, and `remeasure()` ignored the fixed support footer (`footer.m3-credit`, z-index 50). On 16:9 screens the lower controls fell off-screen or under the footer. Fix: fit by min(width, height) of the visible band, minus the footer (`bottomBar()`).
   - On the old build the new `tests/e2e_efx_click.py` fails 531 checks. **TODO:** run it on the fix (expect FAILS 0), then the full e2e, then bump to v0.0.76, add a CHANGELOG entry, deploy with a rollback, and take screenshots of the lit buttons.
   - Also check that the MIXER and DECK presets still frame correctly.
2. **EFX MIDI THRU + fader effect** (approved), on `wip/efx-thru-fader`.
   - THRU: UTILITY > MIXER SETTINGS > "EFX-1000 MIDI THRU / FADER FX (extra)". A Web MIDI output picker echoes all input unchanged (SysEx skipped). Safari shows "unsupported".
   - Fader effect (manual p19, DJM-1000 digital link): the SEND CH channel fader (CF.A/CF.B = that crossfader side) or the crossfader drives JOG BREAK, DEPTH or MIX. Default OFF; saved in MY SETTINGS.
   - help.json en/id updated. The gap doc rows (`efx1000-manual-gap.md` in the m3ds-os notes) become DONE/ADAPTED, with stats 73/8/4.
   - Deploy only after task 1 is live.
3. **DJS-1000** (approved). Details in §7. Build it in stages, core first: pads, sequencer, sync, mobile.
4. **RMX-1000** (requested by the owner), on `wip/rmx1000`.
   - Done:
     - the model `core/rmx1000.js`: SCENE FX ×10 (BUILD UP/BREAK DOWN), ISOLATE FX, X-PAD (ROLL plus 4 drum sounds), 4×4 banks capped at 16 s, RELEASE FX, AUTO/TAP/NUDGE BPM, the MIDI settings mode and the manual's full note/CC map;
     - the AudioWorklet `rmx1000-processor.js`;
     - `ui/rmx-panel.js` (original art, no logos);
     - the engine FX LOOP chain (EFX>RMX default, because the DJM-A9 has one MULTI I/O), the cloud/MY SETTINGS section, 19 MIDI-map actions and a mobile tab.
   - TODO:
     - the footer overlap in ALL view (largely solved by the `fit.js` footer fix);
     - `tests/e2e_rmx1000.py` on 6 sizes with real clicks;
     - the gap doc `rmx1000-manual-gap.md`;
     - help, version, deploy.
   - Manual: the Pioneer RMX-1000 operating instructions (public PDF). Layout reference: the official product photos. Do not ship or copy them.
5. **Rewrite S4–S7 (clean-room).**
   - At the original handoff, the audit was **71.1% of the app and 73.0% of public/src**; not a current recount after these additions.
   - S4: transport is on the WIP branch; hotcues, waveform, beatgrid and rig haven't started. S5–S7 haven't started.
   - S2 and S3 were not strict clean room; S4 onwards is: write from the manuals plus black-box recordings (golden fixtures), never from the Dinkum source, and record provenance per file.
   - **Keep the Dinkum MIT notice (THIRD-PARTY-NOTICES.md) until the audit shows 0%.**
   - CI green after the worker-start fix is **not confirmed**; check it.
6. **Maschine MK2:** ON HOLD (plan in the m3ds-os notes). The DJS-1000's pad engine and clock will be reused there.
7. **Help:** every feature updates `public/help.json` in **English and Indonesian**, keeping the file's 2-space formatting (no full reformat).

## 7. DJS-1000 notes
- Plan: branch `wip/djs1000` (243e8b6), `docs/djs1000-plan.md`. 78 rows: 44 done, 30 adapted, 4 held (targets).
- Effort: about **4–5 days** for a first version, **10–13 days** for the full build. The shared pad engine and clock save about 7–9 days on the Maschine later.
- Manual: https://downloads.support.alphatheta.com/manuals/DJS_1000_DRI1489A_manual/ (the box copy isn't reachable from Codex).
- **KEY: CH3 and CH4 have no audio path today.** The DJS-1000 needs a new mixer channel path in the engine. That clashes with the rewrite (S4–S7 rewrites the engine and rig) and with the RMX placement (FX LOOP). Agree the order first.
- The "DJS-1000" name is a trademark risk: use a neutral name or descriptor in the UI.
- **Don't deploy it until the EFX fix is live.**

## 8. Rules
- Proprietary licence (LICENSE, © M3DS AI). No Pioneer, AlphaTheta or NI logos, photos or copied art; draw original art from the official photos.
- Ordinary deck and sampler files stay in the browser. The owner-authorized MY MUSIC library uploads only files explicitly chosen by the user, privately under that account; see `docs/cloud-music.md`.
- Mobile must work: the phone tabs and the 6 sizes.
- No emails are sent by agents. Never force-push. Never delete client or business data. Never print secrets.
- Don't touch SkyNet or the `m3dsai-cf-production` tunnel. Spending, DMARC/SPF changes and hard CRM deletes need the owner's OK.

## 9. CRM (wa-m3dsai)
- PR **#80**: the consent:write key. Live `2af66606`.
- PR **#81**: the Backfill button. Live `1875410c`, rollback `2af66606`.
- `CRM_CONSENT_KEY` is set. **The backfill hasn't been applied yet** (needs the owner's go).

## 10. Return to Grok
- Keep commits small and pushed. Use `wip/` branches for anything unfinished.
- Keep **main deployable and equal to live**: tag every deploy and write `ROLLBACK_VERSION.txt`.
- As you go, update the progress log below and `public/CHANGELOG.json`.
- Grok will update this file later for the cleanroom worktree and the DJS branch.

## Progress log
- 2026-10-21 15:20 WIB: handoff written. live-v66-9aa6be91 (rollback 8457bbde); 229f4b81 is the CRM deploy (see §1). `fix/efx-buttons` is pushed but not deployed.

- 2026-10-21 Codex resumed in `/Users/neo/dev/cdj-protect`, branch `fix/handoff-resume`. Actual live at takeover: `3befed69-a795-47cc-8666-bdd6cc590af5`, with CRM code from local `cleanroom` (`653baec`), not the older CRM branch. Merged all four CRM commits and EFX fix without rewriting existing branches. Remote D1 read-only schema check confirms migration 006 columns already exist. All 68 unit tests pass. EFX real-input and full browser validation in progress; no Codex deployment yet.
- New owner request: add RMX-IGNITE from the official DRI2033-A EN manual and supplied product photo. Original artwork only. Official PDF retrieved locally as implementation reference. Add after urgent EFX work; preserve existing DJS/RMX-1000/rewrite tasks.
- Integration order resolved: EFX buttons -> THRU/fader -> shared sampler clock and CH3 audio path -> DJS sampler stages -> RMX-1000 and RMX-IGNITE serial FX integration -> remaining strict clean-room rewrites. Keep new sampler/effects code original; retain MIT notice for remaining derived modules.

- Task 1 follow-up validation found two additional input/layout cases beyond the original branch: macOS WebKit native taps can deliver click-only input (fixed with native click/keyboard activation, avoiding pointer double activation); coarse-pointer landscape has a fixed header that still catches clicks (fit now reserves its visible band). Deck/MIXER/FX presets pass bounds checks in both browsers at all six sizes. Existing S3 Linux audio goldens differ on macOS; the same failures reproduce on an archived unchanged main (`de4df83`). Separate Darwin goldens were black-box recorded from that baseline; Linux goldens retained.

- 2026-10-21 15:57 WIB: task 1 candidate v0.0.76 verified: 68/68 unit tests, 23/23 full Chromium/WebKit e2e files, EFX real-input regression FAILS 0 across six required sizes plus desktop variants. Deck/MIXER/FX bounds checks pass. PR #1 prepared for deployment; rollback set to current live `3befed69-a795-47cc-8666-bdd6cc590af5`. Task 2 extras already pass unit and Chromium/WebKit functional checks in WIP, but remain undeployed.

- 2026-10-21 15:58 WIB: task 1 LIVE as `live-v67-c29370b5`, Cloudflare version `c29370b5-b026-4b81-baa9-f1b72ddc8fa5` at 100%. Rollback `3befed69-a795-47cc-8666-bdd6cc590af5`. PR #1 merged. Live checks: login 200, healthz `ok`, protected app 302. Source and release tag pushed. Full local tests passed; GitHub CI still running at deploy time (not claimed green).
- Task 2 prepared as v0.0.77 on `feature/efx-thru-fader`; unit plus expanded six-size browser checks pending. Do not include unfinished sampler modules in this release.
- Sampler/RMX-IGNITE original WIP is pushed on `wip/djs1000`: shared voice renderer + worklet, anchored clock, DJS pattern/scene/pad model, IGNITE state model, original stereo band DSP + worklet, and original panel. New core/DSP tests pass; panels/audio routing are not integrated and none of this is live yet. See `docs/rmx-ignite-plan.md`.

- Task 2 validation: 71/71 release unit tests and `e2e_efx_link.py` at all six sizes in Chromium + WebKit report FAILS 0. THRU unchanged-byte forwarding/off behavior, unsupported-browser handling, fader targets, defaults and persistence covered. Native modal dialog has keyboard focus handling and fits/scrolls in landscape. The external m3ds-os gap matrix is unavailable (not in vault; repo 404); completed adaptation rows are recorded in `docs/efx1000-extras.md`, without claiming an independently recounted full matrix.

- 2026-10-21 16:04 WIB: task 2 LIVE as `live-v68-82d75474`, Cloudflare version `82d75474-b7f0-473b-b4e6-9684d6f4d5b9` at 100%. Rollback `c29370b5-b026-4b81-baa9-f1b72ddc8fa5`. PR #2 merged. Live login 200 and healthz `ok`. Task 1 and task 2 complete. Next: shared CH3 sampler routing and DJS stages; include the additional owner-requested RMX-IGNITE. WIP model/DSP/panel code is on `wip/djs1000`; it is not live.

- 2026-10-21 Codex sampler continuation: original DJS core + RMX-IGNITE browser adaptation integrated on `wip/djs1000`; not live. 91 unit tests, six-size Chromium/WebKit sampler controls, EFX held-input regression, local WAV/project PCM roundtrip and CH3/cue/send/IGNITE-return audio checks pass. Built release full browser regression in progress. New EN/ID help and actual-vs-target gap status are in the branch. Remaining full sampler features are listed in `docs/djs1000-plan.md`; do not report its original target totals as completed.
- CI repair is PR #4: matching Playwright 1.58 runtime, robust local D1 JSON/error checks, stable FX framing and frame waits. Linux run 39586767228 is in progress; CI green is not yet confirmed.

- Sampler v0.0.78 release candidate: 91 unit tests, production build, all 25 non-held-input browser files pass after the opt-in/phone reruns use this checkout's local Worker at 8898; the held-input EFX regression separately reports FAILS 0. Sampler matrix passes six sizes in both engines, project PCM persistence and audio routing pass. Previous Linux CI failed only the legacy EFX test's fixed settling/tap assumptions; PR #4 now uses bounds settling and recorded native tap intervals. Latest CI remains pending. Prepared rollback: `82d75474-b7f0-473b-b4e6-9684d6f4d5b9`. RMX-1000 + transport v0.0.79 remains separate PR #6.

- 2026-10-21 18:32 WIB: sampler core + RMX-IGNITE LIVE as `live-v69-05fbb4a3`, Cloudflare version `05fbb4a3-3eb7-488f-8c28-e8ceb0d46770` at 100%. PR #5 merged (CI repair PR #4 also merged). Rollback `82d75474-b7f0-473b-b4e6-9684d6f4d5b9`. Login 200, healthz `ok`, protected app 302. Local built/browser checks passed; newest Linux CI pending, not claimed green. Full DJS S2–S4 and remaining IGNITE hardware-bank/utility/MIDI adaptations are explicitly pending in their gap docs. RMX-1000 + clean-room transport candidate is PR #6: 112 unit tests and source six-size native-input checks pass, built regression still in progress.

- v0.0.79 candidate (PR #6): RMX-1000 original WIP integrated and fixed, plus the strict clean-room transport from `wip/rewrite-s4-transport`. 112 unit entries pass, including all 2,135 recorded transport states and finite zero-tempo/empty-tick guards. Built six-size Chromium/WebKit RMX matrix, DJS/IGNITE matrix, project/audio tests, EFX layout/audio, sync precision and shared controls all pass. Corrected X-PAD native WebKit click-only input, startup event retention, loop reordering/IGNITE placement and accessible controls. See `docs/rmx1000-manual-gap.md`. Banks are session-local; no physical MIDI validation. Prepared rollback is current live `05fbb4a3-3eb7-488f-8c28-e8ceb0d46770`. Full Linux CI remains pending.

- 2026-10-21 18:43 WIB: RMX-1000 + strict transport LIVE as `live-v70-200794d5`, version `200794d5-ee0b-47ff-bb42-3c478e001be4` at 100%. PR #6 merged. Rollback `05fbb4a3-3eb7-488f-8c28-e8ceb0d46770`. 112 unit entries and all relevant built Chromium/WebKit checks pass; all 2,135 transport golden states match. Login 200, healthz `ok`, app 302. Full Linux CI remains pending. Updated the current checkpoint above so the next executor can distinguish completed stages from the larger pending sampler/rewrite scope.

- Owner requested shared device routing and explicit POWER ON FULL RIG / POWER OFF / CONNECT FULL RIG controls. v0.0.80 candidate adds those controls inside all four sampler/effects panels. Preset patches decks to CH1/CH2, DJS to CH3 LINE, MASTER insert → EFX → RMX-1000 → IGNITE, removes RETURN inputs before MASTER send, opens CH1–3 faders, centres crossfader, enables sources/clears bypass and shares master tempo. Individual effect levers/amounts are preserved. Power-off stops decks/DJS/IGNITE rolls and suspends the shared context while keeping files/settings. 112 release unit entries pass; built six-size Chromium/WebKit real mouse/touch power/patch checks pass with actual CH3→EFX→RMX→IGNITE→master RMS continuity. Built sampler/RMX matrices, EFX layout and the full held-input regression pass (FAILS 0). Power-off additionally verifies cold startup remains suspended and repeating pads/held notes stop. No deploy yet; expected rollback is live v0.0.79 `200794d5-ee0b-47ff-bb42-3c478e001be4`.
- Expanded sampler work remains separate on `feature/sampler-completion`: original tempo ranges, independent scene tracks, MIDI chord/CC scheduling and clock input, insert/performance DSP/LFO, native settings dialogs, local live capture and offline 24-bit WAV rendering. 121 unit entries pass; integration/browser verification is ongoing. This unfinished work is NOT in the controls release. Strict S4–S7 rewrite remains pending beyond transport. Linux main run 39594177020 failed an EFX tab actionability timeout; every other file passed. PR #9 adds bounded waits/explicit context teardown and diagnostics, newest run pending. No test removed or quarantined.

- 2026-10-21 20:36 WIB: Full Power On / Full Power Off / Connect Full Rig LIVE as `live-v71-78ea0216`, v0.0.80, Cloudflare `78ea0216-6019-4d18-a9f8-622940474e4e`. PR #10 merged. Rollback `200794d5-ee0b-47ff-bb42-3c478e001be4`. 112 release unit entries, production build, six-size Chromium/WebKit native full-rig/sampler/RMX matrices, EFX layout and held-input regression pass. Full-rig test measures real signal through every effector and verifies cold/off/on and held-pad clearing. Linux CI pending, not claimed green.
- New owner request: investigate Spotify and add opt-in private cloud MP3 library: 100 MB free per registered user; confirmed USD $5/month for 1 GB total. Audio upload is now explicitly requested for that library only; sampler local projects remain local. Standard Spotify API does not authorize mixing; Spotify supports selected DJ partners (rekordbox, Serato, djay). Research and storage/billing implementation ongoing; neither Spotify nor paid storage is connected/live yet.

- After owner feedback that the initial power buttons did not look like power-off, v0.0.81 WIP on `fix/master-rig-power` in `/Users/neo/dev/cdj-full-rig` now has one central master bar: MASTER ON, MASTER OFF (all device panels inert, cold and dark; context suspended; held pads cleared), CONNECT FULL RIG and DISCONNECT RIG (sampler/effect return physically unpatched, insert and shared-clock follow off). Reconnect fixed a direct-RMX-return path that could skip IGNITE. Unit and six-size Chromium/WebKit power/reconnect signal tests pass; EFX layout passes. Not deployed: live remains v0.0.80 / `78ea0216-6019-4d18-a9f8-622940474e4e`.
- User paused for laptop restart, then resumed and requested rearrangeable DJ gear. Added original ARRANGE GEAR workspace with seven actual live panels, native drag handles, keyboard placement, per-device size, workspace zoom, browser-local persistence and reset. Panels and master controls are restored on close. Initial six-size Chromium/WebKit move/keyboard/persistence/reset/power checks pass; expanded live-control and build regression in progress. Latest source and logs are preserved locally. Keep sampler development in `/Users/neo/dev/cdj-protect` separate until validation/reconciliation.
- CI repair run `39602502792` completed SUCCESS. Current release/main runs must still be checked independently; the previous green result is not proof for future source changes. Spotify research and owner-confirmed free 100 MB / USD $5 monthly 1 GB cloud MP3 library remain pending. No R2 bucket, Stripe price, credential, webhook or cloud-upload route was created; no user has been charged.

- v0.0.81 candidate validation complete locally: 112 release unit entries, production build; native six-size Chromium/WebKit gear movement/keyboard/persistence/reset/live-control tests and power/disconnect/reconnect signal tests; native Chromium touch drag; sampler/RMX matrices; EFX held-input regression FAILS 0. Connection indicator is independent of master power. Ready to release PR #12 after the required live-version/clean-tree recheck. Linux CI for this head remains pending; no physical MIDI or authenticated production browser claim.

- Master power, disconnect/reconnect and ARRANGE GEAR are LIVE in v0.0.81 as `live-v72-f07d8596`, Cloudflare `f07d8596-7c57-4d2b-9422-d89b52f0bbe6` at 100%, PR #12 / `b343bf9`. Rollback `78ea0216-6019-4d18-a9f8-622940474e4e`. All local validation listed above passed, including production-build matrices and EFX held input. No authenticated live UI session; live public health/auth checks are separate. Latest Linux CI pending.
- Private R2 bucket `djpro3000-user-music` was created for the owner-authorized cloud MP3 feature. No files uploaded to it and no public access configured. Backend/UI/migration development is in `/Users/neo/dev/cdj-cloud-music`, branch `feature/cloud-music`, still based on v0.0.80 and must merge newer main before release. Nothing from that branch is deployed. Stripe credentials/price/webhook are not configured; the checked in-app browser was at Stripe login. Do not claim paid checkout operational or charge any user.

- Cloud MP3 continuation candidate v0.0.82 on `feature/cloud-music` now includes newer main/master controls and Arrange Gear. Private owner-scoped R2 streaming, atomic 100 MB/1 GB quotas, LOAD A/B, delete/progress/cancel UI, verified-signature paid-invoice gating and Stripe setup documentation implemented. 119 unit entries, isolated HTTPS local Worker/R2 ownership/range/concurrency/expiry tests, six-size native Chromium/WebKit upload/deck/mixer-audio tests and built Arrange Gear checks pass. Remote migration 007 and release not yet performed. Stripe stays disabled without its three configuration values; no live payment claim.

- Private MP3 library LIVE v0.0.82: `live-v73-eb0a989e`, Cloudflare `eb0a989e-bef6-431b-8e7f-cdc823d0f33d` at 100%, PR #14 / `c576e76`. Rollback v0.0.81 `f07d8596-7c57-4d2b-9422-d89b52f0bbe6`. Remote additive migration 007 applied; private R2 `MUSIC` binding deployed. 119 unit entries, production build, six-size native Chromium/WebKit private library/LOAD A+B/deletion/mixer-audio, Arrange Gear and power/routing matrices, signup/phone and EFX layout checks pass locally. Public live login 200, healthz ok, app/music 302 without authentication; no authenticated live UI claim.
- CI run `39623682067` for PR #14 never started: GitHub Actions reports recent account payments failed or the Actions spending limit needs increasing. Account billing must be corrected to run new CI. Earlier v0.0.81 jobs are independently still running. Do not label the blocked run green or remove checks.
- Paid storage remains disabled: `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, and `STRIPE_STORAGE_PRICE_ID` are not configured. Owner confirmed USD $5/month for 1 GB total. Setup details and Spotify partner options are in `docs/cloud-music.md`; no customer was subscribed/charged, no direct Spotify audio integration.

- S4c hot-cue/memory rewrite candidate v0.0.83 in `/Users/neo/dev/cdj-clean2`, `feature/rewrite-hotcues`: replacement matches all 864 pre-recorded public states; 120 unit entries and source six-size native Chromium/WebKit deck cue writes, playback recall and loop recall pass. See `docs/rewrite-s4c.md` for references, compatibility scope and the incidental constructor error-frame disclosure. MIT notice retained. Not yet deployed; expected rollback live v0.0.82 `eb0a989e-bef6-431b-8e7f-cdc823d0f33d`. CI billing remains blocked.

- S4c hot cue and memory banks LIVE v0.0.83 / `live-v74-dca02288`, Cloudflare `dca02288-1858-4c5d-bc0d-8c22ae2e93da` at 100%, PR #17 / `b7e1da9`. Rollback v0.0.82 `eb0a989e-bef6-431b-8e7f-cdc823d0f33d`. All 864 public states, 120 unit entries, production build and native six-size Chromium/WebKit cue/loop deck checks pass. Remaining S4 waveform/beatgrid/rig and S5–S7 still pending; MIT notice retained.
- v0.0.81 CI `39617646083` finished with an RMX one-shot sampling race and a 55-minute browser-step timeout. PR #16 / `9c9f843` repairs both: all browser files split into independent core/performance jobs; the return probe measures an original continuous tone over a bounded window and verifies identical levels across all five loop transitions. Local complete RMX native matrix passes; new CI jobs still cannot start because of GitHub account billing. Do not claim a fresh Linux green.

- Sampler development checkpoint (not live): `feature/sampler-completion` in `/Users/neo/dev/cdj-protect` adds original track insert/performance DSP and LFO wiring, MIDI queue/input integration, tempo/scene controls, native advanced dialogs, local THROUGH input, live capture and 44.1 kHz 24-bit WAV rendering. Six-size Chromium/WebKit advanced dialog checks and measured THROUGH/filter/capture/WAV export pass; original sampler PCM/cue/send regression passes. Core/render tests pass; physical MIDI, full built regression, local rig master takeover and BAR sync remain pending. Do not deploy this branch or report full sampler/rewrite complete. The power/arrangement release is independently on `fix/master-rig-power` in `/Users/neo/dev/cdj-full-rig`; reconcile the integration file when merging that newer main. Live runtime at this checkpoint is v0.0.80 `78ea0216-6019-4d18-a9f8-622940474e4e`.

- Owner explicitly chose to keep paid storage disabled for now. Do not configure Stripe or enable checkout unless the owner changes that instruction; the free 100 MB library remains live.
- Sampler continuation v0.0.84 candidate now includes newer hot-cue/CI/main releases and original track FX/LFO, performance tools, MIDI tracks/clock input, live INPUT/MASTER/RESAMPLE capture, WAV render and BAR sync. 136 unit entries pass; source six-size Chromium/WebKit native controls and measured capture/tempo paths pass. Production combined regressions pass: six-size full rig, movable gear, sampler/IGNITE and RMX matrices; local PCM/project/cue/send/return paths; EFX layout and held-input FAILS 0. Local deck-master takeover still depends on the remaining rig rewrite; physical MIDI is unverified. Not deployed.

- Sampler v0.0.84 / PR #19 release validation: 136 unit entries, production build, expanded controls/Through/filter/INPUT/MASTER/RESAMPLE/WAV checks, full-rig power/patch, gear workspace, sampler and RMX matrices, project PCM/audio routing and held EFX checks all pass locally. Native mouse/touch and six sizes in both engines are covered. Latest PR CI cannot start because account billing/spending is blocked (run 39631590640); no test was skipped or quarantined. Ready to release with rollback `dca02288-1858-4c5d-bc0d-8c22ae2e93da`; paid storage remains disabled.

- Expanded sampler LIVE v0.0.84 / `live-v75-95fd2933`, Cloudflare `95fd2933-ac40-4468-9915-20f107c1fb7b` at 100%, release `d48e6a6` / PR #19. Rollback v0.0.83 `dca02288-1858-4c5d-bc0d-8c22ae2e93da`. Local 136 unit entries, built six-size native Chromium/WebKit and combined audio/EFX regressions pass. Public login 200, healthz ok, protected app 302. No authenticated production UI or physical MIDI claim. Paid storage stays disabled by owner choice. Waveform/grid-timing candidate is PR #20, still in validation; portable bank candidate is separate.

- Waveform/grid timing candidate PR #20: original waveform replacement matches 215 recorded public states; original BeatGrid/TapTempo matches 432 recorded states. Audio onset/tempo analysis in beatgrid remains old. Built existing S3 track/waveform goldens and deck-sync precision pass in Chromium/WebKit; six-size native cue matrix passes. See rewrite-s4d/e provenance. Portable bank work is separate PR #22.

- Rewrite candidate v0.0.85 (PR #20) is reconciled with live v0.0.84. All 138 unit entries and production build pass; built S3 track/waveform goldens, sync precision, native six-size cue recall, expanded sampler and full-rig power/patch pass in Chromium/WebKit. Rollback prepared as `95fd2933-ac40-4468-9915-20f107c1fb7b`. Onset/tempo estimation, rig and S5–S7 are still pending. No fresh green CI: account billing prevents startup.

- Original waveform and grid timing LIVE v0.0.85 / `live-v76-35f705e2`, Cloudflare `35f705e2-9c55-4385-b13a-35a24841f0be` at 100%, release `d67de9b` / PR #20. Rollback v0.0.84 `95fd2933-ac40-4468-9915-20f107c1fb7b`. All 138 unit entries, 215 waveform/432 timing states, production build, original track/waveform goldens, sync precision and native six-size cue/sampler/full-rig checks pass locally. Public login 200, healthz ok, app 302. Remaining onset/tempo estimation, rig and S5–S7 are not complete; MIT notice retained. Paid storage remains disabled. Portable banks are PR #22, not yet live.

- Portable banks v0.0.86 candidate / PR #22: 142 unit entries and production build pass. Source/built six-size native Chromium/WebKit IGNITE/RMX file import/export, exact PCM, invalid-file preservation and reload pass. Import uses fresh IGNITE local IDs; RMX source sample rate reaches the DSP so restored 8 kHz banks have correct pitch/duration on 44.1/48 kHz devices. Measured mixer return and bank controls in Arrange Gear pass; RMX/loop and gear-workspace regressions pass. No automatic bank audio upload; paid cloud storage stays disabled. Expected rollback `35f705e2-9c55-4385-b13a-35a24841f0be`.
- Next strict analysis rewrite baseline is pushed on `feature/rewrite-onset-analysis`, commit `a9da7a1`: 29 public onset/tempo cases recorded before replacement. No analysis implementation has been replaced on that branch yet. Do not report these baseline captures as a completed rewrite.

- Portable banks LIVE v0.0.86 / `live-v77-7c663c80`, Cloudflare `7c663c80-3e21-465a-86d4-21a7cdb27ed6` at 100%, release `7a9b3d8` / PR #22. Rollback v0.0.85 `35f705e2-9c55-4385-b13a-35a24841f0be`. All 142 unit entries, production build, source/built six-size native bank controls, exact PCM/reload/invalid-file tests, mixer audio/pitch, RMX return loops and gear-workspace regression pass. Public login 200, healthz ok, app 302. New Linux CI remains blocked before startup by account billing. Paid storage remains disabled; free 100 MB library stays live. No authenticated production UI or physical MIDI claim.


- 2026-10-22 sampler-master/presets/recording candidate in `feature/sampler-master-presets-recording`: sampler clock leads both synced decks and connected effectors through an original public-API adapter; named local rig presets include layout/routing/mixer/effect/sampler settings and JSON import/export; final-master recording saves incremental local chunks and recovers after reload. Master OFF finalizes the take. No sample audio in presets, no automatic audio upload. Paid storage stays disabled by explicit owner instruction. Source/native and production-build regression validation is in progress; not deployed. Latest CI main run `39636869213` is blocked before startup by GitHub account billing/spending. No fresh green claim.

- v0.0.87 release validation: all 150 unit entries and production build pass. Final built six-size native Chromium/WebKit sampler-master, deck MASTER handover, preset save/import/export/recall/reload, cold-rig preservation, recording stop/download/deletion and interrupted-reload recovery pass. Downloaded master audio decodes with ffmpeg, contains the master tone and excludes cue; silent takes are checked by decoded duration. Existing full-rig power/patch, movable gear, sampler/IGNITE controls, advanced capture/WAV, PCM/channel/cue/send, RMX return loops, deck sync precision and EFX held-click regressions pass. Recorder labels preserve native held clicks; encoder startup failure cannot hang master OFF. CI run `39651054116` for the runtime head cannot start because of account billing/spending. No physical MIDI or authenticated production UI claim. Ready to release PR #25 with expected rollback v0.0.86 `7c663c80-3e21-465a-86d4-21a7cdb27ed6`; fresh live check still required. Paid storage stays disabled.

- Sampler tempo master, rig presets and full mix recording LIVE v0.0.87 / `live-v78-17ab7f07`, Cloudflare `17ab7f07-b2e8-4483-8b60-d8eb58f61f80` at 100%, release `4c8f31f` / PR #25. Fresh predeploy check confirmed v0.0.86 and preserved rollback `7c663c80-3e21-465a-86d4-21a7cdb27ed6`. All 150 unit entries, production build and the final twelve native Chromium/WebKit session cases pass, including keyboard cold download, decoded silent takes and interrupted-recording recovery. Existing combined regression suites all pass. Public login 200, healthz `ok`, protected app 302; functional audio/UI validation was local, not an authenticated production session. Runtime CI `39653153403` is blocked before startup by account billing. Paid storage remains disabled (no Stripe configuration); the private free 100 MB library is unchanged. No physical MIDI or full rig/engine rewrite completion claim.


- Track preparation LIVE v0.0.88 / `live-v79-b6dc7ada`, Cloudflare `b6dc7ada-7ce0-42a1-8f25-924dcb4fb1aa` at 100%, release `b204826` / PR #27. Fresh predeploy check preserved rollback v0.0.87 `17ab7f07-b2e8-4483-8b60-d8eb58f61f80`. New original worker analysis samples up to three 24-second windows, with tempo/phase confidence, variable-tempo review flags, tuning-aware major/minor key estimates, waveform/grid preview and editable BPM/offset/key/title/artist. PREP LIBRARY searches metadata/BPM/key and persists local original audio; MY MUSIC searches private filenames and explicitly downloads a selected MP3 into preparation. Both deck loads apply saved results through existing public APIs. The 29 S4 onset baseline cases were cherry-picked unchanged; old onset/key/library implementations remain, and no full rewrite is claimed.
- v0.0.88 evidence: 151 unit entries; final production-build native Chromium/WebKit at six sizes covers real WAV/MP3, private-library preparation via controlled API fixtures, search, corrections, A/B grid/key metadata, reload, removal and cancellation. No preparation upload or billing request occurs. Existing S3 codec/loading goldens, native full-rig power/patch, sampler master/presets/recording recovery, decoded master/cue isolation, CH3/send/IGNITE audio and EFX held-input/keyboard regression all pass. EFX checks nine layouts plus zoom/pan. Public production login 200, healthz `ok`, protected app 302; no authenticated production upload or physical MIDI claim. Main runtime CI `39658345427` has no started steps because of account billing/spending. Paid storage remains disabled; no Stripe vars/secrets configured and no DB migration or billing resource added.


- 2026-10-22 headphone cue setup and prepared performance LIVE v0.0.89 / `live-v80-eef5b56d`, Cloudflare `eef5b56d-c024-4a33-b698-c9ab32905c5f` at 100%, release `566593f` / PR #29. Fresh predeploy check preserved rollback v0.0.88 `b6dc7ada-7ce0-42a1-8f25-924dcb4fb1aa`. HEADPHONE SETUP guides separate stereo sinks or split mono, explicitly applies routing and short test tones, closes the selected deck fader and selects its CUE exclusively without starting playback. Device loss mutes cue; separate-route headphone level persists as zero for next session until reapply. Enumeration/apply/tests/advanced shortcut cannot wake an explicitly powered-off rig. Unsupported sink calls are skipped for system-default split fallback. Physical device destinations require listening; automation is not a hardware verification claim.
- Prepared performance: eight named cue/loop slots, bounds-checked manual seconds, clear, capture hot cues from matching loaded track and capture an active loop into a selected slot. LOAD A/B applies saved slots/colours/names without automatically activating a loop; normal hot-cue recall activates saved loops. New cloud preparation links stable server IDs to avoid duplicate imports losing markers; existing unlinked local entries are not merged by filename. All metadata/audio remain local. Engine/deck/audio-panel/loop implementations remain licensed dependencies; no full rewrite claim.
- v0.0.89 evidence: all 159 unit entries, production build and native held mouse/touch Chromium/WebKit six-size workflows pass, including capture of active loops, cue names, exact positions and reload onto the other deck. Controlled sink fixtures pass distinct-device validation, safe persistence, disconnect mute, cold setup and advanced shortcut in both engines. Actual decoded PCM has cue RMS about 0.19 and measured master RMS zero for a cued/fader-closed deck; windowed 220 Hz CUE-left / 660 Hz MASTER-right projection leakage is below 0.00001 in both engines. Existing preparation/full-rig native six-size, legacy audio panel persistence and sampler PCM/CH3/cue/send/IGNITE checks pass. Public production login 200, healthz `ok`, app 302; functional audio/UI testing was local, not authenticated production or physical MIDI/hardware proof. Main runtime CI `39661730571` has no started steps because of account billing/spending. Paid storage remains disabled: no Stripe vars/secrets, subscription activation, DB migration or billing resource changes.

- 2026-10-22 Grok Bot (Delivery) resumed from Codex. Reviewed PRs #4-#30: live matched v0.0.89 / `eef5b56d`, 159 unit entries passed on main.
- v0.0.90 candidate (`feature/ignite-utility-midi`): IGNITE UTILITY now exposes every manual p54-55 item; mono in/out, original ANALOG OUT TUNE tilt and AUTO REF. PLAYER act on the FX-loop unit; MIXER DELAY SYNC / POWER MANAGEMENT stored only. New MIDI tempo mode follows external clock; a selected output always receives timing clock; original note map (pads 36-39, rolls 48-57) on MIDI CH. Manufacturer MIDI list and Sample Manager/USB bank formats are not reproduced (proprietary, not available) — those browse methods stay unimplemented. Evidence: 163 unit entries; source and production-build six-size Chromium/WebKit `e2e_ignite_utility.py` (real mouse/touch, MIDI fixture, measured mono L=R audio, reload persistence). Regressions fx_banks, sampler_audio, sampler_expanded, full_rig, rig_session, gear_workspace pass. Note: Playwright WebKit was updated to build 2287 on the Mac; `e2e_sampler_rack.py` webkit tablet-land (22) and `e2e_efx_click.py` (flaky) also fail on unmodified main with this WebKit, so they are pre-existing environment failures, not regressions; to be investigated. No physical MIDI claim; CI blocked by billing.

- 2026-10-22 06:24 WIB: IGNITE utility + MIDI clock LIVE v0.0.90 / `live-v81-6bc9b419`, Cloudflare `6bc9b419-9b22-4dac-80b4-3722389ce70e` at 100%, release `8a761a9` / PR #31. Predeploy check confirmed v0.0.89 and preserved rollback `eef5b56d-c024-4a33-b698-c9ab32905c5f`. Login 200, healthz ok, app 302. Paid storage disabled; no Stripe config.

- 2026-10-22 wallpaper LIVE v0.0.91 / `live-v82-e6f1c546`, Cloudflare `e6f1c546-e40e-47fc-9a82-52b69ecfc59c` at 100%, PR #32 / release `176972a`. Replaces the Deck Society default with the supplied silver M3DS AI logo tiled at -15 degrees across the rig and shared login/account pages. SVG luminance mask removes the white photo backdrop; default dimming keeps the controls readable. Saved wallpaper choices remain intact. Intervening live IGNITE v0.0.90 was merged and preserved as rollback `6bc9b419-9b22-4dac-80b4-3722389ce70e`. 163 unit entries, production build, dry run and both browsers at six sizes pass; authenticated production Chrome visibly confirmed the fully loaded rig and new default wallpaper. Public login/tile 200 and healthz ok. No billing/DB/resource changes.

- 2026-10-22 headphone setup access fix LIVE v0.0.92 / `live-v83-88efb001`, Cloudflare `88efb001-b620-472b-bd23-e7a67c612ea4` at 100%, PR #33 / release `c4cd14f`. HELP now offers Headphone setup as its first item because the existing toolbar shortcut can be scrolled out of view. Setup uses two-column actions and a scrolling body with fixed header Close and footer Done, preserving routes and engine behavior. All 163 units, production build/dry run and native Chromium/WebKit seven-size menu/layout/closure checks pass; controlled sink safety checks pass in both browsers. Authenticated production Chrome verified the HELP entry, fully loaded dialog and Done closure; healthz ok. Rollback is v0.0.91 `e6f1c546-e40e-47fc-9a82-52b69ecfc59c`.
- 2026-10-22 WebKit e2e failures fixed (environment): the Mac's user Python had Playwright 1.60 (WebKit 2287), whose synthetic touch taps sometimes emit pointer events without a click. CI pins 1.58.0. Created venv `~/.venvs/cdj-pw158` with 1.58.0; `e2e_sampler_rack.py` and `e2e_efx_click.py` each pass twice on main (FAILS 0). `browser_support.py` now refuses mismatched Playwright. No app code changed. Earlier v0.0.90 note about these two failures is resolved.

- 2026-10-22 all top buttons visible LIVE v0.0.93 / `live-v84-aa03b2e2`, Cloudflare `aa03b2e2-3c37-4e34-9a22-8309cac0a3b2` at 100%, PR #35 / release `935fc3b`. New toolbar.css replaces scrolling/single-row and mobile bottom-dock styles with visible wrapping rows, preserves active-view highlighting on every row, and lets the signed-in badge wrap. Fit observes header size changes so asynchronously added toolbar buttons reserve their height above the rig. All 163 units, production build/dry run and Chromium/WebKit 1.58.0 at nine sizes (320x568 through 1920x1080) pass, including a long account label, every button hit target without scrolling, named view switching and direct cue-setup closure. Authenticated production Chrome visually confirms the complete toolbar; healthz ok. Rollback v0.0.92 `88efb001-b620-472b-bd23-e7a67c612ea4`.

- S4f onset preprocessing LIVE v0.0.94 / `live-v85-dd5a582d`, Cloudflare `dd5a582d-f305-4706-898c-df6c01cffdc5` at 100%, release `4c0738d` / PR #36: original `core/onset-envelope.js` replaces eight declarations (5,678 bytes / 131 declaration lines) through AST-only removal, without opening the old bodies. 332 pre-replacement states, 84 additional frozen-reference segment/threshold cases, all 29 unchanged onset/tempo states and all 164 unit entries pass. Built Chromium/WebKit real-file load and codec goldens match; all 14 sync cases pass. See `docs/rewrite-s4f.md`. This is not the full tempo/grid, rig, engine or S5–S7 rewrite; MIT attribution remains. Public production healthz ok, login 200 and protected app 302. Rollback is v0.0.93 `aa03b2e2-3c37-4e34-9a22-8309cac0a3b2`. GitHub runtime CI remains blocked before startup by account billing/spending; no fresh Linux green. The first deployment connection failed before upload, fresh status confirmed v0.0.93 unchanged, and the retry succeeded.

- 2026-10-22 Delivery reviewed PR #36 (S4f onset preprocessing): new `core/onset-envelope.js` carries an M3DS header only; `core/beatgrid.js` keeps its Dinkum MIT header because GridStream/tempo/grid code remains; THIRD-PARTY-NOTICES unchanged — correct under the notice rule. 164 units pass. Nits: beatgrid's Dinkum header now sits on line 5 below imports (should lead the file); original numeric constants (512 hop, 0.88, 0.0072) are kept for compatibility.
- v0.0.95 candidate (`fix/tracks-sheet-about`): owner-reported TRACKS list hidden. Cause: `.tracks-sheet` z-index 30 under the fixed support footer (50) that also holds the master rig toolbar; v0.0.93's taller wrapped toolbar made the overlap cover the sheet header/close and the top rows. Sheet raised to z-index 95. New `tests/e2e_tracks_sheet.py` (real click/tap, Chromium+WebKit, six sizes + 1512x982 MacBook) checks elementFromPoint over header, close, every visible row name and load button: 14/14 PASS source and build (14/14 FAIL before the fix). About text changed to the owner's wording ("A Meds product. © 2026 m3dsai.com."), version still from /version.json; unit test asserts exact text and all links. help_menu, toolbar_visible, phone e2e pass on build.
- 2026-10-22 10:55 WIB: v0.0.95 LIVE / `live-v86-a93f8f1e`, Cloudflare `a93f8f1e-661a-4eaf-b091-5909673dbe0b` at 100%, release `62d81c1` / PR #38. Predeploy: live v0.0.94 `dd5a582d`, tags to v85, no outside changes. Rollback `dd5a582d-f305-4706-898c-df6c01cffdc5`. Login 200, healthz ok, app 302, notices/terms/licence 200. About text and sheet CSS confirmed in the deployed build; app UI is behind sign-in, so no authenticated live UI check. Paid storage disabled.

- v0.0.96 candidate (`feature/ignite-browse`): IGNITE SAMPLE BROWSE adaptation (manual p45-50) in `ui/ignite-browse.js`; local bank records `fx:ignite:bank:*` hold assignments only; sample names now stored with local PCM; `LocalSamples.list`. `beatgrid.js` Dinkum header moved back to line 1 (no notice text removed). Evidence: 164 units; new `e2e_ignite_browse.py` six sizes Chromium/WebKit real input (load file, save+favorite, built-in, favorite load, temporary slot, reload persistence); `e2e_fx_banks.py` updated for the browse dialog, 12/12.
