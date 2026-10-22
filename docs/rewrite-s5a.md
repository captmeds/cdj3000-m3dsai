# S5a: core/midi.js clean-room rewrite (v0.0.99)

- Method: signature listing only (names, parameters, byte sizes) of the old module; no bodies read or printed.
  Behaviour was recorded black-box through the public API (`tests/fixtures/s5/record-midi.mjs`, committed
  before replacement as `midi-golden.json`): all constants, beat loop/jump lookups, MidiSettings edge cases,
  every MidiOut control x value x port kind x settings set, and 60 randomised PlayerMidi sessions on a real Deck.
- Table data (message numbers, rows, pages) is factual data from the public Pioneer DJ MIDI Message Lists and was
  regenerated from the recorded constants. The free-text `unsourced`/`note` remarks and MIDI_UNSOURCED list are
  newly written; the recorder compares only their presence.
- The new module was iterated against the golden until every section matched exactly
  (`tests/x29-s5a-midi.test.mjs`).
- MIT-notice rule: the Dinkum header was removed from midi.js in the replacing commit; no Dinkum code remains in
  the file. THIRD-PARTY-NOTICES keeps the Dinkum entry (deck, mixer, fx, effects, engine, settings, UI, worklet remain).
- No physical MIDI hardware verification is claimed.
