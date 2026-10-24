# CDJ-3000 menu audit — 24 October 2026

## Reference and scope

Checked the manufacturer-authored **CDJ-3000 Instruction Manual**, 89 pages, against
the browser application's deck panel. This is the CDJ-3000, not the CDJ-3000X.

- [Official manuals catalogue](https://www.pioneerdj.com/en/support/documents/player/cdj-3000/)
- [Manufacturer PDF mirror used for retrieval verification](https://www.recordcase.de/media/61/e5/f5/1700636234/pioneer-dj-cdj-3000-user-manual.pdf?ts=1700636234)
- A complete cached copy, `/tmp/deck-cdj-manual.pdf`, was read locally because the official
  support endpoints returned HTTP 403 and fresh PDF downloads were slow. Its metadata
  reports 89 pages and a 27 August 2024 modification date. Pages 19, 73 and 79 were rendered
  and visually inspected; text was checked on pages 18–25, 35–45, and 73–80.
- No manual images or text are shipped as application assets.

## Manual-to-application checks

| Reference pages | Interaction checked | Result |
| --- | --- | --- |
| 18–20 | Source information, categories, track columns, INFO and font size | Dedicated source and browser screens; actual local source labels |
| 24–25 | Rotary selection, touch highlight/confirm, BACK and held BACK | Separate highlight/load action; previous and top-level navigation |
| 35–36 | Load Lock, search, recent tracks from short MENU | Search uses its own result list; short MENU closes recent list |
| 38–39 | Filter press/hold, BPM/key and My Tag conditions | Toggle plus on-display condition editor; excluded screens stay excluded |
| 41 | History category context menu | Distinct from recent-track shortcut; deletion context retained |
| 43–45 | Highlighted-track tagging, held removal, Tag List menu | Selected row, clear tags, playlist creation |
| 73–77 | Utility categories, items and options | Three simultaneous columns with rotary and touch controls |
| 79–80 | Shortcut player/device settings and My Settings | Setting grid, second press closes, saved browser display settings |

## Defects repaired

- SEARCH previously queried the library without changing the deck's browse mode, so
  the displayed list could remain unrelated to the query. Switching and returning now
  keep the deck mode and screen aligned.
- TRACK FILTER previously called a function requiring a source list without supplying
  it; the renderer could receive `undefined`. Every list path now supplies an array.
- SOURCE and SHORT CUT previously showed ordinary track rows. They now have distinct
  source/settings layouts and appropriate actions.
- MENU previously opened History from almost every screen. Tag List and playlist actions
  now act on their own context, and the recent-track shortcut closes on MENU as documented.
- TAG TRACK previously acted on the media model's current entry rather than the visible
  highlighted row. It now handles the selected row; holding removes it on Tag List.
- SHORT CUT had only two invisible setting choices. Its eight functional groups are
  rendered and linked to their existing deck/display settings.
- My Settings now preserves and restores the panel display settings as well as the deck
  settings. It reports a missing saved record instead of claiming one was loaded.
- LOAD LOCK's adapter passed booleans to a core setting that accepts `LOCK`/`UNLOCK`.
  The setting now changes correctly and the browser test verifies that a playing deck
  refuses the selected replacement track until paused.
- JOG RING BRIGHTNESS could turn `OFF` into `NaN`. Mixed numeric/text values are preserved.
  The jog warning indicator accepts the panel boolean, and LCD brightness also dims the
  waveform view. My Settings includes the waveform/phase-meter selection.
- Output attenuation and unsupported language selection no longer appear to change audio
  or translations when they cannot. Output attenuation points to browser mixer controls;
  the available menu language is English.

## Deliberate browser boundaries

This audit does **not** claim complete hardware/firmware parity. The source screen uses
the actual local browser library and file picker. It does not advertise physical SD/USB
mounting, hardware control mode, PRO DJ LINK device discovery, or rekordbox Cloud/Streaming
Direct Play. Hardware Preview monitoring and hardware device metadata are not faked.
Browser My Settings lives in the application's existing settings store. Search and filter
also work on locally imported metadata, a browser convenience beyond the manual's
rekordbox-library restriction. Hardware screen-saver, standby, setting duplication, Slip flashing and network On Air behavior are shown as
UNAVAILABLE with explanations instead of editable switches that imply working hardware. History is a per-deck
track history rather than separate
hardware-storage session files. Filter reset is a deliberate immediate browser action.

The browser-only DISPLAY DEFAULTS action resets panel display preferences; it does not
claim to reset the hardware settings marked in the manual.

Existing historical face/waveform adapters and their third-party attribution remain intact.
The new menu renderer is original application code; no playback engine or vendor library
was replaced in this change.

## Validation

`tests/e2e_cdj_menu_manual.py` exercises source selection, search and back-navigation,
highlighted tagging/removal, playlist creation/opening, filter toggle/editor, three-column
Utility, actual Quantize/display changes, recent MENU close, Shortcut close, and keyboard
MENU hold using rendered controls. Chromium and WebKit passed. Screenshots are written
under the configured `CDJ_TEST_WORKSPACE/cdj-menu-audit` directory.

`tests/rewrite-deck.test.mjs`: six frozen public-contract/signature tests passed.
The existing Utility test now distinguishes recent-track MENU close from the separate
History category deletion menu. Native hot-cue and preparation tests use the shared
navigation disclosure helper to reach their controls.


### Frozen package evidence

Build `4c172252-mvm5b014` (v0.6.0) was tested at `http://127.0.0.1:9014/`
with serial browser runs. The manual-flow suite passed **2/2** engines and the strict
Utility suite passed **2/2** engines, both with exit code 0 and no page errors. Every
one of the 16 editable Utility items changed through real controls in each engine;
the five hardware-only settings were verified as non-editable UNAVAILABLE rows.
The manual suite also verified playing Load Lock refusal, paused track loading,
My Settings display round-trip, keyboard hold cancellation and Waveform ARIA reset.

Evidence: `remo/work/rewrite/workspace-v060/final/cdj/receipt.json`, archived
`build4c/manual.log`, `build4c/utility.log` and `build4c/screenshots/`. Earlier
interrupted browser teardown attempts are not counted as completed final runs.

A subsequent read-only code review found two paths outside that test coverage:
Filter Edit rotary presses could fall through to the hidden browser list, and Search
rows/input geometry overlapped its query strip/footer. Follow-up source fixes isolate
the Filter Edit selector to visible filter controls, reserve Search's query area at both
font sizes, and place the native search field within that area. Native regression
coverage now exercises rotary/keyboard filter tabs without loading a hidden track and
12 search results with scrolling, both font sizes, textbox bounds and hit-testing.
The build4c pass is evidence for its tested flows, not proof that those newly identified
paths were covered at that stage.

Final build `685dc668-mvml0sc5` (v0.6.0) passed the extended manual suite **2/2**
and strict Utility suite **2/2** in serial Chromium/WebKit runs. Both processes exited
0 and all browsers closed normally. The new filter and Search regressions passed in
both engines; all 16 editable Utility values changed and all five unavailable settings
remained informational in each engine. No page errors or runtime changes occurred
during this validation. Search and Filter Edit screenshots were also visually reviewed.
The current `receipt.json`, `manual.log`, `utility.log` and `cdj-menu-audit/` screenshots
record this final build; prior build4c evidence is retained under `build4c/`.
