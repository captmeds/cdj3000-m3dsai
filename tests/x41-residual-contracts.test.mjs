import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {record} from './fixtures/residual/record-contracts.mjs';
const expected=JSON.parse(readFileSync(new URL('./fixtures/residual/contracts-golden.json',import.meta.url)));

// CI Linux vs macOS differs by < 8e-18 in the accumulated FFT chroma weights.
// Permit one binary64 epsilon on the unit signal scale only for noninteger chroma
// weights. PCM/analysis hashes, dimensions, counts, metadata and all other fields
// still pass through the original deep comparison without normalization.
function compare(actual, reference) {
  const checked=actual.map((row,index)=>{
    const baseline=reference[index];
    if(row[0]!=='decode' || baseline?.[0]!=='decode' || !Array.isArray(row[3]?.chroma) || !Array.isArray(baseline[3]?.chroma)) return row;
    const chroma=row[3].chroma.map((value,bin)=>{
      const wanted=baseline[3].chroma[bin];
      if(typeof value!=='number' || typeof wanted!=='number' || !Number.isFinite(value) || !Number.isFinite(wanted) || Number.isInteger(value) || Number.isInteger(wanted)) return value;
      const tolerance=Number.EPSILON*Math.max(1,Math.abs(value),Math.abs(wanted));
      assert.ok(Math.abs(value-wanted)<=tolerance,`decode row ${index} chroma bin ${bin}: ${value} != ${wanted}`);
      return wanted;
    });
    return [...row.slice(0,3),{...row[3],chroma},...row.slice(4)];
  });
  assert.deepEqual(checked,reference);
}
compare(await record(new URL('../public/src/',import.meta.url).href),expected);

// Guard the comparison boundary: roundoff is accepted; material coefficient,
// integer, hash and structural changes must still fail.
const changed=mutate=>{const copy=structuredClone(expected);mutate(copy);return copy;};
const decodeIndex=expected.findIndex(row=>row[0]==='decode');
compare(changed(rows=>{rows[decodeIndex][3].chroma[0]+=8e-18;}),expected);
assert.throws(()=>compare(changed(rows=>{rows[decodeIndex][3].chroma[0]+=1e-12;}),expected));
const integerBin=expected[decodeIndex][3].chroma.findIndex(Number.isInteger);
assert.ok(integerBin>=0);
assert.throws(()=>compare(changed(rows=>{rows[decodeIndex][3].chroma[integerBin]+=Number.EPSILON*4;}),expected));
assert.throws(()=>compare(changed(rows=>{rows[decodeIndex][3].grid.coarse[2]='changed hash';}),expected));
assert.throws(()=>compare(changed(rows=>{rows[decodeIndex][3].chroma.pop();}),expected));
console.log('residual constructor, segment PCM/analysis and metadata contracts pass');
