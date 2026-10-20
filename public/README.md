# CDJ-3000 In Browser

Two CDJ-3000 decks and a DJM-A9 mixer, emulated in a browser tab. No build step, nothing to install, no audio files, no server to install. The only third-party code — what the rig reads audio files with — is vendored in `vendor/` and served from the site itself.

```console
python3 -m http.server 8080
open http://localhost:8080/
```

Hit play on a deck: the first press starts the audio and the deck plays as soon as its demo track is ready. Each player is drawn as the CDJ-3000 itself and the mixer as the DJM-A9, every control where the unit has it: press a deck's USB port or SD slot to load files from your computer, or drop them on the deck. The whole rig always fits the window, the header's ALL / DECK 1 / MIXER / DECK 2 switch zooms onto one unit, on a phone the rig turns sideways, and a pinch zooms in. The rig boots with two synthesised house tracks sitting two BPM apart so that BEAT SYNC, master tempo and the beat grid all have something real to work on.

## The decks

The transport behaves like the hardware: cue sets a point and holds it, play resumes from it, and pausing past the cue point drops a back cue. Holding cue plays the cue point sampler. The jog has both modes — vinyl mode grabs the platter and scratches, CDJ mode nudges with the rim — and the tempo fader spans the 6, 10, 16 and WIDE ranges with a reset button. MASTER TEMPO holds the pitch while the tempo moves, KEY SHIFT moves the pitch instead, and KEY SYNC matches a deck to the other deck's key.

Loops and jumps are quantised to the analysed beat grid. Auto loops from an eighth of a beat to thirty-two beats, four and eight beat loops on their own buttons, manual loop in and out with the loop-out point adjustable, reloop, and beat jump from half a beat to sixty-four beats. Eight hot cues sit behind the A to H pads and keep their colours, memory cues step through and wrap, and SLIP keeps the timeline running underneath a loop or a scratch so releasing hands back the phrase where it would have been.

Two decks share one beat grid pipeline: the tempo is estimated from the audio, refined against the detected onsets, and used for everything from the sync phase to the loop length.

## The mixer

Each channel has trim, a three band isolator, a fader with linear and sharp curves, crossfader assignment, and headphone cue. The crossfader has a full curve control, from the long blend to the sharp cut. The master bus has level and booth level, a limiter, and meters, and every channel meter shows what that channel is contributing.

BEAT FX covers the fourteen hardware effects with the sixteenth to sixteen beat fraction list, a channel selector and a level knob. SOUND COLOR FX is wired to the seven filter, echo, sweep, noise, crush and space characters on a single knob per channel.

## What you hear

Playback runs in an AudioWorklet, so the sample clock owns the transport and the deck model never fights it. Vinyl style playback is a single band-limited read at the file's own sample rate, and the moment the pitch has to be decoupled from the speed — master tempo, key shift — the processor switches to a waveform similarity overlap-add stretch.

Files are decoded on a worker, never on the page, split across the machine's cores: WAV and AIFF read straight from the file, and MP3, FLAC, AAC/M4A, Ogg and Opus through the browser's WebCodecs decoders, with WebAssembly builds of mpg123 and libFLAC for browsers that have none. A track is held on the audio thread as 16-bit blocks — the whole of a normal-length track, and a window around each deck of a long mix — so a two-hour mix loads and plays in a few hundred megabytes. A steady tone through MASTER TEMPO at plus fifty and minus twenty-five percent tempo comes out at its original pitch with no level loss.

Both decks run through the same mixer graph the panels draw, so the meters, the cue bus and the master level are measured rather than simulated.

## Deploying it

There is no build step: the page is the repository. Any static host that serves the files
over HTTPS will run it, and the two features that need permission — the MIDI port and the
microphone — need HTTPS, so a host that provides it is the whole requirement. Cloudflare
Pages serves the repository root with no build command and no output directory, and
`npx wrangler pages deploy .` does the same from a terminal. `_headers` keeps the modules
revalidating, so a version bump is not masked by a cached copy. The page's entry script opts
out of Cloudflare's Rocket Loader (`data-cfasync="false"`), which would otherwise rewrite and
defer it.

## Development

```console
npm test
```

The deck, the mixer, the beat grid, the waveform analysis and the rig are plain model code with no audio or DOM dependency, and the suite drives them directly: transport and cue behaviour, loops, hot cues, beat jump, sync phase, crossfader curves, effect parameter mapping, and grid alignment across a full length track. The audio graph and the panels sit on top and bind the model to Web Audio and the DOM.

See [the wiki](wiki/index.md) for the deck behaviour, the audio graph, the beat grid and the mixer strip.

Keyboard: `SPACE` play, `C` cue, `V` slip, `R` reverse, `1`–`8` hot cues, `B`/`N` loop in and out, `4`/`8` beat loops, `M` reloop, `Q`/`E` auto loop, arrows for beat jump and tempo, `A`/`G` crossfader, `H` headphone cue, `K` master tempo, `T` jog mode, `Y`/`U` sync and master, `Z` tempo reset, `TAB` to switch decks. The full list is on screen under the decks.

## Diagnostics

Press `` ` `` (or open the page with `?debug`) for the diagnostics overlay: frame rate and the cost of each part of a frame, canvas redraws, memory, the audio context's state and latency, and the log. **COPY REPORT** or **SAVE** exports all of it as one JSON file, which is what to ask for when the rig is slow or broken on someone's machine. [The wiki](wiki/architecture/diagnostics.md) explains how to read one.
