import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const rd = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const L = rd('public/LICENSE');
assert.ok(L.includes('Copyright (c) 2026 M3DS AI (m3dsai.com). All rights reserved.') && L.includes('meds@m3dsai.com') && /NO WARRANTY/.test(L) && /LIMITATION OF LIABILITY/.test(L));
assert.ok(!L.includes('Permission is hereby granted'), 'MIT text moved out of LICENSE');
assert.equal(rd('public/LICENSE.txt'), L); assert.equal(rd('LICENSE'), L);
for (const n of ['public/THIRD-PARTY-NOTICES.md', 'THIRD-PARTY-NOTICES.md']) {
  const t = rd(n); assert.ok(t.includes('Copyright (c) 2026 Dinkum') && t.includes('Permission is hereby granted, free of charge') && t.includes('CDJ-3000 In Browser'), n);
}
const W = rd('worker/index.js'); assert.ok(W.includes("p === '/terms'") && W.includes('paid, written commercial licence'));
assert.ok(rd('public/src/ui/about.js').includes('href="/terms"'));
assert.ok(rd('public/src/core/units.js').startsWith('// Copyright (c) 2026 M3DS AI. All rights reserved. See LICENSE.'));
assert.ok(rd('public/src/core/deck.js').startsWith('// Copyright (c) 2026 M3DS AI. All rights reserved. See LICENSE.'));
assert.ok(rd('docs/rewrite-deck.md').includes('independent'));
assert.ok(!rd('public/vendor/mediabunny-1.56.2/mediabunny.min.mjs').includes('M3DS'), 'vendor untouched');
console.log('x16 licence ok');
