import assert from 'node:assert/strict';
import { ChromaStream, detectKey, camelotFor, mergeChroma } from '../public/src/core/keydetect.js';
import { keySemitone } from '../public/src/core/media.js';
import { analyseTrack } from '../public/src/audio/library.js';
let n = 0; const t = (name, fn) => { fn(); n += 1; console.log('ok', name); };
const sr = 44100;
const hz = (midi) => 440 * 2 ** ((midi - 69) / 12);
// A progression in a key: i-iv-v-i (minor) or I-IV-V-I (major), with a kick on every beat at `bpm`.
function render(tonicMidi, minor, seconds = 24, bpm = 124) {
  const third = minor ? 3 : 4;
  const chords = [[0, third, 7], [5, 5 + third, 12], [7, 7 + (minor ? 3 : 4), 14], [0, third, 7]];
  const out = new Float32Array(sr * seconds); const beat = 60 / bpm;
  for (let i = 0; i < out.length; i += 1) {
    const time = i / sr; const chord = chords[Math.floor(time / 2) % 4];
    let v = 0; for (const iv of chord) v += 0.12 * Math.sin(2 * Math.PI * hz(tonicMidi + iv) * time);
    v += 0.08 * Math.sin(2 * Math.PI * hz(tonicMidi - 12) * time);
    const since = (time - 0.25) % beat; if (time >= 0.25 && since < 0.08) v += 0.9 * Math.sin(2 * Math.PI * 55 * since) * Math.exp(-since * 40);
    out[i] = v;
  }
  return out;
}
t('camelot conversion inverts media.keySemitone', () => {
  for (let pc = 0; pc < 12; pc += 1) for (const minor of [true, false]) assert.equal(keySemitone(camelotFor(pc, minor)), pc);
  assert.equal(camelotFor(9, true), '8A'); assert.equal(camelotFor(0, false), '8B');
});
for (const [midi, minor, want] of [[57, true, '8A'], [60, false, '8B'], [62, true, '7A'], [67, false, '9B'], [64, true, '9A']]) {
  t(`detects ${want}`, () => { const s = new ChromaStream(sr); const a = render(midi, minor); s.push(a, a.length, 0); const k = detectKey(s.part()); assert.equal(k.key, want, JSON.stringify(k)); });
}
t('segment chroma sums to the whole', () => {
  const a = render(57, true, 12); const whole = new ChromaStream(sr); whole.push(a, a.length, 0);
  const half = Math.floor(a.length / 2); const p1 = new ChromaStream(sr, { from: 0, to: half }); const p2 = new ChromaStream(sr, { from: half, to: a.length });
  p1.push(a, a.length, 0); p2.push(a, a.length, 0); assert.equal(detectKey(mergeChroma([p1.part(), p2.part()])).key, detectKey(whole.part()).key);
});
t('silence gives no key', () => { const s = new ChromaStream(sr); const z = new Float32Array(sr * 3); s.push(z, z.length, 0); assert.equal(detectKey(s.part()), null); });
t('file analysis: BPM, first beat and key feed the track', () => {
  const a = render(57, true, 30, 124);
  const tr = analyseTrack({ channels: [a, a], sampleRate: sr, name: 'x' });
  assert.equal(tr.key, '8A'); assert.equal(tr.keyName, 'Am'); assert.equal(tr.keySemitone, 9); assert.equal(tr.keyDetected, true);
  assert.ok(Math.abs(tr.bpm - 124) < 0.6, `bpm ${tr.bpm}`);
  const beat = 60 / tr.bpm; const off = ((tr.gridOffset - 0.25) % beat + beat) % beat; assert.ok(Math.min(off, beat - off) < 0.03, `offset ${tr.gridOffset}`);
});
t('a demo key is kept', () => { const a = render(57, true, 10); const tr = analyseTrack({ channels: [a], sampleRate: sr, keySemitone: 3 }); assert.equal(tr.keySemitone, 3); assert.equal(tr.keyDetected, false); });
console.log(`PASS ${n} tests`);
