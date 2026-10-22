// Optional numerical diagnosis; requires FFmpeg, unlike the ordinary overlay unit test.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {detectGrid} from '../../../public/src/core/tempo-grid.js';
const directory = new URL('./', import.meta.url);
const overlay = JSON.parse(readFileSync(new URL('load-analysis-s4g-v1.json', directory)));
for (const [name, digest] of Object.entries(overlay.fixtures)) {
  const path = new URL('audio/' + name, directory);
  assert.equal(createHash('sha256').update(readFileSync(path)).digest('hex'), digest);
  const bytes = execFileSync('ffmpeg', ['-v', 'error', '-i', path.pathname, '-f', 'f32le', '-ac', '2', '-ar', '44100', 'pipe:1'], {maxBuffer: 4 * 1024 * 1024});
  const pcm = new Float32Array(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
  const firstChannel = Float32Array.from({length: pcm.length / 2}, (_, i) => pcm[2 * i]);
  const grid = detectGrid(firstChannel, 44100);
  const actual = {bpm: +grid.bpm.toFixed(2), off: +grid.offset.toFixed(3)};
  for (const browser of ['chromium', 'webkit']) assert.deepEqual(actual, overlay.expectedAnalysis[`${browser}/${name}`]);
  console.log(JSON.stringify({name, sha256: digest, bpm: grid.bpm, offset: grid.offset, rounded: actual}));
}
