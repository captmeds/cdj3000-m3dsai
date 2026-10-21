// Copyright (c) 2026 M3DS AI. All rights reserved. See LICENSE.
import { BeatGrid } from './beatgrid.js';

/**
 * rekordbox XML import (DJ_PLAYLISTS, the "Export Collection in xml format" file).
 *
 * The CDJ-3000 reads a library rekordbox prepared (manual p.18, p.35): tracks with
 * their BPM, key, beatgrid, memory cues, Hot Cues A–H and loops, rating, colour,
 * comments and playlists. A browser cannot read a rekordbox USB export's database,
 * so the XML export is the source here; the audio stays on the user's machine and is
 * matched to the XML by path, then by file name plus size.
 *
 * Pure module: no DOM, so it runs under Node for the unit tests.
 */

/** Hot Cue letters A–H are POSITION_MARK Num 0–7; Num -1 is a memory cue (or memory loop). */
export const HOT_CUE_LETTERS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];

/** The most tracks an imported collection lists (a deck's own file list keeps its 100). */
export const REKORDBOX_TRACK_LIMIT = 20000;

/** rekordbox's eight track colours (Colour attribute) and the Track Filter names (p.39). */
export const REKORDBOX_COLORS = {
  '0XFF007F': 'PINK', '0XFF0000': 'RED', '0XFFA500': 'ORANGE', '0XFFFF00': 'YELLOW',
  '0X00FF00': 'GREEN', '0X25FDE9': 'AQUA', '0X0000FF': 'BLUE', '0X660099': 'PURPLE',
};

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
export function decodeEntities(text) {
  return String(text).replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (whole, body) => {
    if (body[0] === '#') {
      const code = body[1] === 'x' || body[1] === 'X' ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : whole;
    }
    return ENTITIES[body.toLowerCase()] ?? whole;
  });
}

