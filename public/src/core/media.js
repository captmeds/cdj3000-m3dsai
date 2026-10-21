// Copyright (c) 2026 M3DS AI. All rights reserved. See LICENSE.
// Media model for a deck (CDJ-3000 manual p.18–45): the list of loadable tracks and
// its browse cursor, SEARCH (p.36), ALPHABET JUMP (p.37), TRACK FILTER (p.38–39),
// TAG LIST (100 per device, no duplicates, → [TAG LIST XXX] playlist, p.43–45),
// HISTORY (tracks played ≈1 min, newest first, deletable, p.41), HOT CUE BANK binding
// (p.42), deleting the playing track (plays out, no follow-on, p.44), and reading a
// USB/SD set file by file with a skip reason per unusable file (p.18, p.33).
// Entries hold list metadata only; samples/waveforms belong to the audio layer.
import { REKORDBOX_TRACK_LIMIT } from './rekordbox.js';
import { clamp } from './units.js';
import { isRelatedKey } from './tempo.js';
import { isSupportedAudioFile } from '../audio/library.js';
import { demoLibrary } from '../audio/demo-track.js';
import { HotCueBankStore } from './hotcues.js';

export const MEDIA_SOURCES = ['demo', 'file'];
export const MEDIA_LIST_LIMIT = 100;
export const INGEST_SKIP_REASONS = {
  UNSUPPORTED: 'UNSUPPORTED FILE',
  UNREADABLE: 'UNREADABLE FILE',
  DUPLICATE: 'ALREADY LISTED',
  FULL: 'TRACK LIST FULL',
  UNPLAYABLE: 'DECODE FAILED',
};
export const TAG_READ_BYTES = 256 * 1024; // ID3v2 / FLAC comments live at the file head
export const MEDIA_NAME_MAX = 40;

export const MEDIA_SELECT_WRAPS = true;
export const MEDIA_CONTINUE_WRAPS = false;
export const TAG_LIST_LIMIT = 100;
export const PLAYLIST_LIMIT = 100;
export const PLAYLIST_TRACK_LIMIT = MEDIA_LIST_LIMIT;
export const PLAYLIST_FROM_TAGS_NAME = 'TAG LIST';
export const PLAYLIST_FROM_LIST_NAME = 'PLAYLIST';
export const PLAYLIST_NAME_PAD = 3;
export const HISTORY_PLAY_SECONDS = 60;
export const HISTORY_LIMIT = MEDIA_LIST_LIMIT;
export const FILTER_FIELDS = ['bpm', 'key', 'rating', 'color', 'myTags'];
export const MEDIA_STORE_KEY = 'library';
export const FILTER_BPM_DEFAULT = 130;
export const FILTER_BPM_STEPS = [-10, -1, 1, 10];
export const FILTER_RANGE_MAX = 6;
export const FILTER_BPM_LIMITS = [40, 300];
export const FILTER_MY_TAG_MATCH = ['AND', 'OR'];
export const FILTER_RATINGS = [0, 1, 2, 3, 4, 5];
export const FILTER_COLORS = ['PINK', 'RED', 'ORANGE', 'YELLOW', 'GREEN', 'AQUA', 'BLUE', 'PURPLE'];
export const FILTER_CONDITIONS = ['bpm', 'range', 'key', 'rating', 'color', 'myTags'];
export const FILTER_TABS = ['BPM/KEY', 'MY TAG'];
export const FILTER_CONDITION_TABS = { bpm: 'BPM/KEY', range: 'BPM/KEY', key: 'BPM/KEY', rating: 'BPM/KEY', color: 'BPM/KEY', myTags: 'MY TAG' };
export const FILTER_CONDITION_RANGES = { bpm: FILTER_BPM_LIMITS, range: [0, FILTER_RANGE_MAX], key: null, rating: FILTER_RATINGS, color: FILTER_COLORS, myTags: null };
export const FILTER_FACTORY = { bpm: FILTER_BPM_DEFAULT };
export const FILTER_MASTER_CONDITIONS = ['bpm', 'key'];
export const FILTER_BLOCKED_LEVELS = ['TAGLIST', 'SEARCH'];
export const FILTER_BLOCKED_CATEGORIES = ['MATCHING', 'HOT CUE BANK', 'FOLDER'];

