# USB MIDI hardware control

Open HARDWARE at the top, connect a USB data cable, enable the equipment's MIDI/controller mode, and press CONNECT / REFRESH DEVICES. Allow browser MIDI permission and choose an input. USB connector shape does not determine protocol support.

Monitor only displays incoming MIDI without changing the rig. Control onscreen rig uses your learned mappings; MAP HARDWARE CONTROLS opens the existing overlay, or use guided setup for seven essential controls. Learned absolute controls retain pickup. The generic starter profile is opt-in and is not a manufacturer preset. Existing learned mappings remain saved by device name; use distinct names for identical controllers. Selection/control mode are intentionally not restored on reload. Hot-plug refreshes devices; unplugging clears selection and releases held mappings. Hardware input off blocks incoming control; it does not stop music or disable separately configured MIDI output/clock.

The panel does not automatically select a MIDI output. Existing explicitly configured outputs remain separate. MIDI refresh in sampler/IGNITE now uses the same connection coordinator. Hardware controls do not power up a rig switched off with Master Off.

USB audio routing remains in AUDIO. HID-only devices, standalone player track metadata/waveforms, network Pro DJ Link and physical hardware display feedback are not implemented here. No physical device has been validated in this change. Real equipment must be tested by exact model and firmware before compatibility claims.

Validation: `tests/e2e_usb_hardware.py` uses injected Web MIDI ports in native Chrome and WebKit at 390 and 1440px, permission denial/retry, monitor isolation, selected-device isolation, generic crossfader updates, learned pickup, held release, off mode, unplug/replug and focus return. WebKit injection tests the UI/routing only, not native Web MIDI support. `e2e_midi_map.py` retains existing mapping coverage with explicit connection. MIDI map/learn/clock unit suites are unchanged.
