// Copyright (c) 2026 M3DS AI. All rights reserved. See LICENSE.
/**
 * R2: a reader for rekordbox USB/SD exports — PIONEER/rekordbox/export.pdb (the
 * DeviceSQL database) — written for this app from the published format description
 * (Deep Symmetry, "DJ Link Ecosystem Analysis: Database Exports"). Little-endian
 * throughout. Only reading; nothing is ever written back to the device.
 */

export const TABLE = { tracks: 0, genres: 1, artists: 2, albums: 3, labels: 4, keys: 5, colors: 6, playlistTree: 7, playlistEntries: 8 };

const STRING_SLOTS = ['isrc', 'lyricist', 's2', 's3', 's4', 'message', 'publishInfo', 'autoloadHotcues', 's5', 's6', 'dateAdded', 'releaseDate', 'mixName', 's7', 'analyzePath', 'analyzeDate', 'comment', 'title', 's8', 'filename', 'filePath'];
const FILE_TYPES = { 1: 'MP3 File', 4: 'M4A File', 5: 'FLAC File', 11: 'WAV File', 12: 'AIFF File' };

/** A DeviceSQL string at `pos` (short ASCII, long ASCII or UTF-16LE). */
export function readDeviceString(view, pos) {
  if (pos < 0 || pos >= view.byteLength) return '';
  const lk = view.getUint8(pos);
  const bytes = (start, length) => new Uint8Array(view.buffer, view.byteOffset + start, Math.max(0, Math.min(length, view.byteLength - start)));
  if (lk & 1) return new TextDecoder('ascii').decode(bytes(pos + 1, (lk >> 1) - 1));
  const length = view.getUint16(pos + 1, true);
  const body = bytes(pos + 4, length - 4);
  if (lk === 0x40) return new TextDecoder('ascii').decode(body);
  if (lk === 0x90) {
    // An ISRC is marked 0x90 but holds 0x03, ASCII and a NUL (see the format notes).
    if (body[0] === 0x03) return new TextDecoder('ascii').decode(body.subarray(1)).replace(/\0+$/, '');
    return new TextDecoder('utf-16le').decode(body).replace(/\0+$/, '');
  }
  if (lk === 0x20) return new TextDecoder('utf-8').decode(body);
  return '';
}

/** Every present row of one table, as `{ view, base }` (base = row start in the file). */
export function* tableRows(view, type) {
  const lenPage = view.getUint32(4, true);
  const numTables = view.getUint32(8, true);
  for (let t = 0; t < numTables; t += 1) {
    const ptr = 0x1c + t * 16;
    if (view.getUint32(ptr, true) !== type) continue;
    let page = view.getUint32(ptr + 8, true);
    const last = view.getUint32(ptr + 12, true);
    const seen = new Set();
    while (!seen.has(page)) {
      seen.add(page);
      const start = page * lenPage;
      if (start + lenPage > view.byteLength) break;
      const flags = view.getUint8(start + 0x1b);
      if ((flags & 0x40) === 0) {
        const counts = view.getUint8(start + 0x18) | (view.getUint8(start + 0x19) << 8) | (view.getUint8(start + 0x1a) << 16);
        const offsets = counts & 0x1fff;
        const groups = offsets > 0 ? Math.floor((offsets - 1) / 16) + 1 : 0;
        for (let g = 0; g < groups; g += 1) {
          const base = start + lenPage - g * 0x24;
          const present = view.getUint16(base - 4, true);
          for (let r = 0; r < 16 && g * 16 + r < offsets; r += 1) {
            if (!((present >> r) & 1)) continue;
            const ofs = view.getUint16(base - 6 - 2 * r, true);
            yield { view, base: start + 0x28 + ofs };
          }
        }
      }
      if (page === last) break;
      page = view.getUint32(start + 0x0c, true);
    }
  }
}

const u32 = (v, p) => v.getUint32(p, true);
const u16 = (v, p) => v.getUint16(p, true);

function nameNearFar(view, base, nearAt, farAt) {
  const subtype = u16(view, base);
  const ofs = subtype & 0x04 ? u16(view, base + farAt) : view.getUint8(base + nearAt);
  return readDeviceString(view, base + ofs);
}

/** Parse export.pdb into plain tables. */
export function parsePdb(buffer) {
  const view = buffer instanceof DataView ? buffer : new DataView(buffer instanceof ArrayBuffer ? buffer : buffer.buffer, buffer.byteOffset || 0, buffer.byteLength);
  if (view.byteLength < 0x2c || view.getUint32(0, true) !== 0) throw new Error('Not a rekordbox export.pdb');
  const lookup = (type, read) => { const m = new Map(); for (const { base } of tableRows(view, type)) { const [id, v] = read(base); m.set(id, v); } return m; };
  const artists = lookup(TABLE.artists, (b) => [u32(view, b + 4), nameNearFar(view, b, 9, 0x0a)]);
  const albums = lookup(TABLE.albums, (b) => [u32(view, b + 0x0c), nameNearFar(view, b, 0x15, 0x16)]);
  const genres = lookup(TABLE.genres, (b) => [u32(view, b), readDeviceString(view, b + 4)]);
  const labels = lookup(TABLE.labels, (b) => [u32(view, b), readDeviceString(view, b + 4)]);
  const keys = lookup(TABLE.keys, (b) => [u32(view, b), readDeviceString(view, b + 8)]);
  const colors = lookup(TABLE.colors, (b) => [u16(view, b + 5), readDeviceString(view, b + 8)]);
  const tracks = [];
  for (const { base: b } of tableRows(view, TABLE.tracks)) {
    const s = {};
    STRING_SLOTS.forEach((slot, i) => { s[slot] = readDeviceString(view, b + u16(view, b + 0x5e + 2 * i)); });
    tracks.push({
      id: String(u32(view, b + 0x48)),
      title: s.title, filePath: s.filePath, filename: s.filename, analyzePath: s.analyzePath, comment: s.comment,
      sampleRate: u32(view, b + 0x08), fileSize: u32(view, b + 0x10), bitrate: u32(view, b + 0x30),
      bpm: u32(view, b + 0x38) / 100, duration: u16(view, b + 0x54), year: u16(view, b + 0x50),
      rating: view.getUint8(b + 0x59), colorId: view.getUint8(b + 0x58), fileType: u16(view, b + 0x5a),
      artist: artists.get(u32(view, b + 0x44)) || '', album: albums.get(u32(view, b + 0x40)) || '',
      genre: genres.get(u32(view, b + 0x3c)) || '', label: labels.get(u32(view, b + 0x28)) || '',
      key: keys.get(u32(view, b + 0x20)) || '',
    });
  }
  const tree = [];
  for (const { base: b } of tableRows(view, TABLE.playlistTree)) {
    tree.push({ parentId: u32(view, b), sortOrder: u32(view, b + 8), id: u32(view, b + 0x0c), isFolder: u32(view, b + 0x10) !== 0, name: readDeviceString(view, b + 0x14) });
  }
  const entries = [];
  for (const { base: b } of tableRows(view, TABLE.playlistEntries)) {
    entries.push({ index: u32(view, b), trackId: String(u32(view, b + 4)), playlistId: u32(view, b + 8) });
  }
  return { tracks, tree, entries, colors, fileTypes: FILE_TYPES };
}