/** List name for a file: basename without extension, ≤40 chars, else 'TRACK'. */
export function fileNameOf(name) {
  const base = String(name ?? '').split(/[\\/]/).pop();
  return base.replace(/\.[^.]+$/, '').slice(0, MEDIA_NAME_MAX) || 'TRACK';
}

// ---- tag reading (artist / BPM / key only; never throws)
const ID3_MAP = { TPE1: 'artist', TBPM: 'bpm', TKEY: 'key' };
const VORBIS_MAP = { ARTIST: 'artist', BPM: 'bpm', KEY: 'key', INITIALKEY: 'key' };
const ID3_TEXT_ENCODINGS = ['latin1', 'utf-16', 'utf-16be', 'utf-8'];
const synchsafe = (b, i) => ((b[i] & 127) << 21) | ((b[i + 1] & 127) << 14) | ((b[i + 2] & 127) << 7) | (b[i + 3] & 127);
const u32be = (b, i) => (b[i] << 24) | (b[i + 1] << 16) | (b[i + 2] << 8) | b[i + 3];
const u32le = (b, i) => b[i] | (b[i + 1] << 8) | (b[i + 2] << 16) | (b[i + 3] << 24);

function textOf(bytes, id3) {
  if (!bytes.length) return '';
  const label = id3 ? ID3_TEXT_ENCODINGS[bytes[0]] || 'latin1' : 'utf-8';
  return new TextDecoder(label).decode(id3 ? bytes.subarray(1) : bytes).replace(/\0+$/, '').trim();
}

function tidy(tags) {
  if (!Number.isFinite(tags.bpm)) delete tags.bpm;
  return Object.keys(tags).length ? tags : null;
}

function id3Tags(b) {
  if (b.length < 10 || b[0] !== 0x49 || b[1] !== 0x44 || b[2] !== 0x33) return null;
  const v = b[3];
  if (v < 3) return null; // v2.2 uses 3-char frame ids
  const size = (i) => (v === 4 ? synchsafe(b, i) : u32be(b, i));
  let p = 10;
  if (b[5] & 0x40) { // extended header
    if (b.length < p + 4) return null;
    p += v === 4 ? size(p) : size(p) + 4;
  }
  const stop = Math.min(b.length, 10 + synchsafe(b, 6));
  const tags = {};
  for (; p + 10 <= stop;) {
    const id = String.fromCharCode(b[p], b[p + 1], b[p + 2], b[p + 3]);
    if (!/^[A-Z0-9]{4}$/.test(id)) break;
    const n = size(p + 4);
    const d = p + 10;
    if (n <= 0 || d + n > b.length) break;
    const field = ID3_MAP[id];
    if (field) {
      const s = textOf(b.subarray(d, d + n), true);
      if (s) tags[field] = field === 'bpm' ? Number(s) : s;
    }
    p = d + n;
  }
  return tidy(tags);
}

function vorbisTags(b) {
  if (b.length < 8 || b[0] !== 0x66 || b[1] !== 0x4c || b[2] !== 0x61 || b[3] !== 0x43) return null; // "fLaC"
  for (let p = 4; p + 4 <= b.length;) {
    const type = b[p] & 127;
    const isLast = (b[p] & 128) !== 0;
    const n = (b[p + 1] << 16) | (b[p + 2] << 8) | b[p + 3];
    if (type === 4) return commentBlock(b.subarray(p + 4, Math.min(b.length, p + 4 + n)));
    if (isLast || n <= 0) return null;
    p += 4 + n;
  }
  return null;
}

