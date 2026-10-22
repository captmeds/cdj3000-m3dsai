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

## Docked library and headphone preview

The workspace and the library list scroll independently. A persistent transport strip keeps both PLAY/PAUSE, held CUE, channel headphone CUE and the crossfader reachable while searching or scrolling. Desktop docks the browser below that strip. Screens up to 1000 px wide or 600 px tall use OPEN LIBRARY / COLLAPSE: opening the drawer replaces the scrolling gear workspace while preserving the transport strip and master bar. Sources are in a native disclosure menu. Keyboard operation of that menu does not trigger deck shortcuts.

PREVIEW uses a separate cancellable local decoder and source into the existing CUE A bus. It never calls the deck loader, seeks a deck, changes its fader/cues/tempo, or connects to the master bus. Apply HEADPHONE SETUP first: a valid separate stereo output route or split mono (CUE left / master right, with a breakout cable), nonzero level and a mix toward CUE are required. Preview follows the existing headphone mix/level; it does not silently change them. The application cannot verify physical cable destinations.

Audition starts at the beginning and lasts up to 30 seconds. The row toggles PREVIEW / STOP (or CANCEL while reading); the global STOP PREVIEW remains outside the scrolling list. File reads/decodes are serialized and generation checked, so canceled or superseded work cannot play later. One decoded file is cached; file size is limited to 64 MiB and retained PCM to 128 MiB. Larger files can still use normal deck loading. No audition audio is uploaded or persisted.

Closing the library, leaving Performance, loading a track, route/device changes, suspension, losing page focus/visibility, and MASTER OFF stop audition. The full rig remains available. Automated checks exercise real local WAV files and native mouse/touch/keyboard, cancellation after a delayed real decode, running-deck continuity and measured preview-tone isolation at CUE, split left/right and the final master/recording tap. Device-change injection and output-selection fixtures are not physical hardware verification.

Dock/preview validation on 2026-10-22: 183 unit tests; 14 built WAV browser/viewport cases (seven sizes, Chromium + WebKit); two additional MP3 cases using `LIBRARY_PREVIEW_CODEC=mp3 PERFORMANCE_SIZES='[[390,844]]'`; all 14 existing Performance cases and 18 toolbar cases; existing controlled cue-device and PCM isolation cases in both engines. The WAV matrix includes a long simulated signed-in badge. Master/recording and split-right 997 Hz projection remain below 0.0003 while the CUE preview exceeds 0.03; the running decks and saved model state are preserved. Cancellation is tested after a real decode is delayed but before its result can play.
