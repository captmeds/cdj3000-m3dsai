# Independent engine and deck processor

The two allocated files `public/src/audio/engine.js` and
`public/src/audio/worklet/deck-processor.js` are complete original replacements.
They do not import, execute, wrap, or retain the previous implementations. The
mixer activation dependency was cherry-picked as `836904f` from `7042355`.
No deployment or global attribution removal is part of this change.

## Evidence and independence

The author did not open or print either previous target implementation body, or
view a diff containing those bodies. Initial discovery printed import/export
lines and method signatures only. Other inputs were the existing public callers,
original audio dependencies and model APIs, tests, manual-derived interface
contracts already recorded in those modules, and black-box execution. No new
manufacturer PDF was available in this checkout, and no claim of a fresh PDF
review is made.

Before replacement, commits `2de129d` and `ca763a7` recorded constructor/parameter
metadata, runtime graph field names, track descriptors, worker messages, PCM
ramps, forward/reverse/half/double-speed playback, and position reports under
`tests/fixtures/engine/`. A real Chromium browser executed the old engine; a Node
VM executed the old processor. No function bodies were serialized. Existing source-string tests did expose a short conventional effect-chain connection loop and a RETURN-input condition; those assertions were read as integration contracts and retained unchanged. No complete previous target function body was opened. The initial
PCM block arrays in the browser recording appear with zero length because the
old engine transferred their buffers; the independent PCM recording separately
uses intact blocks and verifies their samples.

Further API edge checks executed the frozen `836904f` engine from a temporary
`.frozen-engine.js` alongside its imports, without displaying its source. Each
copy was removed after execution. These checks established the WAV raw-byte
input, pitch-analysis result shape, analysis-cache version and selected fields,
bounded file hashing, signed report extrapolation, absolute loop distance,
probe statistics, and native fallback decode behavior. A digest interception
printed runtime input bytes, not source. The fallback test showed that WebKit on
this machine uses a 96 kHz default live context; decoding at an arbitrary offline
sample rate changed its established FLAC analysis golden and was corrected.

The record scripts are historical tools. Run them only against the intended
frozen reference checkout; running them against the new source overwrites the
reference fixtures and is not a validation step.

## Implementation

The page engine owns graph initialization and device/capture lifecycles. Creation
is lazy. Cold output listing and route changes never create or resume an audio
context. The original BeatFxRack readiness promise is awaited before readiness
is published. Channels retain their pre-fader cue paths and separate dry,
Beat FX, insert, external-input, return, meter, and touch-cue branches. Master,
booth, digital, stereo headphones and split-mono outputs expose the established
node names used by sampler, recorder, remote-deck and diagnostic integrations.
Split mono explicitly downmixes cue into left and master into right.

The processor reads 32,768-frame interleaved Int16 blocks at the source rate.
Track selection, timed position changes, loops, drop/forget, relayed worker
blocks, offline initialization messages, `rate`, `pitchShift`, and `level` are
supported. Audible speed comes from `playhead.effectiveRate`; compensation is
multiplicative and is bypassed during scratching. Ordinary playback uses cubic
Hermite interpolation. Pitch compensation uses overlapping raised-cosine grains
with a short correlation search. Position reporting uses the audio clock and
tracks missing blocks and resident bytes. Touch cue has its own output and
continues independently while ordinary transport is paused.

The graph forwards worker blocks to each deck rather than sharing a mutable
processor-global store. This deliberately trades additional worklet storage for
independent node ownership. Retained spare-track budgets and stream window
requests remain bounded by the original blocks API. Active streaming tracks
reopen after a worker restart. This implementation does not claim identical
waveforms or perceptual quality for arbitrary music, extreme transposition,
rapid scratch changes, or high-rate alias rejection.

## Validation

- All 176 pre-existing unit entries plus eight new engine/processor tests pass
  (184 total). No existing tests were removed or weakened.
