// S4b clean-room modules: black-box recordings of the previous build (tests/fixtures/s4/*-golden.json).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const gold = (n) => JSON.parse(readFileSync(new URL(`./fixtures/s4/${n}-golden.json`, import.meta.url), 'utf8'));
const R = (v) => typeof v === 'number' ? (Number.isFinite(v) && !Number.isInteger(v) ? +v.toPrecision(9) : v) : Array.isArray(v) ? v.map(R) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, R(x)])) : v;
for (const [name, mod] of [['transport', '../public/src/core/transport.js']]) {
  const { script } = await import(`./fixtures/s4/record-${name}.mjs`);
  const got = R(await script(await import(mod))); const want = R(gold(name));
  for (let i = 0; i < want.length; i++) assert.deepEqual(got[i], want[i], `${name} #${i}`);
  assert.equal(got.length, want.length); console.log(`x19 ${name} ok`);
}

// A paused animation tick and WIDE -100% tempo must never poison the playhead.
const {Playhead}=await import('../public/src/core/transport.js');
const stopped=new Playhead({trackSeconds:60,vinylSpeedAdjust:1,vinylSpeedAdjustMode:'RELEASE'});
stopped.setRate(0);stopped.play();stopped.jogTouch();
for(const dt of [0,-1,NaN,Infinity]){const before=stopped.position;stopped.advance(dt);assert.equal(stopped.position,before);}
stopped.jogRelease();stopped.advance(1/60);assert.ok(Number.isFinite(stopped.effectiveRate));assert.ok(Number.isFinite(stopped.position));
