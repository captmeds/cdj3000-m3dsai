// Records file-headers.js + blocks.js behaviour on synthetic WAV/AIFF/AIFC/MP3 byte streams.
import { writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
const h = (x) => createHash('sha1').update(Buffer.from(x.buffer ? new Uint8Array(x.buffer, x.byteOffset, x.byteLength) : x)).digest('hex').slice(0, 16);
function bytes(n, seed) { const b = new Uint8Array(n); let s = seed; for (let i = 0; i < n; i++) { s = (s * 1103515245 + 12345) >>> 0; b[i] = s >>> 24; } return b; }
const cat = (...parts) => { const n = parts.reduce((a, p) => a + p.length, 0); const o = new Uint8Array(n); let k = 0; for (const p of parts) { o.set(p, k); k += p.length; } return o; };
const str = (s) => Uint8Array.from(s, (c) => c.charCodeAt(0));
const u32 = (v, le) => { const b = new Uint8Array(4); new DataView(b.buffer).setUint32(0, v, le); return b; };
const u16 = (v, le) => { const b = new Uint8Array(2); new DataView(b.buffer).setUint16(0, v, le); return b; };
const ext80 = (rate) => { const b = new Uint8Array(10); let e = 16383 + 63; let m = BigInt(rate); while (m < (1n << 63n)) { m <<= 1n; e--; } b[0] = e >> 8; b[1] = e & 255; for (let i = 0; i < 8; i++) b[2 + i] = Number((m >> BigInt(56 - 8 * i)) & 255n); return b; };
function wav({ fmt = 1, ch = 2, rate = 44100, bits = 16, frames = 100, ext = false, junk = 0, dataLen }) {
  const bpf = ch * Math.ceil(bits / 8); const body = [u16(ext ? 0xfffe : fmt, true), u16(ch, true), u32(rate, true), u32(rate * bpf, true), u16(bpf, true), u16(bits, true)];
  if (ext) body.push(u16(22, true), u16(bits, true), u32(3, true), u16(fmt, true), new Uint8Array(14));
  const f = cat(...body); const data = bytes(frames * bpf, frames + bits);
  const parts = [str('fmt '), u32(f.length, true), f];
  if (junk) parts.unshift(str('JUNK'), u32(junk, true), new Uint8Array(junk + (junk & 1)));
  parts.push(str('data'), u32(dataLen ?? data.length, true), data);
  const all = cat(...parts); return cat(str('RIFF'), u32(all.length + 4, true), str('WAVE'), all);
}
function aiff({ ch = 2, rate = 48000, bits = 24, frames = 80, comp = null, off = 0 }) {
  const bpf = ch * Math.ceil((comp === 'fl32' ? 32 : bits) / 8); const data = bytes(frames * bpf, bits * 7 + frames);
  const comm = cat(u16(ch), u32(frames), u16(bits), ext80(rate), comp ? cat(str(comp), new Uint8Array(2)) : new Uint8Array(0));
  const ssnd = cat(u32(off), u32(0), new Uint8Array(off), data);
  const all = cat(str('COMM'), u32(comm.length), comm, str('SSND'), u32(ssnd.length), ssnd);
  return cat(str('FORM'), u32(all.length + 4), str(comp ? 'AIFC' : 'AIFF'), all);
}
function mp3({ id3 = 0, mpeg1 = true, mono = false, crc = false, tag = 'Info', lame = 'LAME', flags = 15, delay = 576, pad = 1234 }) {
  const hdr = new Uint8Array([0xff, mpeg1 ? 0xfb - (crc ? 1 : 0) : 0xf3 - (crc ? 1 : 0), 0x90, mono ? 0xc4 : 0x44]);
  const side = mpeg1 ? (mono ? 17 : 32) : (mono ? 9 : 17);
  const parts = [hdr, new Uint8Array(side + (crc ? 2 : 0)), str(tag), u32(flags)];
  if (flags & 1) parts.push(u32(4321)); if (flags & 2) parts.push(u32(99999)); if (flags & 4) parts.push(new Uint8Array(100)); if (flags & 8) parts.push(u32(50));
  const l = new Uint8Array(36); l.set(str(lame + '3.100')); l[21] = delay >> 4; l[22] = ((delay & 15) << 4) | (pad >> 8); l[23] = pad & 255; parts.push(l, new Uint8Array(300));
  const pre = id3 ? cat(str('ID3'), new Uint8Array([4, 0, id3 > 1 ? 0x10 : 0, 0, 0, 1, 5]), new Uint8Array(133 + (id3 > 1 ? 10 : 0))) : new Uint8Array(0);
  return cat(pre, new Uint8Array(id3 ? 0 : 7), ...parts);
}
export async function script(F, B) {
  const out = [];
  const files = [wav({}), wav({ bits: 8, ch: 1 }), wav({ bits: 24, frames: 33 }), wav({ bits: 32 }), wav({ fmt: 3, bits: 32 }), wav({ fmt: 3, bits: 64, ch: 1 }), wav({ ext: true, bits: 24 }), wav({ ext: true, fmt: 3, bits: 32 }),
    wav({ fmt: 2 }), wav({ bits: 12 }), wav({ junk: 301 }), wav({ dataLen: 0 }), wav({ dataLen: 0xffffffff }), wav({ ch: 6, bits: 16 }),
    aiff({}), aiff({ bits: 16, ch: 1 }), aiff({ bits: 8 }), aiff({ bits: 32 }), aiff({ comp: 'NONE' }), aiff({ comp: 'sowt', bits: 16 }), aiff({ comp: 'fl32' }), aiff({ comp: 'ulaw' }), aiff({ off: 6, rate: 44100 }), aiff({ rate: 22050, bits: 24 }),
    str('RIFFxxxxAVI LIST'), new Uint8Array(5), bytes(64, 3)];
  for (const f of files) {
    const read = async (o, n) => f.subarray(o, o + n);
    const L = await F.readPcmLayout(read, f.length); out.push(L);
    const L2 = await F.readPcmLayout(read, f.length - 5); out.push(L2 && L2.frames);
    if (L) {
      for (const [a, n] of [[0, 10], [5, 1000], [-3, 4], [L.frames - 2, 9]]) out.push(F.pcmRange(L, a, n));
      const r = F.pcmRange(L, 0, L.frames);
      for (const k of [1, 2, 8]) { const pl = F.pcmToFloat(L, f.subarray(r.offset, r.offset + r.length), r.frames, k); out.push(pl.length, pl.map(h)); }
    }
  }
  for (const r of [44100, 48000, 96000, 8000, 22050]) out.push(F.extendedFloat(ext80(r), 0));
  out.push(F.extendedFloat(new Uint8Array(10), 0), F.extendedFloat(new Uint8Array([0xc0, 0x0e, 0xac, 0x44, 0, 0, 0, 0, 0, 0]), 0));
  for (const m of [mp3({}), mp3({ id3: 1 }), mp3({ id3: 2 }), mp3({ mono: true }), mp3({ mpeg1: false }), mp3({ mpeg1: false, mono: true }), mp3({ crc: true }), mp3({ tag: 'Xing', flags: 1 }), mp3({ lame: 'Lavc' }), mp3({ lame: 'Lavf', flags: 0 }), mp3({ lame: 'L3.9' }), mp3({ lame: 'GOGO' }), mp3({ tag: 'VBRI' }), bytes(9000, 5), new Uint8Array(3)]) {
    const skip = F.id3v2Length(m); out.push(skip, F.readMp3Gapless(m.subarray(skip)));
  }
  out.push(F.MP3_DECODER_DELAY);
  // blocks
  out.push([B.BLOCK_FRAMES, B.WHOLE_TRACK_BYTES, B.AHEAD_SECONDS, B.BEHIND_SECONDS, B.POINT_SECONDS, B.POINT_LEAD_SECONDS, B.MAX_POINTS]);
  for (const fr of [0, 1, 32768, 32769, 1e6, 2e8]) out.push(B.blockCount(fr), B.trackBytes(fr, 2), B.heldWhole(fr, 2), B.heldWhole(fr, 1));
  out.push(B.blockBytes(1), B.blockBytes(2));
  const tr = [{ frames: 44100 * 300, rate: 44100, channels: 2 }, { frames: 44100 * 3600, rate: 44100, channels: 2 }, { frames: 48000 * 900, rate: 48000, channels: 1 }];
  const pts = Array.from({ length: 30 }, (_, i) => i * 61.3 - 1);
  for (const t of tr) for (const vs of [[], [{ position: 100, reverse: false, points: [] }], [{ position: 0.01, reverse: true, points: [3, 2000, 50] }, { position: 3000, reverse: false, points: pts }], [{ position: -5, reverse: false, points: [-1, 1e9] }]]) {
    const w = B.wantedBlocks(t, vs); out.push(w.length, h(Int32Array.from(w)));
  }
  for (const v of [0, 1, -1, 0.5, -0.5, 1 / 32768, 0.99999, -1.5, 2, NaN, Infinity, -Infinity, 0.000015, -0.000015, 0.3333]) out.push(B.toInt16(v));
  const mk = (n, s) => Float32Array.from(bytes(n * 4, s).subarray(0, n), (x) => (x - 128) / 100);
  for (const [n, ch, np] of [[10, 2, 2], [70000, 2, 2], [70000, 2, 1], [32768, 1, 2], [65536 + 3, 2, 3]]) {
    const planes = Array.from({ length: np }, (_, i) => mk(n, i + n)); const bl = B.toBlocks(planes, n, ch); out.push(bl.length, bl.map(h));
  }
  const em = []; const wr = new B.BlockWriter(2, 100000, (i, d) => em.push([i, h(d)]), (i) => i !== 1);
  const p = [mk(50000, 1), mk(50000, 2)]; out.push(wr.write(p, 30000), wr.next); wr.seek(2); out.push(wr.next, wr.write(p, 50000, 0), wr.write(p, 50000, 10)); wr.end(); wr.end(); out.push(em, wr.next);
  return JSON.parse(JSON.stringify(out));
}
if (process.argv[2]) { const F = await import(process.argv[2] + '/file-headers.js'); const B = await import(process.argv[2] + '/blocks.js'); writeFileSync(new URL('./headers-blocks-golden.json', import.meta.url), JSON.stringify(await script(F, B))); }