- New tests compare all frozen PCM ramp/report cases, cross a PCM block boundary,
  wrap a loop, drop and restore missing data, check paused touch cue isolation,
  hold a 440 Hz tone at pitch during 1.25× transport, verify cold output safety,
  verify WAV bytes and the pitch-analysis public object, retain bounded hashing/cache data, and reopen active tracks after worker restart.
- Source native Chromium and WebKit: `e2e_full_rig.py` passes all six sizes,
  including actual CH3 → EFX → RMX → IGNITE → master PCM signal measurements;
  `e2e_cue_signal.py` passes actual master/cue isolation and split-channel spectra;
  `e2e_audio_devices.py`, `e2e_audio_panel.py`, `e2e_djm_io.py`, and
  `e2e_utility_items.py` pass. DJM I/O includes a fake-device live RETURN capture
  and Bluetooth input signal, not a physical-device claim.
- Three 8-second real offline sync scenarios (base 128/125, half 174/87 and
  fractional 127.93/124.37) pass in both browsers, max measured phase error
  0.056 ms. An earlier longer exploratory run found an initial binding offset;
  selecting a playing track with its audible speed corrected it. The final
  complete long-duration sync suite belongs to the integration regression.

The production build passes, and `e2e_s3_load.py` matches every unchanged Darwin codec/load golden in both browsers, including native WebKit FLAC fallback.

The root integration task runs the full production-build regression and final
attribution audit. Physical sinks, physical MIDI hardware, acoustic listening,
production deployment, and current Linux CI success are not established here.

## Integration follow-ups

Combined deck/engine testing exposed callback-clock and graph-order assumptions
that the initial short probes did not cover. Timed select/position commands now
anchor at the first rendering quantum, with a deterministic callback-to-render
clock-gap test. Position feedback repairs drift above 1 ms, including jog changes.
The engine still expects the caller to advance the rig once before `update`.

RETURN inputs and insert sends now physically disconnect while inactive, in both
deck chains and the original sampler adapter. A muted GainNode still contributes
a graph edge; the previous unconditional return/send wiring formed zero-delay
cycles across channels. The new native `e2e_return_topology.py` verifies the actual
edges for DIGITAL/LINE/RETURN, feedback auto-off, sends with INSERT OFF, and rendered
220 Hz LINE versus 660 Hz RETURN isolation in Chromium and WebKit. The wanted
signal exceeds 0.034 while the unwanted signal stays below 2e-9.

Position jumps now blend the previous cursor into the new cursor for 4 ms using
complementary raised-cosine weights. A rendered phase-inversion sine seek checks
the adjacent-sample discontinuity, bounded amplitude and unchanged transport
position. Granular overlap correlation retains the nominal cursor in silence and
prefers the closest offset for equal scores; silence no longer arbitrarily selects
the first negative search offset. All 197 local unit entries and the production
build pass at this follow-up; native full-rig six-size PCM continuity and cue split
isolation pass in both browsers. The complete sync regression is run against a
frozen copy of the resulting production build rather than a changing source tree.

The sampler adapter also tracks scheduled parameter targets instead of comparing only AudioParam.value: a queued mute can precede the first audio quantum while the current value still reports unity. The native RETURN regression configures routing after construction, before rendering, and verifies that the later LINE/RETURN selection supersedes that queued mute.

Final integration evidence: the complete existing `e2e_sync_precision.py` suite
passes all 14 strict 70-second scenarios on the frozen production build in
Chromium and WebKit. Maximum actual PCM phase error is 0.058 ms and maximum drift
is 0.022 ms; existing 2 ms / 1 ms limits were unchanged. This includes half-tempo,
jog, non-quantized hot-cue jumps and loop entry/exit. After the sampler target-cache
and long-stream cue/loop/memory prefetch follow-ups, all 198 unit entries and the
production build pass. Native full-rig 12/12 layouts, cue split PCM, RETURN topology
and isolated PCM, and sampler project/audio workflows pass in both browsers.

### Native cold hardware lifecycle follow-up

