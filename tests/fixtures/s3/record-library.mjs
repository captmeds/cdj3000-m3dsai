// Records library.js behaviour (analysis results, ingest/blocks, describeTrack) on deterministic signals.
import { writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
const h = (a) => createHash('sha1').update(Buffer.from(a.buffer, a.byteOffset, a.byteLength)).digest('hex').slice(0, 12);
const hw = (w) => Object.fromEntries(Object.entries(w).map(([k, v]) => [k, v && v.buffer ? h(v) : (typeof v === 'object' && v ? hw(v) : v)]));
function clicks(sec, rate, bpm, seed) { const n = Math.ceil(sec * rate); const L = new Float32Array(n), R = new Float32Array(n); let s = seed;
  for (let i = 0; i < n; i++) { s = (s * 1664525 + 1013904223) >>> 0; const t = i / rate; const ph = (t * bpm / 60) % 1; const e = Math.exp(-ph * 40);
    L[i] = 0.6 * e * Math.sin(2 * Math.PI * 60 * t) + 0.05 * ((s / 4294967296) - 0.5) + 0.2 * Math.sin(2 * Math.PI * 220 * t); R[i] = L[i] * 0.8 + 0.1 * Math.sin(2 * Math.PI * 330 * t); } return [L, R]; }
export function script(Lb, B) {
  const out = [Lb.FALLBACK_BPM];
  for (const [n, t] of [['a.mp3'], ['A.FLAC'], ['x.txt'], ['x', 'audio/x-foo'], ['x.aiff', 'text/plain'], [''], [null], ['a.opus'], ['b.caf'], ['c.wma']]) out.push(Lb.isSupportedAudioFile(n, t));
  const rate = 44100; const ch = clicks(20, rate, 124, 7);
  const a = Lb.analysePcm(ch, rate); out.push(hw(a.waveform), a.grid.bpm, a.grid.offset, a.grid.beats, a.grid.confidence, a.key);
  const frames = ch[0].length; const blocks = []; const ing = new Lb.TrackIngest({ frames, sampleRate: rate, channels: 2, emit: (i, d) => blocks.push([i, h(d)]) });
  for (let at = 0; at < frames; at += 10007) ing.push(ch.map((p) => p.subarray(at, at + 10007)), Math.min(10007, frames - at), at);
  const fin = ing.finish(); out.push(blocks, fin.grid.bpm, fin.grid.offset, hw(fin.waveform), fin.key);
  // segmented
  const segs = [{ from: 0, to: 6 * 32768 }, { from: 6 * 32768, to: frames }]; const parts = [];
  for (const s of segs) { const bl = []; const g = new Lb.TrackIngest({ frames, sampleRate: rate, channels: 2, from: s.from, to: s.to, emit: (i, d) => bl.push([i, h(d)]) });
    for (let at = g.analyser.start; at < g.end; at += 9000) g.push(ch.map((p) => p.subarray(at, at + 9000)), Math.min(9000, frames - at), at); parts.push(g.finishPart()); out.push(bl, g.analyser.start, g.end); }
  const m = Lb.mergeAnalysis(parts, { frames, sampleRate: rate }); out.push(m.grid.bpm, m.grid.offset, hw(m.waveform), m.key);
  // short track & short padding
  const sh = clicks(0.2, rate, 120, 1); const si = new Lb.TrackIngest({ frames: sh[0].length + 500, sampleRate: rate, channels: 1, emit: (i, d) => out.push(['sb', i, h(d)]) }); si.push(sh, sh[0].length); const sf = si.finish(); out.push(hw(sf.waveform), sf.grid, sf.key);
  try { new Lb.TrackIngest({ frames, sampleRate: rate, channels: 2, from: 5, emit() {} }); } catch (e) { out.push(e.message); }
  try { new Lb.TrackAnalyser({ frames: 1000, sampleRate: rate, from: 10 }); } catch (e) { out.push(e.message); }
  const keep = []; const ki = new Lb.TrackIngest({ frames, sampleRate: rate, channels: 2, keep: (i) => i < 2, emit: (i) => keep.push(i) }); ki.push(ch, frames); ki.finish(); out.push(keep);
  for (const meta of [{ channels: ch, sampleRate: rate, name: 'N', artist: 'A' }, { channels: ch, sampleRate: rate, bpm: 124.2, key: '8A' }, { channels: ch, sampleRate: rate, bpm: 90, keySemitone: 2, gridOffset: 0.3 }, { channels: [], duration: 5 }, { channels: ch, sampleRate: 0 }])
    out.push(Lb.describeTrack(meta, a));
  out.push(Lb.describeTrack({ channels: ch, sampleRate: rate }, { ...a, key: null }), Lb.describeTrack({ channels: ch, sampleRate: rate }, { ...a, grid: { bpm: 100, offset: 1, beats: 3, confidence: 0.9 } }, { fallbackBpm: 99 }));
  const at = Lb.analyseTrack({ channels: [ch[0], null], sampleRate: rate, name: 'T', bpm: 124 }); out.push({ ...at, waveform: hw(at.waveform) });
  try { Lb.analyseTrack({ channels: [] }); } catch (e) { out.push(e.message); }
  for (const g of [{ bpm: 120, beats: 4, confidence: 0.4 }, { bpm: 120, beats: 3, confidence: 0.9 }, { bpm: NaN, beats: 9, confidence: 1 }, { bpm: 0, beats: 9, confidence: 1 }, { bpm: 120, beats: 9, confidence: 0.39 }]) out.push(Lb.gridIsTrustworthy(g));
  return JSON.parse(JSON.stringify(out, (k, v) => (v && v.buffer instanceof ArrayBuffer ? h(v) : v)));
}
if (process.argv[2]) writeFileSync(new URL('./library-golden.json', import.meta.url), JSON.stringify(script(await import(process.argv[2]))));
