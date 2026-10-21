import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {script} from './fixtures/s4/record-grid-timing.mjs';
import * as G from '../public/src/core/beatgrid.js';
const gold=JSON.parse(readFileSync(new URL('./fixtures/s4/grid-timing-golden.json',import.meta.url)));
const R=x=>typeof x==='number'&&Number.isFinite(x)?+x.toPrecision(12):Array.isArray(x)?x.map(R):x&&typeof x==='object'?Object.fromEntries(Object.entries(x).map(([k,v])=>[k,R(v)])):x;
const actual=script(G);assert.equal(actual.length,gold.length);for(let i=0;i<gold.length;i++)assert.deepEqual(R(actual[i]),R(gold[i]),'grid timing state '+i);
console.log(actual.length,'pre-recorded grid/tap states pass');
