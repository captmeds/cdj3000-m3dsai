## Restored historical visual theme

The current restoration reuses the actual historical CDJ-3000 / DJM-A9 visual code, including MIT-licensed portions credited to Dinkum. Its copyright and full MIT notice are retained in THIRD-PARTY-NOTICES.md. This supersedes any earlier statement that the current distribution contains no Dinkum implementation: the restored visual layer contains those licensed portions. The independently rewritten audio engine and separately authored M3DS AI application code remain separate. No blanket 100% ownership claim applies to the combined distribution. The earlier rewrite audit remains a historical release record.

# Application ownership and third-party components

PRODJ3000's original application code is identified and licensed as proprietary M3DS AI code. The footer, About panel and account pages visibly state this and link to separate vendor rights. The existing proprietary LICENSE is unchanged. No blanket “100% M3DS AI code” claim is made over the combined application and its libraries. A copyright statement records the claimed owner; it does not establish legal title, assign contributor rights or certify copyright eligibility.

The independent rewrite audit identified no known inherited Dinkum implementation/artwork in the audited v0.2.0 release; the later historical visual-theme restoration is a separate, MIT-noticed change. It is an engineering provenance record, not legal certification. Third-party libraries retain their own copyright and licences; their terms must be respected independently of M3DS AI's application licence.

## Exact FLAC verification

The shipped bundle SHA-256 `c7c5e35a1b633f0057e6d4e5f21c6c7fcfdaf521689ac1a51b393a2fe58e6f83` matches the published `@wasm-audio-decoders/flac` 0.2.11 tarball byte-for-byte. npm metadata declares MIT and pins gitHead `11530fe7d1ed6d78e6b968297e7f858c322704d2`. Its dependencies are codec-parser2.5.0 and common9.0.7. This resolved the old unverified notice without changing the decoder.

- Original FLAC/common wrapper: MIT, copyright2021–2026 Ethan Halsall (bundle header and pinned README/package metadata).
- libFLAC: BSD-3-Clause, revision `1507800de4b70e21be71f38caa0d9079d0bc6e45`; exact COPYING.Xiph included. The pinned Makefile disables libogg.
- codec-parser2.5.0: LGPL-3.0-or-later, revision `7834ca161922cd58f5e627d75b7dcc45dcce7e58`; exact copyright notice and LGPL text included, with the GPLv3 terms it incorporates.
- puff: zlib licence, exact copyright/terms from the shared helper's pinned puff.h included.

Full notices and pinned source/build references are shipped as `public/vendor/flac-decoder-0.2.11/LICENSES.txt` and publicly readable as UTF-8. The corrected top-level notices distinguish these library rights from the proprietary application. This verifies the named bundle's licence declarations; it is not a comprehensive legal-compliance opinion or a re-licensing of third-party code.

## Validation of visible wording

All303 Node test entries pass with zero skips. Native Chromium/WebKit Help/About checks pass at1440,1024 and390px (six cases), explicitly requiring both ownership and vendor-rights paragraphs to be visible; six Help/footer accessibility cases pass. Production build and build-disabled canonical Cloudflare dry run pass. The provenance check covers220 public files and finds only the same three allowed vendor bundles, zero unexpected blobs/complete-function matches/images/maps/parse errors. No audio decoder or DSP implementation bytes changed in this release.

## Live release

v0.2.2 is deployed at runtime `075f1235-5ad1-47cb-9377-5cae1818d481`, preserving v0.2.1 Auto Cue. Live login ownership wording and exact public FLAC licence bytes verified. All 12 Auto Cue browser cases also pass on this release, in addition to the ownership/accessibility cases above. Rollback: `a00297a8-9d9e-4d11-8b31-93810430736e`.
