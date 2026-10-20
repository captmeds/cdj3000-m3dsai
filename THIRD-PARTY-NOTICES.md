# DJPRO3000: third-party notices

DJPRO3000 is an M3DS AI product, © 2026 M3DS AI.

CDJ, DJM and rekordbox are trademarks of AlphaTheta Corporation (Pioneer DJ). DJPRO3000 is an independent M3DS AI product and is not affiliated with, endorsed or sponsored by them.

DJPRO3000 ships with the third-party components below. Each keeps its own licence.

## mediabunny 1.56.2
- Path: `/vendor/mediabunny-1.56.2/mediabunny.min.mjs` (shipped **unmodified**)
- Copyright (c) 2026-present, Vanilagy and contributors
- Licence: Mozilla Public License, v. 2.0 (MPL-2.0)
- This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not distributed with this file, you can obtain one at https://mozilla.org/MPL/2.0/.
- Source: https://github.com/Vanilagy/mediabunny

## mpg123-decoder 1.0.3 (wasm-audio-decoders)
- Path: `/vendor/mpg123-decoder-1.0.3/mpg123-decoder.min.js`
- Copyright 2021-2025 Ethan Halsall. Part of wasm-audio-decoders: https://github.com/eshaz/wasm-audio-decoders (MIT for the wrapper).
- Bundles **mpg123** compiled to WebAssembly. mpg123 is licensed under the **GNU Lesser General Public License v2.1** (LGPL-2.1). Licence text: https://www.gnu.org/licenses/old-licenses/lgpl-2.1.html. mpg123 source: https://www.mpg123.de/. It is shipped as a separate, replaceable file, so you may substitute your own build of the library.

## flac-decoder 0.2.11 (wasm-audio-decoders)
- Path: `/vendor/flac-decoder-0.2.11/flac-decoder.min.js`
- Copyright 2021-2026 Ethan Halsall. Part of wasm-audio-decoders: https://github.com/eshaz/wasm-audio-decoders. Bundles libFLAC (Xiph.Org).
- Licence: **to be confirmed.** No licence file is included in this folder yet; the upstream licence of this package and of the bundled libFLAC is being verified.

## audiobox (MP3 encoder modules)
- Path: `/vendor/audiobox/` (modified for streaming; see `README-m3dsai.md`)
- Copyright (c) 2026 Jose Sanchez. Licence: MIT (full text in `/vendor/audiobox/LICENSE`).

## CDJ-3000 In Browser (Dinkum)
- Portions of DJPRO3000 are derived from "CDJ-3000 In Browser", Copyright (c) 2026 Dinkum, MIT License. The notice is kept in `/LICENSE` and `/LICENSE.txt` and is being replaced module by module with M3DS AI code.

## Hardware manuals
DJPRO3000 does not host the Pioneer DJ manuals. HELP links to the official AlphaTheta downloads:
- CDJ-3000: https://support.alphatheta.com/en-us/articles/4404617347865
- DJM-A9: https://support.alphatheta.com/en-us/articles/15916598774553
