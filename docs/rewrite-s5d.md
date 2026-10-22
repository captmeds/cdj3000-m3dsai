# S5d: core/mixer.js clean-room rewrite (included in v0.2.0)

- Method: signature listing only of the old module; behaviour recorded black-box through the public API
  (`tests/fixtures/s5/record-mixer.mjs`, committed before replacement with `mixer-golden.json`, 80 sessions x 40
  ops, and digests for seeds 1-4 x 100 sessions): every constant and exported helper, then randomised Mixer
  sessions covering channels, crossfader, headphones/mono split, mic/talkover, insert, booth, color FX, beat FX
  and LINK CUE, with full state snapshots after every op.
- Further targeted black-box probes (attenuation/talkover snapping of non-finite and halfway inputs, steep
  crossfader float output, phantom lock, insert auto-off when a routed channel is fed from RETURN, link cue deck
  retention, capture state resetting the mic signal) guided the code.
- Control names and ranges follow the Pioneer DJ DJM-A9 / DJM-V10 operating instructions.
- Result: golden recording and all digest seeds match byte-for-byte; seeds 5-12 also compared equal against the
  old module before replacement.
- Disclosure: none beyond the committed recorder and probes; no old source was used as a rewrite template.
- MIT-notice rule: Dinkum header removed from mixer.js in the replacing commit; no Dinkum code remains in
  mixer.js. THIRD-PARTY-NOTICES keeps the Dinkum entry (deck, effects, engine, UI, worklet remain).