function commentBlock(c) {
  if (c.length < 8) return null;
  let p = 4 + u32le(c, 0); // skip vendor string
  if (p + 4 > c.length) return null;
  const count = u32le(c, p);
  p += 4;
  const tags = {};
  for (let k = 0; k < count && p + 4 <= c.length; k++) {
    const n = u32le(c, p);
    p += 4;
    if (n <= 0 || p + n > c.length) break;
    const kv = textOf(c.subarray(p, p + n), false);
    p += n;
    const eq = kv.indexOf('=');
    if (eq < 0) continue;
    const field = VORBIS_MAP[kv.slice(0, eq).trim().toUpperCase()];
    const val = kv.slice(eq + 1).trim();
    if (field && val && !tags[field]) tags[field] = field === 'bpm' ? Number(val) : val;
  }
  return tidy(tags);
}

export function readAudioTags(bytes) {
  try {
    const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes || 0);
    return id3Tags(b) || vorbisTags(b) || {};
  } catch (_) {
    return {};
  }
}

// ---- browse / filter helpers
const initial = (name) => { const s = String(name ?? '').trim(); return s ? s[0].toUpperCase() : ''; };
export function alphabetLetter(entry) { return initial(entry && entry.name); }

/** Camelot key (1A–12B) → pitch class; null if not a key. */
export function keySemitone(key) {
  const m = String(key ?? '').trim().match(/^(\d{1,2})\s*([AB])$/i);
  if (!m) return null;
  const pos = +m[1];
  if (pos < 1 || pos > 12) return null;
  return (pos * 7 + (m[2].toUpperCase() === 'B' ? 4 : 1)) % 12;
}

export function keysRelated(a, b) {
  if (!a || !b) return false;
  if (String(a).toUpperCase() === String(b).toUpperCase()) return true;
  const x = keySemitone(a), y = keySemitone(b);
  return x !== null && y !== null && isRelatedKey(x, y);
}

const tagParts = (t) => String(t ?? '').split('/');
export function myTagCategory(tag) { const p = tagParts(tag); return p.length > 1 ? p[0].trim().toUpperCase() : ''; }
export function myTagName(tag) { const p = tagParts(tag); return p[p.length - 1].trim().toUpperCase(); }

/** Wanted tags grouped by category; every category must match (AND: all tags, OR: any). */
export function myTagsMatch(entryTags, wanted, match = 'AND') {
  const have = new Set((Array.isArray(entryTags) ? entryTags : []).map((t) => myTagName(String(t).toUpperCase())));
  const groups = {};
  const order = [];
  for (const t of wanted) {
    const c = myTagCategory(t);
    if (!groups[c]) { groups[c] = []; order.push(c); }
    groups[c].push(myTagName(t));
  }
  return order.every((c) => (match === 'OR' ? groups[c].some((n) => have.has(n)) : groups[c].every((n) => have.has(n))));
}

export function defaultFilter() {
  return { bpm: null, range: null, key: null, rating: null, color: null, myTags: [], myTagMatch: 'AND' };
}
export function resetFilter() { return defaultFilter(); }

function copyFilter(c) {
  const src = c && typeof c === 'object' ? c : {};
  const f = defaultFilter();
  for (const k of ['bpm', 'range', 'rating']) if (Number.isFinite(src[k])) f[k] = src[k];
  for (const k of ['key', 'color']) if (src[k]) f[k] = src[k];
  if (Array.isArray(src.myTags)) f.myTags = src.myTags.slice();
  if (FILTER_MY_TAG_MATCH.includes(src.myTagMatch)) f.myTagMatch = src.myTagMatch;
  return f;
}

export function filterConditionMarked(conditions = {}, name) {
  const v = conditions[name];
  switch (name) {
    case 'myTags': return Array.isArray(v) && v.length > 0;
    case 'bpm': case 'range': case 'rating': return Number.isFinite(v);
    case 'key': case 'color': return !!v;
    default: return false;
  }
}

