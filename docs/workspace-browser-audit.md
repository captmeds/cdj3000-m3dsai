# Workspace cleanup and browser audit — 24 October 2026

## Browser audit summary

- Target: PRODJ3000 v0.6.0, local source and frozen production package.
- Browsers: native Chromium and Playwright WebKit 1.58.
- Viewports: phone portrait/landscape, tablet and desktop; navigation matrix includes 320–1920px widths.
- Automated checks: Node contracts, native browser interactions and real local PCM audio measurements, plus axe WCAG A/AA rules on changed screens.
- Manual checks: desktop/mobile screenshots, keyboard entry, menu navigation, focus/close behavior and manufacturer manual screen comparison.
- Release validation is complete below. This is not a formal WCAG certification or a claim of complete hardware/firmware parity.

## Navigation map

| Entry | Destination |
| --- | --- |
| PERFORMANCE | Essential deck playback, mixer, music library and set planning |
| DECKS | Two CDJ-3000 faces and DJM-A9 mixer |
| ALL | Full studio, including FX/RMX and PADS/IGNITE rows |
| EQUIPMENT | Individual deck, mixer, effect and sampler views |
| MUSIC | Tracks, My Music, preparation library and rekordbox import |
| SETUP | Audio/headphones, MIDI, arrangement, session tools, multiplayer, rig routing and recording options |
| ACCOUNT / HELP | Account/subscription, instructions, official manuals and product information |

Master On/Off and Record Mix remain visible. Copyright, support and licence links are
available in the footer's Info & links disclosure. Existing entitlement checks still
control the original buttons and routes.

## Findings and fixes

### Crowded navigation and duplicate Performance controls — P1, High

Every equipment view and setup tool previously competed in the wrapping header.
Advanced Performance controls and duplicate transports consumed the workspace.
Grouped menus preserve the existing actions. Essential Performance controls remain
visible; beat matching, cues/loops, FX and Moments use labelled native disclosures.
The quick transport stays available when the main transports are out of view or the
library is open. Mobile layout no longer inherits the obsolete page-flow override
that pushed the footer offscreen.

### CDJ menu behavior and settings — P1, High

SOURCE, SEARCH, filtering, tagging, MENU/BACK, SHORT CUT and UTILITY were compared
with the manufacturer-authored CDJ-3000 manual. The detailed page mapping, repaired
adapters and browser limitations are in [the CDJ audit](cdj-menu-manual-audit.md).
Historical hardware face/waveform licences remain intact; the new menu renderer
does not contain manufacturer manual images.

### Audio/help keyboard and asynchronous dialogs — P1, High

Audio lacked an Escape close path and four accessible control labels. Audio, About
and Changelog now use modal dialogs with a visible return target and contained
keyboard focus. Delayed output discovery and About metadata cannot recreate a
dismissed dialog. Help/rekordbox overlays also contain keyboard focus. Help's scroll
region is keyboard reachable, Audio disclosures have adequate targets, and mobile
pinch zoom is enabled. Tab no longer changes the active deck before a keyboard
user can reach navigation. The restored jog wheels retain their MIDI mapping
classes and relative-CC binding behavior.

### Validation method

Tests operate the actual visible buttons, menus, sliders and disclosures. Native
mouse/touch/keyboard hit tests were retained when navigation paths changed. Audio
checks measure actual browser PCM and model transitions, rather than relying only
on a displayed status. Simulated MIDI and local server fixtures are identified as
such; they do not establish physical-controller or external-provider operation.

Lighthouse was attempted, but its DevTools event-listener collection repeatedly
failed and was stopped. The installed axe engine was then run directly, with
independent native keyboard and screenshot checks. No Lighthouse score is claimed.

## Frozen package results

