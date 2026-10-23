// S5d: the original core/mixer.js must reproduce the recorded black-box behaviour of the previous module.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
const here = new URL('.', import.meta.url).pathname;
const rec = (...a) => execFileSync(process.execPath, [here + 'fixtures/s5/record-mixer.mjs', here + '../public/src/core/mixer.js', ...a], { maxBuffer: 1 << 29 });
test('mixer matches recorded black-box states', () => {
  const want = JSON.parse(readFileSync(here + 'fixtures/s5/mixer-golden.json', 'utf8'));
  const got = JSON.parse(rec().toString());
  for (const k of Object.keys(want)) assert.deepEqual(got[k], want[k], k);
});
test('mixer matches recorded digests for extra seeds', () => {
  const want = JSON.parse(readFileSync(here + 'fixtures/s5/mixer-digests.json', 'utf8'));
  for (const [s, h] of Object.entries(want)) assert.equal(createHash('sha256').update(rec(s, '100')).digest('hex'), h, 'seed ' + s);
});
