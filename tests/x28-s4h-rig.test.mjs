// S4h: the original core/rig.js must reproduce every recorded black-box state of the previous Rig.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
const here = new URL('.', import.meta.url).pathname;
test('rig matches recorded black-box states', () => {
  const want = JSON.parse(readFileSync(here + 'fixtures/s4/rig-golden.json', 'utf8'));
  const got = JSON.parse(execFileSync(process.execPath, [here + 'fixtures/s4/record-rig.mjs', here + '../public/src/core/rig.js'], { maxBuffer: 1 << 28 }).toString());
  assert.deepEqual(got.exports, want.exports); assert.deepEqual(got.consts, want.consts); assert.deepEqual(got.syncTarget, want.syncTarget);
  for (let i = 0; i < want.cases.length; i++) assert.deepEqual(got.cases[i], want.cases[i], 'case ' + i);
});
