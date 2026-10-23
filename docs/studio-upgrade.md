# Studio upgrade — v0.4.0

Scope follows the eight improvements authorized by the owner on 2026-10-24 WIB. Existing preparation, Performance, MIDI, sampler, Moments and recording features are extended rather than duplicated.

| Area | Result | Verification |
| --- | --- | --- |
| Reliable mixing | Retained independently rewritten audio engine; audited sync, jog/cue/loop phase, cue isolation, cold power and complete mix capture | Native PCM sync probe in both engines, cue signal, cold audio and rig-session workflows |
| Preparation | Existing worker analysis/key detection/saved cues plus steady TAP BPM, transient-click grid alignment, immediate BPM/offset preview | Ground-truth analysis units and native preparation workflows |
| Set recovery | Fifteen-second local checkpoints while tracks are loaded; explicit export/import/reconnect; restored positions, grids, corrected keys, pitch/cue settings, set queue, live FX/Moments editors and rig/MIDI/sampler metadata | Native reload, original-file selection, restoration and no-autoplay assertions |
| Controllers | Seven-control device-specific guided mapping; generic starter-map download; existing full per-device MIDI MAP and profile exports; hot-plug rebinding | Native local MIDI input fixture, mapping/reload and actual model control; physical-device validation remains separate |
| Performance | BOOTH FOCUS with larger waveforms/BPM/titles, keeping live deck and mixer controls | Native performance and six-size studio workflows |
| Recording/sharing | Existing final-master audio and vertical Moments exports plus persisted, downloadable automatic tracklists | Native master PCM/recording/project tests, tracklist export and recovery |
| B2B | Invite links/explicit deck claims retained; stable pressed controls during status refresh, closed/stale transport cleanup, heartbeat timeout for unanswered pings (tolerating late background timers), explicit retry and stale-RTC guards | Real authenticated local HTTPS Worker, two-browser WebSockets, forced socket loss/rejoin, ownership, mixer state and audio stream/fallback tests |
| Onboarding | STUDIO first-mix guide, actual runtime status, explicit headphone-listening confirmation tied to saved routing, and starter sequence for an empty pattern | Six-size Chromium/WebKit native input and dialog bounds |

## Recovery and audio behaviour

Checkpoints contain references and metadata, not music or PCM. Reconnect original files by exact name/size/modification date, or use matching prepared audio still cached in this browser. Presets that reference local sampler audio require the corresponding sampler project/bank to be present. No music is uploaded. Imported sessions are validated before recall; missing files prevent recall. A decode/changed-duration failure during recall leaves playback stopped and reports the error. Restore never restarts a deck or sampler.

Automatic checkpoints run at most every 15 seconds and pause while STUDIO is open. Browser eviction or unavailable local storage can prevent saving; export a checkpoint and keep original audio/project files. Autosave failures mark the STUDIO button; manual save reports failures in the dialog. A successful checkpoint clears the error indicator.

Tracklist times describe sustained playing decks routed to the master according to the mixer model, with a one-second debounce. They are not acoustic song recognition or proof of an audible transition. Cue-only decks are excluded. Review the text before publishing. Existing recordings without a tracklist remain recoverable.

MIDI wizard mappings are stored per input name, re-use existing stable control IDs and consume input while learning. Other inputs are ignored during a guided step, repeated messages cannot advance multiple steps, and continuous/button message types are checked. Profiles are programmable generic maps, not claims of physical validation of any branded controller. Existing manufacturer-specific output protocols remain unchanged.

B2B reconnect is explicit. Decks must be claimed again; old ownership and outgoing mixer snapshots are discarded. Host-local playback remains available on loss. A streaming guest's local decks pause before its muted local output is restored. Removed guests are not offered automatic re-entry. Existing server membership and deck authorization remain authoritative.

No production database/schema, subscription/billing policy, paid storage, vendor package or existing licensed deck/mixer artwork change is included. Browser-native synthetic audio/MIDI and local authenticated sessions are separate from physical headphone/controller and cross-internet/NAT verification. Hosted CI is reported separately from local checks.
