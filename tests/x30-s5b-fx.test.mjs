// S5b: the original core/fx.js must reproduce the recorded black-box behaviour of the previous module.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
const here = new URL('.', import.meta.url).pathname;
const rec = (...a) => execFileSync(process.execPath, [here + 'fixtures/s5/record-fx.mjs', here + '../public/src/core/fx.js', ...a], { maxBuffer: 1 << 29 });
test('fx matches recorded black-box states', () => {
  const want = JSON.parse(readFileSync(here + 'fixtures/s5/fx-golden.json', 'utf8'));
  const got = JSON.parse(rec().toString());
  for (const k of Object.keys(want)) assert.deepEqual(got[k], want[k], k);
});
test('fx matches recorded digests for extra seeds', () => {
  const want = JSON.parse(readFileSync(here + 'fixtures/s5/fx-digests.json', 'utf8'));
  for (const [s, h] of Object.entries(want)) assert.equal(createHash('sha256').update(rec(s, '300')).digest('hex'), h, 'seed ' + s);
});