Native page-load probes on WebKit showed that connecting even an unstarted oscillator to the hardware destination before a user gesture changes the real context state to `interrupted` and leaves a subsequent suspend promise pending at clock zero. Creating fresh browser processes did not fix it. The frozen reference passed OFF only after its view-navigation gesture had already resumed audio and advanced the clock; that is not evidence of a genuinely cold OFF. Raw probes initially created through Playwright evaluate carried a gesture and were misleading; corrected page-load probes reproduced the interruption. No legacy implementation bodies were inspected for this diagnosis.

The new engine now physically withholds its five hardware output edges while the native context is not running. Internal mixer, insert/RETURN, recording, and media-stream connections keep their existing contracts. A native state change reapplies mixer routing, so public direct `ctx.resume()` restores hardware edges too. Autoplay-enabled contexts that construct already running receive a real immediate suspend before graph setup. Already suspended contexts receive no redundant initial suspend request: WebKit can otherwise leave that promise pending before the first start. `init()` still resolves with the full graph ready.

Verification against the latest independent UI used a Playwright network route replacing only this engine module on root's local server. Six new native cases (390/430/1440, Chromium and WebKit) assert actual `suspended` state, exact cold clock zero, physically absent hardware edges, explicit ON with measured master PCM, OFF with a frozen clock and detached edges, and public raw-context resume restoring routes. No state getters or assertions are replaced. All 199 unit entries and the production build pass. The unchanged full-rig and cue/split PCM tests are retained.

Final follow-up checks: the unchanged full-rig suite passes all 12 browser/viewport cases, including native mouse/touch OFF/ON and CH3 → EFX → RMX → IGNITE → master PCM. The unchanged cue-signal suite passes both browsers with master RMS zero during cue preview, cue RMS about .194, and 220 Hz left / 660 Hz right split spectra with unwanted components below .00002. Local evidence logs: `/tmp/engine-hardware-native.log`, `/tmp/engine-hardware-fullrig-final.log`, `/tmp/engine-hardware-split.log`, `/tmp/engine-hardware-all-units.log`, `/tmp/engine-hardware-build.log`. All owned probe browsers closed normally. No root source files were edited.

### Pending capture cancellation and power lifecycle

A separate deferred-permission audit found that disabling RETURN/Bluetooth or closing the mic while getUserMedia was pending could allow the old request to reconnect later. Per-input generations now invalidate obsolete work before acquisition. Every stale successful stream is disconnected and stopped before assignment or connection; stale failures do not replace newer mic status. Source construction failure also releases the already granted stream. Superseded route results carry an explicit marker that the original DJM I/O panel ignores, so an old result cannot clear a newer enabled selection.

MASTER OFF synchronously pauses mixer captures before its recorder await, invalidates pending permissions, and stops live streams. Desired RETURN/Bluetooth device IDs and mic intent are retained. Explicit MASTER ON restores them after real context resume; explicit disable/close while OFF clears restoration intent. RigPatch power generations prevent an obsolete ON from reopening inputs after OFF and prevent an obsolete delayed OFF from overriding a newer ON. No native statechange or interruption event requests input permission.

Twelve deferred tests exercise input disable and reverse completion order, mic close/denial/live completion, cancellation during init, source-construction failure cleanup, OFF/ON stream disposal and selected-device restoration, disable while OFF, pending pre-OFF mic permissions, and RigPatch shutdown before its first await. The eight direct capture-race tests all fail against the prior independently authored engine (`f264adb`) and pass after this change; only that new-source revision was executed, with no legacy implementation inspection. All 211 unit entries and the production build pass. Logs: `/tmp/engine-capture-baseline.log`, `/tmp/engine-capture-target.log`, `/tmp/engine-capture-all-units.log`, `/tmp/engine-capture-build.log`. No browser sessions were launched during this follow-up; root owns the ongoing integrated browser matrix.

