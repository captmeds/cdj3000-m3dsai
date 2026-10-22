# Performance workspace

PERFORMANCE opens an original responsive interface over the existing decks, mixer and audio graph. FULL RIG returns to the current rig without loading tracks, stopping transport, resetting controls, or applying a preset. Choosing an individual hardware view or ARRANGE GEAR also leaves Performance first. A new session starts in Full Rig; subsequent reloads restore the chosen view without starting playback.

Full Rig uses the screen width for large Deck 1 / Mixer / Deck 2 across the top, with EFX-1000, RMX-1000, sampler and IGNITE centered below the mixer in a real vertical scroll region. Phones stack Deck 1, Deck 2, mixer and the other units vertically at screen width. Wheel, native touch on bare hardware background and a keyboard-focused hardware region scroll the stack. Jog wheels, sliders and knobs keep their own gestures. Compact hardware navigation scrolls horizontally; the complete set of views remains reachable.

A fixed Full Rig strip above the master bar keeps both decks' PLAY/PAUSE, held CUE, headphone cue and the crossfader accessible at every scroll position. DECKS ↑ returns to the top. These controls use the existing live deck/panel/mixer APIs, follow channel remapping and reflect shared playback state. CUE releases on pointer release/cancel/lost capture, key release, focus loss, blur/visibility, view changes and MASTER OFF. The strip hides in Performance and Arrange Gear; their existing controls remain available. Power-off disables audio controls without waking the graph. Rendering uses the existing application frame.

Full Rig, Performance mixer and quick-strip crossfaders all expose the mixer's complete signed range: −1 is full A, 0 is center, +1 is full B. Native Home/End reach the actual endpoints. This corrects the former 0–1 Performance slider range; the mixer law and DSP are unchanged.

Individual hardware tabs still frame the whole selected unit above the playback/master bars and retain zoom/pan gestures. Full Rig uses native scrolling instead of fitting all equipment into one screen. Entering/leaving views preserves tracks, routing and running playback. ARRANGE GEAR and RESET LAYOUT retain a decks/mixer row and centered auxiliary stack; saved custom coordinates/sizes remain intact until reset.

Hardware framing includes the mixer's CSS scale and the full height of wrapping fixed bars, including footer size changes. Arrange Gear applies its own size scale once, so the mixer artwork fits its card without cropping.

Desktop has two stacked beat waveforms, Deck 1 / mixer / Deck 2, a collapsible Beat FX section and a searchable track browser. Smaller tablets put the mixer below the decks. Phones stack the sections and offer sticky Deck 1 / Mixer / Deck 2 / Tracks jump buttons. On phones the performance header and master bar show the common actions; the complete toolbar and connection/preset controls are available in FULL RIG.

ADD MUSIC lists local file handles without decoding, playing or uploading them. Search title or artist and choose LOAD 1 / LOAD 2. File handles last for the page session, including switching views. Their recalled metadata requires an explicit file reconnect after reload; use PREP LIBRARY for persistent local audio preparation. Media rows already read into the rig also appear. Existing load lock and decode errors remain visible, and a refused/failed load preserves the current track. PREP LIBRARY and MY MUSIC open their existing interfaces.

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

Audition starts at the beginning and lasts up to 30 seconds; the waveform scrubber can start a new audition elsewhere in the file. The row toggles PREVIEW / STOP (or CANCEL while reading); the global STOP PREVIEW remains outside the scrolling list. File reads/decodes are serialized and generation checked, so canceled or superseded work cannot play later. One decoded file is cached; file size is limited to 64 MiB and retained PCM to 128 MiB. Larger files can still use normal deck loading. No audition audio is uploaded or persisted.

Closing the library, leaving Performance, loading a track, route/device changes, suspension, losing page focus/visibility, and MASTER OFF stop audition. The full rig remains available. Automated checks exercise real local WAV files and native mouse/touch/keyboard, cancellation after a delayed real decode, running-deck continuity and measured preview-tone isolation at CUE, split left/right and the final master/recording tap. Device-change injection and output-selection fixtures are not physical hardware verification.

Dock/preview validation on 2026-10-22: 183 unit tests; 14 built WAV browser/viewport cases (seven sizes, Chromium + WebKit); two additional MP3 cases using `LIBRARY_PREVIEW_CODEC=mp3 PERFORMANCE_SIZES='[[390,844]]'`; all 14 existing Performance cases and 18 toolbar cases; existing controlled cue-device and PCM isolation cases in both engines. The WAV matrix includes a long simulated signed-in badge. Master/recording and split-right 997 Hz projection remain below 0.0003 while the CUE preview exceeds 0.03; the running decks and saved model state are preserved. Cancellation is tested after a real decode is delayed but before its result can play.

