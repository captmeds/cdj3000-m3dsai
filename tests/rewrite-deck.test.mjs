import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync, mkdtempSync, rmSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Deck } from '../public/src/core/deck.js';
const root = new URL('../', import.meta.url).pathname;
function equivalent(actual, expected, path = '') {
  if (typeof actual === 'number' && typeof expected === 'number') {
    assert.ok(Math.abs(actual - expected) <= 1.1e-8, `${path}: ${actual} != ${expected}`);
  } else if (actual && expected && typeof actual === 'object' && typeof expected === 'object') {
    assert.deepEqual(Object.keys(actual).sort(), Object.keys(expected).sort(), path);
    for (const key of Object.keys(expected)) equivalent(actual[key], expected[key], path + '.' + key);
  } else assert.equal(actual, expected, path);
}
for (const [name, script] of [['golden', 'record'], ['contracts', 'record-contracts'], ['sequences', 'record-sequences'], ['flows', 'record-flows'], ['boundaries', 'record-boundaries']]) {
  test(`independent deck matches frozen ${name} public contracts`, () => {
    const directory = mkdtempSync(join(tmpdir(), 'deck-contract-'));
    try {
      const output = join(directory, 'actual.json');
      execFileSync(process.execPath, [root + `tests/fixtures/rewrite-deck/${script}.mjs`, root + 'public/src/core/deck.js', output]);
      const fixture = root + `tests/fixtures/rewrite-deck/${name}.json`;
      const expected = JSON.parse(name === 'golden' ? readFileSync(fixture, 'utf8') : gunzipSync(readFileSync(fixture + '.gz')).toString());
      equivalent(JSON.parse(readFileSync(output, 'utf8')), expected, name);
    } finally { rmSync(directory, { recursive: true, force: true }); }
  });
}
test('independent deck retains every public signature', () => {
  const signatures = JSON.parse(readFileSync(root + 'tests/fixtures/rewrite-deck/signatures.json', 'utf8'));
  const actual = Object.getOwnPropertyDescriptors(Deck.prototype);
  for (const {name, kind} of signatures) {
    assert.ok(actual[name], name);
    assert.equal(typeof (kind === 'get' ? actual[name].get : actual[name].value), 'function', name);
  }
});
