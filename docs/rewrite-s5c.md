# S5c: core/settings.js clean-room rewrite (v0.1.1)

- Method: signature listing only of the old module; behaviour recorded black-box through the public API
  (`tests/fixtures/s5/record-settings.mjs`, committed before replacement with `settings-golden.json` and
  digests for seeds 1–4 × 150 sessions): every constant, menu/item helpers, snap/factory laws over edge
  inputs, and randomised MixerSettings sessions (get/set/step, lock, standby advance, sound check,
  snapshot/apply, owner/MY save-load, MIDI attach, store read/write, mixer side effects).
  Further targeted black-box probes (MIDI channel/button when MidiOut.channel is undefined, loadMy raw
  `-INF` returns, range step from factory when get is non-finite, snapshot menu string form) guided the code.
- Setting labels and menu structure follow the Pioneer DJ DJM-A9 operating instructions.
- Result: golden recording and all digest seeds match byte-for-byte against the old module before replacement.
- Disclosure: none beyond the committed recorder and probes; no old source was used as a rewrite template.
- MIT-notice rule: Dinkum header removed from settings.js in the replacing commit; no Dinkum code remains in
  settings.js. THIRD-PARTY-NOTICES keeps the Dinkum entry (mixer, deck, effects, engine, UI, worklet remain).