## Set preparation in the dock

TRACKS now includes records from the existing browser-local PreparationLibrary. BPM, Camelot key, title/artist and saved cue/loop counts use those records, including manual corrections. PREP LIBRARY remains the analysis/correction/cue editor through SOURCES. Preparing audio still uses the existing 100 MB local cache; this change adds no cloud upload, storage plan or analysis algorithm. Prepared loads apply the existing corrected grid, key and named cue/loop slots. Loaded-on-deck labels reflect the current tracks.

FILTERS combines title/artist search, inclusive minimum/maximum BPM and exact key. Unknown values are omitted only when their corresponding filter is active. Title/BPM/key sorting applies to Tracks. RESET FILTERS clears all filters. Up Next has its own explicit order and always shows every queued item, independent of filters. Add with ＋ NEXT, reorder with the labeled earlier/later buttons, or REMOVE. Each track identity appears at most once in the queue; distinct local files can share a filename. A successful deck load consumes that queued entry. Refused, canceled or failed loads retain it and the current deck.

While preview plays, its waveform and native range slider seek only the independent CUE source. Native touch, pointer and arrow-key seeking recreate that source from the cached decoded buffer without seeking a deck or reconnecting to master. Each seek auditions up to 30 seconds from the chosen position, clamped within the file. The prior CUE route checks, memory limits and cancellation/power protections still apply. Preview is stopped rather than resumed after a reload.

`djpro3000:performance-set:v1` stores up to 500 track metadata descriptors, queue IDs, query/BPM/key/sort filters, selected Tracks/Up Next tab, preferred Performance/Full Rig view and separate compact/wide drawer preferences in localStorage. It excludes PCM, File handles, deck positions, playing state and output routing. Recall never loads a deck, starts audio, opens device permissions, or enumerates devices. Prepared audio is available through its existing IndexedDB cache. Loose files appear as RECONNECT AUDIO after reload until explicitly re-added with matching name, byte size and last-modified timestamp. Metadata matching is a reconnect convenience, not a content hash. Identical descriptors reconnect one distinct row per selected File; no automatic audio is opened. Missing/removed preparation records stay unavailable in the queue. Browser storage denial/quota failure leaves the current set usable and displays a recall warning. Clearing site data removes the set.

`tests/x34-set-session.test.mjs` covers filters, unknown metadata, duplicate names, queue order/boundaries, versioned metadata-only recall, malformed storage and storage failure. `tests/x33-library-preview.test.mjs` additionally covers cached seek, position/bounds and routing invalidation. `tests/e2e_set_preparation.py` uses known prepared metadata plus genuine local WAVs; it tests combined filters, queue controls, failure retention, prepared grid/cue loading, running-deck preservation, native scrubbing with a changed test tone on CUE only, view switching, explicit file reconnection, and reload with no autoplay/device enumeration. Its default matrix is seven sizes in Chromium and WebKit. Prepared metadata/device selections are fixtures; this suite does not revalidate analysis accuracy or physical cable routing. Existing preparation, performance and CUE signal suites remain separate regressions.

Validated on 2026-10-23: 190 Node tests and production build; 14 built set-preparation cases across seven viewports in both engines; 14 existing Performance cases; seven Chromium plus seven separately run WebKit dock/preview cases. Four additional desktop/phone cases cover editor refresh, duplicate files, filter keyboard/focus and rendered names/ARIA references. The set-preparation matrix includes native editor corrections reflected in the dock and a later-file 1403 Hz tone measured on CUE but excluded from the final master/recording tap. One combined regression runner stalled after Chromium checks (runner cause unconfirmed); separate WebKit completion is recorded rather than treating that run as complete. These remain browser-emulation checks, with no physical-hardware or production validation claim.

## Phase, nudge, beat jump and named pads

Each deck shows a signed GRID PHASE reading against the selected tempo master. The current deck master is labeled REFERENCE; sampler-master takeover instead compares both decks with the existing SamplerMaster clock. The view reads the rig's existing phase correction, including sync factor/audio lead, and adapts the sampler adapter's audible-seconds sign when it leads. The bar spans the nearest ±0.5 beat and shows ahead/behind, paused, missing-reference and estimated-grid states. Aligned means within 0.02 beat. Only a running pair with verified grids receives the aligned color. This is beatgrid guidance, not phrase detection, independent audio analysis or physical output-latency measurement.

