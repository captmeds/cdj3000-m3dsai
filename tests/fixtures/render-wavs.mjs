// Test-only: render the two fixture tracks (tests/fixtures/synth-track.js) to 16-bit WAVs in argv[2].
import { writeFileSync, mkdirSync } from 'node:fs';
import { demoLibrary, renderDemoTrack } from './synth-track.js';
const dir = process.argv[2]; mkdirSync(dir, { recursive: true });
for (const [i, s] of demoLibrary().entries()) {
  const r = renderDemoTrack(Object.assign({ sampleRate: 44100 }, s));
  const [l, rt] = r.channels, n = l.length, b = Buffer.alloc(44 + n * 4);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n * 4, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(2, 22);
  b.writeUInt32LE(r.sampleRate, 24); b.writeUInt32LE(r.sampleRate * 4, 28); b.writeUInt16LE(4, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 4, 40);
  const q = (x) => Math.round(Math.max(-1, Math.min(1, x)) * 32767);
  for (let k = 0, o = 44; k < n; k++, o += 4) { b.writeInt16LE(q(l[k]), o); b.writeInt16LE(q(rt[k]), o + 2); }
  writeFileSync(`${dir}/${i}-FIXTURE ${String.fromCharCode(65 + i)} ${s.bpm}.wav`, b);
}
