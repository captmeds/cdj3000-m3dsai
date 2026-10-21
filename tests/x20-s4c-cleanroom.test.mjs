import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {script} from './fixtures/s4/record-hotcues.mjs';
import * as hotcues from '../public/src/core/hotcues.js';
const expected=JSON.parse(readFileSync(new URL('./fixtures/s4/hotcues-golden.json',import.meta.url),'utf8')),actual=script(hotcues);
assert.equal(actual.length,expected.length);
for(let i=0;i<expected.length;i++)assert.deepEqual(actual[i],expected[i],`hot cues #${i}: ${expected[i].name}`);
console.log(`x20 hot cues ${expected.length} public states match`);