Hold NUDGE −/+ for a gentle outer-jog bend (about ±4% with the existing transport). One jog turn starts the bend; zero-turn refreshes before each model frame maintain it without accumulating. The tempo fader remains unchanged. Existing outer-jog behavior releases Beat Sync. Pointer capture, key release, blur/visibility, workspace hiding, view changes and MASTER OFF release the hold. Pause, track replacement, unavailable audio or a hardware jog touch cancels it. Opposite held directions neutralize; releasing one resumes the remaining held direction. Physical jog touch retains its own release. There is no second transport, timer or animation loop.

BEAT JUMP offers the existing 0.5/1/2/4/8/16/32/64 source-beat sizes. Backward/forward calls the existing boundary-clamped, loop-aware deck jump; paused transport stays paused, while active loops travel with the jump. Named pads retain the existing set/held recall behavior and show slot letter, saved name, accent color, time and CUE/LOOP type. LOOP ON appears only when the saved loop matches the current loop bounds; moving that loop changes the indication. Names use text nodes and canvas text, and colors are validated before entering CSS. Pad descriptions expose full names/times to screen readers. Existing fixed transport remains outside the scrolling deck workspace and dock.

Run `tests/e2e_performance_tools.py` with Playwright 1.58.0 and APP_URL. It uses genuine 120-second WAVs and controlled beatgrids/cue metadata, native held mouse/key input, touch jumps/pads and a Chromium touch-hold/move/cancel case. It checks phase states/master changes/sampler takeover, estimated grids, actual nudge frequency at master, sync release, cancellation, source-beat sizes and bounds, moving loops, literal cue names/colors, power/view safety and persistent-control hit targets. The default matrix is seven sizes in Chromium/WebKit. `TOOLS_ARTIFACT_DIR` sets its evidence path. `tests/x35-performance-tools.test.mjs` uses the real rig/deck adapters for held-rate stability, phase sign/wrap/factor/latency/sampler, cancellation and cue-pad state. Physical devices remain a separate listening/touch validation.

On compact Performance screens the account badge and duplicate MY MUSIC / PREP LIBRARY / HEADPHONE SETUP toolbar buttons are hidden so long signed-in labels cannot collapse the scrollable deck region below the size of a held target. Music/headphone shortcuts remain in SOURCES, Arrange Gear remains visible, and Full Rig restores the complete toolbar/account badge. The native tools matrix includes a long signed-in label at all seven sizes.

Validation on 2026-10-23: 199 Node tests and production build; 14 full native tools cases at seven Chromium/WebKit sizes with long signed-in labels; 14 existing Performance and 14 set-preparation cases; 14 focused loop-highlight cases (seven Chromium and seven separately run WebKit); two final full-workflow cleanup smoke cases. The audio probe measures the nudged 220 Hz source at 228.8 Hz while the other deck remains at 330 Hz. Active saved loops no longer incorrectly light a previously selected 4/8-beat auto-loop button. One focused runner stalled during browser teardown after Chromium; separate WebKit completion and explicit audio-cleanup smoke results are recorded. Local browser emulation does not establish physical hardware or production behavior.

Default Full Rig validation: 14 built native layout workflows across seven Chromium/WebKit sizes check centered order, card artwork bounds, custom-layout persistence/reset, live power and all hardware views above fixed bars. Four built Performance workflows at 320x568/1440x900 preserve real WAV playback through view changes; six built sampler workflows cover portrait/landscape phones and desktop in both engines. 199 Node tests and the production build pass. These are local browser/emulation checks; physical devices and authenticated production remain unverified.

Scrollable Full Rig and signed crossfader validation: 14 native scrolling/transport workflows and 14 existing Performance workflows at seven Chromium/WebKit sizes, plus four preview/quick-crossfader cases at phone/desktop sizes, pass on build a2bf99e. The layout candidate also passes all 14 gear, 18 toolbar and 18 EFX regression cases. These include real WAV playback, native pointer/touch/keyboard, lower-stack controls, full A/center/B and view/rotation/power transitions. 199 Node tests pass. Earlier intermediate browser cleanup stalls are excluded from completed runs; subsequent reruns completed.

### Performance FX bank

