// Exact versioned S4g expectations supplement, never rewrite, frozen S3 evidence.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
const directory = new URL('./fixtures/s3/', import.meta.url);
const overlay = JSON.parse(readFileSync(new URL('load-analysis-s4g-v1.json', directory)));
const frozen = JSON.parse(readFileSync(new URL('load-golden.json', directory)));
assert.equal(overlay.version, 1); assert.equal(overlay.platform, 'linux');
const names = ['a.flac', 'a.mp3'];
assert.deepEqual(Object.keys(overlay.fixtures).sort(), names);
assert.deepEqual(Object.keys(overlay.expectedAnalysis).sort(), ['chromium/a.flac', 'chromium/a.mp3', 'webkit/a.flac', 'webkit/a.mp3']);
for (const name of names) {
  const path = new URL('audio/' + name, directory);
  assert.equal(createHash('sha256').update(readFileSync(path)).digest('hex'), overlay.fixtures[name]);
  for (const browser of ['chromium', 'webkit']) {
    const key = `${browser}/${name}`, expected = overlay.expectedAnalysis[key];
    assert.deepEqual(Object.keys(expected).sort(), ['bpm', 'off']);
    assert.deepEqual(expected, {bpm: 161.78, off: 0.334}, key);
    // Original frozen measurements remain independently available.
    assert.equal(frozen[key].bpm, 92.39); assert.equal(frozen[key].off, 0.126);
  }
}
assert.equal(frozen['chromium/long.wav'].bpm, 128);
assert.equal(Math.abs(frozen['chromium/long.wav'].off), 0);
console.log('S4g exact analysis overlay: committed hashes, four browser expectations and frozen S3 evidence pass');
