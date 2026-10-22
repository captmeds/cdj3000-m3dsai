import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {script} from './fixtures/s4/record-onset-stream.mjs';
import * as M from '../public/src/core/beatgrid.js';
const gold=JSON.parse(readFileSync(new URL('./fixtures/s4/onset-stream-golden.json',import.meta.url)));
const actual=script(M);
const round=x=>typeof x==='number'&&Number.isFinite(x)?+x.toPrecision(12):Array.isArray(x)?x.map(round):x&&typeof x==='object'?Object.fromEntries(Object.entries(x).map(([k,v])=>[k,round(v)])):x;
assert.equal(actual.length,gold.length);
for(let i=0;i<gold.length;i++)assert.deepEqual(round(actual[i]),round(gold[i]),'onset stream state '+i);
console.log(actual.length,'pre-recorded onset preprocessing states pass');

const {script:extra}=await import('./fixtures/s4/record-onset-stream-extra.mjs');
const extraGold=JSON.parse(readFileSync(new URL('./fixtures/s4/onset-stream-extra-golden.json',import.meta.url)));
const extraActual=extra(M);assert.equal(extraActual.length,extraGold.length);
for(let i=0;i<extraGold.length;i++)assert.deepEqual(round(extraActual[i]),round(extraGold[i]),'segmented onset state '+i);
const {script:tempo}=await import('./fixtures/s4/record-onset.mjs');
const tempoGold=JSON.parse(readFileSync(new URL('./fixtures/s4/onset-golden.json',import.meta.url)));
const tempoActual=tempo(M);
// Onset settings/difference/peak states stay exact. Tempo/grid states were replaced in S4g by an
// original estimator (docs/rewrite-s4g.md): they are checked against the synthetic ground truth
// (true BPM and first beat) instead of the previous implementation's outputs.
for(let i=0;i<tempoGold.length;i++){const g=tempoGold[i];if(!g.case){assert.deepEqual(round(tempoActual[i]),round(g),'unchanged onset state '+i);continue;}
 const {rate,bpm,offset}=g.case,grid=tempoActual[i].grid,p=60/bpm,d=(((grid.offset-offset)%p)+1.5*p)%p-p/2;
 assert.ok(Math.abs(grid.bpm-bpm)<0.011,`S4g bpm ${rate}/${bpm}: ${grid.bpm}`);assert.ok(Math.abs(d)<(rate<16000?0.004:0.002),`S4g first beat ${rate}/${bpm}/${offset}: ${d*1000} ms`);
 assert.ok(grid.confidence>=0.4&&grid.beats>=4,'S4g grid accepted '+i);assert.ok(Math.abs(tempoActual[i].estimate.bpm-bpm)<1,'S4g coarse tempo '+i);}
assert.throws(()=>new M.OnsetStream({hop:0}),RangeError);
console.log(extraGold.length,'segmented/threshold states and',tempoGold.length,'tempo/grid states pass');