Four named, editable pads share the existing mixer Beat FX slot. Defaults are Echo
Out, Filter Sweep, Beat Roll and Reverb Wash. These are named effect presets;
Echo Out does not automatically fade or stop a deck. Each pad stores a name,
effect, beat/size, deck/master target, amount and HOLD/LATCH mode in the existing
browser-local set session. Changes do not upload audio or engage an effect.
Recall never restores the active pad or starts playback.

HOLD engages on native pointer/key down and releases on up, cancel, lost capture
or focus. LATCH toggles on each press. Starting another pad replaces the shared
slot. Deck targets resolve the deck's current mixer channel at activation. Changing the deck mapping releases a bank-owned effect before the old
channel can affect a different deck. The pad caption shows that channel; the live status reports the actual effect and
routing. Hardware parameter edits relinquish pad ownership, so releasing an old
pad cannot switch off a subsequently edited effect. RESET FX turns off both
Beat FX activation paths (button and X-pad), including a hardware-owned effect;
existing DSP tails can decay normally. It does not clear delay buffers or stop
any deck. Leaving the workspace, hiding its compact drawer, blur, suspension and
MASTER OFF release bank-owned effects. Full Rig and the persistent transport
strip remain available. Compact section navigation now includes FX.

Validation uses `tests/e2e_performance_fx.py` for seven desktop/mobile viewport
sizes in Chromium and WebKit: held pointer/keyboard, touch latch/reset,
assignment edits and recall, mapped targeting, external ownership, power/view
cleanup and persistent headphone controls. Existing real-WAV Performance tests
cover transport and view-switching regressions. These are local browser checks,
not physical phone, headphone hardware or authenticated production evidence.

### Mix Moments

Mix Moments keeps a volatile, stereo 30-second ring of the existing final
`masterFormat` recording tap. An original AudioWorklet transfers small PCM blocks
to a bounded main-thread ring; taking a 30-second copy never runs on the audio
render thread. Epoch checks discard queued blocks after power/suspension clears. At most eight
small PCM blocks wait for the UI; an overrun resets the retained window instead
of stitching discontinuous audio into a clip. It excludes headphone
CUE, never resumes the rig or enumerates devices, and starts only when the
existing master context is running. The persistent SAVE 30s action snapshots
whatever has accumulated (at least half a second), reveals the editor and leaves
the ring running. A saved moment replaces the previous in-memory clip; audio is
not persisted or uploaded. Suspension / MASTER OFF clears the retrospective
buffer; a saved clip survives until discarded or the tab is reloaded.

The workspace editor offers native trim sliders (minimum 0.25 s), bounded DJ
name/title and three accent colors. Branding alone recalls with the local set
session. The 9:16 canvas uses the recorded master envelope and bounded, sampled
deck/FX state; it is a visualizer, not a screen recording. PREVIEW CLIP is muted
by default; optional audio requires the same explicitly applied headphone route
as library audition and connects only to CUE. Starting it stops library audition.
The exported video has native playback controls and starts muted; unmuting those
controls follows the browser's media output rather than the CUE adapter. Video
keyboard events cannot trigger deck keyboard shortcuts.

Export creates a real 720x1280, 24 fps MP4 where supported, otherwise WebM, using
canvas capture and MediaRecorder. It runs for approximately the trim duration on
an independent silent encoding context, with recorded PCM connected only to its
MediaStreamDestination. It neither records the live microphone/screen nor feeds
encoded audio back to the master or headphones. The live decks remain usable.
Progress and cancellation are available; hiding the tab, leaving Performance or
powering off cancels an export. Completed videos remain available for download
when the rig is off. An edit invalidates the old export. All media tracks,
encoder contexts, timers and object URLs are released on cancel/replace/discard
or unload. The ring supports 8–96 kHz, one saved clip and one export are retained,
and encoded output is capped at 64 MiB. Existing full-mix recording is separate.

SHARE VIDEO checks file sharing support only on an explicit click and hands the
file to the native share sheet. Unsupported file sharing downloads the same file
instead. Canceling a share retains the video; nothing is posted automatically.
Native share-sheet delivery is covered by a controlled browser fixture, not a
physical-device or social-platform publishing claim.

API references: [canvas capture](https://developer.mozilla.org/en-US/docs/Web/API/HTMLCanvasElement/captureStream),
[MediaRecorder capabilities](https://developer.mozilla.org/en-US/docs/Web/API/MediaRecorder/isTypeSupported_static),
and [Web Share](https://developer.mozilla.org/en-US/docs/Web/API/Navigator/share).
