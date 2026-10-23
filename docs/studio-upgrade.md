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

## v0.4.0 release verification

Deployed on 2026-10-24 WIB to both domains at 100%: `6494de37-c700-470a-9a2b-021237841471`. Source `10b4dd3`, frozen build `10b4dd32-mvlc28sw`,236 asset hashes. Rollback: v0.3.4 / `e55844e8-acb6-4589-8555-7abacce32e83`. Keep the frozen artifact; subsequent commits change tests/documentation only.

- 317 Node tests pass, zero skips. Production build and strict keep-vars dry run pass.
- 54 final-package native Chromium/WebKit scenarios pass: authenticated local B2B (2), grid gestures/prepared recovery (4), first-mix guide (4), toolbar (18), recovery/MIDI/tracklist (12), Performance (4), Moments (4), cold audio (6). Toolbar cases cover nine viewport sizes and all workspace switches. Session cases cover six sizes and reload/reconnected original files, corrected key/pitch/main cue, queue/filter, FX editors, branding, paused transports and detached old MIDI inputs.
- Actual full 30-second export decodes to 720×1280 / 30.047333 seconds. Short exports include master tone with cue-only tone below 0.000004 against the 0.001 test limit.
- Earlier packaged suites passed sync14 real PCM,rig/recording12,cue2,preparation12,Performance14 and library14. Final Performance/library/audio bytes are unchanged from their preceding candidate; new session and multiplayer modules receive the final targeted coverage above. Earlier failures are retained: negative grid validation fixed, obsolete/duplicate toolbar/control selectors corrected, and WebKit lost-click traced to status refresh replacing pressed text nodes. A forced mid-press refresh now passes without losing the claim.
- After deployment both hostnames returned health/login/notices200 and unsigned app302; notices match the frozen UTF8 file byte for byte. No authenticated production playback or physical-device claim.

Evidence is under the projectless workspace `work/rewrite/studio-v040/`: `final-package/` contains the frozen manifest,unit/build/dry-run/deploy/public checks and release receipt; final guide cases are in `final-package-remaining/`,and final toolbar/recovery/Performance/Moments/cold cases in `final-package-remainder2/`. Initial failures remain alongside them and are not counted as passing attempts.

Hosted GitHub CI did not start job steps because account payments/spending limits block execution. It is not green. Physical headphones/MIDI and cross-internet WebRTC remain unverified; local rooms selected the existing host-playback fallback and passed ownership/controls/reconnect tests.