Input restoration is idempotent across the sampler's app helper and the outer rig ON operation: concurrent calls share one restoration promise, and completed live inputs are not requested again until another pause. OFF clears the current restoration cache and invalidates captures; an obsolete completion clears the cache only if it still owns that exact promise. Two additional deferred tests verify duplicate ON makes exactly three permission requests for three desired inputs and that a pre-OFF completion cannot clear or replace a still-pending post-ON restoration. All 14 capture/lifecycle tests, all 213 unit entries, and the production build pass (`/tmp/engine-restore-{target,all-units,build}.log`). No browsers were launched.

### Concurrent external-effect attachment

EFX and RMX attachment now each share one pending module-load/node-creation operation. Concurrent pointer/action power paths receive the same successful unit instead of constructing and abandoning duplicate live nodes. A rejected attachment clears only its own pending cache so later calls can retry. The first initiating meter callback remains installed, matching the previous sequential contract; later callers do not silently replace it. Four deferred module-loader tests fail before the fix and pass after it, checking node/load counts, identity, meter delivery, rejection sharing, and retry. No browser sessions or root-source changes were made.

Final effect-attachment follow-up validation: all 217 unit entries and production build pass. The original static module-path wiring assertion remains unchanged; explicit module-loader callbacks retain those literal worklet URLs while sharing the attachment operation. Logs: `/tmp/engine-effect-baseline.log` (0/4 pass before fix), `/tmp/engine-effect-target.log` (4/4 pass), `/tmp/engine-effect-all-units.log`, `/tmp/engine-effect-build.log`.

### Remote monitor bus and offline output corrections

The unchanged multiplayer PCM test observes incoming remote deck audio at `chain.extIn`. Remote RTC sources now feed that public monitor bus through a DIGITAL selector gate; Bluetooth has its own selector gate feeding the same bus. The monitor bus remains unity, while the separate upstream gates enforce DIGITAL versus Bluetooth and prevent source leakage. A remote deck suppresses its local playback source only on the same channel; removal immediately restores local routing. Incoming RTC tracks remain owned by the multiplayer transport and are not stopped by detaching the Web Audio source.

Hardware destination gating now explicitly distinguishes an OfflineAudioContext render destination (`startRendering`) from a physical device. Offline destinations must connect before rendering starts, while live suspended contexts retain all previous cold-safety gates. The unchanged native RETURN topology test passes in Chromium and WebKit: selected LINE/RETURN signals about .03417, unwanted components below 1.1e-9. No PCM assertions were changed.

That native run also exposed an editing mistake in the capture follow-up: replacing the mic method region had accidentally removed the adjacent independently authored `applyBeatFx`, `readMeters`, and `gridState` methods. They are restored unchanged from the new-source revision `f264adb`, and a regression now executes those real orchestration methods rather than stubbing them. This was a source-editing error, not a legacy-source exposure; no legacy method body was consulted. The earlier unit-only green result was insufficient to establish runtime initialization after that edit.

Three focused graph tests pass for monitored remote routing/Bluetooth isolation and selector changes, offline-versus-live gates, and real beat-FX/meter/grid orchestration. All 220 unit entries and the production build pass. Evidence: `/tmp/engine-remote-{target,baseline,return-native,all-units,build}.log`. Only the authorized offline native RETURN test was run alongside root validation; no live RTC/browser audio context was started. Root owns unchanged multiplayer browser verification.

### Original codec-free full-rig recording fallback

Selectively ported the original M3DS AI PCM recorder additions from PR50 (`fix/linux-ci-runtime`, head `39f3713`, recording commit `2fa13c6`): `mix-pcm-recorder.js`, `mix-pcm-worklet.js`, the `MixRecorder` integration, and its five focused tests. The root `e48a604` MixRecorder baseline was byte-identical to this isolated worktree before applying the port. No workflow, fixture, power/input implementation, or existing browser test was replaced. These files are explicitly reused original project code, not newly independently authored replacements for a legacy target.

When no supported compressed MediaRecorder format exists, full-rig MixRecorder captures silent-output stereo PCM worklet chunks and exports one WAV header plus ordered persisted samples. Partial final chunks flush before completion. Reload recovery, storage ordering, clipping, graph disposal, and codec-free start/stop/export/delete are covered. The top-level `StreamRecorder` remains unchanged. Focused PCM/session tests pass 13/13; all 225 unit entries and production build pass. Logs: `/tmp/engine-pcm-{target,all-units,build}.log`. No browsers were launched; root owns Linux/native matrix verification.

