// Copyright (c) 2026 M3DS AI. All rights reserved. See LICENSE.
/**
 * R2: a rekordbox USB/SD export (PIONEER/rekordbox/export.pdb plus the ANLZ files)
 * turned into the same library shape the rekordbox XML import produces, so the decks'
 * browse lists, playlists, grids and cues work the same way (CDJ-3000 manual p.18,
 * p.33, p.45).
 */
import { parsePdb } from './pdb.js';
import { parseAnlz, beatsToTempos, cuesFromAnlz } from './anlz.js';
import { tonalityToCamelot, fileNameFromPath } from './rekordbox.js';

const COLOR_NAMES = { 1: 'PINK', 2: 'RED', 3: 'ORANGE', 4: 'YELLOW', 5: 'GREEN', 6: 'AQUA', 7: 'BLUE', 8: 'PURPLE' };

/** `.DAT` path → its `.EXT` sibling. */
export function extPathFor(datPath) {
  return String(datPath || '').replace(/\.DAT$/i, '.EXT');
}

/**
 * Build the library. `readFile(path)` returns the bytes (ArrayBuffer/Uint8Array) of a
 * file on the device by its absolute path ("/PIONEER/USBANLZ/…"), or null.
 */
export async function libraryFromExport(pdbBytes, readFile = async () => null) {
  const pdb = parsePdb(pdbBytes);
  const tracks = [];
  for (const t of pdb.tracks) {
    const analyses = [];
    for (const p of [extPathFor(t.analyzePath), t.analyzePath]) {
      if (!p) continue;
      let bytes = null;
      try { bytes = await readFile(p); } catch { bytes = null; }
      if (!bytes) continue;
      try { analyses.push(parseAnlz(bytes)); } catch { /* a damaged analysis file is skipped */ }
    }
    const beats = (analyses.find((a) => a.beats.length) || { beats: [] }).beats;
    const { hotCues, memory } = cuesFromAnlz(analyses);
    const path = t.filePath || '';
    tracks.push({
      id: t.id,
      name: t.title || fileNameFromPath(path).replace(/\.[^.]+$/, '') || 'UNTITLED',
      artist: t.artist, album: t.album, genre: t.genre, comments: t.comment,
      bpm: t.bpm || (beats[0] ? beats[0].bpm : 0),
      key: tonalityToCamelot(t.key), tonality: t.key,
      rating: t.rating, color: COLOR_NAMES[t.colorId] || undefined, myTags: [],
      seconds: t.duration, size: t.fileSize || null, kind: pdb.fileTypes[t.fileType] || '',
      location: path ? `file://localhost${encodeURI(path)}` : '',
      path, fileName: t.filename || fileNameFromPath(path),
      tempos: beatsToTempos(beats), hotCues, memory, source: 'usb',
    });
  }
  const byParent = new Map();
  for (const row of pdb.tree) {
    if (!byParent.has(row.parentId)) byParent.set(row.parentId, []);
    byParent.get(row.parentId).push(row);
  }
  const entriesBy = new Map();
  for (const e of pdb.entries) {
    if (!entriesBy.has(e.playlistId)) entriesBy.set(e.playlistId, []);
    entriesBy.get(e.playlistId).push(e);
  }
  const build = (parentId, seen = new Set()) => (byParent.get(parentId) || [])
    .filter((r) => !seen.has(r.id))
    .sort((a, b) => a.sortOrder - b.sortOrder)
    .map((r) => (r.isFolder
      ? { type: 'folder', name: r.name, children: build(r.id, new Set([...seen, r.id])) }
      : { type: 'playlist', name: r.name, trackIds: (entriesBy.get(r.id) || []).sort((a, b) => a.index - b.index).map((e) => e.trackId) }));
  return { product: { Name: 'rekordbox USB export' }, tracks, tree: { type: 'folder', name: 'ROOT', children: build(0) } };
}
