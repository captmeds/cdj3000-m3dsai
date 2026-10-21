# Original sampler and IGNITE modules

Written by Codex for M3DS AI on 2026-10-21 using the DJS-1000 DRI1489-A manual, RMX-IGNITE DRI2033-A EN manual, the owner's layout photo, and black-box observations of public rig/engine buses and model methods. No manufacturer source, DSP, factory bank, photo or logo is included.

- `core/pad-engine.js`, `core/seq-clock.js`, `core/djs1000.js`, `core/rmx-ignite.js`, `core/sampler-project.js`: original model, clock, voice rendering, generated sounds and portable local project format.
- `audio/sampler-rack-audio.js`, `audio/sampler-channel.js`, `audio/local-samples.js`, `audio/ignite-dsp.js`, the pad and IGNITE worklets: original source adapter, local storage and effects. The channel adapter invokes the existing licensed SoundColorFx class; it does not claim that reused class has been rewritten.
- `ui/djs-panel.js`, `ui/ignite-panel.js`, `ui/sampler-rack.js`, `ui/sampler-tools.js`, `ui/sampler-styles.css`: original DOM/CSS and integration.

Integration edits to existing app, fit, mobile, control and build files do not make the rest of those modules original. Existing Dinkum MIT attribution remains. These additions do not establish a zero-percent derived-source audit. The strict S4–S7 rewrite is still a separate task.

Source references:

- https://downloads.support.alphatheta.com/manuals/DJS_1000_DRI1489A_manual/
- https://downloads.support.alphatheta.com/manuals/dj-effectors/RMX-IGNITE/RMX-IGNITE_DRI2033-A_EN_manual.pdf

- `core/rig-patch.js`: original full-rig power and patch controller, written from the owner's requested behavior and black-box public mixer/engine/model methods. It changes configuration through those methods and does not copy the existing rig or engine implementation.
- `ui/gear-workspace.js` and `ui/gear-workspace.css`: original movable live-panel workspace from the owner's rearrangement request and black-box public DOM dimensions/scopes. It reparents existing panel elements temporarily and restores them on close; it does not copy or rewrite their implementations. Layout positions contain no music or credentials.

Expanded original modules: `core/sampler-parameters.js`, `core/sampler-midi.js`, `audio/sampler-fx.js`, `audio/sampler-render.js` and `audio/worklet/sampler-capture.js`. The MIDI adapter invokes the existing MIDI clock/follower; it does not rewrite that dependency. Master and resample recording use observed public audio buses and zero-output capture sinks, avoiding a new feedback route.

- `core/fx-bank.js` and `ui/fx-bank-tools.js`: original local bank format, validation, browser file controls and IndexedDB persistence. RMX bank events now carry source sample rate; original RMX DSP voice stepping preserves pitch/duration at the device rate. No factory bank or manufacturer format is shipped; bank PCM stays local.
