// S2 clean-room modules: recorded behaviour (tests/fixtures/s2/*-golden.json) from the previous build.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const gold = (n) => JSON.parse(readFileSync(new URL(`./fixtures/s2/${n}-golden.json`, import.meta.url), 'utf8'));
const { script } = await import('./fixtures/s2/record-diagnostics.mjs');
assert.deepEqual(script(await import('../public/src/core/diagnostics.js')), gold('diagnostics'));
console.log('x16 diagnostics ok');
{ const { script } = await import('./fixtures/s2/record-quality.mjs');
  assert.deepEqual(script(await import('../public/src/ui/quality.js')), gold('quality')); console.log('x16 quality ok'); }
