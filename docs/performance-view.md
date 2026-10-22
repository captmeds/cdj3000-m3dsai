# Performance workspace

PERFORMANCE opens an original responsive interface over the existing decks, mixer and audio graph. FULL RIG returns to the current rig without loading tracks, stopping transport, resetting controls, or applying a preset. Choosing an individual hardware view or ARRANGE GEAR also leaves Performance first. The existing full rig remains the startup view.

Desktop has two stacked beat waveforms, Deck 1 / mixer / Deck 2, a collapsible Beat FX section and a searchable track browser. Smaller tablets put the mixer below the decks. Phones stack the sections and offer sticky Deck 1 / Mixer / Deck 2 / Tracks jump buttons. On phones the performance header and master bar show the common actions; the complete toolbar and connection/preset controls are available in FULL RIG.

ADD MUSIC lists local file handles without decoding, playing or uploading them. Search title or artist and choose LOAD 1 / LOAD 2. File handles added here last for the page session, including switching views; use PREP LIBRARY for persistent local preparation. Media rows already read into the rig also appear. Existing load lock and decode errors remain visible, and a refused/failed load preserves the current track. PREP LIBRARY and MY MUSIC open their existing interfaces.

The large controls call the existing public deck and mixer APIs. CUE auditions while held at the cue point; hot cues retain the same set/recall/slip behavior as the full rig. Pointer capture, release/cancel/blur, tab changes and leaving Performance release held actions. The normal keyboard shortcuts work when the page has focus; focused buttons, selects and ranges retain native keyboard operation and Tab navigation. Changing the mixer channel assignment in the rig is reflected by the performance channel strips.

Waveforms use the track's actual waveform data and original beatgrid. Both zoomed rows show eight source beats, with the current position at the same horizontal anchor; they are visual beat comparisons rather than new phrase detection. Overview waveforms, cue markers, active loops, BPM, key, remaining time, meters and limiter state reflect the shared model. No new DSP or tempo analysis is introduced.

The master recorder remains in the existing master bar. Beat FX edits the mixer's existing shared effect type, channel, beat/parameter and level, without changing the external effects loop. MASTER OFF disables deck/mixer/FX actions and file loading. Opening or leaving Performance does not initialize audio or enumerate devices while the rig is off.

## Validation

Run `node --test tests/*.test.mjs` and `npm run build`. Serve `public` or `dist` locally and run `tests/e2e_performance_view.py` with Playwright 1.58.0 using `APP_URL`. It exercises real WAV files, bad-file preservation, both deck loads, search, native held input and keyboard ranges, mixer/cue/loops/sync/FX, running view switches, output meters, power-off preservation and Arrange Gear restoration. Chromium and WebKit each run at 320x568, 390x844, 430x932, 844x390, 820x1180, 1180x820 and 1440x900. `PERFORMANCE_ARTIFACT_DIR` optionally sets the screenshot/result directory. The toolbar visibility suite covers nine sizes from 320x568 to 1920x1080.

Browser automation is local desktop/mobile viewport validation, not a physical phone, audio interface, MIDI controller or authenticated production verification. Release evidence is recorded in HANDOFF.md.

Validated on 2026-10-22: all 172 unit entries; production build; all 14 built Performance cases; 18 built toolbar cases; and all 12 cases each in full-rig power/patch, movable workspace and rig-session presets/recording/reload. The recording regression measures master inclusion and headphone cue exclusion in decoded audio. Production deployment remains unchanged.
