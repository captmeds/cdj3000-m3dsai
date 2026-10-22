import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {script} from './fixtures/s5/record-dsp-buffers.mjs';
import * as M from '../public/src/audio/dsp-buffers.js';
const baseline=JSON.parse(readFileSync(new URL('./fixtures/s5/dsp-buffers-golden.json',import.meta.url)));
assert.deepEqual(script(M),baseline);
console.log('24 procedural buffer generator contracts match byte-for-byte');