export function markedFilterConditions(conditions = {}) {
  return FILTER_CONDITIONS.filter((n) => filterConditionMarked(conditions, n));
}

/** New conditions with `name` set to `value` (validated), or null if invalid. */
export function markFilterCondition(conditions, name, value) {
  if (!FILTER_CONDITIONS.includes(name)) return null;
  const f = copyFilter(conditions);
  switch (name) {
    case 'bpm':
      f.bpm = clamp(Number.isFinite(value) ? value : FILTER_FACTORY.bpm, FILTER_BPM_LIMITS[0], FILTER_BPM_LIMITS[1]);
      return f;
    case 'range':
      if (!Number.isFinite(value)) return null;
      f.range = clamp(Math.abs(value), 0, FILTER_RANGE_MAX);
      return f;
    case 'key': {
      const k = typeof value === 'string' ? value.trim() : '';
      if (!k) return null;
      f.key = k;
      return f;
    }
    case 'rating':
      if (!FILTER_RATINGS.includes(value)) return null;
      f.rating = value;
      return f;
    case 'color': {
      const col = String(value ?? '').trim().toUpperCase();
      if (!FILTER_COLORS.includes(col)) return null;
      f.color = col;
      return f;
    }
    default: {
      const tags = Array.isArray(value) ? value.map((t) => String(t).toUpperCase()) : [];
      if (!tags.length) return null;
      f.myTags = tags;
      return f;
    }
  }
}

export function unmarkFilterCondition(conditions, name) {
  if (!FILTER_CONDITIONS.includes(name)) return null;
  const f = copyFilter(conditions);
  f[name] = name === 'myTags' ? [] : null;
  return f;
}

/** BPM/KEY conditions taken from the master deck's track. */
export function masterFilterConditions(track) {
  if (!track) return null;
  const c = {};
  if (Number.isFinite(track.bpm)) c.bpm = track.bpm;
  if (track.key) c.key = track.key;
  return Object.keys(c).length ? c : null;
}

export function memoryStore(initialData = {}) {
  const m = new Map(Object.entries(initialData));
  return { read: (k) => (m.has(k) ? m.get(k) : null), write: (k, v) => { m.set(k, v); return v; } };
}

const wrapIndex = (i, n) => ((i % n) + n) % n;

export class MediaList {
  constructor(entries) {
    this.entries = [];
    this.currentIndex = -1;
    this.counter = 0;
    this.tags = [];
    this.playlists = [];
    this.playlistCounter = 0;
    this.currentPlaylistId = null;
    this.history = [];
    this.hotCueBanks = new HotCueBankStore();
    this.store = memoryStore();
    this.restoring = false;
    (entries === undefined ? demoMediaEntries() : entries).forEach((e) => this.push(e));
  }

  get length() { return this.entries.length; }
  get current() { return this.entryAt(this.currentIndex); }
  entryAt(i) { return Number.isInteger(i) && i >= 0 && i < this.entries.length ? this.entries[i] : null; }
  indexOf(id) { return this.entries.findIndex((e) => e.id === id); }
  byId(id) { return this.entryAt(this.indexOf(id)); }

  push(entry = {}) {
    const cap = entry.rb ? REKORDBOX_TRACK_LIMIT : MEDIA_LIST_LIMIT; // rekordbox collections have their own bound
    if (this.entries.length >= cap) return null;
    const source = MEDIA_SOURCES.includes(entry.source) ? entry.source : 'file';
    const e = {
      id: entry.id || source + '-' + this.counter++,
      name: entry.name || 'UNTITLED',
      artist: entry.artist || 'FILE',
      bpm: Number.isFinite(entry.bpm) ? entry.bpm : 0,
      key: entry.key || '--',
      seconds: Number.isFinite(entry.seconds) ? entry.seconds : 0,
      source,
    };
    if (entry.spec) e.spec = Object.assign({}, entry.spec);
    if (Number.isFinite(entry.rating)) e.rating = entry.rating;
    if (entry.color) e.color = String(entry.color).toUpperCase();
    if (Array.isArray(entry.myTags) && entry.myTags.length) e.myTags = entry.myTags.map((t) => String(t).toUpperCase());
    if (entry.rb) {
      e.rb = String(entry.rb);
      ['album', 'genre', 'comments'].forEach((k) => { if (entry[k]) e[k] = String(entry[k]); });
    }
    this.entries.push(e);
    return e;
  }

