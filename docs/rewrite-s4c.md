# S4c — hot cues and memory banks

`public/src/core/hotcues.js` is an original implementation written on 2026-10-21 from public behavior and manufacturer control descriptions. The old implementation file was not opened or copied. The compatibility fixture was committed before replacement.

Baseline: release `c576e76` (same hot-cue blob at checkpoint `f0a86b8`), blob `3105c9574cf33e00ee7cfe822b093b9dc173a6fc`. `tests/fixtures/s4/record-hotcues.mjs` executes exports/methods without viewing their source. It records 864 states: all slots and lamps, cue/loop recall, call mode, memory sorting/capacity/near-duplicate timing, import normalization, bank replacement/persistence and deterministic mixed operations. `x20-s4c-cleanroom.test.mjs` compares every state. Invalid-input compatibility is recorded separately from normal control behavior; it is not a recommendation to pass malformed data.

One initial constructor-error probe emitted a stack frame containing an allocation statement before the recorder's catch was added. No implementation file was inspected; the replacement constructor uses explicit validation and `Array.from`. This incidental output is documented rather than claiming that no implementation text ever appeared in a tool result.

Manufacturer references: [CDJ-3000 documentation](https://www.pioneerdj.com/en/support/documents/player/cdj-3000/), [official eight Hot Cue tutorial](https://support.alphatheta.com/en-US/articles/9407671368217?product=4416175863961), and the [current AlphaTheta A–H cue/loop control description](https://downloads.support.alphatheta.com/manuals/dj-players/CDJ-3000X/html/en/000_CDJ-3000X_IM_01_EN_DRI1956-A_en/Hot_Cue_Gate_Cue/Hot_Cue_Gate_Cue.htm?rhtocid=_14). The legacy manual endpoint returned 403. Only the shared eight-slot cue/loop concepts were used from the current reference; no Gate Cue or Smart Cue functionality is introduced.

Validation includes the whole unit suite, XML export compatibility and native held mouse/touch deck tests in Chromium and WebKit at all six required sizes: write A–H, recall while playing and recall a loop. The local test uses a generated sine WAV, never third-party music.

This stage does not rewrite waveform, beatgrid, rig, deck, engine or other remaining modules. It does not establish a zero-derived-source audit. `THIRD-PARTY-NOTICES.md` remains in place.
