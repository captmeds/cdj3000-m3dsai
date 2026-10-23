# Smart set planning — v0.5.0

Open PERFORMANCE, expand the track browser, then choose PLAN SET. Choose Deck 1, Deck 2, a collection track, or the last track in Up Next as the reference. Suggestions use the whole local/prepared collection, independently of browser search filters. The best ten matches are shown; dismissing a track reveals other matches. Nothing loads, plays, changes a deck or rearranges the queue automatically.

## Choosing a transition

- Set a maximum tempo adjustment from ±1% to ±16%. The planner displays the candidate's proposed pitch adjustment against the reference deck's current effective BPM, or a selected track's planning BPM. Optional half/double interpretation is explicit and never edits a beatgrid.
- Enable compatible keys only to require same key, a neighbouring number in the same mode, or relative major/minor. Leave it off to audition contrasting keys. Comparisons use original keys; active pitch/key-shift and proposed tempo changes carry a reminder to use key lock or listen by ear.
- Keep energy steady, build by one point, ease down by one point, or ignore energy. Manual energy ratings use a 1–10 scale.
- Review the suggested blend window. Eight, sixteen or thirty-two bars assume four beats per bar. Automatic boundaries are **beatgrid estimates**, not detected intros, drops, breakdowns, time signatures or structural phrases. Manual mix-in/out notes supply your chosen boundaries. Insufficient track length and past/invalid markers are called out.
- PREVIEW uses the existing independently routed headphone preview. It retains its MASTER ON and headphone-routing requirements. ＋ NEXT appends only the chosen track. Last in Up Next lets you build a sequence one deliberate choice at a time. DISMISS hides a track for this set until RESTORE DISMISSED.

## Analysis and manual control

New PREP LIBRARY imports include sampled energy automatically. Existing prepared files and connected local files can be analysed with ANALYSE SELECTED TRACK. The existing audio decoder/worker reads beginning/middle/end windows, up to 24 seconds each, and retains only planning metadata. Audio is not uploaded. Analysis does not change playing decks, live grids, cues, mixer levels, pitch or sampler transport.

Energy is an original gain-sensitive level/density heuristic on sampled audio. It is not a calibrated LUFS reading, genre classifier, crowd-intensity measurement or full-song structural analysis. Silence remains unknown. Users can replace it with their own rating. Missing and low-confidence BPM/key/energy are reported rather than invented.

EDIT TRACK PLANNING provides overrides for BPM, key, energy, blend length and mix-in/out markers. Blank fields use available analysis. USE DECK POSITION copies a position only when the exact selected track is loaded; SAVE PLANNING NOTES keeps it as a planning note, without moving a deck cue. Use PREP LIBRARY corrections and reload the track to change the metadata/grid used in playback. Analysis cannot overwrite an unsaved draft. Cancellation/closing the browser stops its worker and late results cannot commit. Bad audio reports an error without erasing other notes or stopping playback.

## Scoring and persistence

The original deterministic fit score weights tempo 30, key 30, energy 25 and phrase readiness 15. Ignoring energy removes its weight. Missing criteria contribute only a small neutral value (15% of that criterion's weight) and reduce the displayed known-criteria count. The number is a heuristic for auditioning, not a probability or promise of musical compatibility. Tempo/key limits, queued items, reference identity and dismissals are applied before ranking. Room for the chosen blend and manual markers improve phrase readiness; these do not constitute musical phrase detection.

Track notes, bounded analysis metadata, planner controls and dismissals stay with the versioned browser-local set and Studio checkpoint/export/import. Music/File handles/PCM and playing state are excluded. Existing sets remain compatible. Reconnect original files after a reload to audition them; metadata-only planning remains available. A failed local save is shown in the planner.

This release adds no provider, AI API, subscription, database migration, billing resource, vendor library or audio-engine/DSP change. Existing licensed deck/mixer skins and notices remain.

Reference for the basic harmonic relationships (no artwork, software or proprietary analysis imported): [Mixed In Key harmonic mixing guide](https://mixedinkey.com/harmonic-mixing--guide/).

## Validation

Source checks: all 317 pre-existing unit entries passed before adding planner tests; the new pure-function tests cover harmonic rules, tempo interpretations, ranking, exclusions, energy, phrase limits, saved metadata, unknowns and invalid active tempo. Source native planner workflows passed 14 cases across seven sizes in Chromium/WebKit. Four source live-mix cases passed actual PCM, unchanged deck/mixer state, keyboard edits, explicit queueing, cue-position copying, genuine worker cancellation and decode failure. Final packaged checks are recorded below after completion.

## v0.5.0 release

Live on both domains at 100% on 2026-10-24 WIB: `8b153e45-2d31-42c4-81db-4e2bca6a194a`. Frozen build `afe861e1-mvlh4b1e`, source `afe861e`, PR #66. Rollback: v0.4.0 / `6494de37-c700-470a-9a2b-021237841471`.

- All 328 unit entries pass, zero skips (317 existing plus 11 planner tests). Production build and strict keep-vars dry run pass.
- All 60 frozen-package native cases pass in Chromium/WebKit: planner (14 across seven sizes), live analysis (4), existing set preparation (4), headphone library preview (4), track preparation (12), Studio recovery/MIDI/recording tracklist (12), Performance (4), cold audio (6).
- Planner cases cover real local worker analysis, cold power, explanations, energy direction, tempo limits, strict key filtering, dismiss/restore, explicit queue chains, metadata-only recall, reconnected file identity, Studio restore/editor reset and marker validation.
- Live cases preserve actual master PCM and deck/mixer/tempo/cue values while both decks play. They exercise keyboard edits, explicit queueing, position capture, an unsaved draft during a real held worker response, cancelled late results and a decode error. No mocked PCM or substituted analysis result is counted as successful analysis. The cancellation fixture deliberately modifies a late real result to prove that it cannot commit.
- Public health/login/notices return 200 and unsigned app returns 302 on both domains. Notices are UTF8 and byte-identical to the frozen package. Existing licensed hardware skins and vendor components are untouched.

Evidence, 239 frozen asset hashes and release receipt are in the projectless workspace `work/rewrite/planner-v050/final/`. Source checks and corrected development fixtures remain separately under `work/rewrite/planner-v041/` and `/tmp/planner-*.log`; only the complete frozen campaign is counted above. No authenticated production playback or physical hardware verification is claimed. Hosted GitHub CI cannot start job steps because account payments/spending limits block execution; local results are not hosted CI success.
