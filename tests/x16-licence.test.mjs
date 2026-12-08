import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
const rd = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const L = rd('public/LICENSE');
assert.ok(L.startsWith('# PolyForm Noncommercial License 1.0.0'));
assert.ok(L.includes('## Noncommercial Purposes') && L.includes('## Notices') && L.includes('## No Liability'));
assert.ok(!L.includes('Permission is hereby granted'), 'vendor MIT text remains separate');
assert.equal(rd('public/LICENSE.txt'), L); assert.equal(rd('LICENSE'), L);
const notice = rd('NOTICE');
assert.equal(rd('public/NOTICE'), notice);
assert.ok(notice.startsWith('Required Notice: Copyright 2026 M3DS AI (https://www.m3dsai.com/).'));
assert.ok(notice.includes('USD $29.95'));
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
const W = rd('worker/index.js'); assert.ok(W.includes("p === '/terms'") && W.includes('USD $29.95') && W.includes('PolyForm Noncommercial License 1.0.0'));
assert.ok(rd('public/src/ui/about.js').includes('href="/terms"'));
assert.ok(rd('public/src/core/units.js').startsWith('// Copyright (c) 2026 M3DS AI. All rights reserved. See LICENSE.'));
assert.ok(rd('public/src/core/deck.js').startsWith('// Copyright (c) 2026 M3DS AI. All rights reserved. See LICENSE.'));
assert.ok(rd('docs/rewrite-deck.md').includes('independent'));
const vendorHash = path => createHash('sha256').update(readFileSync(new URL('../public/vendor/' + path, import.meta.url))).digest('hex');
assert.equal(vendorHash('mediabunny-1.56.2/mediabunny.min.mjs'), 'b4d413d4c0b35b613462c9c4645f5c8ce15c825b6fb9e3e4d3092dc095fa4e0d');
assert.ok(rd('public/vendor/mediabunny-1.56.2/LICENSE').includes('Mozilla Public License Version 2.0'));
assert.equal(vendorHash('mpg123-decoder-1.0.3/mpg123-decoder.min.js'), 'c13a80f0455795eb0c8a1c7844fb5e567cf37acc00fdd3e1f3e6b89f7b4601ce');
const mpg123Licences = rd('public/vendor/mpg123-decoder-1.0.3/LICENSES.txt');
for (const text of ['8f2428c1cd96b54dab74836c8471ff75fe35cbee', '08247b317163175e62035893af3ff9e71a5dfefd', 'GNU LESSER GENERAL PUBLIC LICENSE', 'simple-yenc — MIT', 'Mark Adler']) assert.ok(mpg123Licences.includes(text), text);
console.log('x16 licence ok');

const flacLicences = rd('public/vendor/flac-decoder-0.2.11/LICENSES.txt');
for (const text of ['Copyright (c) 2021-2026 Ethan Halsall', 'Copyright 2020-2023 Ethan Halsall', 'Josh Coalson', 'Xiph.Org Foundation', 'Mark Adler', 'GNU LESSER GENERAL PUBLIC LICENSE', 'GNU GENERAL PUBLIC LICENSE', '11530fe7d1ed6d78e6b968297e7f858c322704d2', '7834ca161922cd58f5e627d75b7dcc45dcce7e58']) assert.ok(flacLicences.includes(text), text);
assert.ok(!notices.includes('to be confirmed'), 'FLAC rights verified against exact upstream package');

assert.ok(notices.includes('Copyright (c) 2026 Dinkum') && notices.includes('Permission is hereby granted'), 'restored historical visual theme retains its MIT copyright and permission notice');
