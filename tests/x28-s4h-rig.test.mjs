// S4h: the original core/rig.js must reproduce every recorded black-box state of the previous Rig
// (full states for the base scenarios, per-case digests for 6 x 1500 longer random sequences).
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
const here = new URL('.', import.meta.url).pathname, rec = here + 'fixtures/s4/record-rig.mjs', rig = here + '../public/src/core/rig.js';
const run = (...a) => JSON.parse(execFileSync(process.execPath, [rec, rig, ...a.map(String)], { maxBuffer: 1 << 28 }).toString());
test('rig matches recorded black-box states', () => {
  const want = JSON.parse(readFileSync(here + 'fixtures/s4/rig-golden.json', 'utf8')), got = run();
  assert.deepEqual(got.exports, want.exports); assert.deepEqual(got.consts, want.consts); assert.deepEqual(got.syncTarget, want.syncTarget); assert.deepEqual(got.edges, want.edges);
  for (let i = 0; i < want.cases.length; i++) assert.deepEqual(got.cases[i], want.cases[i], 'case ' + i);
});
test('rig matches recorded digests of long random sequences', () => {
  const want = JSON.parse(readFileSync(here + 'fixtures/s4/rig-digests.json', 'utf8'));
  for (const [seed, digests] of Object.entries(want.seeds)) assert.deepEqual(run(seed, want.cases, want.steps), digests, 'seed ' + seed);
});
