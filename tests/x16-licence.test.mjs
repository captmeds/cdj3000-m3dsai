import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
const rd = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const L = rd('public/LICENSE');
assert.ok(L.includes('Copyright (c) 2026 M3DS AI (m3dsai.com). All rights reserved.') && L.includes('meds@m3dsai.com') && /NO WARRANTY/.test(L) && /LIMITATION OF LIABILITY/.test(L));
assert.ok(!L.includes('Permission is hereby granted'), 'MIT text moved out of LICENSE');
assert.equal(rd('public/LICENSE.txt'), L); assert.equal(rd('LICENSE'), L);
// The proprietary licence is unchanged by the application-source notice removal.
assert.equal(createHash('sha256').update(L).digest('hex'), 'a646273cdb63e16cde723cb6e5afa57658be5d57e6b47eb5827f42e2d37139cf');
const notices = rd('THIRD-PARTY-NOTICES.md');
assert.equal(rd('public/THIRD-PARTY-NOTICES.md'), notices, 'shipped notices match repository notices');
assert.ok(!notices.includes('## CDJ-3000 In Browser (Dinkum)'), 'replaced application-source section removed');
assert.deepEqual([...notices.matchAll(/^## (.+)$/gm)].map((match) => match[1]), [
  'mediabunny 1.56.2',
  'mpg123-decoder 1.0.3 (wasm-audio-decoders)',
  'flac-decoder 0.2.11 (wasm-audio-decoders)',
  'audiobox (MP3 encoder modules)',
  'Original CDJ-3000 / DJM-A9 visual theme',
  'Hardware manuals',
], 'all codec/vendor sections and hardware manual disclosures retained');
for (const text of ['Mozilla Public License, v. 2.0 (MPL-2.0)', 'GNU Lesser General Public License v2.1', 'Bundles libFLAC (Xiph.Org)', 'Licences: MIT', 'Copyright (c) 2026 Jose Sanchez. Licence: MIT', '/vendor/audiobox/LICENSE', 'trademarks of AlphaTheta Corporation', 'https://support.alphatheta.com/en-us/articles/4404617347865', 'https://support.alphatheta.com/en-us/articles/15916598774553']) {
  assert.ok(notices.includes(text), `retained disclosure: ${text}`);
}
assert.ok(rd('public/vendor/audiobox/LICENSE').includes('Permission is hereby granted'), 'audiobox retains its legitimate MIT licence');
const W = rd('worker/index.js'); assert.ok(W.includes("p === '/terms'") && W.includes('paid, written commercial licence'));
assert.ok(rd('public/src/ui/about.js').includes('href="/terms"'));
assert.ok(rd('public/src/core/units.js').startsWith('// Copyright (c) 2026 M3DS AI. All rights reserved. See LICENSE.'));
assert.ok(rd('public/src/core/deck.js').startsWith('// Copyright (c) 2026 M3DS AI. All rights reserved. See LICENSE.'));
assert.ok(rd('docs/rewrite-deck.md').includes('independent'));
assert.ok(!rd('public/vendor/mediabunny-1.56.2/mediabunny.min.mjs').includes('M3DS'), 'vendor untouched');
console.log('x16 licence ok');

const flacLicences = rd('public/vendor/flac-decoder-0.2.11/LICENSES.txt');
for (const text of ['Copyright (c) 2021-2026 Ethan Halsall', 'Copyright 2020-2023 Ethan Halsall', 'Josh Coalson', 'Xiph.Org Foundation', 'Mark Adler', 'GNU LESSER GENERAL PUBLIC LICENSE', 'GNU GENERAL PUBLIC LICENSE', '11530fe7d1ed6d78e6b968297e7f858c322704d2', '7834ca161922cd58f5e627d75b7dcc45dcce7e58']) assert.ok(flacLicences.includes(text), text);
assert.ok(!notices.includes('to be confirmed'), 'FLAC rights verified against exact upstream package');

assert.ok(notices.includes('Copyright (c) 2026 Dinkum') && notices.includes('Permission is hereby granted'), 'restored historical visual theme retains its MIT copyright and permission notice');
