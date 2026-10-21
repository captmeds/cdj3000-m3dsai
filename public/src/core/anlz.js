// Copyright (c) 2026 M3DS AI. All rights reserved. See LICENSE.
/**
 * R2: rekordbox analysis files (ANLZnnnn.DAT / .EXT), read from the published format
 * description (Deep Symmetry, "Analysis Files"). Big-endian. Reads the beat grid
 * (PQTZ), cue lists (PCOB, and the extended PCO2 with names and colours) and the path
 * (PPTH). Nothing else is needed by the decks.
 */
function utf16be(bytes) {
  let out = '';
  for (let i = 0; i + 1 < bytes.length; i += 2) {
    const c = (bytes[i] << 8) | bytes[i + 1];
    if (c === 0) break;
    out += String.fromCharCode(c);
  }
  return out;
}

export function parseAnlz(buffer) {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const fourcc = (p) => String.fromCharCode(bytes[p], bytes[p + 1], bytes[p + 2], bytes[p + 3]);
  if (bytes.length < 12 || fourcc(0) !== 'PMAI') throw new Error('Not a rekordbox ANLZ file');
  const out = { beats: [], cues: [], extCues: [], path: '' };
  let pos = view.getUint32(4);
  while (pos + 12 <= bytes.length) {
    const tag = fourcc(pos);
    const lenTag = view.getUint32(pos + 8);
    if (lenTag < 12) break;
    const end = Math.min(bytes.length, pos + lenTag);
    if (tag === 'PQTZ') {
      const n = view.getUint32(pos + 0x14);
      for (let i = 0; i < n && pos + 0x18 + i * 8 + 8 <= end; i += 1) {
        const e = pos + 0x18 + i * 8;
        out.beats.push({ beat: view.getUint16(e), bpm: view.getUint16(e + 2) / 100, ms: view.getUint32(e + 4) });
      }
    } else if (tag === 'PPTH') {
      const len = view.getUint32(pos + 0x0c);
      out.path = utf16be(bytes.subarray(pos + 0x10, Math.min(end, pos + 0x10 + len)));
    } else if (tag === 'PCOB') {
      const hot = view.getUint32(pos + 0x0c) === 1;
      const n = view.getUint16(pos + 0x12);
      let e = pos + 0x18;
      for (let i = 0; i < n && e + 0x38 <= end; i += 1, e += 0x38) {
        if (fourcc(e) !== 'PCPT') break;
        const type = bytes[e + 0x1c];
        out.cues.push({ hot, hotCue: view.getUint32(e + 0x0c), loop: type === 2, ms: view.getUint32(e + 0x20), loopMs: view.getUint32(e + 0x24), name: '', color: null });
      }
    } else if (tag === 'PCO2') {
      const hot = view.getUint32(pos + 0x0c) === 1;
      const n = view.getUint16(pos + 0x10);
      let e = pos + 0x14;
      for (let i = 0; i < n && e + 0x1c <= end; i += 1) {
        if (fourcc(e) !== 'PCP2') break;
        const lenEntry = view.getUint32(e + 8);
        const entryEnd = Math.min(end, e + lenEntry);
        const type = bytes[e + 0x10];
        const cue = { hot, hotCue: view.getUint32(e + 0x0c), loop: type === 2, ms: view.getUint32(e + 0x14), loopMs: view.getUint32(e + 0x18), name: '', color: null };
        if (e + 0x2c <= entryEnd) {
          const lenComment = view.getUint32(e + 0x28);
          if (lenComment > 0 && e + 0x2c + lenComment <= entryEnd) cue.name = utf16be(bytes.subarray(e + 0x2c, e + 0x2c + lenComment));
          const c = e + 0x2c + lenComment;
          if (c + 4 <= entryEnd && (bytes[c] || bytes[c + 1] || bytes[c + 2] || bytes[c + 3])) {
            cue.color = `#${[bytes[c + 1], bytes[c + 2], bytes[c + 3]].map((x) => x.toString(16).padStart(2, '0')).join('')}`;
          }
        }
        out.extCues.push(cue);
        if (lenEntry < 0x10) break;
        e += lenEntry;
      }
    }
    pos += lenTag;
  }
  return out;
}

/** PQTZ beats as rekordbox XML-style TEMPO rows (a new row wherever the tempo changes). */
export function beatsToTempos(beats) {
  const tempos = [];
  let last = null;
  for (const b of beats) {
    if (last === null || Math.abs(b.bpm - last) > 0.001) {
      tempos.push({ inizio: b.ms / 1000, bpm: b.bpm, metro: '4/4', battito: b.beat });
      last = b.bpm;
    }
  }
  return tempos;
}

/** Cues (extended list preferred, as the format notes advise) as the deck's hot cues and memory list. */
export function cuesFromAnlz(anlzList) {
  const all = anlzList.flatMap((a) => (a.extCues.length ? a.extCues : a.cues));
  const hotCues = new Array(8).fill(null);
  const memory = [];
  const seen = new Set();
  for (const c of all) {
    const key = `${c.hot ? c.hotCue : 'm'}:${c.ms}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const at = c.ms / 1000;
    const cue = { at, loop: c.loop && c.loopMs > c.ms ? { in: at, out: c.loopMs / 1000 } : null, name: c.name || '', color: c.color };
    if (c.hot && c.hotCue >= 1 && c.hotCue <= 8) hotCues[c.hotCue - 1] = cue;
    else if (!c.hot) memory.push(cue);
  }
  memory.sort((a, b) => a.at - b.at);
  return { hotCues, memory };
}