  /** Add or refresh the entry for a loaded track (rekordbox rows keep their own BPM/key). */
  register(track, source = 'file') {
    if (!track) return null;
    const e = this.findByName(track.name, track.artist);
    if (!e) return this.push({ name: track.name, artist: track.artist, bpm: track.bpm, key: track.key, seconds: track.duration, source });
    if (!e.rb) {
      if (Number.isFinite(track.bpm)) e.bpm = track.bpm;
      if (track.key) e.key = track.key;
    }
    if (Number.isFinite(track.duration)) e.seconds = track.duration;
    return e;
  }

  findByName(name, artist) { return this.entries.find((e) => e.name === name && e.artist === artist) || null; }

  /** List one file from a device read (no decoding). */
  ingest({ name, type, tags = null } = {}) {
    if (!isSupportedAudioFile(name, type)) return { skipped: INGEST_SKIP_REASONS.UNSUPPORTED };
    const t = tags || {};
    const e = { name: fileNameOf(name), artist: t.artist || 'FILE', bpm: Number.isFinite(t.bpm) ? t.bpm : 0, key: t.key || '--', seconds: 0, source: 'file' };
    if (this.findByName(e.name, e.artist)) return { skipped: INGEST_SKIP_REASONS.DUPLICATE };
    const added = this.push(e);
    return added ? { entry: added } : { skipped: INGEST_SKIP_REASONS.FULL };
  }

  /** Remove a track: also from Tag List and playlists (History keeps its line). */
  removeById(id) {
    const i = this.indexOf(id);
    if (i < 0) return false;
    this.entries.splice(i, 1);
    this.untag(id);
    this.playlists.forEach((p) => { const k = p.entryIds.indexOf(id); if (k >= 0) p.entryIds.splice(k, 1); });
    this.saveLibrary();
    if (i === this.currentIndex) this.currentIndex = -1; // playing track plays out, nothing follows
    else if (i < this.currentIndex) this.currentIndex--;
    return true;
  }

  selectNext(steps = 1) { return this.selectIndex(this.stepBy(steps)); }
  selectPrev(steps = 1) { return this.selectNext(-steps); }

  stepBy(steps, entries = this.entries) {
    const n = entries.length;
    if (!n) return -1;
    const here = this.cursorIn(entries);
    const base = here >= 0 ? here : steps > 0 ? -1 : 0; // first turn lands on top/bottom
    return MEDIA_SELECT_WRAPS ? wrapIndex(base + steps, n) : clamp(base + steps, 0, n - 1);
  }

  cursorIn(entries) {
    const c = this.current;
    return c ? entries.findIndex((e) => e.id === c.id) : -1;
  }

  selectEntry(entry) {
    if (!entry) return null;
    const i = this.indexOf(entry.id);
    return i < 0 ? null : this.selectIndex(i);
  }

  selectWithin(entries, steps = 1) {
    const i = this.stepBy(steps, entries);
    return i < 0 ? null : this.selectEntry(entries[i]);
  }

  selectIndex(i) {
    if (!Number.isInteger(i) || i < 0 || i >= this.entries.length) return null;
    this.currentIndex = i;
    return this.entries[i];
  }