/** A minimal XML element tree: { name, attrs, children }. rekordbox XML is attribute-only. */
export function parseXml(text) {
  const root = { name: '#root', attrs: {}, children: [] };
  const stack = [root];
  const re = /<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!\[CDATA\[[\s\S]*?\]\]>|<!DOCTYPE[^>]*>|<\/\s*([\w:.-]+)\s*>|<([\w:.-]+)((?:\s+[\w:.-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>/g;
  const attrRe = /([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
  let m;
  while ((m = re.exec(text))) {
    if (m[1]) {
      // Close tag: pop to the matching element (tolerates stray closes).
      for (let i = stack.length - 1; i > 0; i -= 1) {
        if (stack[i].name === m[1]) { stack.length = i; break; }
      }
      continue;
    }
    if (!m[2]) continue;
    const attrs = {};
    let a;
    attrRe.lastIndex = 0;
    while ((a = attrRe.exec(m[3] || ''))) attrs[a[1]] = decodeEntities(a[2] ?? a[3] ?? '');
    const node = { name: m[2], attrs, children: [] };
    stack[stack.length - 1].children.push(node);
    if (!m[4]) stack.push(node);
  }
  return root;
}

const child = (node, name) => node.children.find((c) => c.name === name) || null;
const kids = (node, name) => node.children.filter((c) => c.name === name);
const num = (v) => (v === undefined || v === '' ? NaN : Number(v));

/** "file://localhost/Users/me/Music/a%20b.mp3" → "/Users/me/Music/a b.mp3" (Windows: "C:/Music/x.mp3"). */
export function decodeLocation(location) {
  if (!location) return '';
  let path = String(location).replace(/^file:\/\/localhost/i, '').replace(/^file:\/\//i, '');
  try { path = decodeURIComponent(path); } catch { /* keep as is */ }
  path = path.replace(/\\/g, '/');
  if (/^\/[A-Za-z]:\//.test(path)) path = path.slice(1);
  return path;
}

export function fileNameFromPath(path) {
  const parts = String(path).split('/');
  return parts[parts.length - 1] || '';
}

/** rekordbox Tonality ("Am", "F#m", "Db", "8A") → Camelot ("8A"), the form the display uses (p.23). */
const NOTE = { C: 0, 'C#': 1, DB: 1, D: 2, 'D#': 3, EB: 3, E: 4, F: 5, 'F#': 6, GB: 6, G: 7, 'G#': 8, AB: 8, A: 9, 'A#': 10, BB: 10, B: 11 };
export function tonalityToCamelot(tonality) {
  const t = String(tonality || '').trim();
  if (!t) return '--';
  if (/^\d{1,2}[AB]$/i.test(t)) return t.toUpperCase();
  const m = /^([A-Ga-g])([#b♯♭]?)\s*(m|min|minor|maj|major)?$/.exec(t);
  if (!m) return t;
  const acc = m[2] === '♯' ? '#' : m[2] === '♭' ? 'b' : m[2];
  const semi = NOTE[(m[1].toUpperCase() + acc).toUpperCase()];
  if (semi === undefined) return t;
  const minor = m[3] === 'm' || m[3] === 'min' || m[3] === 'minor';
  // Camelot: A side (minor) starts 1A = A♭m (8); B side 1B = B (11). Each step is +7 semitones.
  for (let w = 1; w <= 12; w += 1) {
    const s = (7 * w + (minor ? 1 : 4)) % 12;
    if (s === semi) return `${w}${minor ? 'A' : 'B'}`;
  }
  return t;
}

export function ratingStars(value) {
  const v = num(value);
  if (!Number.isFinite(v) || v <= 0) return 0;
  if (v <= 5) return Math.round(v);
  return Math.max(0, Math.min(5, Math.round(v / 51)));
}

export function colorName(value) {
  if (!value) return null;
  return REKORDBOX_COLORS[String(value).toUpperCase()] || null;
}

function rgbHex(attrs) {
  const r = num(attrs.Red); const g = num(attrs.Green); const b = num(attrs.Blue);
  if (![r, g, b].every(Number.isFinite)) return null;
  return `#${[r, g, b].map((x) => Math.max(0, Math.min(255, x)).toString(16).padStart(2, '0')).join('')}`;
}

/**
 * A beatgrid that follows rekordbox's TEMPO markers, so a track with a variable tempo
 * keeps its beats where rekordbox put them. Each marker starts a section at `inizio`
 * seconds at `bpm`; beat indices run continuously across sections.
 */
export class VariableBeatGrid extends BeatGrid {
  constructor(markers) {
    const sorted = [...markers].sort((a, b) => a.inizio - b.inizio);
    super(sorted[0].bpm, sorted[0].inizio);
    this.markers = sorted;
    // Beat index at each marker start, counted from the first marker.
    this.starts = [0];
    for (let i = 1; i < sorted.length; i += 1) {
      const prev = sorted[i - 1];
      this.starts.push(this.starts[i - 1] + ((sorted[i].inizio - prev.inizio) * prev.bpm) / 60);
    }
  }

  get variable() { return this.markers.length > 1; }

  sectionAt(position) {
    let i = 0;
    while (i + 1 < this.markers.length && position >= this.markers[i + 1].inizio) i += 1;
    return i;
  }

  /** The tempo under the playhead; `bpm` stays the first section's for sync and display. */
  bpmAt(position) {
    return this.markers[this.sectionAt(position)].bpm;
  }

  positionToBeat(position) {
    const i = this.sectionAt(position);
    const m = this.markers[i];
    return this.starts[i] + ((position - m.inizio) * m.bpm) / 60;
  }

  beatToPosition(beat) {
    let i = 0;
    while (i + 1 < this.markers.length && beat >= this.starts[i + 1]) i += 1;
    const m = this.markers[i];
    return m.inizio + ((beat - this.starts[i]) * 60) / m.bpm;
  }

  toJSON() {
    return { bpm: this.bpm, offset: this.offset, markers: this.markers };
  }
}

/** The grid a rekordbox track carries, or null when it has no TEMPO markers (not analysed). */
export function gridFromTempos(tempos) {
  const markers = (tempos || []).filter((t) => Number.isFinite(t.inizio) && Number.isFinite(t.bpm) && t.bpm > 0);
  if (markers.length === 0) return null;
  // The first downbeat: rekordbox's Battito numbers the beat in the bar (1–4) at each marker.
  // The grid's beat 0 should be a bar's beat 1, so step back to the bar start of the first marker.
  const first = markers.slice().sort((a, b) => a.inizio - b.inizio)[0];
  if (markers.length === 1) {
    const beat = 60 / first.bpm;
    let offset = first.inizio - ((Number.isFinite(first.battito) ? first.battito : 1) - 1) * beat;
    return new BeatGrid(first.bpm, offset);
  }
  return new VariableBeatGrid(markers);
}

function parseTrack(node) {
  const a = node.attrs;
  const path = decodeLocation(a.Location);
  const tempos = kids(node, 'TEMPO').map((t) => ({
    inizio: num(t.attrs.Inizio), bpm: num(t.attrs.Bpm), metro: t.attrs.Metro || '4/4', battito: num(t.attrs.Battito),
  }));
  const hotCues = new Array(8).fill(null);
  const memory = [];
  for (const mark of kids(node, 'POSITION_MARK')) {
    const m = mark.attrs;
    const start = num(m.Start);
    if (!Number.isFinite(start)) continue;
    const type = num(m.Type);
    const end = num(m.End);
    const loop = type === 4 && Number.isFinite(end) && end > start ? { in: start, out: end } : null;
    const cue = { at: start, loop, name: m.Name || '', color: rgbHex(m) };
    const index = num(m.Num);
    if (index >= 0 && index < 8) hotCues[index] = cue;
    else memory.push(cue);
  }
  memory.sort((x, y) => x.at - y.at);
  const myTags = a.MyTag ? String(a.MyTag).split(/[,;]/).map((s) => s.trim()).filter(Boolean) : [];
  return {
    id: String(a.TrackID ?? ''),
    name: a.Name || fileNameFromPath(path).replace(/\.[^.]+$/, '') || 'UNTITLED',
    artist: a.Artist || '',
    album: a.Album || '',
    genre: a.Genre || '',
    comments: a.Comments || '',
    bpm: Number.isFinite(num(a.AverageBpm)) ? num(a.AverageBpm) : (tempos[0] ? tempos[0].bpm : 0),
    key: tonalityToCamelot(a.Tonality),
    tonality: a.Tonality || '',
    rating: ratingStars(a.Rating),
    color: colorName(a.Colour),
    myTags,
    seconds: Number.isFinite(num(a.TotalTime)) ? num(a.TotalTime) : 0,
    size: Number.isFinite(num(a.Size)) ? num(a.Size) : null,
    kind: a.Kind || '',
    location: a.Location || '',
    path,
    fileName: fileNameFromPath(path),
    tempos,
    hotCues,
    memory,
  };
}

function parseNode(node, tracksById, tracksByLocation) {
  const type = num(node.attrs.Type);
  const name = node.attrs.Name || '';
  if (type === 1) {
    const keyType = num(node.attrs.KeyType);
    const trackIds = [];
    for (const t of kids(node, 'TRACK')) {
      const key = t.attrs.Key;
      if (keyType === 1) {
        const hit = tracksByLocation.get(decodeLocation(key));
        if (hit) trackIds.push(hit.id);
      } else if (tracksById.has(String(key))) trackIds.push(String(key));
    }
    return { type: 'playlist', name, trackIds };
  }
  return { type: 'folder', name, children: kids(node, 'NODE').map((n) => parseNode(n, tracksById, tracksByLocation)) };
}

/** Parse a DJ_PLAYLISTS document. Throws with a readable message when it is not one. */
export function parseRekordboxXml(text) {
  const doc = parseXml(String(text || ''));
  const root = child(doc, 'DJ_PLAYLISTS');
  if (!root) throw new Error('Not a rekordbox XML file (no DJ_PLAYLISTS)');
  const collection = child(root, 'COLLECTION');
  const tracks = collection ? kids(collection, 'TRACK').slice(0, REKORDBOX_TRACK_LIMIT).map(parseTrack) : [];
  const tracksById = new Map(tracks.map((t) => [t.id, t]));
  const tracksByLocation = new Map(tracks.map((t) => [t.path, t]));
  const playlistsNode = child(root, 'PLAYLISTS');
  const top = playlistsNode ? child(playlistsNode, 'NODE') : null;
  const tree = top ? parseNode(top, tracksById, tracksByLocation) : { type: 'folder', name: 'ROOT', children: [] };
  const product = child(root, 'PRODUCT');
  return { product: product ? product.attrs : {}, tracks, tree };
}

/** Every playlist in the tree, with its folder path ("Folder / Sub / Playlist"). */
export function flattenPlaylists(tree, prefix = []) {
  const out = [];
  for (const node of tree.children || []) {
    if (node.type === 'playlist') out.push({ path: [...prefix, node.name], name: [...prefix, node.name].join(' / '), trackIds: node.trackIds });
    else out.push(...flattenPlaylists(node, [...prefix, node.name]));
  }
  return out;
}

/**
 * Match collection tracks to the files in the chosen music folder. `files` are
 * `{ path, name, size }` with `path` relative to the folder ("House/a.mp3"). First by
 * path: the longest tail of the track's decoded Location that equals a file's path;
 * then by file name plus size. Returns Map(trackId → file).
 */
export function matchFiles(tracks, files) {
  const byPath = new Map();
  const byNameSize = new Map();
  const byName = new Map();
  for (const f of files) {
    const p = String(f.path || f.name).replace(/\\/g, '/').replace(/^\/+/, '');
    byPath.set(p.toLowerCase(), f);
    byNameSize.set(`${String(f.name).toLowerCase()}|${f.size}`, f);
    const n = String(f.name).toLowerCase();
    if (!byName.has(n)) byName.set(n, []);
    byName.get(n).push(f);
  }
  const out = new Map();
  for (const t of tracks) {
    let hit = null;
    const segs = t.path.split('/').filter(Boolean);
    // The chosen folder may be any ancestor of the file, so try tails, longest first.
    for (let i = 0; i < segs.length && !hit; i += 1) hit = byPath.get(segs.slice(i).join('/').toLowerCase()) || null;
    if (!hit && t.size != null) hit = byNameSize.get(`${t.fileName.toLowerCase()}|${t.size}`) || null;
    if (!hit && t.size == null) {
      const same = byName.get(t.fileName.toLowerCase());
      if (same && same.length === 1) hit = same[0];
    }
    if (hit) out.set(t.id, hit);
  }
  return out;
}

/** A browse-list entry for a collection track (manual p.35–39 fields). */
export function mediaEntryFor(track) {
  return {
    name: track.name,
    artist: track.artist || 'FILE',
    bpm: track.bpm,
    key: track.key,
    seconds: track.seconds,
    source: 'file',
    rating: track.rating,
    color: track.color || undefined,
    myTags: track.myTags,
    rb: track.id,
    album: track.album,
    genre: track.genre,
    comments: track.comments,
  };
}

/**
 * Put a collection track's analysis on a deck that has just loaded its audio:
 * the beatgrid (TEMPO), Hot Cues A–H with names and colours, memory cues and loops.
 */
export function applyToDeck(deck, track) {
  if (!deck || !track) return false;
  const grid = gridFromTempos(track.tempos);
  if (grid) {
    deck.grid = grid;
    if (deck.track) {
      deck.track.bpm = grid.bpm;
      deck.track.gridOffset = grid.offset;
      deck.track.gridDetected = true;
      deck.track.rekordboxGrid = grid;
    }
  }
  // The KEY readout (p.23) and KEY SYNC (p.69) read rekordbox's key, not our analysis.
  if (deck.track && track.key && track.key !== '--') {
    deck.track.key = track.key;
    const m = /^(\d{1,2})([AB])$/.exec(track.key);
    if (m) deck.track.keySemitone = (7 * Number(m[1]) + (m[2] === 'A' ? 1 : 4)) % 12;
  }
  const cues = deck.cues;
  if (cues) {
    cues.clearAll();
    cues.clearMemory();
    track.hotCues.forEach((cue, index) => {
      if (!cue) return;
      if (cue.loop) cues.setLoop(index, cue.loop); else cues.set(index, cue.at);
    });
    cues.active = -1;
    cues.names = track.hotCues.map((c) => (c ? c.name : null));
    cues.colors = track.hotCues.map((c) => (c ? c.color : null));
    for (const m of track.memory) {
      if (m.loop) cues.saveMemoryLoop(m.loop); else cues.saveMemory(m.at);
    }
  }
  // The first memory cue is where the deck cues on load, the way rekordbox sets it.
  if (track.memory.length > 0 && 'cuePoint' in deck) deck.cuePoint = track.memory[0].at;
  return true;
}

// ------------------------------------------------------------------ R3: export back

/** Hex colour "#rrggbb" to rekordbox's Red/Green/Blue attributes. */
function rgbAttrs(hex) {
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(String(hex || ''));
  return m ? { Red: parseInt(m[1], 16), Green: parseInt(m[2], 16), Blue: parseInt(m[3], 16) } : null;
}

function escapeXml(value) {
  return String(value ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');
}

function attrString(attrs) {
  return Object.entries(attrs)
    .filter(([, v]) => v !== undefined && v !== null && v !== '')
    .map(([k, v]) => ` ${k}="${escapeXml(v)}"`).join('');
}

const seconds3 = (x) => Number(x).toFixed(3);

/**
 * Copy the deck's Hot Cues (A–H, with names and colours) and memory cues/loops back
 * onto a library track — the edits made on the player (p.56–58) — so they can be
 * exported. Returns the track.
 */
export function captureFromDeck(track, deck) {
  const cues = deck && deck.cues;
  if (!track || !cues) return track;
  const names = cues.names || [];
  const colors = cues.colors || [];
  track.hotCues = HOT_CUE_LETTERS.map((_, i) => {
    const v = cues.values[i];
    if (v === null || v === undefined) return null;
    const loop = typeof v === 'object' ? { in: v.in, out: v.out } : null;
    return { at: loop ? loop.in : v, loop, name: names[i] || '', color: colors[i] || null };
  });
  track.memory = (cues.memory || []).map((m) => ({ at: m.at, loop: m.loop ? { in: m.loop.in, out: m.loop.out } : null, name: m.name || '', color: null }));
  track.edited = true;
  return track;
}

function positionMark(cue, num) {
  const attrs = { Name: cue.name || '', Type: cue.loop ? 4 : 0, Start: seconds3(cue.at) };
  if (cue.loop) attrs.End = seconds3(cue.loop.out);
  attrs.Num = num;
  const rgb = num >= 0 ? rgbAttrs(cue.color) : null;
  // rekordbox writes Name on every mark, empty or not.
  return `      <POSITION_MARK Name="${escapeXml(attrs.Name)}"${attrString({ ...attrs, Name: undefined })}${rgb ? attrString(rgb) : ''}/>\n`;
}

const STARS_TO_RATING = [0, 51, 102, 153, 204, 255];

function trackXml(t) {
  const attrs = {
    TrackID: t.id, Name: t.name, Artist: t.artist, Album: t.album, Genre: t.genre, Kind: t.kind,
    Size: t.size, TotalTime: t.seconds ? Math.round(t.seconds) : undefined,
    AverageBpm: t.bpm ? Number(t.bpm).toFixed(2) : undefined, Comments: t.comments,
    Rating: Number.isFinite(t.rating) ? STARS_TO_RATING[Math.max(0, Math.min(5, t.rating))] : undefined,
    Location: t.location, Tonality: t.tonality, MyTag: (t.myTags || []).join(', ') || undefined,
  };
  let body = '';
  for (const tempo of t.tempos || []) {
    body += `      <TEMPO${attrString({ Inizio: seconds3(tempo.inizio), Bpm: Number(tempo.bpm).toFixed(2), Metro: tempo.metro, Battito: tempo.battito })}/>\n`;
  }
  for (const m of t.memory || []) body += positionMark(m, -1);
  (t.hotCues || []).forEach((c, i) => { if (c) body += positionMark(c, i); });
  return body ? `    <TRACK${attrString(attrs)}>\n${body}    </TRACK>\n` : `    <TRACK${attrString(attrs)}/>\n`;
}

function nodeXml(node, depth) {
  const pad = '  '.repeat(depth);
  if (node.type === 'playlist') {
    const ids = node.trackIds || [];
    return `${pad}<NODE Name="${escapeXml(node.name)}" Type="1" KeyType="0" Entries="${ids.length}">\n${ids.map((id) => `${pad}  <TRACK Key="${escapeXml(id)}"/>\n`).join('')}${pad}</NODE>\n`;
  }
  const kidsList = node.children || [];
  return `${pad}<NODE Type="0" Name="${escapeXml(node.name || 'ROOT')}" Count="${kidsList.length}">\n${kidsList.map((k) => nodeXml(k, depth + 1)).join('')}${pad}</NODE>\n`;
}

/** The library as a DJ_PLAYLISTS document rekordbox can import (File > Import > rekordbox xml). */
export function exportRekordboxXml(library, { company = 'M3DS AI', name = 'DJPRO3000', version = '' } = {}) {
  const tracks = library && library.tracks ? library.tracks : [];
  const tree = library && library.tree ? library.tree : { type: 'folder', name: 'ROOT', children: [] };
  return '<?xml version="1.0" encoding="UTF-8"?>\n'
    + '<DJ_PLAYLISTS Version="1.0.0">\n'
    + `  <PRODUCT${attrString({ Name: name, Version: version, Company: company })}/>\n`
    + `  <COLLECTION Entries="${tracks.length}">\n${tracks.map(trackXml).join('')}  </COLLECTION>\n`
    + `  <PLAYLISTS>\n${nodeXml({ ...tree, name: 'ROOT' }, 2)}  </PLAYLISTS>\n`
    + '</DJ_PLAYLISTS>\n';
}
