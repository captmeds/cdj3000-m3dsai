// Records segments.js pure helpers + runSegments scheduling with a fake helper pool.
import { writeFileSync } from 'node:fs';
export async function script(S) {
  const out = [S.SEGMENT_MIN_SECONDS, S.HELPER_STALL_MS, S.HELPER_IDLE_MS];
  const hadW = globalThis.Worker; globalThis.Worker = function () {};
  for (const [c, m] of [[0, undefined], [1, undefined], [2, 8], [4, 4], [8, 16], [16, 2], [3, 1], [6, 0]]) out.push(S.helperCount(c, m));
  delete globalThis.Worker; out.push(S.helperCount(8, 8)); if (hadW) globalThis.Worker = hadW;
  for (const [f, r, t, s] of [[44100 * 300, 44100, 4, true], [44100 * 300, 44100, 4, false], [44100 * 19, 44100, 4, true], [44100 * 45, 44100, 4, true], [48000 * 7200, 48000, 3, true], [1, 44100, 2, true], [44100 * 61, 44100, 1, true]]) out.push(S.planSegments(f, r, t, s));
  out.push(S.partTransfer({ waveform: { overview: { a: new Float32Array(2), b: new Float32Array(3) }, detail: { c: new Uint8Array(4) } }, grid: { coarse: new Float32Array(1), fine: new Float32Array(5) } }).map((b) => b.byteLength));
  const mkPool = (size, failOn = new Set()) => {
    const log = []; let n = 0; const idle = Array.from({ length: size }, () => ({ id: n++ }));
    return { log, failOn, size, acquire: async () => { const h = idle.shift() || null; log.push(['acq', h && h.id]); return h; }, release: (h) => { log.push(['rel', h.id]); idle.push(h); } };
  };
  for (const [nseg, size, fail] of [[1, 3, []], [4, 3, []], [4, 3, [2]], [6, 2, [0, 1]], [3, 0, []]]) {
    const pool = mkPool(size, new Set(fail)); const who = [];
    const segs = Array.from({ length: nseg }, (_, i) => ({ from: i * 10, to: i * 10 + 10 }));
    const parts = await S.runSegments(segs, {
      pool,
      local: async (s) => { who.push(['L', s.index]); for (let k = 0; k < 6; k++) await null; return 'L' + s.index; },
      remote: async (h, s) => { who.push(['R', h.id, s.index]); for (let k = 0; k < 2; k++) await null; if (pool.failOn.has(s.index) && !s.retried) { s.retried = 1; throw new Error('x'); } return 'R' + s.index; },
    });
    out.push(parts, who.length, pool.log.filter((l) => l[0] === 'acq').length);
  }
  return JSON.parse(JSON.stringify(out));
}
if (process.argv[2]) { const S = await import(process.argv[2]); writeFileSync(new URL('./segments-golden.json', import.meta.url), JSON.stringify(await script(S))); }
