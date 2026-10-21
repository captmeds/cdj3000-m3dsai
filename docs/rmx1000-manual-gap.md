# RMX-1000 browser adaptation — actual gap status

Reference: RMX-1000 Operating Instructions, English p5–25; prior executor's original model/DSP/panel on `wip/rmx1000`. Official manual entry: https://support.pioneerdj.com/hc/en-us/articles/4404659858201 . No factory audio, manufacturer artwork or software is shipped. The current support portal blocked automated PDF retrieval; this integration uses the existing manual-derived WIP and its page-cited behavior tests.

| Area | Status and browser behavior |
| --- | --- |
| Levels and FX SOURCE, p10/12 | Adapted: original gain laws, mono/stereo processing, independent INPUT and X-PAD sources, meters |
| AUTO/TAP/NUDGE/QUANTIZE, p10–11 | Adapted: rig/deck/link BPM, beat anchor and original nudge amounts; no separate hardware BPM detector |
| SCENE FX, p11/15–16 | Adapted: ten original DSP types, depth and two sub parameters; second press deselects |
| ISOLATE FX, p12/16–17 | Adapted: four types and low/mid/high controls |
| X-PAD, p12–13/17 | Adapted: five beat divisions, generated drums, input roll, pitch, HOLD and four-beat overdub/mute/delete |
| BANK, p13 | Adapted: four banks × four mono local files, capped/truncated to sixteen seconds per bank. Portable/local bank persistence is implemented in the v0.0.86 candidate below |
| RELEASE, p14/17 | Adapted: original vinyl brake, echo and reverse-buffer spin; reset of FX when released |
| MIDI, p21–23 | Adapted: documented note/CC transmission and channel/button/out setup; generic MIDI MAP input. No physical device validation |
| FX LOOP | Browser extra: EFX→RMX, RMX→EFX, RMX only or EFX only; IGNITE follows the selected chain. Visible INSERT/RETURN hint |
| Settings | Control preferences in browser/cloud/MY SETTINGS; no bank audio in cloud or settings file |
| Mobile/accessibility | Verified at all six sizes in Chromium and WebKit, with real held mouse/native touch, bounds and hit checks. Loop audio is measured through every order change. Native labels and keyboard operation added to knobs, X-PAD and release lever |

Original DSP approximates the functions and is not claimed bit-identical to the hardware. Physical SD/USB, firmware, remixbox and plugin host integration are held. The remaining third-party MIT notice stays in place for unrelated derived modules.

## Portable bank candidate (not deployed)
Local bank PCM now saves to IndexedDB and restores after reload. BANK FILES exports/imports one selected four-slot bank using the original `.m3bank.json` browser format. Import validates mono PCM, matching sample rates and the 16-second bank budget before replacement. No bank audio enters cloud settings. Source and production native six-size import/export/exact PCM/reload pass in Chromium/WebKit; restored audio is measured on the mixer return in both. Pitch/duration are preserved across device rates and invalid files leave the existing bank intact. Original RMX and return-loop regression passes. SD/remixbox formats and physical MIDI are still held/unverified.
