# RMX-IGNITE implementation

Owner requested 2026-10-21 while Codex resumed HANDOFF.md. Status: implementation pending; no live claim.

Reference: AlphaTheta RMX-IGNITE operating instructions DRI2033-A EN (72 pages), https://downloads.support.alphatheta.com/manuals/dj-effectors/RMX-IGNITE/RMX-IGNITE_DRI2033-A_EN_manual.pdf . Supplied product photo is a layout reference only. Do not include the photo, logos, samples, or manufacturer software in the app.

Implement original M3DS code and DOM/CSS artwork. Browser sound processing is an adaptation, not a claim of hardware DSP identity. User audio stays local.

## Functional requirements and evidence

| Area | Manual pages | Browser implementation target | Status |
| --- | --- | --- | --- |
| Tempo | 21-24 | AUTO from local analysis/deck, TAP average, SYNC master; phase nudge/reset; echo 1/16 to 1 beat | Pending |
| Routing | 24, 62 | Independent INPUT/SMPLR FX-source switches, both on at startup; serial mixer FX loop, dry paths preserved | Pending |
| Isolate | 25-29 | Independent low/mid/high bipolar controls; TAPE ECHO, REVERB, DRIVE, FILTER, DUCKER, RHYTHM; second press deselects | Pending |
| Levers | 25, 30-31 | Per-band momentary ON, latched HOLD and OFF; ECHO, REVERB, JUGGLE, REVERSE, SOLO, STRETCH with sub parameter | Pending |
| Release | 32-34 | Held RELEASE: decaying echo, DRY/MUTE choice; on release clear three-band FX and stop sampler | Pending |
| Trigger | 35-38 | Four sample slots; local file import/generated sounds; one-shot and loop; retrigger/stop; all ten roll divisions, multi-roll groove | Pending |
| Hold | 39 | Preserve roll after release; cancel with HOLD; disabled during overdub | Pending |
| Overdub | 40-41 | Four-beat loop, quantized trigger/roll recording, per-slot mute/delete with modifiers | Pending |
| Color | 42-44 | ECHO, SPACE, FILTER, PITCH, DECAY, SWING; bipolar parameter and volume | Pending |
| Browse | 45-49 | Local sample bank selection, per-slot load, browser-decoded audio; no manufacturer library | Pending |
| Preview | 50-51 | Local preview routed to headphone cue | Pending |
| MIDI | 52 | Web MIDI mapping, clock; no hardware MIDI-map identity without separate official mapping document | Pending |
| Utility | 53-57 | Browser settings for MIDI channel, display/LED levels, sync/reference, mono; explicit adaptations for physical connections | Pending |
| Persistence | Browser adaptation | MY SETTINGS + cloud metadata; IndexedDB local samples; no automatic audio upload | Pending |
| Mobile/input | Project rules | Dedicated IGNITE view; both engines and six sizes; held mouse and native touch/keyboard; footer/hit-test assertions | Pending |

## Delivery order

First release the EFX button fix, then EFX THRU/fader. Share the pad voice engine and clock with the DJS sampler. Integrate both RMX units into the mixer FX loop with visible bypass/routing controls. Finish functional gap checks before marking any row done or releasing it.
