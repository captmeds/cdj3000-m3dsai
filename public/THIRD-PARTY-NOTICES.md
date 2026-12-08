# PRODJ3000: third-party notices

PRODJ3000 is an M3DS AI product, © 2026 M3DS AI. The original application code is available under the [PolyForm Noncommercial License 1.0.0](LICENSE). See the [required attribution notice](NOTICE) and the [studio terms of use](https://prodj3000.m3dsai.com/terms). Commercial use of the original application code requires a separate M3DS AI licence.

CDJ, DJM and rekordbox are trademarks of AlphaTheta Corporation (Pioneer DJ). PRODJ3000 is an independent M3DS AI product and is not affiliated with, endorsed or sponsored by them.

PRODJ3000 ships with the third-party components below. Each keeps its own licence.

## mediabunny 1.56.2
- Path: `/vendor/mediabunny-1.56.2/mediabunny.min.mjs` (shipped **unmodified**)
- Copyright (c) 2026-present, Vanilagy and contributors
- Licence: Mozilla Public License, v. 2.0 (MPL-2.0)
- This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not distributed with this file, you can obtain one at https://mozilla.org/MPL/2.0/.
- [Full licence text](https://prodj3000.m3dsai.com/vendor/mediabunny-1.56.2/LICENSE) · [Corresponding source](https://github.com/Vanilagy/mediabunny/tree/f48609437864d569dfd2e853396a7236a46ab0d5)

## mpg123-decoder 1.0.3 (wasm-audio-decoders)
- Path: `/vendor/mpg123-decoder-1.0.3/mpg123-decoder.min.js`
- Copyright 2021-2025 Ethan Halsall. Part of wasm-audio-decoders (MIT for the wrapper). The bundle also includes simple-yenc (MIT) and the puff decompressor (zlib).
- Bundles **mpg123** compiled to WebAssembly under the **GNU Lesser General Public License v2.1** (LGPL-2.1). It is shipped as a separate, replaceable file, so you may substitute your own build of the library.
- [Full licence texts and pinned source references](https://prodj3000.m3dsai.com/vendor/mpg123-decoder-1.0.3/LICENSES.txt)

## flac-decoder 0.2.11 (wasm-audio-decoders)
- Path: `/vendor/flac-decoder-0.2.11/flac-decoder.min.js`
- Copyright 2021-2026 Ethan Halsall. Part of wasm-audio-decoders: https://github.com/eshaz/wasm-audio-decoders. Bundles libFLAC (Xiph.Org).
- Published package: `@wasm-audio-decoders/flac` 0.2.11; shipped bundle verified byte-identical (SHA-256 `c7c5e35a1b633f0057e6d4e5f21c6c7fcfdaf521689ac1a51b393a2fe58e6f83`).
- Licences: MIT for the original FLAC/common wrapper; BSD-3-Clause for libFLAC; LGPL-3.0-or-later for bundled codec-parser 2.5.0; zlib for the shared puff decompressor.
- [Full licence texts and pinned source references](https://prodj3000.m3dsai.com/vendor/flac-decoder-0.2.11/LICENSES.txt)

## audiobox (MP3 encoder modules)
- Path: `/vendor/audiobox/` (modified for streaming; see `README-m3dsai.md`)
- Copyright (c) 2026 Jose Sanchez. Licence: MIT. [Full licence text](https://prodj3000.m3dsai.com/vendor/audiobox/LICENSE)

## Original CDJ-3000 / DJM-A9 visual theme

The restored player and mixer visual theme contains portions from "CDJ-3000 In Browser" by Dinkum, together with M3DS AI modifications. This MIT notice applies to the restored visual portions in legacy-deck-face.js, legacy-wave-display.js, original-mixer-face.js and legacy-theme.css.

```text
MIT License

Copyright (c) 2026 Dinkum

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## Hardware manuals
PRODJ3000 does not host the Pioneer DJ manuals. HELP links to the official AlphaTheta downloads:
- CDJ-3000: https://support.alphatheta.com/en-us/articles/4404617347865
- DJM-A9: https://support.alphatheta.com/en-us/articles/15916598774553
