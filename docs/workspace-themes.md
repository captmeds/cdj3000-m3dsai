# Workspace themes and rig controls

The THEME selector at the top offers Light, Dark and Cyberpunk Neon. Dark is the default. Selection is stored in this browser and synchronized across tabs on the same domain. It changes workspace colours without changing the audio graph or waking a powered-off rig.

The palettes cover navigation, Performance, the library and common settings dialogs. Hardware faces and waveform/signal colours are retained; Neon adds cyan/purple accents around the hardware. Existing wallpaper selection remains available.

CONNECT FULL RIG and DISCONNECT RIG are directly visible alongside MASTER ON, MASTER OFF and RECORD MIX, including mobile Performance. They remain the original buttons with their original handlers and state indicators. During Arrange Gear, they move with the existing toolbar. Rig presets remain in SETUP.

On short phone screens, the Performance jump links scroll with the workspace rather than covering cue/loop controls. The header and persistent transport remain available.

This release includes the current free-full-membership implementation and Help copy. Both billing/trial flags remain zero; it does not re-enable checkout or trial limits.

Validation is recorded in HANDOFF.md and the local release evidence under `remo/work/rewrite/themes-v070/`. Tests use native Chrome/WebKit inputs to check theme palettes, persistence, visible hit targets, rig connection and power state, plus Performance flows and free-membership access. Accessibility scans are targeted automated checks, not a certification of the whole hardware interface.
