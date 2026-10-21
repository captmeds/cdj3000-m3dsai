# S4e — beat positioning and tap timing

`core/grid-timing.js` is original code for `BeatGrid` and `TapTempo`. Its 432 input/output states were recorded against checkpoint `5534922` (beatgrid blob `c238e5e3d8e87b77b842d3beeaace75b9acce5e0`) and committed before replacement (`3e897a9`). They cover positions and offsets around zero, fractional BPM, beat/bar/phase conversion, snapping, half/double/shift copies, tap windows, jitter, repeated taps, gaps and accepted tempo ranges.

The old class bodies were removed by AST location without printing or inspecting them. `core/beatgrid.js` imports and re-exports the replacement classes so existing callers retain their API. Its onset envelope, audio tempo estimation and other analysis functions remain the previous implementation. This is a partial beatgrid rewrite, not a claim that the entire file is original. No derived-source audit is complete; MIT attribution stays.

The new timing model follows conventional beat duration (`60 / BPM`), four-beat bars, nonnegative snap positions and rolling median tap intervals. All 432 recorded states pass. All 138 combined unit entries, production build, existing track/waveform load goldens and sync precision pass. Native six-size cue recall, expanded sampler and full-rig power/patch checks also pass in Chromium and WebKit.
