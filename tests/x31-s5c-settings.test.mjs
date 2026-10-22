// S5c: the original core/settings.js must reproduce the recorded black-box behaviour of the previous module.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
const here = new URL('.', import.meta.url).pathname;
const rec = (...a) => execFileSync(process.execPath, [here + 'fixtures/s5/record-settings.mjs', here + '../public/src/core/settings.js', ...a], { maxBuffer: 1 << 29 });
test('settings matches recorded black-box states', () => {
  const want = JSON.parse(readFileSync(here + 'fixtures/s5/settings-golden.json', 'utf8'));
  const got = JSON.parse(rec().toString());
  for (const k of Object.keys(want)) assert.deepEqual(got[k], want[k], k);
});
test('settings matches recorded digests for extra seeds', () => {
  const want = JSON.parse(readFileSync(here + 'fixtures/s5/settings-digests.json', 'utf8'));
  for (const [s, h] of Object.entries(want)) assert.equal(createHash('sha256').update(rec(s, '150')).digest('hex'), h, 'seed ' + s);
});
