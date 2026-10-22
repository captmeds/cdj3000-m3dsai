import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {record} from './fixtures/residual/record-contracts.mjs';
const expected=JSON.parse(readFileSync(new URL('./fixtures/residual/contracts-golden.json',import.meta.url)));
assert.deepEqual(await record(new URL('../public/src/',import.meta.url).href),expected);
console.log('residual constructor, segment PCM/analysis and metadata contracts pass');
