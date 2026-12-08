# PRODJ3000

PRODJ3000 is an M3DS AI product: two pro-style DJ players and a four-channel club mixer that run in a browser tab, modelled on how the Pioneer DJ CDJ-3000 and DJM-A9 behave. Load your own tracks (USB folder, files, rekordbox export), mix with BEAT SYNC, hot cues, loops, beat jump, slip, Beat FX and Sound Color FX, map a MIDI controller, send the cue to headphones and record your mix.

CDJ, DJM and rekordbox are trademarks of AlphaTheta Corporation (Pioneer DJ). PRODJ3000 is an independent M3DS AI product and is not affiliated with, endorsed or sponsored by them.

## Run it locally

The app is static files plus a Cloudflare Worker for sign-in.

```console
python3 -m http.server 8766 -d public     # the app only, no sign-in
npx wrangler dev --local                  # the app behind the Worker (sign-in, D1)
```

## Where things are

- `src/core`: deck, mixer, tempo, beat grid, loops and settings models.
- `src/audio`: the audio engine, effects, decoders and recording.
- `src/ui`: the panels, menus and dialogs.
- `vendor/`: third-party code, listed in `THIRD-PARTY-NOTICES.md`.

Hardware manuals: [CDJ-3000](https://support.alphatheta.com/en-us/articles/4404617347865) · [DJM-A9](https://support.alphatheta.com/en-us/articles/15916598774553).

## Licensing

Original application code is available under the [PolyForm Noncommercial License 1.0.0](LICENSE). Preserve the [required M3DS AI attribution notice](NOTICE) when redistributing it. [Third-party components](THIRD-PARTY-NOTICES.md) retain their own licences. A separate M3DS AI licence is required for commercial use of the original code. The one-time fee is USD $29.95. [Request licensing or support](https://m3dsai.com/contact/?goal=PRODJ3000).

© 2026 M3DS AI. Support: https://m3dsai.com/contact
