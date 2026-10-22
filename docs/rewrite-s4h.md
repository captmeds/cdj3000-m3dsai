# S4h — original player rig (`core/rig.js`)

`public/src/core/rig.js` (MASTER, BEAT SYNC, phase lock, fader start, BEAT FX / MULTI I/O
tempo sources, deck-to-channel patch) is original M3DS AI code written on 2026-10-22.

## Method (clean room)

- The old file's declaration names and parameter lists were listed with acorn (signatures only).
- Its behaviour was observed as a black box: real `Deck`/`Mixer` instances wrapped in logging
  proxies (which members a call reads, writes or invokes), plus targeted input/output probes.
- `tests/fixtures/s4/record-rig.mjs` recorded, from the old module and before replacement:
  360 random 18-step scenarios with full deck/mixer state after each step, a `syncTarget` table
  (2,380 rows), and targeted edges (output-latency offsets, half-beat ties, snap thresholds,
  end-of-track alignment, FADER/CROSS FADER START combinations, MASTER succession, CF.A/CF.B and
  MASTER sources). `rig-digests.json` holds per-case digests for 6 seeds x 1,500 x 40-step runs.
- The new module was written from the CDJ-3000/DJM operating descriptions and those
  observations, then corrected against the recordings until all of them match exactly.
  An additional 14 seeds x 1,500 x 40-step runs were compared state-for-state before replacement.
- One accidental exposure: a `rg` command meant to find external uses of `UNMEASURED` printed four
  lines of the old file (a comment, and three one-line statements naming UNMEASURED). Nothing was
  copied; the behaviour they describe was also visible from the black-box recordings.

## MIT notice

The new file carries only the M3DS AI header. The old `rig.js` "Portions (c) Dinkum" header goes
with the old code in this change. No Dinkum-derived code remains in `rig.js`. The Dinkum entry in
THIRD-PARTY-NOTICES.md stays because deck, mixer, fx, effects, engine, midi, settings, UI and the
deck worklet are still derived (S5–S7).

These are software checks only; no hardware or MIDI verification was done.
