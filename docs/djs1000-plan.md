# DJS-1000 — manual gap list + integration plan (DJPRO3000) — PLAN (build handed off)

Status: **Expanded sampler live in v0.0.84; local sampler tempo master is live in v0.0.87. Physical MIDI verification and hardware-specific gaps remain.** The table below records the original target rather than completed totals. Historical checkpoints follow; the newest checkpoint overrides their pending statements.

Name on the face (per the owner/CEO): "m3DS ai / PERFORMANCE DJ SAMPLER / **DJS-1000**", with no Pioneer logo, like the EFX-1000. My first suggestion was "DJS-16 GROOVE SAMPLER".
Code: 100% new M3DS clean-room code. Planned files: `public/src/core/pad-engine.js` (shared with Maschine), `core/seq-clock.js` (shared clock), `core/djs1000.js` (model), `audio/worklet/pad-processor.js` (voices/FX), `ui/djs-panel.js`.

Status key: **DONE** = works as the manual says · **ADAPTED** = works, with the browser equivalent noted · **HELD** = not possible or out of scope, with the reason.

## A. Top panel (p6–7)
| # | Control | Manual | Target | Notes |
|---|---|---|---|---|
| 1 | PLAY/PAUSE | p6 i1, p10 | DONE | Lit while playing, flashes when paused |
| 2 | STOP/GATE | p6 i2 | DONE | Stop returns to the top; held while stopped = gate play |
| 3 | REC/UNDO (SHIFT = undo) | p6 i3, p12 | DONE | Real-time pad recording |
| 4 | SHIFT | p6 i4 | DONE | — |
| 5 | Touch strip | p6 i5, p13 | ADAPTED | Vertical pointer/touch strip; on a phone it's a vertical slider |
| 6 | HOLD | p6 i6 | DONE | — |
| 7 | MODE PITCH/REPEAT/USER1/USER2 + lamps | p6 i7, p13, p49 | DONE | PITCH = pitch bend, REPEAT = note repeat 1/1–1/32 (strip legend), USER = assignable parameter |
| 8 | FX LEVEL/DEPTH | p6 i8, p26 | DONE | — |
| 9 | FX ON/OFF | p6 i9 | DONE | — |
| 10 | USB STOP / USB indicator / USB slot | p6 a–c | ADAPTED | Becomes "LOAD FILES": the browser's file picker / IndexedDB library |
| 11 | FX button (PERFORMANCE FX screen) | p6 d, p26 | DONE | — |
| 12 | PROJECT button | p6 e, p16 | DONE | — |
| 13 | SAMPLING button | p6 f, p25 | DONE | — |
| 14 | Touch display (7") | p6 g, p15–16 | ADAPTED | A DOM "screen" with touch/click targets: track grid 4×4, SCENE/PATTERN/SYNC/MASTER/QUANTIZE/TEMPO/BPM bar, parameter row |
| 15 | BACK | p6 h | DONE | — |
| 16 | HOME/UTILITY/WAKE UP + STANDBY | p7 i, p50 | ADAPTED | HOME/UTILITY DONE. Auto standby = the rig's power management |
| 17 | INPUT LEVEL | p7 j | ADAPTED | Input = deck/master/mic capture |
| 18 | Rotary selector (turn/push) | p7 k | DONE | Wheel/drag + click |
| 19 | 6 parameter knobs | p7 l, p13 | DONE | — |
| 20 | BEAT SYNC MASTER | p7 m, p20 | DONE | Can become the rig's tempo master |
| 21 | BEAT SYNC | p7 n, p20 | DONE | Follows the master deck / Pro DJ Link |
| 22 | MUTE / HOT SLICE / SLICE / SCALE pad modes | p7 o–r, p12 | DONE | — |
| 23 | TEMPO ±6/±10/±16/WIDE | p7 s, p10 | DONE | Steps 0.02/0.05/0.05/0.5 %; WIDE ±100 %, −100 % = stop |
| 24 | TEMPO slider | p7 t | DONE | — |
| 25 | TEMPO RESET/SET + indicator | p7 u | DONE | Hold = set the playing BPM as the project BPM |
| 26 | 16 performance pads (velocity, RGB) | p7 v, p12 | ADAPTED | Velocity from a MIDI pad or from where you hit the pad / touch force; mouse = fixed velocity (VELOCITY ON/OFF p16) |
| 27 | NUDGE − / + | p7 w | DONE | — |
| 28 | SCENE / SCENE JUMP | p7 x, p11 | DONE | — |
| 29 | PATTERN / LENGTH / CLEAR SEQ. | p7 y, p11 | DONE | Pad + PATTERN = clear that track's triggers |
| 30 | Bar selection keys 1–4 | p7 z | DONE | — |
| 31 | 16 step keys | p7 A, p13 | DONE | Trigger entry, scene/pattern select, step record, step modulation |

## B. Rear/front panel (p8)
| # | Item | Target | Notes |
|---|---|---|---|
| 32 | Power switch | ADAPTED | The rig's power |
| 33 | INPUT L/R | ADAPTED | Sampling taps (deck post-fader, DJM master, mic) |
| 34 | OUTPUT1 | ADAPTED | → a DJM-A9 channel (see Plan §1) |
| 35 | THRU/OUTPUT2 | ADAPTED | Optional second channel / "THRU" passes INPUT |
| 36 | LINK terminal (Pro DJ Link) | ADAPTED | The rig's Pro DJ Link emulation (`core/prolink.js`), including remote peers |
| 37 | MIDI IN, MIDI OUT/THRU | ADAPTED | Web MIDI ports (Chrome/Edge; not supported in Safari) |
| 38 | USB-B (computer) | HELD | A page is not a USB device |
| 39 | Kensington slot, AC IN | HELD | Physical |
| 40 | PHONES + LEVEL | ADAPTED | The DJM-A9 CUE bus + a level knob |

## C. Project structure and basic operation (p9–14)
| # | Feature | Target | Notes |
|---|---|---|---|
| 41 | Project → 16 scenes → 16 patterns × 16 tracks | DONE | p9 |
| 42 | Pattern length 1–64 steps (4 bars) | DONE | p11 |
| 43 | Track types: Sample / Through / MIDI | DONE / ADAPTED / ADAPTED | Through = a capture source; MIDI = a Web MIDI out channel |
| 44 | TORAIZ AS-1 track | HELD | Needs the hardware synth over USB; p46 |
| 45 | Load project, demo project | ADAPTED | The demo project is generated on the device (no Loopmasters samples) |
| 46 | Load a sample to a track | ADAPTED | User WAV/AIFF/MP3/FLAC or an on-device generated sound |
| 47 | Pad play, mute mode, hot slice, slice, scale | DONE | p12 |
| 48 | Step programming, step recording, step modulation | DONE | p13 |
| 49 | Save project | ADAPTED | IndexedDB + cloud (Plan §4) |

## D. Screens (p15–27)
| # | Screen | Target | Notes |
|---|---|---|---|
| 50 | HOME + track display | DONE | p15–16 |
| 51 | PROJECT (open/save/save as/delete, pack with samples) | ADAPTED | Export/import a project file (.m3djs zip) instead of USB |
| 52 | MIXER (volume/pan per track) | DONE | p18 |
| 53 | SEQ. (sequence view/edit) | DONE | p18 |
| 54 | BPM | DONE | p19 |
| 55 | QUANTIZE | DONE | p19 |
| 56 | SYNC (BEAT/BAR SYNC, MIDI I/F, source PRO DJ LINK/MIDI, status) | ADAPTED | "DIN/USB MIDI" become the Web MIDI port pickers; H/W THRU = software THRU |
| 57 | SCENE MANAGER (copy/paste/clear scenes and patterns) | DONE | p21–24 |
| 58 | RENDER AUDIO (WAV 44.1 kHz/24-bit) | ADAPTED | OfflineAudioContext → a download instead of USB |
| 59 | LIVE SAMPLING (REC LENGTH 1/4…16/MANUAL, LOOP AFTER REC, monitor, resample) | ADAPTED | Sources: deck/master/mic/internal resample |
| 60 | PERFORMANCE FX: HPF, LPF, DUB ECHO, PITCH ECHO, LO-FI, REVERB, PLATE REVERB…, track select | ADAPTED | Original DSP, matching the manual's parameters (p26–27) |

## E. TRACK MENU (p28–46)
| # | Feature | Target | Notes |
|---|---|---|---|
| 61 | Track attributes, module select, bypass | DONE | — |
| 62 | Sample player: PITCH, START, LOOP START, LENGTH, PLAYBACK, TRIGGER MODE (OneShot/Gate/Loop…), KEY SHIFT, TIME STRETCH OFF/RESMPL/M.TMP | ADAPTED | Stretch reuses the deck stretcher |
| 63 | AMP ENVELOPE: VELOCITY, ATTACK, HOLD, RELEASE | DONE | p37 |
| 64 | Insert FX: COMPRESSOR, DELAY, DISTORTION, DUCKER, FLANGER, MULTI MODE FILTER, PHASER | ADAPTED | Original DSP |
| 65 | LFO (speed, depth, phase offset, retrigger) | DONE | — |
| 66 | Choke groups | DONE | TRACK MENU CHOKE No. |
| 67 | Mixer: volume, pan | DONE | — |
| 68 | MIDI track: channel, note, CC, length | ADAPTED | Web MIDI out |
| 69 | Through track | ADAPTED | — |

## F. UTILITY (p47–51)
| # | Item | Target | Notes |
|---|---|---|---|
| 70 | Preferences (pad threshold, metronome monitor, count-in…) | DONE | MY SETTINGS |
| 71 | TOUCH STRIP SETTING USER1/USER2 | DONE | p49 |
| 72 | Auto standby | ADAPTED | — |
| 73 | Touch panel calibration | HELD | Not needed in a browser |
| 74 | MIDI mapping / mapping reset | DONE | The M3DS MIDI MAP |

## G. MIDI implementation (p52–54)
| # | Item | Target | Notes |
|---|---|---|---|
| 75 | Notes in/out (pads/tracks) | ADAPTED | Web MIDI |
| 76 | Control changes per the chart | ADAPTED | Our own map, written from the chart's function list |
| 77 | Pitch bend (touch strip) | ADAPTED | — |
| 78 | Clock / start / stop (sync source MIDI) | ADAPTED | Reuses `core/midi-clock.js` |

Totals (targets): 78 rows: 44 DONE, 30 ADAPTED, 4 HELD (row 43 is mixed and counted as DONE).

# Integration plan
1. **Audio / DJM-A9:** the rig has 2 decks and 4 channels, and CH3/CH4 have no deck chain. Add a DJS strip that uses a free channel (default **CH3**, input position LINE): trim, EQ, colour FX, fader, crossfader, cue, BEAT FX send and the MULTI I/O insert send, so the **EFX-1000 (and the RMX) apply automatically**. The engine's per-deck `buildDeckChain` and `applyMixer` loop need a generic "source chain" refactor (or a parallel `djsChain`). If the channel isn't set to LINE, a visible "patch" hint plus a direct-to-master fallback keep the pads audible (lesson: silent controls get reported as "buttons do nothing").
2. **BEAT SYNC / Pro DJ Link:** a shared `SeqClock` driven by the master deck's BPM and beatgrid phase (the same anchor maths as `runEfx`), Pro DJ Link remote master, MIDI clock in, or internal. BEAT vs BAR sync per p20. BEAT SYNC MASTER lets the DJS lead the decks. Look-ahead scheduling (100 ms window), sample-accurate in the worklet.
3. **MIDI:** every control gets `midiHandle` (scope `djs`); MIDI MAP actions `djs.*` in `core/midi-map.js`; note/clock in/out through the DJM I/O port like the EFX.
4. **MY SETTINGS / cloud:** `cdj:djs1000` browser store plus a `djs1000` key in the cloud MY SETTINGS blob (the efxPersist pattern) and in the settings file. Projects as versioned JSON; user samples in IndexedDB (optional R2 later). Generated sounds are stored as recipes.
5. **Mobile:** add `'djs'` to `ORDER` in `ui/mobile.js` with a "PADS" view-switch button. Portrait: 4×4 pads, transport, strip and a compact screen; landscape: the full face.
6. **Sounds:** on-device synthesis only (kick/snare/hat/clap/perc/bass/stab/FX recipes → AudioBuffers at load). No Loopmasters, Splice or Pioneer content.
7. **Art:** an original DOM/CSS face in the photo's layout (screen top centre, 6 knobs, mode row, 4×4 pads, strip left, tempo right, step keys bottom). "DJS-1000" text, no Pioneer logo.
8. **Placement:** the RMX executor's branch puts the RMX under the mixer in `.rig-centre`, so place the DJS as its own block (e.g. a row below the rig, or a 4th column) to avoid a conflict; coordinate with `app.js` edits.
9. **Tests:** real mouse + touch at element coordinates (`page.mouse.click(x, y)` / `touchscreen.tap`), plus an `elementFromPoint` check that every control is the top hit (no overlay/wallpaper capture), in Chromium + WebKit at the 6 standard sizes (as in `e2e_efx1000.py`), plus node unit tests for the clock/sequencer.

# Effort
| Stage | Scope | Effort |
|---|---|---|
| S1 core (first version) | Pad engine + SeqClock, 16 pads/4 modes, 16 tracks, patterns/scenes/step keys, transport, tempo/nudge, BEAT SYNC + Pro DJ Link, DJM channel + EFX, basic screen, generated kit, MIDI MAP, MY SETTINGS, mobile tab, e2e | **4–5 d** |
| S2 | TRACK MENU: sample player, envelope, LFO, insert FX, choke, mixer | 2–3 d |
| S3 | Live sampling, slicing/hot slice, render audio | 2 d |
| S4 | Performance FX + touch strip USER modes, scene manager, project files, MIDI tracks/clock out, UTILITY | 2–3 d |
| **Full** | | **about 10–13 d** |

# Overlap with the held Maschine MK2 plan (`maschine-mk2-manual-gap.md`)
Shared parts:
- `pad-engine.js` + `pad-processor.js`: voices, velocity, choke, envelopes, sampler, slicing
- `SeqClock`: sync to deck/link/MIDI/internal, look-ahead
- the step/pattern/scene data model (DJS 16 tracks × patterns × scenes, close to Maschine groups/patterns/scenes)
- the generated-sound kit library
- the sampling taps and slicer
- insert FX DSP (filter, delay, compressor, distortion, flanger/phaser)
- the DJM channel strip, MIDI MAP glue, MY SETTINGS/cloud project storage, the mobile pads tab component and the e2e harness

What stays unit-specific: the panel art, mode logic, displays and the MK2 learn wizard.
Savings: the Maschine plan's 17–21 d drops to about **10–12 d** if built after the DJS (about 7–9 d saved). Built together: about 20–24 d total versus about 28–34 d separately.

# Risks
1. Engine refactor: channels are deck-bound today, and that conflicts with the rewrite S4–S7 and the RMX branch in `engine.js`/`app.js`.
2. The EFX click-capture lesson: the wallpaper and zoom/pan layers need coordinate-level tests.
3. Safari has no Web MIDI; iOS latency is higher.
4. Trade dress: original art and no logo, but the name "DJS-1000" is the maker's model name, which the owner asked for. Flag the trademark risk.
5. CPU with decks + EFX + 16 tracks on phones.
6. Before deploying, wait for the EFX button fix to go live, deploy from a clean tree up to date with origin/main, and use the next free tag with a rollback.

## Actual stage status — Codex, 2026-10-21

Implemented: original shared pad/clock engine; sixteen tracks/pads; five pad modes with equal slices; sample crop, envelope, pitch, pan, volume and choke; lazy 16×16 scene/pattern storage, 1–64 steps, realtime record/undo, queued pattern change; project files with local PCM; CH3 LINE strip including EQ, colour FX, cue, crossfader, beat FX and insert send; deck beat-phase follower; MIDI clock output; local autosave; metadata-only MY SETTINGS; original responsive panel and MIDI MAP handles. The repeat strip follows manual p13 (1, 1/2, 1/4, 1/8 beat), correcting the original plan's 1/32 target.

Validation: model/PCM tests; real pointer/touch six-size UI matrix in Chromium and WebKit; generated WAV import/export/reload and master/channel/cue/send/IGNITE-return measurements in both engines. No physical MIDI device validation.

Pending for the full build: local rig master takeover; external MIDI clock input and complete MIDI track UI; Through tracks/capture; performance and per-track insert FX/LFO; USER strip assignments; full scene manager; live sampling/render; tempo range/slider/reset; hardware bank browsing. Model fields without a working UI/audio path are not counted as delivered. The target table's original totals must not be reported as actual completion. No copyrighted sample library is included.

### Expanded sampler development checkpoint (not deployed)
Original code now has native advanced dialogs and working realtime paths for per-track insert DSP/LFO, performance effects, USER assignments, Through routing, live local capture, scene copy/track management, tempo ranges, full MIDI chord/CC queue/input, and offline stereo PCM24 rendering. Source tests pass in Chromium and WebKit at six sizes; THROUGH/filter/capture/WAV export is measured in both. Remaining: rig master takeover, BAR-sync alignment, physical MIDI verification, complete built regression and reconciliation with the newer master-power/gear-workspace release. These changes remain development work and must not be counted as live delivery.

### Follow-up development checkpoint (not deployed)
BAR alignment now works over four beats and preserves a scheduled start between clock polls. A stopped deck no longer overwrites standalone sampler tempo; full-rig effectors follow that sampler BPM while decks are stopped. Recording has separate INPUT, MASTER and internal RESAMPLE taps; temporary taps disconnect after completion, record/save operations are serialized, and captured BPM is retained. Source six-size Chromium/WebKit controls, measured master/internal captures and isolated standalone/effect tempo checks pass. Physical MIDI and local deck-master takeover still need the rig rewrite; no hardware-parity or full completion claim.

### Current candidate v0.0.84
The expanded controls are reconciled with master power, private music, hot cues and Arrange Gear. BAR alignment and INPUT/MASTER/RESAMPLE recording pass. All 136 unit entries, production build and six-size native Chromium/WebKit advanced tools pass, including tools opened from the moved sampler panel. Combined built rig/effects regression is in progress. The preceding development checkpoints are historical; their implemented items are no longer pending in this candidate. Remaining full-build gaps include local deck-master takeover, physical MIDI verification, portable hardware bank browsing and exact manufacturer DSP parity. Existing SoundColorFx and MIDI clock dependencies retain their license attribution. Paid cloud storage stays disabled by owner choice.


### Sampler master live v0.0.87 — 2026-10-22
SAMPLER MASTER now drives both loaded decks with SYNC on and the connected effectors. Beat phase comes from the playing sampler clock; pausing retains follower tempo without phase correction. Deck tempo ranges, half/double matching, scratch/bend exemptions and handover to a deck MASTER remain available. This is an original adapter over existing licensed rig/engine APIs, not completion of their strict rewrite. Named local rig presets and final stereo master recording are included. Audio stays local; paid storage stays disabled. All 150 unit entries and the production build pass. Six-size native Chromium/WebKit checks cover sampler master, native deck handover, preset recall and local recording; decoded master/cue separation, silent takes, cold recall and interrupted-recording recovery pass. Existing combined power, layout, sampler, RMX, sync and EFX regressions pass. Released in PR #25 as `live-v78-17ab7f07`, Cloudflare `17ab7f07-b2e8-4483-8b60-d8eb58f61f80`, with v0.0.86 as rollback. CI cannot start because of account billing.
