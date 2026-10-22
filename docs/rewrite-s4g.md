# S4g — original tempo and beat-grid estimation

`public/src/core/tempo-grid.js` replaces every remaining declaration in `core/beatgrid.js`
(`estimateTempo`, `tempoFromEnvelope`, `estimateGridOffset`, `refineGrid`, `detectGrid`,
`GridStream`, `gridFromParts`, `combRefine`, `gridFromEnvelopes`). `beatgrid.js` is now a
re-export entry point only, so its Dinkum MIT header was removed in the same commit.
`THIRD-PARTY-NOTICES.md` is unchanged because other Dinkum-derived modules remain.

## Clean-room method
The previous bodies were not opened or printed. Acorn listed declaration names and line counts;
the contract came from call sites in `audio/library.js` (arguments, `start`, `need()`, `push()`,
`part()` → `{coarse, fine}`, `finish()`) and black-box result fields
(`bpm, offset, confidence, onsetCount, gridDeviation, beats`). Only the original M3DS
`onset-envelope.js` (S4f) is reused.

## Algorithm (original)
1. Coarse onset envelope (hop ≈ 11.6 ms), detrended with a ±0.5 s moving mean.
2. Normalised autocorrelation; every 0.25 BPM in 70–180 is scored
   `A(L) + ½A(2L) + ¼A(4L) − ½A(L/2)`. The half-period penalty chooses 150 over 75 when beats
   fall at 150 BPM.
3. Fine envelope (hop/4): a phase-coherent Fourier comb is maximised in three passes
   (±1.5 at 0.02, ±0.03 at 0.002, ±0.003 at 0.0002 BPM). The result is snapped to an integer
   within 0.015 BPM, otherwise rounded to 0.01.
4. First beat = comb phase, corrected by the median residual of onset half-rise times. A window
   shift of `2 × fineHop − 2.7 ms` is applied. The 2.7 ms allowance was calibrated between soft
   (60 /s decay) and sharp (300 /s) synthetic kicks. An offset within 5 ms before the start is
   reported as a small negative offset.
5. `confidence` = coarse autocorrelation at the chosen lag. `beats` / `gridDeviation` count the
   onset rises within min(50 ms, period/8) of a grid line.

## Behaviour change (intended)
Outputs are not identical to the previous build. The 29 recorded tempo/grid cases in
`onset-golden.json` and the S3 library recording are now checked against synthetic ground
truth, not the old outputs:
- The x26 tempo/grid cases require BPM within 0.011 and first beat within 2 ms (4 ms at 8 kHz).
- The pre-S4g library recording is kept as `tests/fixtures/s3/library-pre-s4g-golden.json`.
  x17 asserts that only grid fields differ from it. Waveform hashes, blocks, keys and segment
  ends are identical.
- The new `x27` test covers 96 cases: 3 sample rates × 8 tempos (72–178, including fractional)
  × 2 offsets × 2 attack shapes. Each must give BPM within 0.011 and first beat within 1 ms. It
  also checks that segmented merge equals whole-file analysis, and that silence is rejected.

The previous estimator failed these synthetic checks:
- It returned half tempo for 150 and 170 BPM.
- It returned ~191 BPM at 55/60 BPM.
- It placed the 8 kHz 90 BPM first beat 41 ms early.

These are software checks on synthetic audio. No listening or hardware verification was done.