  /** SEARCH: entries containing every space-separated keyword (name/artist/key). */
  searchTracks(query) {
    const words = String(query ?? '').toLowerCase().split(/\s+/).filter((w) => w);
    if (!words.length) return [];
    return this.entries.filter((e) => {
      const text = (e.name + ' ' + e.artist + ' ' + e.key).toLowerCase();
      return words.every((w) => text.includes(w));
    });
  }

  letterAt(index = this.currentIndex) { return alphabetLetter(this.entryAt(index)); }

  jumpToLetter(letter, entries = this.entries) {
    const want = initial(letter);
    if (!want) return null;
    const hit = entries.find((e) => alphabetLetter(e) === want);
    return hit ? this.selectEntry(hit) : null;
  }

  /** ALPHABET JUMP turn: next entry (in `direction`) whose initial differs. */
  selectLetterWithin(entries, direction = 1) {
    const n = entries.length;
    if (!n) return null;
    const here = this.cursorIn(entries);
    if (here < 0) return this.selectWithin(entries, direction > 0 ? 1 : -1);
    const from = alphabetLetter(entries[here]);
    for (let s = 1; s <= n; s++) {
      let i = here + direction * s;
      if (MEDIA_SELECT_WRAPS) i = wrapIndex(i, n);
      else if (i < 0 || i >= n) return null;
      if (alphabetLetter(entries[i]) !== from) return this.selectEntry(entries[i]);
    }
    return null;
  }

  // ---- Tag List
  tag(id) {
    const e = this.byId(id);
    if (!e || this.tags.includes(e.id) || this.tags.length >= TAG_LIST_LIMIT) return false;
    this.tags.push(e.id);
    this.saveLibrary();
    return true;
  }

  untag(id) {
    const i = this.tags.indexOf(id);
    if (i < 0) return false;
    this.tags.splice(i, 1);
    this.saveLibrary();
    return true;
  }

  toggleTag(id) { return this.isTagged(id) ? this.untag(id) : this.tag(id); }
  isTagged(id) { return this.tags.includes(id); }

  clearTags() {
    const n = this.tags.length;
    this.tags = [];
    if (n) this.saveLibrary();
    return n;
  }

  get taggedEntries() { return this.tags.map((id) => this.byId(id)).filter((e) => e); }
  get tagCount() { return this.tags.length; }

  // ---- playlists
  nextPlaylistName(prefix) {
    const used = this.playlists.filter((p) => p.name.startsWith(prefix + ' ')).length;
    return prefix + ' ' + String(used + 1).padStart(PLAYLIST_NAME_PAD, '0');
  }

  createPlaylist(name, entryIds = []) {
    if (this.playlists.length >= PLAYLIST_LIMIT) return null;
    const p = { id: 'playlist-' + this.playlistCounter++, name: String(name || this.nextPlaylistName(PLAYLIST_FROM_LIST_NAME)), entryIds: [] };
    this.playlists.push(p);
    entryIds.forEach((id) => this.addToPlaylist(p.id, id));
    this.saveLibrary();
    return p;
  }

  playlistById(id) { return this.playlists.find((p) => p.id === id) || null; }
  get currentPlaylist() { return this.playlistById(this.currentPlaylistId); }

  selectPlaylist(id) {
    const p = this.playlistById(id);
    if (!p) return null;
    this.currentPlaylistId = p.id;
    this.saveLibrary();
    return p;
  }

  nextPlaylist(steps = 1) {
    const n = this.playlists.length;
    if (!n) return null;
    const here = this.playlists.findIndex((p) => p.id === this.currentPlaylistId);
    const base = here >= 0 ? here : steps > 0 ? -1 : 0;
    return this.selectPlaylist(this.playlists[wrapIndex(base + steps, n)].id);
  }

  addToPlaylist(playlistId, entryId) {
    const p = this.playlistById(playlistId);
    if (!p || this.indexOf(entryId) < 0 || p.entryIds.includes(entryId) || p.entryIds.length >= PLAYLIST_TRACK_LIMIT) return false;
    p.entryIds.push(entryId);
    this.saveLibrary();
    return true;
  }

