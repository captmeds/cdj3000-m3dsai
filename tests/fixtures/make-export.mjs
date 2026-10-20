// Builds a small synthetic rekordbox export (export.pdb + ANLZ DAT/EXT) following the
// published layout, for tests. Our own writer; not derived from any library code.
const LEN = 4096;
function devStr(s, { wide = false } = {}) {
  if (!wide && /^[\x00-\x7f]*$/.test(s) && s.length <= 126) return Uint8Array.from([((s.length + 1) << 1) | 1, ...Buffer.from(s, 'ascii')]);
  const body = Buffer.from(s, 'utf16le');
  const out = new Uint8Array(4 + body.length); out[0] = 0x90; new DataView(out.buffer).setUint16(1, 4 + body.length, true); out.set(body, 4); return out;
}
function page(index, type, next, rows) {
  const p = new Uint8Array(LEN); const v = new DataView(p.buffer);
  v.setUint32(4, index, true); v.setUint32(8, type, true); v.setUint32(12, next, true);
  const n = rows.length; const counts = (n & 0x1fff) | (n << 13);
  p[0x18] = counts & 0xff; p[0x19] = (counts >> 8) & 0xff; p[0x1a] = (counts >> 16) & 0xff; p[0x1b] = 0x24;
  let heap = 0;
  rows.forEach((row, i) => {
    p.set(row, 0x28 + heap);
    const g = Math.floor(i / 16), r = i % 16, base = LEN - g * 0x24;
    v.setUint16(base - 6 - 2 * r, heap, true);
    v.setUint16(base - 4, v.getUint16(base - 4, true) | (1 << r), true);
    heap += row.length + ((4 - (row.length % 4)) % 4);
  });
  return p;
}
function withStrings(fixedLen, fill, strings, ofsAt, wide = false) {
  const parts = strings.map((s) => devStr(s, { wide })); let total = fixedLen; const ofs = [];
  for (const s of parts) { ofs.push(total); total += s.length; }
  const row = new Uint8Array(total); const v = new DataView(row.buffer); fill(v);
  parts.forEach((s, i) => { row.set(s, ofs[i]); ofsAt(v, i, ofs[i]); }); return row;
}
export function makePdb({ tracks, artists, keys, tree, entries }) {
  const tables = [];
  const trackRows = tracks.map((t) => {
    const strings = new Array(21).fill(''); strings[14] = t.analyzePath; strings[16] = t.comment || ''; strings[17] = t.title; strings[19] = t.filePath.split('/').pop(); strings[20] = t.filePath;
    return withStrings(0x5e + 42, (v) => { v.setUint16(0, 0x24, true); v.setUint32(0x10, t.size || 0, true); v.setUint32(0x20, t.keyId || 0, true); v.setUint32(0x38, Math.round(t.bpm * 100), true); v.setUint32(0x44, t.artistId || 0, true); v.setUint32(0x48, t.id, true); v.setUint16(0x54, t.duration || 0, true); v.setUint8(0x59, t.rating || 0); v.setUint16(0x5a, 11, true); v.setUint8(0x58, t.colorId || 0); },
      strings, (v, i, o) => v.setUint16(0x5e + 2 * i, o, true), t.wide);
  });
  tables.push([0, trackRows]);
  tables.push([2, artists.map((a) => withStrings(10, (v) => { v.setUint16(0, 0x60, true); v.setUint32(4, a.id, true); v.setUint8(8, 3); }, [a.name], (v, i, o) => v.setUint8(9, o)))]);
  tables.push([5, keys.map((k) => withStrings(8, (v) => { v.setUint32(0, k.id, true); v.setUint32(4, k.id, true); }, [k.name], () => {}))]);
  tables.push([7, tree.map((n) => withStrings(0x14, (v) => { v.setUint32(0, n.parentId, true); v.setUint32(8, n.sort || 0, true); v.setUint32(0x0c, n.id, true); v.setUint32(0x10, n.folder ? 1 : 0, true); }, [n.name], () => {}))]);
  tables.push([8, entries.map((e) => { const r = new Uint8Array(12); const v = new DataView(r.buffer); v.setUint32(0, e.index, true); v.setUint32(4, e.trackId, true); v.setUint32(8, e.playlistId, true); return r; })]);
  // Fixed-size rows (key, tree) put the string straight after the fixed part.
  const pages = [];
  tables.forEach(([type, rows], i) => {
    // 18 rows per page max so the second row group is exercised for big tables.
    const chunks = []; for (let k = 0; k < rows.length; k += 18) chunks.push(rows.slice(k, k + 18)); if (!chunks.length) chunks.push([]);
    const first = pages.length + 1;
    chunks.forEach((c, j) => pages.push(page(first + j, type, j + 1 < chunks.length ? first + j + 1 : 0, c)));
    tables[i].push(first, first + chunks.length - 1);
  });
  const head = new Uint8Array(LEN); const hv = new DataView(head.buffer);
  hv.setUint32(4, LEN, true); hv.setUint32(8, tables.length, true);
  tables.forEach(([type, , first, last], i) => { const p = 0x1c + i * 16; hv.setUint32(p, type, true); hv.setUint32(p + 8, first, true); hv.setUint32(p + 12, last, true); });
  const out = new Uint8Array(LEN * (pages.length + 1)); out.set(head, 0); pages.forEach((p, i) => out.set(p, LEN * (i + 1))); return out;
}
function tagBytes(fourcc, lenHeader, body) {
  const out = new Uint8Array(12 + body.length); const v = new DataView(out.buffer);
  out.set(Buffer.from(fourcc, 'ascii'), 0); v.setUint32(4, lenHeader); v.setUint32(8, out.length); out.set(body, 12); return out;
}
const be = (n, bytes) => { const a = new Uint8Array(bytes); for (let i = bytes - 1; i >= 0; i -= 1) { a[i] = n & 0xff; n = Math.floor(n / 256); } return a; };
const cat = (...xs) => { const out = new Uint8Array(xs.reduce((s, x) => s + x.length, 0)); let o = 0; for (const x of xs) { out.set(x, o); o += x.length; } return out; };
export function makeAnlz({ beats = [], cues = [], ext = false, path = '' }) {
  const tags = [];
  if (path) { const p = Buffer.from(path + '\0', 'utf16le').swap16(); tags.push(tagBytes('PPTH', 0x10, cat(be(p.length, 4), p))); }
  if (!ext) {
    tags.push(tagBytes('PQTZ', 0x18, cat(be(0, 4), be(0x00800000, 4), be(beats.length, 4), ...beats.map((b) => cat(be(b.beat, 2), be(Math.round(b.bpm * 100), 2), be(b.ms, 4))))));
    for (const hot of [0, 1]) {
      const list = cues.filter((c) => (c.hot ? 1 : 0) === hot);
      const entries = list.map((c) => { const e = new Uint8Array(0x38); e.set(Buffer.from('PCPT'), 0); const v = new DataView(e.buffer); v.setUint32(4, 0x1c); v.setUint32(8, 0x38); v.setUint32(0x0c, c.hot || 0); e[0x1c] = c.loopMs ? 2 : 1; v.setUint32(0x20, c.ms); v.setUint32(0x24, c.loopMs || 0xffffffff); return e; });
      tags.push(tagBytes('PCOB', 0x18, cat(be(hot, 4), be(0, 2), be(entries.length, 2), be(0, 4), ...entries)));
    }
  } else {
    for (const hot of [0, 1]) {
      const list = cues.filter((c) => (c.hot ? 1 : 0) === hot);
      const entries = list.map((c) => {
        const comment = c.name ? Buffer.from(c.name + '\0', 'utf16le').swap16() : Buffer.alloc(0);
        const e = new Uint8Array(0x2c + comment.length + 4 + 4); e.set(Buffer.from('PCP2'), 0); const v = new DataView(e.buffer);
        v.setUint32(4, 0x10); v.setUint32(8, e.length); v.setUint32(0x0c, c.hot || 0); e[0x10] = c.loopMs ? 2 : 1; v.setUint32(0x14, c.ms); v.setUint32(0x18, c.loopMs || 0xffffffff);
        v.setUint32(0x28, comment.length); e.set(comment, 0x2c);
        if (c.rgb) { e[0x2c + comment.length] = 1; e.set(c.rgb, 0x2c + comment.length + 1); }
        return e;
      });
      tags.push(tagBytes('PCO2', 0x14, cat(be(hot, 4), be(entries.length, 2), be(0, 2), ...entries)));
    }
  }
  const body = cat(...tags);
  const head = new Uint8Array(0x1c); head.set(Buffer.from('PMAI'), 0); const hv = new DataView(head.buffer); hv.setUint32(4, 0x1c); hv.setUint32(8, 0x1c + body.length);
  return cat(head, body);
}
