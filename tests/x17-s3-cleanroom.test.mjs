// S3 clean-room modules: recorded behaviour from the previous build (tests/fixtures/s3/*-golden.json).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const gold = (n) => JSON.parse(readFileSync(new URL(`./fixtures/s3/${n}-golden.json`, import.meta.url), 'utf8'));
// floats compared to 12 significant digits (last-ulp libm differences across CI hosts)
const R = (v) => typeof v === "number" ? (Number.isFinite(v) && !Number.isInteger(v) ? +v.toPrecision(12) : v) : Array.isArray(v) ? v.map(R) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, R(x)])) : v;
{ const { script } = await import('./fixtures/s3/record-headers-blocks.mjs');
  assert.deepEqual(R(await script(await import('../public/src/audio/file-headers.js'), await import('../public/src/audio/blocks.js'))), R(gold('headers-blocks'))); console.log('x17 headers+blocks ok'); }
{ const { script } = await import('./fixtures/s3/record-segments.mjs');
  assert.deepEqual(R(await script(await import('../public/src/audio/segments.js'))), R(gold('segments'))); console.log('x17 segments ok'); }
{ const { script } = await import('./fixtures/s3/record-loader.mjs');
  assert.deepEqual(R(await script(await import('../public/src/audio/track-loader.js'))), R(gold('loader'))); console.log('x17 loader ok'); }
{ const { script } = await import('./fixtures/s3/record-library.mjs');
  const now = R(script(await import('../public/src/audio/library.js'))); assert.deepEqual(now, R(gold('library')));
  // S4g replaced tempo/grid estimation: versus the pre-S4g recording only grid fields may differ.
  const GRID = new Set(['bpm', 'offset', 'beats', 'confidence', 'onsetCount', 'gridDeviation', 'gridOffset', 'gridConfidence']), GRID_TOP = new Set([12, 13, 14, 15, 18, 19, 28, 29]);
  const walk = (x, y, path, key) => { if (JSON.stringify(x) === JSON.stringify(y)) return; if (x && y && typeof x === 'object' && typeof y === 'object') { for (const k of new Set([...Object.keys(x), ...Object.keys(y)])) walk(x[k], y[k], path + '.' + k, k); return; }
    assert.ok(GRID.has(key) || (path.split('.').length === 2 && GRID_TOP.has(+key)), 'non-grid library change at ' + path); };
  walk(now, R(gold('library-pre-s4g')), '', '');
  console.log('x17 library ok'); }
{ // demo tracks: new synthesis (spec checks, not sample-identical to the old build)
  const D = await import('./fixtures/synth-track.js'); const Lb = await import('../public/src/audio/library.js');
  assert.deepEqual(D.demoLibrary().map((t) => [t.bpm, t.seed, t.name, t.keySemitone]), [[128, 1, 'SUN LOOP', 0], [126, 4, 'DEEP ROOM', 3]]);
  for (const spec of D.demoLibrary()) {
    const r = D.renderDemoTrack(spec); const t = Lb.analyseTrack(r);
    assert.equal(t.bpm, spec.bpm); assert.ok(t.gridDetected); assert.ok(Math.abs(t.gridOffset) < 0.005, 'grid starts at 0');
    assert.equal(r.channels[0].length, Math.ceil(32 * 4 * 60 / spec.bpm * 44100)); assert.equal(r.key, ['8A', '9A', '10A', '11A'][spec.seed % 4]);
    let peak = 0; for (const c of r.channels) for (const v of c) peak = Math.max(peak, Math.abs(v)); assert.ok(peak > 0.3 && peak <= 1);
    const again = D.renderDemoTrack(spec); assert.deepEqual(again.channels[1].subarray(5000, 5100), r.channels[1].subarray(5000, 5100));
  }
  const p = D.renderToneTrack({ seconds: 1, frequency: 441 }); assert.equal(p.channels[0].length, 44100); assert.ok(Math.abs(p.channels[0][25] - 0.5) < 1e-6); assert.equal(p.name, 'PROBE TONE');
  console.log('x17 demo ok'); }
{ const { script } = await import('./fixtures/s3/record-media.mjs');
  assert.deepEqual(R(await script(await import('../public/src/core/media.js'))), R(gold('media'))); console.log('x17 media ok'); }
