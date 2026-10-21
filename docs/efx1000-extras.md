# EFX-1000 extras: implemented browser adaptations

- Manual p19 digital-link fader effect: optional SEND CH channel fader (including CF.A/CF.B assignment) or crossfader drives JOG BREAK, DEPTH, or MIX. Defaults off. Saved in MY SETTINGS and account settings. ADAPTED to the browser DJM-A9 instead of a physical DJM-1000 digital link.
- Manual p23 MIDI OUT/THRU: optional selected Web MIDI output forwards incoming messages unchanged; SysEx skipped because sysex permission is not requested. ADAPTED to Web MIDI; unavailable without that API or permission.
- UTILITY > MIXER SETTINGS opens a native keyboard-accessible dialog. All six viewport sizes tested in Chromium and WebKit, including landscape scrolling and real input for DONE.
- Help is updated in English and Indonesian. Unit tests cover defaults, fader routing/targets and persistence.

The external m3ds-os full manual-gap matrix was not found in the local vault and its referenced repository is unavailable (404). This document records the completed rows without inventing a recount of the unavailable full matrix.