### Linux native download and EFX readiness follow-up

Linux CI e112 recorded a first-WebKit EFX result with no meter message and zero output after a fixed 600 ms, while later cases passed. Its unchanged PCM thresholds now use a bounded five-second readiness loop requiring an actual native worklet meter plus measured output, followed by actual RETURN PCM readiness. Missing signal still fails; no audio threshold or viewport is skipped. No DSP/source implementation was changed for that failure, and the exact Linux cause remains unconfirmed until rerun.

The full-mix download callback previously awaited IndexedDB blob reads and then clicked a detached anchor, a pattern that can lose GTK WebKit's native download gesture. Selectively reused the original dialog fix from PR50 `b850bf7`: prepare the immutable completed/recovered recording before enabling DOWNLOAD, synchronously click a connected anchor from the native action, then remove it. The rig-session press helper waits for enabled state before delivering its existing real mouse/touch input. Existing download/decoded-audio assertions remain unchanged.

A focused fake-DOM test fails on the previous dialog and passes after the change, proving disabled state during deferred storage reads, no duplicate preparation, and synchronous connected-anchor download after readiness. All 226 unit entries and production build pass; changed Python tests compile. No browsers were launched because root owns native validation. Logs: `/tmp/engine-linux-ready-{baseline,target,all-units,build}.log`.
### Superseded native power promises

Linux WebKit can leave a native resume promise pending after a later OFF. Generation checks after `await` alone cannot settle the obsolete caller in that case. The app helper and RigPatch ON now share a cancellable power-step race subscribed to synchronous RigPatch intent notifications. OFF resolves the stale caller as false without awaiting or resuming native audio. The underlying native promise remains observed: if it eventually resumes while OFF, it is suspended again; an obsolete completion cannot stop a newer ON. No native state is replaced and capture restoration remains explicit.

Four focused deferred tests cover indefinitely pending resume, late resolution/rejection, newer ON ownership, and actual RigPatch OFF notification. The fourteen capture lifecycle tests remain intact (18 focused tests pass); all 264 unit entries pass. No browsers were launched. The separate clock fixture now samples coherent native RAF callbacks with the original .08-second assertion; no DSP-report timestamp or model-clock implementation was changed without evidence of a product epoch defect.

### External effect tempo source agreement

The Linux standalone-sampler failure was a real coordinator conflict: RigPatch's timer fed the playing sampler's 137 BPM, then the app RAF fed the stopped deck's default 128 BPM to EFX/RMX. Both callers now use the same original effect-clock selection rule. Sampler master and CH3 sends use sampler tempo; a MASTER send uses a playing standalone sampler while the master deck is stopped. A playing master deck, selected deck send, and remote fallback retain their sources. Two focused tests execute both selection and RigPatch feeding, including the exact 137/128 case.

The RMX native fixture separately waits for genuine external DSP meter messages before triggering its continuous loop and samples until the same .01 peak floor (bounded five seconds, retaining at least the previous 20 samples). The original upper bound and cross-loop continuity assertions remain unchanged. No browser runs or native/Linux success claims were made during the interface agent's exclusive slot.

Final power/tempo follow-up checks: all 266 unit entries and production build pass. Focused power/capture 18/18 and effect-clock 2/2 pass. Python readiness fixtures compile. Logs: `/tmp/engine-linux-power-{target,all-units,build}.log` and `/tmp/engine-linux-tempo-{target,all-units,build}.log`. No old app/deck/engine implementation bodies were read; the new app coordinator was edited in an isolated `engine-linux` worktree based on root `0c6f099`.

### Coherent model/DSP frame timestamp