  removeFromPlaylist(playlistId, entryId) {
    const p = this.playlistById(playlistId);
    const i = p ? p.entryIds.indexOf(entryId) : -1;
    if (i < 0) return false;
    p.entryIds.splice(i, 1);
    this.saveLibrary();
    return true;
  }

  removePlaylist(id) {
    const i = this.playlists.findIndex((p) => p.id === id);
    if (i < 0) return false;
    this.playlists.splice(i, 1);
    if (this.currentPlaylistId === id) this.currentPlaylistId = null;
    this.saveLibrary();
    return true;
  }

  playlistEntries(playlistId = this.currentPlaylistId) {
    const p = this.playlistById(playlistId);
    return p ? p.entryIds.map((id) => this.byId(id)).filter((e) => e) : [];
  }

  // ---- History
  recordPlay(entryId, seconds = 0) {
    if (!(Number.isFinite(seconds) && seconds >= HISTORY_PLAY_SECONDS)) return null;
    const e = this.byId(entryId);
    if (!e || (this.history.length && this.history[0].entryId === e.id)) return null;
    const line = { entryId: e.id, name: e.name, artist: e.artist, seconds };
    this.history.unshift(line);
    if (this.history.length > HISTORY_LIMIT) this.history.length = HISTORY_LIMIT;
    this.saveLibrary();
    return line;
  }

  get historyEntries() { return this.history.map((h) => this.byId(h.entryId)).filter((e) => e); }
  isPlayed(id) { return this.history.some((h) => h.entryId === id); }

  clearHistory() {
    const n = this.history.length;
    this.history = [];
    if (n) this.saveLibrary();
    return n;
  }

  deleteHistory(entryId) {
    const i = this.history.findIndex((h) => h.entryId === entryId);
    if (i < 0) return null;
    const line = this.history.splice(i, 1)[0];
    this.saveLibrary();
    return line;
  }

  // ---- Track Filter
  filterEntries(conditions = {}, source = this.entries) {
    const tests = this.filterChecks(conditions);
    return tests.length ? source.filter((e) => tests.every((t) => t(e))) : source.slice();
  }

  matchesFilter(entry, conditions = {}) { return this.filterChecks(conditions).every((t) => t(entry)); }

  filterChecks(c = {}) {
    const tests = [];
    if (Number.isFinite(c.bpm)) {
      const pct = Number.isFinite(c.range) ? Math.abs(c.range) : 0; // RANGE: ±% around BPM (p.39)
      const tol = (c.bpm * pct) / 100 + 1e-9;
      tests.push((e) => Number.isFinite(e.bpm) && Math.abs(e.bpm - c.bpm) <= tol);
    }
    if (c.key) tests.push((e) => keysRelated(e.key, c.key));
    if (Number.isFinite(c.rating)) tests.push((e) => e.rating === c.rating);
    if (c.color) { const col = String(c.color).toUpperCase(); tests.push((e) => e.color === col); }
    const tags = Array.isArray(c.myTags) ? c.myTags : [];
    if (tags.length) tests.push((e) => myTagsMatch(e.myTags, tags, c.myTagMatch));
    return tests;
  }

  // ---- Hot Cue Banks
  setHotCueBankStore(store = null) { return this.hotCueBanks.setStore(store); }
  listHotCueBanks() { return this.hotCueBanks.list(); }
  hotCueBankById(id) { return this.hotCueBanks.load(id); }

  bindHotCueBank(entryId, bankId) {
    const e = this.byId(entryId);
    const bank = e && this.hotCueBanks.load(bankId);
    if (!e || !bank) return null;
    e.hotCueBankId = bank.id;
    return e;
  }

  unbindHotCueBank(entryId) {
    const e = this.byId(entryId);
    if (!e || !e.hotCueBankId) return false;
    delete e.hotCueBankId;
    return true;
  }

