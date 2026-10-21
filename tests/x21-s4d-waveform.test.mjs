// Fixture was recorded and committed against the old module before replacement.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {script} from './fixtures/s4/record-waveform.mjs';
import * as W from '../public/src/core/waveform.js';
const golden=JSON.parse(readFileSync(new URL('./fixtures/s4/waveform-golden.json',import.meta.url)));
const round=x=>typeof x==='number'&&Number.isFinite(x)?+x.toPrecision(12):Array.isArray(x)?x.map(round):x&&typeof x==='object'?Object.fromEntries(Object.entries(x).map(([k,v])=>[k,round(v)])):x;
const actual=script(W);assert.equal(actual.length,golden.length);
for(let i=0;i<golden.length;i++)assert.deepEqual(round(actual[i]),round(golden[i]),'waveform public state '+i);
console.log('215 pre-recorded waveform states pass');
