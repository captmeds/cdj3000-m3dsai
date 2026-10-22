// S5a: the original core/midi.js must reproduce the recorded black-box behaviour of the previous module.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
const here = new URL('.', import.meta.url).pathname;
test('midi matches recorded black-box states', () => {
  const want = JSON.parse(readFileSync(here + 'fixtures/s5/midi-golden.json', 'utf8'));
  const got = JSON.parse(execFileSync(process.execPath, [here + 'fixtures/s5/record-midi.mjs', here + '../public/src/core/midi.js'], { maxBuffer: 1 << 28 }).toString());
  for (const k of Object.keys(want)) assert.deepEqual(got[k], want[k], k);
});
