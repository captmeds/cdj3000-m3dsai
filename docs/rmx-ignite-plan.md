# RMX-IGNITE implementation

Owner requested 2026-10-21 while Codex resumed HANDOFF.md. Status: core browser adaptation live in v0.0.78 and retained in v0.0.79. Remaining gaps are listed below.

Reference: AlphaTheta RMX-IGNITE operating instructions DRI2033-A EN (72 pages), https://downloads.support.alphatheta.com/manuals/dj-effectors/RMX-IGNITE/RMX-IGNITE_DRI2033-A_EN_manual.pdf . Supplied product photo is a layout reference only. Do not include the photo, logos, samples, or manufacturer software in the app.

Implement original M3DS code and DOM/CSS artwork. Browser sound processing is an adaptation, not a claim of hardware DSP identity. User audio stays local.

## Functional requirements and evidence

| Area | Manual pages | Browser implementation target | Status |
| --- | --- | --- | --- |
| Tempo | 21-24 | AUTO from local analysis/deck, TAP average, SYNC master; phase nudge/reset; echo 1/16 to 1 beat | Adapted: send/deck BPM + beat phase; TAP, phase, echo time |
| Routing | 24, 62 | Independent INPUT/SMPLR FX-source switches, both on at startup; serial mixer FX loop, dry paths preserved | Adapted: independent sources, serial loop, visible return hint |
| Isolate | 25-29 | Independent low/mid/high bipolar controls; TAPE ECHO, REVERB, DRIVE, FILTER, DUCKER, RHYTHM; second press deselects | Adapted: all six original DSP types and bipolar bands |
| Levers | 25, 30-31 | Per-band momentary ON, latched HOLD and OFF; ECHO, REVERB, JUGGLE, REVERSE, SOLO, STRETCH with sub parameter | Adapted: all six original DSP types, momentary/hold/off |
| Release | 32-34 | Held RELEASE: decaying echo, DRY/MUTE choice; on release clear three-band FX and stop sampler | Adapted: release tail, DRY/MUTE, reset preserving control positions |
| Trigger | 35-38 | Four sample slots; local file import/generated sounds; one-shot and loop; retrigger/stop; all ten roll divisions, multi-roll groove | Adapted: four local/generated slots, one-shot/loop, ten rolls |
| Hold | 39 | Preserve roll after release; cancel with HOLD; disabled during overdub | Implemented; real input verified |
| Overdub | 40-41 | Four-beat loop, quantized trigger/roll recording, per-slot mute/delete with modifiers | Adapted: four-beat events and durations, slot mute/delete |
| Color | 42-44 | ECHO, SPACE, FILTER, PITCH, DECAY, SWING; bipolar parameter and volume | Adapted: all six types; original granular duration/pitch |
| Browse | 45-49 | Local sample bank selection, per-slot load, browser-decoded audio; no manufacturer library | Adapted (v0.0.96): SAMPLE BROWSE with FAVORITE BANK, BANK SELECT (generated built-in + saved local banks), TEMPORARY BANK per slot, save/favorite/delete local banks, LOAD FILE. Manufacturer Sample Manager/USB formats and USB STOP not available |
| Preview | 50-51 | Local preview routed to headphone cue | Adapted: optional cue A audition, off by default |
| MIDI | 52 | Web MIDI mapping, clock; no hardware MIDI-map identity without separate official mapping document | Adapted (v0.0.90): MIDI tempo mode follows external clock; clock always sent to a selected output; original note map (pads 36-39, rolls 48-57) on MIDI CH. Manufacturer message list not reproduced; no physical MIDI verification |
| Utility | 53-57 | Browser settings for MIDI channel, display/LED levels, sync/reference, mono; explicit adaptations for physical connections | Adapted (v0.0.90): all p54-55 items in UTILITY. Mono in/out, ANALOG OUT TUNE (original tilt) and AUTO REF. PLAYER 1-2 act on the FX-loop unit; players 3-6 absent; MIXER DELAY SYNC/POWER MANAGEMENT stored only; VERSION shows app version; IP ADDRESS not applicable |
| Persistence | Browser adaptation | MY SETTINGS + cloud metadata; IndexedDB local samples; no automatic audio upload | Adapted: shared cloud/file preferences; audio/slots remain local |
| Mobile/input | Project rules | Dedicated IGNITE view; both engines and six sizes; held mouse and native touch/keyboard; footer/hit-test assertions | Verified: all six sizes, Chromium/WebKit; native pointer/touch/keyboard |

## Delivery order

First release the EFX button fix, then EFX THRU/fader. Share the pad voice engine and clock with the DJS sampler. Integrate both RMX units into the mixer FX loop with visible bypass/routing controls. Finish functional gap checks before marking any row done or releasing it.

## Current limits

This is original Web Audio DSP, not a bit-identical hardware emulation. Factory banks, USB management, physical connectors, full MIDI implementation and the remaining utility controls are not delivered. The four local slot assignments persist only on this device; portable bank files are available in the v0.0.86 candidate described below. AUTO follows the rig/send BPM rather than a separate RMX audio detector. Existing RMX-1000 integration remains a separate open task.

## Portable bank candidate (not deployed)
UTILITY now exports/imports original `.m3bank.json` files containing four slot assignments and only the referenced local PCM. Import validates duration/size/PCM, preserves generated recipes, remaps imported sample IDs and saves assignments locally. The file is an original browser format, not a manufacturer USB/SD bank. All six sizes pass in source and production builds in Chromium/WebKit, including native import/export, exact PCM, reload, Arrange Gear and measured returned audio. Other utility and manufacturer MIDI gaps remain.

## v0.0.90 utility + MIDI
See table rows above. Manual browse methods (FAVORITE BANK, BANK SELECT, TEMPORARY BANK, USB STOP) depend on manufacturer Sample Manager/USB bank formats, which are proprietary and undocumented here; they are not implemented. Tests: `tests/ignite-utility.test.mjs`, `tests/e2e_ignite_utility.py` (six sizes, Chromium + WebKit, real mouse/touch).