- All 328 Node tests passed, with no skips.
- Performance: 38 unique passing Chromium/WebKit cases cover compact UX (10), library (4), Moments (4), live planning (4), Studio recovery (4), general controls (4), beat-matching tools (4), and FX (4). Every case has a completed exit-0 run. Real 30-second capture/export and decoded audio separation are included.
- Performance package: `06b58f1a-mvm4h4nf`. Broad validation package: `4c172252-mvm5b014`. The first SHA-256 comparison changes only footer stacking CSS, the CDJ waveform accessibility label and three build-ID metadata files. Deployment package: `685dc668-mvml0sc5`; the second comparison changes only three CDJ UI modules and three metadata files, leaving237 assets byte-identical. The extended CDJ suite and strict Utility suite were rerun on the deployment package; all unchanged-flow results remain tied to their exact asset hashes.
- A native legal-panel test reproduced the playback bar intercepting clicks through the panel. Raising the footer only while Info & links is open fixes the measured hit target; before/after geometry and screenshots are retained.
- Final-package navigation: toolbar18, native menu/focus4 and held-key2 cases pass. Real local Worker access checks pass native registration, restricted APIs, paid/legacy access, 12 restricted-player PCM/mixer cases, and both-engine timed logout and genuine sign-in. No production account or billing changes.
- Final-package CDJ manual2 and strict Utility2 pass. All 16 functional Utility items change their actual values through native MENU/selector actions in both browsers; unsupported hardware options remain informational.
- Final-package hardware faces/settings/faders pass all12 size/browser cases. Help/About/Changelog6, modal focus/async lifecycle4 and MIDI mapping2 pass. Gear placement/persistence/restore14 and cold-start6 also pass. Eight axe snapshots across mobile/desktop Performance, grouped navigation, Audio and Help report zero A/AA rule violations; this does not certify every canvas/hardware control.
- Independent CDJ review identified and repaired two further defects: rotary activation could escape Filter Edit into hidden browse rows, and Search rows/input could overlap. The final package passes extended manual2 and strict Utility2, including rotary/keyboard filter isolation and12-result Search scrolling, both font sizes, textbox geometry and native hit-testing. The six deck contract tests also pass after these fixes.
- Final local service fixtures: Music12 passes upload/private byte ranges/ownership isolation/deck PCM/deletion, quota concurrency and plan expiry. B2B2 passes authenticated ownership, transport sync, actual socket loss, explicit reconnect, no stale mixer replay and host removal. Both B2B runs negotiated fallback; these checks do not establish live WebRTC PCM.
- Hosted GitHub CI runs `40077396955`, `40078840495` and final source run `40109283936` did not start any job steps: account payment/spending restrictions blocked execution. Local results are separate from hosted CI.

Evidence lives outside Git in `remo/work/rewrite/workspace-v060/`, including source and release manifests, logs, screenshots, video and interrupted attempts. Source hardware/driver teardown stalls and Performance browser-close stalls are retained; complete fresh runs supersede affected cases. Hardware checks use an unchanged default matrix with optional per-process engine/size selection to avoid browser teardown stalls. The library hit-test fixture now reacquires refreshed metadata rows with the same bounded viewport/coverage assertions, rather than accepting a stale node or forcing clicks. The older Gear Workspace test assumed a single desktop equipment stack; it now asserts the already-released paired studio rows with ordering, equal widths, bounds, centering and nonoverlap, while preserving the custom-arrangement stack checks. The initial stale-layout assertion is retained in evidence.

## Residual limits

- Physical audio-interface routing, audible headphone monitoring and physical MIDI
  hardware need tests with those devices connected.
- Local authentication and room fixtures do not certify real external payment,
  mail or remote multiplayer services. No production payment or user-data changes
  are part of this cleanup.
- Browser menus represent supported browser behavior. They cannot reproduce
  hardware USB/SD mounting, firmware services or hardware networking.

## Deployment

- v0.6.0 is live on both public domains at100% runtime `e2c63b53-4fb2-49e0-81e9-fdacbd4486af`.
- Frozen build `685dc668-mvml0sc5`, product source `685dc668`, PR70. Strict keep-vars dry run and deployment completed successfully. The243-file deployment manifest is unchanged.
- Previous runtime/rollback: `254e27a2-5eb4-4744-9064-623e17ab1fc5` in `ROLLBACK_VERSION.txt`.
- Both domains return health/login200 and unauthenticated app302. Public notice/licence bytes match the tested package; Cloudflare deployment metadata verifies the auth-protected runtime. This release did not interrupt the user's current authenticated playback session.
- Complete receipts, native screenshots, actual30-second export, manifests, retained failed attempts and deployment/public-check logs are under `remo/work/rewrite/workspace-v060/final/`.
