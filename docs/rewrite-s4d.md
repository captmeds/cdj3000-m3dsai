# S4d — waveform analysis and streaming

`public/src/core/waveform.js` is an original implementation written from public behavior on 2026-10-21. The previous implementation file was not opened or copied. Baseline checkpoint `5534922`, blob `93ea9308e87c3fa5260c5412dcd254df6c20ba28`. The recorder and golden fixture were committed before replacement (`b240e14`).

The public contract is PCM channels to normalized overview/detail peaks and three frequency bands, plus bounded streaming analysis and merge of segmented work. The replacement uses conventional first-order RC filters, independent peak normalization and explicit PCM bin boundaries. No manufacturer DSP is claimed.

`tests/fixtures/s4/record-waveform.mjs` records 215 states across silence, impulses, deterministic noise and long generated tones at 8/44.1/48 kHz. It covers channel mixing, band responses, undersized/oversized columns, chunk boundaries, warm-up regions and segment merging. `x21-s4d-waveform.test.mjs` compares all states to 12 significant digits. Existing decode/load goldens are retained, including their platform-specific references.

During a malformed empty-merge probe, an uncaught error emitted a stack frame containing one old property-access statement. No implementation file was inspected; later probes catch errors and print only their message. This incidental exposure is recorded rather than claiming no implementation text ever appeared in tool output.

This stage replaces waveform analysis only. Audio onset/tempo estimation, rig, deck, engine and the remaining S5–S7 work are still pending. The MIT attribution stays in place. Sampler-specific additions do not count their reused licensed dependencies as rewritten.