The app previously read `ctx.currentTime` once for model advancement, then the engine read it again independently. Crossing a 128-frame rendering boundary between those calls can make an aligned model appear roughly 2.9 ms behind the DSP, exceeding the retained 1 ms drift-correction threshold and generating an unnecessary seek/crossfade. A deterministic test reproduces that false correction on the prior independently authored engine.

`engine.update(dt, audioTime)` now accepts an optional captured timestamp; the app uses one native clock value for both model delta and engine updates. Legacy callers that omit the timestamp still use the current context clock. The real-drift correction threshold and DSP transition remain unchanged. Focused tests verify no false seek from an intra-frame quantum crossing, continued correction of real drift, and the legacy fallback. This fixes a proven timing defect; native held-nudge spectrum validation remains with the exclusive interface agent/root and is not claimed by the unit evidence.

Coherent timestamp verification: all 268 unit entries and production build pass (`/tmp/engine-coherent-clock-{baseline,target,all-units,build}.log`). No browser was launched by this agent.

### Native cold suspension after Mix Moments integration

A WebKit native trace reproduced spontaneous `suspended` → `running` with no JavaScript `resume()` call, no capture node, and no explicit audio intent. The initial suspension was browser autoplay policy, so an unrelated gesture could unlock it. Construction now requests native suspension even when already policy-suspended. Its promise is observed without blocking graph initialization in that case because WebKit can defer settlement until explicit ON. Already-running contexts still await suspension. OFF avoids awaiting another redundant suspension when already suspended.

Rolling Moments capture additionally requires an explicit engine ON intent and a ready engine. OFF cancels pending attachment and disconnects synchronously. Raw context resume continues to reconnect all five hardware routes but does not establish recording intent. Deferred module/unit regressions cover stale OFF completion and cold intent; the native cold test adds an unrelated mixer view click and retains clock-zero, explicit-ON PCM, OFF-frozen, and raw-context-resume assertions.

### Mix Moments native MP4 flush

The original M3DS `moment-video.js` exporter (introduced by `93bfb1`) is an allowed dependency, separate from the independently rewritten targets. Native WebKit diagnostics reproduced a 1.171667-second MP4 from a full two-second source: source playback consumed 2.047 seconds of wall time and reached audio time 2.026667, while the last timesliced `dataavailable` chunk was empty. Recorder start arrived within milliseconds of source scheduling. This identifies native timesliced tail loss rather than accelerated audio time or a delayed start event.

The bounded export now calls `MediaRecorder.start()` without a timeslice and retains the size limit, timeout, cancellation, final `stop` settlement and cleanup. Three direct native WebKit recordings produced 2.113333-second MP4s. The unchanged full WebKit390 workflow also passed with a 2.113333-second 720×1280 file, decoded master amplitude .176958 and excluded cue amplitude .000002812. A focused unit covers unsliced recording, final chunk consumption and graph/track cleanup; existing duration and decoded audio bounds remain unchanged.

### Cold recall output accounting

The preparation-recall check exposed one entry in `outputGates` while the real context remained suspended at time zero. A model/graph reproduction identifies that entry as deck A's default insert send to `insertSendSum`, an internal mixer route, rather than a physical destination edge. Internal RETURN/insert topology now has its own `topologyGates` registry; `outputGates` counts only destination routes. This preserves the internal send laws while making output lifecycle accounting precise. A graph regression checks recalled split mode with the default insert send: zero hardware edges cold, active internal send, the four intended split hardware edges while running, and zero hardware edges again after suspension. No native browser run or physical routing claim is made for this accounting change.

### Preparation recall readiness validation

Production validation on immutable build `fa2c55c3-mvk6egdu` first stopped at WebKit390 because the snapshot preceded asynchronous sampler construction (`samplerReady: null`); native context state was suspended, audio time zero, audio intent false, hardware edges zero and device reads zero. The original sampler module polls for the published app then mounts separately, so performance-view publication alone is insufficient readiness. The recall test now requires the sampler audio object to exist before applying the unchanged strict `ready === false` cold assertion. The complete preparation workflow subsequently passed all 14 Chromium/WebKit viewports, including measured cue scrub isolation and cold recalled metadata.
