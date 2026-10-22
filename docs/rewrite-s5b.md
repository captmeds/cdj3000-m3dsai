# S5b: core/fx.js clean-room rewrite (v0.1.0)

- Method: signature listing only of the old module; behaviour recorded black-box through the public API
  (`tests/fixtures/s5/record-fx.mjs`, committed before replacement with `fx-golden.json` and 6 extra-seed digests):
  every constant, all parameter-law functions over edge inputs, quantize offsets, noise quality, every SOUND COLOR FX
  type x value x parameter x EQ, and 200 randomised 40-step BeatFx sessions (all getters and own state).
  Further targeted black-box probes (tap window/reset gap, BPM ranges, ladder wrap, X-PAD, store/load) guided the code.
- Effect description strings quote the Pioneer DJ DJM-A9 operating instructions.
- Result: golden sections and all digests match byte-for-byte, plus three further 500-session seeds compared against
  the old module before it was removed.
- Disclosure: one probe call threw inside the old module and Node printed one line of its source in the stack trace
  (an EQ clamp expression). No other old source was read or printed; the rewrite was not based on that line beyond the
  already black-box-observed key name (`high`).
- MIT-notice rule: Dinkum header removed from fx.js in the replacing commit; no Dinkum code remains in fx.js.
  THIRD-PARTY-NOTICES keeps the Dinkum entry (settings, mixer, deck, effects, engine, UI, worklet remain).
