// S4 clean-room modules: black-box recordings of the previous build (tests/fixtures/s4/*-golden.json).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const gold = (n) => JSON.parse(readFileSync(new URL(`./fixtures/s4/${n}-golden.json`, import.meta.url), 'utf8'));
const R = (v) => typeof v === 'number' ? (Number.isFinite(v) && !Number.isInteger(v) ? +v.toPrecision(10) : v) : Array.isArray(v) ? v.map(R) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, R(x)])) : v;
for (const [name, mod] of [['tempo', '../public/src/core/tempo.js'], ['loop', '../public/src/core/loop.js']]) {
  const { script } = await import(`./fixtures/s4/record-${name}.mjs`);
  const got = R(await script(await import(mod))); const want = R(gold(name));
  for (let i = 0; i < want.length; i++) assert.deepEqual(got[i], want[i], `${name} #${i}`);
  assert.equal(got.length, want.length); console.log(`x18 ${name} ok`);
}