  hotCueBankFor(entryId) {
    const e = this.byId(entryId);
    return e && e.hotCueBankId ? this.hotCueBanks.load(e.hotCueBankId) : null;
  }

  // ---- persistence
  libraryState() {
    return {
      tags: this.tags.slice(),
      playlists: this.playlists.filter((p) => !p.rb).map((p) => ({ id: p.id, name: p.name, entryIds: p.entryIds.slice() })),
      currentPlaylistId: this.currentPlaylistId,
      history: this.history.map((h) => Object.assign({}, h)),
    };
  }

  /** Restore saved tags/playlists/history against the entries present now. */
  loadLibrary(state = null) {
    const counts = { tags: 0, playlists: 0, history: 0 };
    if (!state || typeof state !== 'object') return counts;
    const list = (x) => (Array.isArray(x) ? x : []);
    this.restoring = true; // no writes of a half-restored library
    try {
      this.tags = [];
      for (const id of list(state.tags)) {
        const e = this.byId(id);
        if (e && !this.tags.includes(e.id) && this.tags.length < TAG_LIST_LIMIT) { this.tags.push(e.id); counts.tags++; }
      }
      this.playlists = [];
      this.playlistCounter = 0;
      for (const s of list(state.playlists)) {
        if (this.playlists.length >= PLAYLIST_LIMIT) break;
        const p = { id: this.freePlaylistId(s && s.id), name: String((s && s.name) || '') || this.nextPlaylistName(PLAYLIST_FROM_LIST_NAME), entryIds: [] };
        this.playlists.push(p);
        list(s && s.entryIds).forEach((id) => this.addToPlaylist(p.id, id));
        counts.playlists++;
      }
      this.currentPlaylistId = this.playlistById(state.currentPlaylistId) ? state.currentPlaylistId : null;
      this.history = [];
      for (const h of list(state.history)) {
        if (this.history.length >= HISTORY_LIMIT) break;
        const e = this.byId(h && h.entryId);
        if (!e) continue;
        this.history.push({ entryId: e.id, name: e.name, artist: e.artist, seconds: Number.isFinite(h && h.seconds) ? h.seconds : HISTORY_PLAY_SECONDS });
        counts.history++;
      }
    } finally {
      this.restoring = false;
    }
    return counts;
  }

  /** Keep a saved playlist id if free; keep the counter past any numbered id. */
  freePlaylistId(saved) {
    const id = typeof saved === 'string' ? saved : '';
    const m = id.match(/^playlist-(\d+)$/);
    if (m) this.playlistCounter = Math.max(this.playlistCounter, +m[1] + 1);
    if (id && !this.playlistById(id)) return id;
    while (this.playlistById('playlist-' + this.playlistCounter)) this.playlistCounter++;
    return 'playlist-' + this.playlistCounter++;
  }

  setStore(store = null) {
    if (store == null) return (this.store = memoryStore());
    if (typeof store.read !== 'function' || typeof store.write !== 'function') return this.store;
    this.store = store;
    this.loadLibrary(this.readLibrary());
    return this.store;
  }

  readLibrary() {
    try { return this.store.read(MEDIA_STORE_KEY) || null; } catch (_) { return null; }
  }

  saveLibrary() {
    if (this.restoring) return false;
    try { this.store.write(MEDIA_STORE_KEY, this.libraryState()); return true; } catch (_) { return false; }
  }

  toJSON() { return { currentIndex: this.currentIndex, entries: this.entries.map((e) => Object.assign({}, e)) }; }
}

export function demoMediaEntries() {
  return demoLibrary().map((d, i) => ({
    id: 'demo-' + i, name: d.name, artist: d.artist, bpm: d.bpm, key: '--', seconds: 0, source: 'demo',
    spec: { bpm: d.bpm, seed: d.seed, name: d.name, artist: d.artist, keySemitone: d.keySemitone },
  }));
}
