# Local rig sessions — v0.0.87

Use MASTER ON and CONNECT FULL RIG, then load deck tracks and a sampler project.

## Sampler tempo master

Open PADS (SETUP on phones) and press SAMPLER MASTER. Both loaded decks engage SYNC; their tempo ranges and half/double matching still apply. Start the sampler for a running beat clock. Changing sampler BPM changes follower tempo. Pausing keeps the tempo and suspends phase correction; scratching or bending a deck temporarily suspends its correction. Deck MASTER hands control back. BEAT SYNC returns the sampler to a deck follower. Connected effectors follow the selected master.

This is local software rig coordination. Physical MIDI is not verified. The original adapter invokes the existing licensed rig/engine public APIs; their rewrite is still separate.

## Rig presets

RIG PRESETS saves up to twenty named setups on this device, including Arrange Gear positions/zoom, routing, mixer levels/EQ/cues, effector selections, sampler project parameters and tempo-master choice. Save an existing name to replace it. Export/import transfers configuration as JSON; it contains no sample PCM or MP3s. Import sampler projects/banks separately before recalling a preset that references their local samples.

Recall stops playback and any recording, applies the setup, and leaves an already powered-off rig off. It does not start tracks or microphone capture. Failed recall attempts restore the previous configuration with playback stopped.

## Full mix recording

RECORD MIX opens START/STOP/DOWNLOAD/DELETE TAKE. The tap follows master level, effects, limiter, attenuation and stereo format. Headphone cue is excluded. Closing the dialog lets recording continue; the toolbar shows RECORDING. MASTER OFF finalizes and keeps the take before suspending audio.

The browser selects WebM/Opus or M4A when available, otherwise records stereo 16-bit PCM to a local WAV through an original AudioWorklet. WAV uses more space and can reach the same 250 MB take cap sooner; a recovered take gets its WAV header from the saved sample rate and channel metadata. Chunks save incrementally in this browser's IndexedDB, up to a 250 MB take, and saved chunks recover after reload. Only one take is retained; download and delete it before starting the next. A browser interruption may lose its last unsaved chunk. This local recording allowance is separate from the private 100 MB cloud MP3 library. No recording or preset is automatically uploaded. Paid storage remains disabled.

Validation is recorded in HANDOFF.md. Downloaded audio is decoded with ffmpeg and measured for master tone inclusion and cue exclusion, in addition to native mouse/touch UI, preset import/export/reload and master-off checks.
