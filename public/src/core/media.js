// Portions (c) Dinkum, MIT, see THIRD-PARTY-NOTICES.md. Other parts Copyright (c) 2026 M3DS AI. All rights reserved. See LICENSE.
import { REKORDBOX_TRACK_LIMIT } from './rekordbox.js';
import { clamp } from './units.js';
import { isRelatedKey } from './tempo.js';
import { isSupportedAudioFile } from '../audio/library.js';
import { demoLibrary } from '../audio/demo-track.js';
import { HotCueBankStore } from './hotcues.js';

/**
 * MediaList — the tracks a deck can load, and the cursor that browses them.
 *
 * The CDJ-3000 holds no music of its own: everything it plays comes off a storage
 * device chosen on the [SOURCE] screen (manual p.18, p.35). The model keeps the
 * same shape — a list of what is available and a cursor into it — so the browse,
 * search and end-of-track rules have something to be true about. The entries carry
 * the metadata a track list shows and nothing else: the samples, the waveform and
 * the analysed grid belong to the audio layer, which hands the deck a track.
 *
 * CDJ-3000 rules modelled here (manual p.24, p.35–45):
 *  - Turning the rotary selector moves the cursor; pressing it confirms, which
 *    loads a highlighted track and shows the Waveform screen (p.24).
 *  - SEARCH takes a keyword, or several separated by spaces, and shows the tracks
 *    that include them (p.36).
 *  - ALPHABET JUMP turns the selector into an initial-letter jump: a turn moves the
 *    cursor to the next track whose first character differs (p.37).
 *  - TRACK FILTER narrows the list by BPM, key, rating, colour or My Tag (p.38–39): its
 *    conditions are the manual's own set, each with the check box that marks it, and BPM
 *    is the one condition the manual prints a default for.
 *  - The Tag List holds 100 tracks per storage device, refuses a track twice, and
 *    [CREATE PLAYLIST] turns it into a playlist named [TAG LIST XXX] (p.43–45).
 *  - HISTORY records tracks played for approximately one minute, newest first (p.41), and
 *    the deletion menu on that list deletes the selected line or all of them (p.41).
 *  - The [HOT CUE BANK] category lists the banks the device carries and one can be bound
 *    to a listed track; the banks themselves are a store of their own (p.42).
 *  - Deleting the track that is playing lets it play to the end without the next
 *    track following (p.44).
 *  - A USB device or an SD card is read as a whole: one entry per file with the name
 *    and whatever its tags carry, nothing decoded, and a file the list cannot take is
 *    skipped with the reason rather than breaking the set (p.18, p.33).
 *
 * The demo library is a pure list of specs — no DOM, no Web Audio — which is why
 * the model can name the tracks the rig boots with (src/audio/demo-track.js).
 */

/** Where a listed track came from: the deck's own demo library, or a file. */
export const MEDIA_SOURCES = ['demo', 'file'];

/**
 * The manual documents no maximum length for a track list; the only list bound it
 * gives is the Tag List's 100 tracks (p.43), so the model holds that number and
 * refuses the entry that would go past it rather than dropping one silently.
 */
export const MEDIA_LIST_LIMIT = 100;

/**
 * Why a file the deck was handed never reached the list (manual p.18, p.33). A USB
 * device or an SD card is read as a whole, so one file that cannot be listed is
 * skipped with the reason it was skipped and the rest of the set is read as usual —
 * the unit does not stop reading a device because of one track it cannot use.
 */
export const INGEST_SKIP_REASONS = {
  UNSUPPORTED: 'UNSUPPORTED FILE',
  UNREADABLE: 'UNREADABLE FILE',
  DUPLICATE: 'ALREADY LISTED',
  FULL: 'TRACK LIST FULL',
  UNPLAYABLE: 'DECODE FAILED',
};

/**
 * How much of a file is read to find its tags. The formats read here keep them at
 * the front — an ID3v2 tag starts an MP3 and the Vorbis comment block starts a FLAC —
 * so only the head of the file is read and reading a whole set costs a few hundred
 * kilobytes rather than the set's full size.
 */
export const TAG_READ_BYTES = 256 * 1024;

/** The longest name a listed file shows, which is what the file name is cut to. */
export const MEDIA_NAME_MAX = 40;

/**
 * The name a listed file shows: the file's own name without its extension (manual
 * p.19, where the list shows the track's name). The manual's device tree lists files
 * by name, and a browser is handed a name rather than a path, so the name is taken
 * as it comes.
 */
export function fileNameOf(name) {
  return String(name ?? '').split(/[\\/]/).pop().replace(/\.[^.]+$/, '').slice(0, MEDIA_NAME_MAX) || 'TRACK';
}

/**
 * What a file's own tags say about it (manual p.19: the list shows the track's
 * information, and a device carries it with the track). Only the artist, the tempo
 * and the key are read: the list names a file by its own name, and the length is what
 * the decoder measures when the track is loaded.
 *
 * Two containers are read — an ID3v2 tag (MP3) and a Vorbis comment block (FLAC) —
 * because those are the tags a browser file can be read for without a dependency.
 * An MP4/M4A container keeps its metadata atom where it likes, and an OGG stream
 * keeps its comment header behind a page structure, so both are left to the decoder,
 * which fills the entry in when the track is loaded. Nothing here throws and nothing
 * here decodes: bytes that are neither container answer with nothing found, because a
 * file whose tags cannot be read is still a file the deck can list and play.
 */
export function readAudioTags(bytes) {
  try {
    const view = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes || 0);
    return readId3v2Tags(view) || readVorbisComments(view) || {};
  } catch {
    // A tag block that lies about its own length is a tag block nothing is read from.
    return {};
  }
}

/** The ID3v2 frames worth reading, against the field the list shows them as. */
const ID3_FIELDS = { TPE1: 'artist', TBPM: 'bpm', TKEY: 'key' };

/** A Vorbis comment field, against the field the list shows it as. */
const VORBIS_FIELDS = { ARTIST: 'artist', BPM: 'bpm', KEY: 'key', INITIALKEY: 'key' };

/** "ID3", a version and a syncsafe size: four bytes of seven bits each. */
function readId3v2Tags(bytes) {
  if (bytes.length < 10 || bytes[0] !== 0x49 || bytes[1] !== 0x44 || bytes[2] !== 0x33) return null;
  const version = bytes[3];
  // 2.2 names its frames in three characters and its sizes in three bytes; the tag
  // is read for the two versions that share the frame shape.
  if (version < 3) return null;
  let at = 10;
  if (bytes[5] & 0x40) {
    if (bytes.length < at + 4) return null;
    const size = version === 4 ? syncsafe(bytes, at) : readUint32be(bytes, at);
    at += version === 4 ? size : size + 4;
  }
  const end = Math.min(bytes.length, 10 + syncsafe(bytes, 6));
  const tags = {};
  while (at + 10 <= end) {
    const id = String.fromCharCode(bytes[at], bytes[at + 1], bytes[at + 2], bytes[at + 3]);
    if (!/^[A-Z0-9]{4}$/.test(id)) break;
    const size = version === 4 ? syncsafe(bytes, at + 4) : readUint32be(bytes, at + 4);
    const start = at + 10;
    if (size <= 0 || start + size > bytes.length) break;
    const field = ID3_FIELDS[id];
    if (field) {
      const value = decodeTagText(bytes.subarray(start, start + size), 'id3');
      if (value) tags[field] = field === 'bpm' ? Number(value) : value;
    }
    at = start + size;
  }
  if (Number.isFinite(tags.bpm) === false) delete tags.bpm;
  return Object.keys(tags).length > 0 ? tags : null;
}

/** "fLaC", then metadata blocks: a type and last-block flag, and a three-byte length. */
function readVorbisComments(bytes) {
  if (bytes.length < 8 || bytes[0] !== 0x66 || bytes[1] !== 0x4c || bytes[2] !== 0x61 || bytes[3] !== 0x43) return null;
  let at = 4;
  while (at + 4 <= bytes.length) {
    const header = bytes[at];
    const last = (header & 0x80) !== 0;
    const type = header & 0x7f;
    const size = (bytes[at + 1] << 16) | (bytes[at + 2] << 8) | bytes[at + 3];
    const start = at + 4;
    if (type === 4) return readVorbisBlock(bytes.subarray(start, Math.min(bytes.length, start + size)));
    if (last || size <= 0) return null;
    at = start + size;
  }
  return null;
}

/** A Vorbis comment block: a vendor string, a count, then `FIELD=value` in UTF-8. */
function readVorbisBlock(block) {
  if (block.length < 8) return null;
  let at = 4 + readUint32le(block, 0);
  if (at + 4 > block.length) return null;
  const count = readUint32le(block, at);
  at += 4;
  const tags = {};
  for (let index = 0; index < count && at + 4 <= block.length; index += 1) {
    const length = readUint32le(block, at);
    at += 4;
    if (length <= 0 || at + length > block.length) break;
    const pair = decodeTagText(block.subarray(at, at + length), 'utf-8');
    at += length;
    const split = pair.indexOf('=');
    if (split < 0) continue;
    const field = VORBIS_FIELDS[pair.slice(0, split).trim().toUpperCase()];
    const value = pair.slice(split + 1).trim();
    if (!field || !value || tags[field]) continue;
    tags[field] = field === 'bpm' ? Number(value) : value;
  }
  if (Number.isFinite(tags.bpm) === false) delete tags.bpm;
  return Object.keys(tags).length > 0 ? tags : null;
}

/** An ID3v2 text frame carries its own encoding byte; a Vorbis comment is UTF-8. */
function decodeTagText(bytes, encoding) {
  if (bytes.length === 0) return '';
  const body = encoding === 'id3' ? bytes.subarray(1) : bytes;
  const label = encoding === 'id3' ? ['latin1', 'utf-16', 'utf-16be', 'utf-8'][bytes[0]] || 'latin1' : encoding;
  return new TextDecoder(label).decode(body).replace(/\0+$/, '').trim();
}

function syncsafe(bytes, at) {
  return ((bytes[at] & 0x7f) << 21) | ((bytes[at + 1] & 0x7f) << 14) | ((bytes[at + 2] & 0x7f) << 7) | (bytes[at + 3] & 0x7f);
}

function readUint32be(bytes, at) {
  return (bytes[at] << 24) | (bytes[at + 1] << 16) | (bytes[at + 2] << 8) | bytes[at + 3];
}

function readUint32le(bytes, at) {
  return bytes[at] | (bytes[at + 1] << 8) | (bytes[at + 2] << 16) | (bytes[at + 3] << 24);
}

/**
 * Whether the cursor wraps at the ends of the list. The manual documents that
 * turning the rotary selector moves the cursor (p.24) and says nothing about the
 * ends of a list, so the wrap is held here as a named constant: a selector is a
 * continuous dial, so running off one end comes back at the other.
 */
export const MEDIA_SELECT_WRAPS = true;

/**
 * Whether the next track after the last one in the list is the first one again — for
 * PLAY MODE [CONTINUE] and for TRACK SEARCH, which both step off the end of the list.
 * The manual says [CONTINUE] "automatically loads the next track" and documents the
 * Emergency Loop for the case where that track cannot be started (p.57, p.75); it does
 * not document a list that wraps for playback, so the model does not wrap.
 */
export const MEDIA_CONTINUE_WRAPS = false;

/**
 * The Tag List's bound (manual p.43): "Up to 100 tracks can be registered to the Tag
 * List on each storage device (SD, USB)" and "a track cannot be registered to a Tag
 * List more than once", so the list refuses the 101st track and refuses a repeat.
 */
export const TAG_LIST_LIMIT = 100;

/**
 * How many playlists a device can hold. The manual documents the [PLAYLIST] category,
 * the [PLAYLIST] button and a playlist made from the Tag List (p.45), and prints no
 * limit for the category, so the model holds the same number as its track list.
 */
export const PLAYLIST_LIMIT = 100;

/**
 * How many tracks one playlist holds. The manual prints no limit for a playlist; the
 * only list bound it gives is the Tag List's 100 tracks (p.43), which is also the
 * model's cap for a track list, so a playlist is capped the same way.
 */
export const PLAYLIST_TRACK_LIMIT = MEDIA_LIST_LIMIT;

/**
 * The name [CREATE PLAYLIST] gives the playlist it makes: "The Tag List is converted
 * to a playlist with the name [TAG LIST XXX]" (manual p.45). The number is the list's
 * own, three digits — the shape the manual writes it in, and the same 001 the HISTORY
 * NAME setting restarts its numbering from (p.77).
 */
export const PLAYLIST_FROM_TAGS_NAME = 'TAG LIST';
export const PLAYLIST_FROM_LIST_NAME = 'PLAYLIST';
export const PLAYLIST_NAME_PAD = 3;

/**
 * HISTORY (manual p.41): "Tracks played for approximately 1 minute are recorded in
 * the History (playback list)." A track that has run for this long while playing is
 * recorded; one that was replaced before it got there is not.
 */
export const HISTORY_PLAY_SECONDS = 60;

/**
 * How many tracks one History holds. The manual documents the one-minute rule and the
 * [DELETE] and [ALL DELETE] menu items (p.41) and prints no maximum length, so the
 * model holds the same number as its track list and lets the oldest line leave.
 */
export const HISTORY_LIMIT = MEDIA_LIST_LIMIT;

/** The TRACK FILTER conditions (manual p.38–39): BPM, KEY, RATING, COLOR and MY TAG. */
export const FILTER_FIELDS = ['bpm', 'key', 'rating', 'color', 'myTags'];

/**
 * The key the library is kept under in the store. One media list is one storage device,
 * so it is one library and the key is the same for every list; a caller that keeps two
 * devices apart gives them two stores, not two keys.
 */
export const MEDIA_STORE_KEY = 'library';

/** [RESET] on the Track Filter editing screen restores the default 130 BPM (manual p.39). */
export const FILTER_BPM_DEFAULT = 130;

/** The BPM condition's step buttons (manual p.39): [−10], [−1], [+1] and [+10]. */
export const FILTER_BPM_STEPS = [-10, -1, 1, 10];

/** RANGE narrows down tracks by the BPM range, 0 to 6 percent (manual p.39). */
export const FILTER_RANGE_MAX = 6;

/**
 * The BPM the condition's buttons can reach. The manual documents the buttons, the
 * 130 BPM default and no limits (p.39), so the model keeps the condition inside the
 * range a deck can be playing at (the beat grid's own 40 to 300 BPM).
 */
export const FILTER_BPM_LIMITS = [40, 300];

/** The And/Or setting inside a My Tag category; between categories the search is always And (p.39). */
export const FILTER_MY_TAG_MATCH = ['AND', 'OR'];

/**
 * The ratings a track can carry. The manual documents the RATING condition and not its
 * values (p.39); rekordbox rates a track from 0 to 5 stars, so the list is held here
 * and an entry carries the number the caller brought.
 */
export const FILTER_RATINGS = [0, 1, 2, 3, 4, 5];

/**
 * The colours a track can carry. The manual documents the COLOR condition and not its
 * values (p.39); rekordbox offers eight, held here for the filter screen.
 */
export const FILTER_COLORS = ['PINK', 'RED', 'ORANGE', 'YELLOW', 'GREEN', 'AQUA', 'BLUE', 'PURPLE'];

/**
 * The conditions the Track Filter editing screen shows, in the order the manual prints
 * them (p.39): the BPM/KEY tab's BPM, RANGE, KEY, RATING and COLOR, then the MY TAG tab's
 * My Tag. This is `FILTER_FIELDS` plus RANGE, because RANGE is a condition with a check box
 * of its own — "RANGE: Narrows down tracks by the BPM range (0 to 6%)" — while it is not a
 * field a track carries: `FILTER_FIELDS` is what `filterEntries` reads off a track, and
 * RANGE is the window it reads the BPM inside. Every condition here has a check box: "Mark
 * the check boxes to enable the filters" (p.39).
 */
export const FILTER_CONDITIONS = ['bpm', 'range', 'key', 'rating', 'color', 'myTags'];

/** The two tabs the conditions are grouped under (manual p.39): "BPM/KEY tab, MY TAG tab". */
export const FILTER_TABS = ['BPM/KEY', 'MY TAG'];

/** Which tab each condition sits under (manual p.39, where the My Tag condition is the MY TAG tab's own). */
export const FILTER_CONDITION_TABS = {
  bpm: 'BPM/KEY',
  range: 'BPM/KEY',
  key: 'BPM/KEY',
  rating: 'BPM/KEY',
  color: 'BPM/KEY',
  myTags: 'MY TAG',
};

/**
 * The values each condition can take (manual p.39). The manual prints one range — RANGE's
 * "0 to 6%" — and the values the other conditions can hold are rekordbox's, so `null` marks
 * a condition the manual prints no set for: a KEY is whatever the library holds and My Tag
 * is whatever rekordbox was given, and the model does not invent a list for either.
 */
export const FILTER_CONDITION_RANGES = {
  bpm: FILTER_BPM_LIMITS,
  range: [0, FILTER_RANGE_MAX],
  key: null,
  rating: FILTER_RATINGS,
  color: FILTER_COLORS,
  myTags: null,
};

/**
 * The factory values the manual prints for the conditions (p.39). There is one: "BPM: ...
 * Touch [RESET] to reset to the default setting (130 BPM)". The manual prints no default
 * for RANGE, KEY, RATING, COLOR or My Tag, so none is held here — a screen fills those
 * from the library rather than from a number this model made up.
 */
export const FILTER_FACTORY = { bpm: FILTER_BPM_DEFAULT };

/**
 * What [MASTER PLAYER] retrieves (manual p.39): "Touch to retrieve BPM and key of the track
 * being played on the master player." It is a way of filling the BPM and KEY conditions in,
 * not a condition of its own — it has no check box on the editing screen — so it marks
 * exactly those two.
 */
export const FILTER_MASTER_CONDITIONS = ['bpm', 'key'];

/**
 * Where Track Filter cannot be used (manual p.38): the TAG LIST screen, the SEARCH
 * screen, and the [MATCHING], [HOT CUE BANK] and [FOLDER] categories. The model has
 * the first two levels; the last three are library categories it does not hold.
 */
export const FILTER_BLOCKED_LEVELS = ['TAGLIST', 'SEARCH'];

/**
 * The three categories the manual also blocks the filter on (manual p.38): [MATCHING],
 * [HOT CUE BANK] and [FOLDER]. They are categories rather than the model's own screens —
 * [HOT CUE BANK] is the bank list this module holds (p.42), and MATCHING and FOLDER are
 * rekordbox's own — so they are named apart from `FILTER_BLOCKED_LEVELS` for a screen that
 * stands on one of them.
 */
export const FILTER_BLOCKED_CATEGORIES = ['MATCHING', 'HOT CUE BANK', 'FOLDER'];

/**
 * The character ALPHABET JUMP shows and jumps by (manual p.37): "the first character
 * of the highlighted track or category", with A to Z, 0 to 9 and some symbols
 * available. A name's own first character is what it is, so the model takes it as it
 * is — upper-cased, so a lower-case name jumps with the rest of its initial — and an
 * entry with no name has none.
 */
export function alphabetLetter(entry) {
  return letterOf(entry && entry.name);
}

function letterOf(name) {
  const trimmed = String(name ?? '').trim();
  return trimmed.length > 0 ? trimmed[0].toUpperCase() : '';
}

/**
 * The semitone a key string names, or null when it names none. rekordbox writes a key
 * as its position on the Camelot wheel ("8A"), which the manual uses on the display
 * (p.23) and in the Track Filter's KEY condition (p.39) without defining; the wheel is
 * what makes "narrows down tracks by the related key" computable, so the conversion
 * lives here in one place and only for keys written that way. A key written any other
 * way — a classical name, the list's own "--" — is left to be compared by name.
 */
export function keySemitone(key) {
  const match = /^(\d{1,2})\s*([AB])$/i.exec(String(key ?? '').trim());
  if (!match) return null;
  const wheel = Number(match[1]);
  if (wheel < 1 || wheel > 12) return null;
  // The wheel steps in fifths: each position up is seven semitones, the A side starts
  // on A♭ minor and the B side on B major, which is three semitones above it.
  return (7 * wheel + (match[2].toUpperCase() === 'A' ? 1 : 4)) % 12;
}

/**
 * True when two keys are the same key or a related one (manual p.39, "KEY: Narrows
 * down tracks by the related key"). What counts as related is the deck's own rule for
 * KEY SYNC (src/core/tempo.js), so both features answer the question the same way.
 */
export function keysRelated(a, b) {
  if (!a || !b) return false;
  if (String(a).toUpperCase() === String(b).toUpperCase()) return true;
  const left = keySemitone(a);
  const right = keySemitone(b);
  return left === null || right === null ? false : isRelatedKey(left, right);
}

/**
 * The category a My Tag belongs to. rekordbox keeps a My Tag as a category and a tag
 * and the manual's And/Or setting applies "in the My Tag category", with the search
 * between categories fixed to And (p.39); the model writes the pair as
 * "CATEGORY / TAG", and a tag written without a separator is its own name in the
 * unnamed category — so the And/Or setting covers exactly the tags that share one.
 */
export function myTagCategory(tag) {
  const parts = String(tag ?? '').split('/');
  return parts.length > 1 ? parts[0].trim().toUpperCase() : '';
}

export function myTagName(tag) {
  const parts = String(tag ?? '').split('/');
  return parts[parts.length - 1].trim().toUpperCase();
}

/**
 * Whether a track's My Tags satisfy the selected ones. Every selected category has to
 * be satisfied — the cross-category search is always And — and inside a category the
 * And/Or setting decides whether all of its selected tags are needed or any of them.
 */
export function myTagsMatch(entryTags, wanted, match = 'AND') {
  const own = (Array.isArray(entryTags) ? entryTags : []).map((tag) => String(tag).toUpperCase());
  const byCategory = new Map();
  for (const tag of wanted) {
    const category = myTagCategory(tag);
    if (!byCategory.has(category)) byCategory.set(category, []);
    byCategory.get(category).push(myTagName(tag));
  }
  if (byCategory.size === 0) return true;
  return [...byCategory.values()].every((tags) => {
    const found = tags.map((tag) => own.some((ownTag) => myTagName(ownTag) === tag));
    return match === 'OR' ? found.some(Boolean) : found.every(Boolean);
  });
}

/** The conditions a Track Filter starts from: nothing marked, so nothing is narrowed. */
export function defaultFilter() {
  return { bpm: null, range: null, key: null, rating: null, color: null, myTags: [], myTagMatch: 'AND' };
}

/**
 * [RESET] on the Track Filter editing screen (manual p.39): "Press and hold to reset the
 * filter conditions to the default settings." The manual prints one default value — the BPM
 * condition's 130 BPM — and prints no default for the other conditions, and it does not
 * print whether RESET leaves a check box marked. So RESET is the unmarked state, which is
 * the state `defaultFilter` holds, and `FILTER_FACTORY` is the one printed value a screen
 * puts back in the BPM field.
 */
export function resetFilter() {
  return defaultFilter();
}

/**
 * The conditions as the screen holds them: the model's own shape, with the My Tag list
 * copied so nothing here shares an array with the caller. Anything the caller's object
 * carries that is not a condition is dropped — the check boxes are the model's own six.
 */
function filterConditionsCopy(conditions = {}) {
  const held = conditions && typeof conditions === 'object' ? conditions : {};
  const next = defaultFilter();
  if (Number.isFinite(held.bpm)) next.bpm = held.bpm;
  if (Number.isFinite(held.range)) next.range = held.range;
  if (held.key) next.key = held.key;
  if (Number.isFinite(held.rating)) next.rating = held.rating;
  if (held.color) next.color = held.color;
  if (Array.isArray(held.myTags)) next.myTags = [...held.myTags];
  if (FILTER_MY_TAG_MATCH.includes(held.myTagMatch)) next.myTagMatch = held.myTagMatch;
  return next;
}

/**
 * Whether a condition's check box is marked (manual p.39). A condition is marked by carrying
 * the value it narrows by — the model keeps no separate flag, because a marked condition with
 * no value has nothing to test and `filterChecks` is what builds the tests. A rating of 0 is
 * a rating, so the conditions whose values are numbers are marked by a finite number and the
 * rest by a value that is there.
 */
export function filterConditionMarked(conditions = {}, name) {
  const held = conditions[name];
  if (name === 'myTags') return Array.isArray(held) && held.length > 0;
  if (name === 'bpm' || name === 'range' || name === 'rating') return Number.isFinite(held);
  if (name === 'key' || name === 'color') return Boolean(held);
  return false;
}

/** The marked conditions, in the order the manual prints them — what a screen draws its ticked boxes from. */
export function markedFilterConditions(conditions = {}) {
  return FILTER_CONDITIONS.filter((name) => filterConditionMarked(conditions, name));
}

/**
 * Mark a condition — a check box on the Track Filter editing screen (manual p.39, "Mark the
 * check boxes to enable the filters"). The value is what the condition narrows by, so marking
 * takes one, and it is held the way the model holds it: a BPM and a RANGE inside their bounds
 * (`FILTER_BPM_LIMITS`, and RANGE's printed 0 to 6%), a colour upper-cased, a KEY trimmed, a
 * rating off `FILTER_RATINGS` and My Tag a list of tags. BPM is the one condition the manual
 * prints a default for, so marking it with no value takes the 130 BPM it prints; the other
 * conditions are refused with nothing (null) rather than a value being invented for them, and
 * so is a value of the wrong shape.
 *
 * The conditions come back as a new object, so the caller's is left alone, and `filterChecks`
 * is still the only place a test is built.
 */
export function markFilterCondition(conditions, name, value) {
  if (!FILTER_CONDITIONS.includes(name)) return null;
  const next = filterConditionsCopy(conditions);
  if (name === 'bpm') {
    // The manual's buttons step the BPM and its [RESET] puts back 130; the limits the
    // condition is held inside are the deck's own playing range (marked unsourced).
    const wanted = Number.isFinite(value) ? value : FILTER_FACTORY.bpm;
    next.bpm = clamp(wanted, FILTER_BPM_LIMITS[0], FILTER_BPM_LIMITS[1]);
    return next;
  }
  if (name === 'range') {
    if (!Number.isFinite(value)) return null;
    next.range = clamp(Math.abs(value), 0, FILTER_RANGE_MAX);
    return next;
  }
  if (name === 'key') {
    const key = typeof value === 'string' ? value.trim() : '';
    if (!key) return null;
    next.key = key;
    return next;
  }
  if (name === 'rating') {
    if (!FILTER_RATINGS.includes(value)) return null;
    next.rating = value;
    return next;
  }
  if (name === 'color') {
    const color = String(value ?? '').trim().toUpperCase();
    if (!FILTER_COLORS.includes(color)) return null;
    next.color = color;
    return next;
  }
  const tags = Array.isArray(value) ? value.map((tag) => String(tag).toUpperCase()) : [];
  if (tags.length === 0) return null;
  next.myTags = tags;
  return next;
}

/**
 * Unmark a condition — the check box unticked, so it stops narrowing. The condition goes
 * back to the value it has when it is not marked (My Tag to an empty list, the rest to
 * nothing) and every other condition is left as it was. RANGE on its own narrows nothing:
 * "RANGE: Narrows down tracks by the BPM range" (p.39) is a window around a BPM, so a marked
 * RANGE with no BPM has nothing to be a window around.
 */
export function unmarkFilterCondition(conditions, name) {
  if (!FILTER_CONDITIONS.includes(name)) return null;
  const next = filterConditionsCopy(conditions);
  if (name === 'myTags') next.myTags = [];
  else next[name] = null;
  return next;
}

/**
 * [MASTER PLAYER] on the editing screen (manual p.39): "Touch to retrieve BPM and key of the
 * track being played on the master player." The two conditions it can fill come back as a
 * plain object for the caller to mark with — a master track that carries neither has nothing
 * to retrieve and answers null.
 */
export function masterFilterConditions(track) {
  if (!track) return null;
  const held = {};
  if (Number.isFinite(track.bpm)) held.bpm = track.bpm;
  if (track.key) held.key = track.key;
  return Object.keys(held).length > 0 ? held : null;
}

/**
 * A store over a map: `{ read(key), write(key, value) }`. The browser's localStorage is
 * the only persistence a web page has, and neither this model nor the deck reaches for
 * it — a caller hands in a store that wraps it. This one is what a media list keeps its
 * library in until it is given something else, so the model stays free of the DOM and
 * the tests can drive it.
 */
export function memoryStore(initial = {}) {
  const held = new Map(Object.entries(initial));
  return {
    read(key) {
      return held.has(key) ? held.get(key) : null;
    },
    write(key, value) {
      held.set(key, value);
      return value;
    },
  };
}

export class MediaList {
  /** `entries` defaults to the demo library; pass an array (possibly empty) to seed otherwise. */
  constructor(entries) {
    this.entries = [];
    this.currentIndex = -1;
    this.counter = 0;
    /** The Tag List: the ids of the tracks the user registered, in the order they did (p.43). */
    this.tags = [];
    /** The [PLAYLIST] category: named playlists, each holding the ids of its tracks (p.45). */
    this.playlists = [];
    this.playlistCounter = 0;
    this.currentPlaylistId = null;
    /** The History, newest first (p.41). */
    this.history = [];
    /** The [HOT CUE BANK] category: the banks this storage device carries (p.42). */
    this.hotCueBanks = new HotCueBankStore();
    /** Where the library is kept between sessions: the in-memory store until a caller hands one in. */
    this.store = memoryStore();
    /** Set while the library is being restored, so the calls that build it do not write it back. */
    this.restoring = false;
    for (const entry of entries === undefined ? demoMediaEntries() : entries) this.push(entry);
  }

  get length() {
    return this.entries.length;
  }

  /** The highlighted line, or null when the cursor is nowhere. */
  get current() {
    return this.entryAt(this.currentIndex);
  }

  entryAt(index) {
    return Number.isInteger(index) && index >= 0 && index < this.entries.length ? this.entries[index] : null;
  }

  indexOf(id) {
    return this.entries.findIndex((entry) => entry.id === id);
  }

  /**
   * Append a track to the list. Ids are the list's own, so a caller only has to
   * bring what the list shows; the first entry past `MEDIA_LIST_LIMIT` is refused
   * (null) rather than replacing something.
   */
  push(entry = {}) {
    // A rekordbox collection (src/core/rekordbox.js) is the library rekordbox prepared, not a
    // set read off a device, so it lists up to its own bound; a deck's own files keep 100.
    if (this.entries.length >= (entry.rb ? REKORDBOX_TRACK_LIMIT : MEDIA_LIST_LIMIT)) return null;
    const source = MEDIA_SOURCES.includes(entry.source) ? entry.source : 'file';
    const stored = {
      id: entry.id || `${source}-${this.counter++}`,
      name: entry.name || 'UNTITLED',
      artist: entry.artist || 'FILE',
      bpm: Number.isFinite(entry.bpm) ? entry.bpm : 0,
      key: entry.key || '--',
      seconds: Number.isFinite(entry.seconds) ? entry.seconds : 0,
      source,
    };
    // A demo entry travels with the spec the audio layer renders it from, so a
    // listed track that has never been played can still be started (manual p.19).
    if (entry.spec) stored.spec = { ...entry.spec };
    // The Track Filter's conditions are the library's own (manual p.38–39), so an entry
    // carries a rating, a colour and its My Tags only when the caller brought them: a
    // list of files nothing has tagged keeps the shape the list has always had.
    if (Number.isFinite(entry.rating)) stored.rating = entry.rating;
    if (entry.color) stored.color = String(entry.color).toUpperCase();
    if (Array.isArray(entry.myTags) && entry.myTags.length > 0) stored.myTags = entry.myTags.map((tag) => String(tag).toUpperCase());
    // rekordbox rows carry the collection id the deck applies the grid and cues from,
    // and the INFO fields the collection supplies.
    if (entry.rb) {
      stored.rb = String(entry.rb);
      for (const field of ['album', 'genre', 'comments']) if (entry[field]) stored[field] = String(entry[field]);
    }
    this.entries.push(stored);
    return stored;
  }

  /**
   * Register a track the deck has loaded, so what it has played can be browsed and
   * searched to afterwards. A track the list already holds keeps its entry, with the
   * metadata the analysed track carries: loading the same file twice lists it once,
   * and a seeded demo entry fills in the key and length it could not know before the
   * track was rendered. Name and artist are what identify a listed track.
   */
  register(track, source = 'file') {
    if (!track) return null;
    const existing = this.entries.find((entry) => entry.name === track.name && entry.artist === track.artist);
    if (existing) {
      // A rekordbox row keeps rekordbox's BPM and key: they are the analysis it was prepared with.
      if (existing.rb) {
        if (Number.isFinite(track.duration)) existing.seconds = track.duration;
        return existing;
      }
      if (Number.isFinite(track.bpm)) existing.bpm = track.bpm;
      if (track.key) existing.key = track.key;
      if (Number.isFinite(track.duration)) existing.seconds = track.duration;
      return existing;
    }
    return this.push({ name: track.name, artist: track.artist, bpm: track.bpm, key: track.key, seconds: track.duration, source });
  }

  /** The line a track is already on: a listed track is identified by its name and artist. */
  findByName(name, artist) {
    return this.entries.find((entry) => entry.name === name && entry.artist === artist) || null;
  }

  /**
   * Take one file onto the list, the way the unit reads a USB device or an SD card
   * (manual p.18, p.33): one entry per file, carrying the file's own name and
   * whatever its tags could supply, and nothing decoded — the audio is read when the
   * track is loaded, so reading a whole set costs the list and not the decoder.
   *
   * A file the list cannot take is refused with the reason rather than breaking the
   * set: one that is not audio at all, one the list already holds (the same name and
   * artist is the identity a listed track has) and the one past `MEDIA_LIST_LIMIT`.
   * Returns `{ entry }` or `{ skipped }`, and never throws: the caller reads a whole
   * set with this and reports the refusals on the screen.
   */
  ingest({ name, type, tags = null } = {}) {
    if (!isSupportedAudioFile(name, type)) return { skipped: INGEST_SKIP_REASONS.UNSUPPORTED };
    const entry = {
      name: fileNameOf(name),
      artist: (tags && tags.artist) || 'FILE',
      bpm: tags && Number.isFinite(tags.bpm) ? tags.bpm : 0,
      key: (tags && tags.key) || '--',
      seconds: 0,
      source: 'file',
    };
    if (this.findByName(entry.name, entry.artist)) return { skipped: INGEST_SKIP_REASONS.DUPLICATE };
    const pushed = this.push(entry);
    if (!pushed) return { skipped: INGEST_SKIP_REASONS.FULL };
    return { entry: pushed };
  }

  /** Drop a listed track. */
  removeById(id) {
    const index = this.indexOf(id);
    if (index < 0) return false;
    this.entries.splice(index, 1);
    // A track that leaves the list leaves the lists that name it: the Tag List is the
    // deck's own register of what is on it (manual p.43) and a playlist holds its
    // lines, so both drop the track. The History keeps its line — it is the record of
    // what was played, and the manual reads it back by name (p.41).
    this.untag(id);
    for (const playlist of this.playlists) {
      const at = playlist.entryIds.indexOf(id);
      if (at >= 0) playlist.entryIds.splice(at, 1);
    }
    // A track leaving the list changes the playlists that named it (and `untag` has
    // already written the Tag List), so the library is written once more.
    this.saveLibrary();
    // A track that leaves the list takes the cursor with it when it was the one
    // under it, which is the hardware's rule for deleting the playing track (p.44):
    // it plays to the end and the next track does not follow.
    if (index === this.currentIndex) this.currentIndex = -1;
    else if (index < this.currentIndex) this.currentIndex -= 1;
    return true;
  }

  /** Turning the rotary selector: the cursor moves, and the ends of the list are the constant's business. */
  selectNext(steps = 1) {
    return this.selectIndex(this.stepBy(steps));
  }

  selectPrev(steps = 1) {
    return this.selectNext(-steps);
  }

  /**
   * The line `steps` away inside a list of lines. The list defaults to the whole list;
   * a caller passes a subset — a filtered library, a playlist, the Tag List, the
   * History — to move the cursor through what the screen is showing instead.
   */
  stepBy(steps, entries = this.entries) {
    const count = entries.length;
    if (count === 0) return -1;
    // With no cursor yet, a turn forwards starts at the top of the list and a turn
    // backwards at the bottom, so either way the first turn lands on a track.
    const at = this.cursorIn(entries);
    const from = at < 0 ? (steps > 0 ? -1 : 0) : at;
    if (!MEDIA_SELECT_WRAPS) return clamp(from + steps, 0, count - 1);
    return ((from + steps) % count + count) % count;
  }

  /** Where the cursor stands inside a list of lines, or -1 when it stands outside it. */
  cursorIn(entries) {
    const current = this.current;
    return current === null ? -1 : entries.findIndex((entry) => entry.id === current.id);
  }

  /** Highlight a listed entry by the entry itself, wherever its line stands in the list. */
  selectEntry(entry) {
    if (!entry) return null;
    const index = this.indexOf(entry.id);
    return index >= 0 ? this.selectIndex(index) : null;
  }

  /**
   * Move the cursor inside the lines a screen is showing — the whole list, a filtered
   * library, a playlist, the Tag List or the History. The cursor is the list's own
   * line, so a turn lands on the next line the screen shows rather than the next line
   * the media list holds.
   */
  selectWithin(entries, steps = 1) {
    const index = this.stepBy(steps, entries);
    if (index < 0) return null;
    return this.selectEntry(entries[index]);
  }

  /** Highlight a line outright — a touch on the list rather than a turn of the selector. */
  selectIndex(index) {
    if (!Number.isInteger(index) || index < 0 || index >= this.entries.length) return null;
    this.currentIndex = index;
    return this.entries[index];
  }

  /**
   * The SEARCH screen (manual p.36): "Tracks including the keyword are displayed in
   * the list", with several keywords separated by a space. Which fields are searched
   * is not documented, so the model searches what the list shows — name, artist and
   * key — and every keyword has to be found.
   */
  searchTracks(query) {
    const keywords = String(query ?? '').trim().toLowerCase().split(/\s+/).filter(Boolean);
    if (keywords.length === 0) return [];
    return this.entries.filter((entry) => {
      const haystack = `${entry.name} ${entry.artist} ${entry.key}`.toLowerCase();
      return keywords.every((keyword) => haystack.includes(keyword));
    });
  }

  // ---------------------------------------------------------- alphabet jump

  /** The character the display shows for the highlighted line (manual p.37). */
  letterAt(index = this.currentIndex) {
    return alphabetLetter(this.entryAt(index));
  }

  /**
   * ALPHABET JUMP (manual p.37): with the mode on, "the cursor jumps to the track or
   * category whose first character is the same as the displayed character", and "the
   * cursor does not jump when there are no tracks or categories whose first character
   * is the same as the displayed character" — so a letter nothing starts with leaves
   * the cursor where it was.
   */
  jumpToLetter(letter, entries = this.entries) {
    const wanted = letterOf(letter);
    if (wanted.length === 0) return null;
    const index = entries.findIndex((entry) => alphabetLetter(entry) === wanted);
    return index < 0 ? null : this.selectEntry(entries[index]);
  }

  /**
   * Turning the selector in Alphabet Jump mode: the cursor jumps to the next line
   * whose first character differs from the one displayed, so a turn steps through the
   * list's initials rather than its lines (manual p.37). The ends of the list are
   * `MEDIA_SELECT_WRAPS`' business, like every other turn, and a list whose lines all
   * start with the same character has nothing to jump to.
   */
  selectLetterWithin(entries, direction = 1) {
    const count = entries.length;
    if (count === 0) return null;
    const at = this.cursorIn(entries);
    if (at < 0) return this.selectWithin(entries, direction > 0 ? 1 : -1);
    const from = alphabetLetter(entries[at]);
    for (let step = 1; step <= count; step += 1) {
      const index = MEDIA_SELECT_WRAPS
        ? ((at + direction * step) % count + count) % count
        : at + direction * step;
      if (index < 0 || index >= count) return null;
      if (alphabetLetter(entries[index]) !== from) return this.selectEntry(entries[index]);
    }
    return null;
  }

  // -------------------------------------------------------------- tag list

  /** TAG TRACK/REMOVE on a highlighted track (manual p.43). */
  tag(id) {
    const entry = this.entryAt(this.indexOf(id));
    if (!entry) return false;
    if (this.tags.includes(entry.id)) return false;
    if (this.tags.length >= TAG_LIST_LIMIT) return false;
    this.tags.push(entry.id);
    this.saveLibrary();
    return true;
  }

  untag(id) {
    const index = this.tags.indexOf(id);
    if (index < 0) return false;
    this.tags.splice(index, 1);
    this.saveLibrary();
    return true;
  }

  /**
   * The single press away from the Tag List screen (manual p.44): it "deletes" the
   * track when it is on the list and registers it when it is not. On the Tag List
   * screen a press registers nothing — the hold is what removes there — so that
   * screen's caller holds instead of toggling.
   */
  toggleTag(id) {
    return this.isTagged(id) ? this.untag(id) : this.tag(id);
  }

  isTagged(id) {
    return this.tags.includes(id);
  }

  /** [REMOVE ALL TRACKS] in the TAG LIST MENU (manual p.44). */
  clearTags() {
    const removed = this.tags.length;
    this.tags = [];
    if (removed > 0) this.saveLibrary();
    return removed;
  }

  /** The tagged tracks themselves, in the order they were registered. */
  get taggedEntries() {
    return this.tags.map((id) => this.entryAt(this.indexOf(id))).filter(Boolean);
  }

  get tagCount() {
    return this.tags.length;
  }

  // ------------------------------------------------------------- playlists

  /** The [TAG LIST XXX] name a playlist takes: its name and a three-digit number (manual p.45). */
  nextPlaylistName(prefix) {
    const count = this.playlists.filter((playlist) => playlist.name.startsWith(`${prefix} `)).length + 1;
    return `${prefix} ${String(count).padStart(PLAYLIST_NAME_PAD, '0')}`;
  }

  /**
   * Make a playlist out of listed tracks. The manual's own way of building one is the
   * Tag List conversion (p.45); this is the same shape with the lines the caller names,
   * which is what lets the deck build a playlist from the list it is showing.
   */
  createPlaylist(name, entryIds = []) {
    if (this.playlists.length >= PLAYLIST_LIMIT) return null;
    const playlist = {
      id: `playlist-${this.playlistCounter++}`,
      name: String(name || this.nextPlaylistName(PLAYLIST_FROM_LIST_NAME)),
      entryIds: [],
    };
    this.playlists.push(playlist);
    for (const id of entryIds) this.addToPlaylist(playlist.id, id);
    this.saveLibrary();
    return playlist;
  }

  playlistById(id) {
    return this.playlists.find((playlist) => playlist.id === id) || null;
  }

  /** The playlist the deck is standing on: where a line it adds lands (manual p.45). */
  get currentPlaylist() {
    return this.playlistById(this.currentPlaylistId);
  }

  selectPlaylist(id) {
    const playlist = this.playlistById(id);
    if (!playlist) return null;
    this.currentPlaylistId = playlist.id;
    // Which playlist the deck stands on is part of the library, so it is written too.
    this.saveLibrary();
    return playlist;
  }

  /** Turning the selector through the playlist category, wrapped like any other list. */
  nextPlaylist(steps = 1) {
    const count = this.playlists.length;
    if (count === 0) return null;
    const at = this.playlists.findIndex((playlist) => playlist.id === this.currentPlaylistId);
    const from = at < 0 ? (steps > 0 ? -1 : 0) : at;
    const index = ((from + steps) % count + count) % count;
    return this.selectPlaylist(this.playlists[index].id);
  }

  /** Add a listed track to a playlist. A playlist holds a track once, and it is capped. */
  addToPlaylist(playlistId, entryId) {
    const playlist = this.playlistById(playlistId);
    if (!playlist) return false;
    if (this.indexOf(entryId) < 0) return false;
    if (playlist.entryIds.includes(entryId)) return false;
    if (playlist.entryIds.length >= PLAYLIST_TRACK_LIMIT) return false;
    playlist.entryIds.push(entryId);
    this.saveLibrary();
    return true;
  }

  removeFromPlaylist(playlistId, entryId) {
    const playlist = this.playlistById(playlistId);
    if (!playlist) return false;
    const index = playlist.entryIds.indexOf(entryId);
    if (index < 0) return false;
    playlist.entryIds.splice(index, 1);
    this.saveLibrary();
    return true;
  }

  removePlaylist(id) {
    const index = this.playlists.findIndex((playlist) => playlist.id === id);
    if (index < 0) return false;
    this.playlists.splice(index, 1);
    if (this.currentPlaylistId === id) this.currentPlaylistId = null;
    this.saveLibrary();
    return true;
  }

  /** The tracks a playlist holds, in the order they were added. */
  playlistEntries(playlistId = this.currentPlaylistId) {
    const playlist = this.playlistById(playlistId);
    if (!playlist) return [];
    return playlist.entryIds.map((id) => this.entryAt(this.indexOf(id))).filter(Boolean);
  }

  // --------------------------------------------------------------- history

  /**
   * HISTORY (manual p.41): "Tracks played for approximately 1 minute are recorded in
   * the History (playback list)." The list is newest first; the line carries the name
   * and the artist, so the record survives the track leaving the list; and a track
   * already at the top is not recorded again, which is the manual's "if you play a
   * track more than once in succession, it may not be recorded in History".
   */
  recordPlay(entryId, seconds = 0) {
    if (!Number.isFinite(seconds) || seconds < HISTORY_PLAY_SECONDS) return null;
    const entry = this.entryAt(this.indexOf(entryId));
    if (!entry) return null;
    if (this.history.length > 0 && this.history[0].entryId === entry.id) return null;
    const record = { entryId: entry.id, name: entry.name, artist: entry.artist, seconds };
    this.history.unshift(record);
    if (this.history.length > HISTORY_LIMIT) this.history.length = HISTORY_LIMIT;
    this.saveLibrary();
    return record;
  }

  /** The History's lines that are still in the list, newest first, for loading one back. */
  get historyEntries() {
    return this.history.map((record) => this.entryAt(this.indexOf(record.entryId))).filter(Boolean);
  }

  /** Whether a track has been recorded in the History — what the green name means (manual p.41). */
  isPlayed(id) {
    return this.history.some((record) => record.entryId === id);
  }

  /** [DELETE] and [ALL DELETE] on the History list (manual p.41); the model holds one History. */
  clearHistory() {
    const removed = this.history.length;
    this.history = [];
    if (removed > 0) this.saveLibrary();
    return removed;
  }

  /**
   * [DELETE] in the History list's deletion menu (manual p.41): "Select the History you want
   * to delete in the History list and press the [MENU/UTILITY] button. The deletion menu is
   * displayed. [DELETE]: Deletes the selected History." The manual's History is a list per
   * storage device — "a new History is automatically created on a storage device (SD, USB)
   * when it is connected to the unit" (p.41) — and the model holds the one History (p.41's
   * [ALL DELETE] clears "all History lists", which for one list is this same call, and
   * `clearHistory` is it). So the selected line is what goes, and the line for a track the
   * History holds twice is the newest one; a second call takes the older. That last part is
   * the model's own rule, marked unsourced: the manual prints a delete of "the selected
   * History" and nothing about a track the History holds more than once (its only repeat
   * rule is that a track played twice in succession may not be recorded again, p.41).
   *
   * The manual prints nothing about the cursor or the loaded track after a History delete, so
   * the model does not invent a rule: the line is a record and not the track, so the cursor
   * stays where it is and the loaded track is left playing — the delete that plays on to the
   * end is the Tag List's (p.44). What does follow from p.41 is the colour: the name stops
   * being green, because `isPlayed` reads the record.
   */
  deleteHistory(entryId) {
    const index = this.history.findIndex((record) => record.entryId === entryId);
    if (index < 0) return null;
    const [record] = this.history.splice(index, 1);
    this.saveLibrary();
    return record;
  }

  // ----------------------------------------------------------- track filter

  /**
   * TRACK FILTER (manual p.38–39): narrow the library by BPM (with RANGE), KEY, RATING,
   * COLOR or the My Tag information. A condition is marked by carrying a value, the way
   * the editing screen's check boxes mark them, and every marked condition has to hold.
   * `source` defaults to the whole list, so a playlist or the History can be narrowed
   * the same way the library is.
   */
  filterEntries(conditions = {}, source = this.entries) {
    const checks = this.filterChecks(conditions);
    if (checks.length === 0) return [...source];
    return source.filter((entry) => checks.every((check) => check(entry)));
  }

  /** Whether one entry passes the conditions — the same test `filterEntries` applies. */
  matchesFilter(entry, conditions = {}) {
    return this.filterChecks(conditions).every((check) => check(entry));
  }

  /** One test per marked condition. Nothing marked narrows nothing. */
  filterChecks(conditions = {}) {
    const checks = [];
    if (Number.isFinite(conditions.bpm)) {
      // RANGE is the window around the BPM, in percent (manual p.39); with no range set
      // the condition is the BPM itself.
      const range = Number.isFinite(conditions.range) ? Math.abs(conditions.range) : 0;
      const tolerance = conditions.bpm * (range / 100);
      checks.push((entry) => Number.isFinite(entry.bpm) && Math.abs(entry.bpm - conditions.bpm) <= tolerance + 1e-9);
    }
    if (conditions.key) checks.push((entry) => keysRelated(entry.key, conditions.key));
    if (Number.isFinite(conditions.rating)) checks.push((entry) => entry.rating === conditions.rating);
    if (conditions.color) {
      const color = String(conditions.color).toUpperCase();
      checks.push((entry) => entry.color === color);
    }
    const tags = Array.isArray(conditions.myTags) ? conditions.myTags : [];
    if (tags.length > 0) checks.push((entry) => myTagsMatch(entry.myTags, tags, conditions.myTagMatch));
    return checks;
  }

  // ------------------------------------------------------------ hot cue banks

  /**
   * The [HOT CUE BANK] category (manual p.42): the banks the device carries, prepared in
   * rekordbox. "Hot Cue Banks cannot be edited via the unit" (p.42), so nothing here writes
   * a bank — the category lists them, one is loaded onto the [HOT CUE] (A to H) buttons, and
   * the store a caller hands in is where rekordbox's banks come from. The banks have a store
   * of their own (`src/core/hotcues.js` `HotCueBankStore`, `HOT_CUE_BANK_STORE_KEY`), the
   * `{ read, write }` shape this module's library is kept in.
   */
  setHotCueBankStore(store = null) {
    return this.hotCueBanks.setStore(store);
  }

  /** The bank list the category shows (manual p.42 step 2). */
  listHotCueBanks() {
    return this.hotCueBanks.list();
  }

  /** One bank, with the Hot Cues it registers (manual p.42 step 3), or null when none has that id. */
  hotCueBankById(id) {
    return this.hotCueBanks.load(id);
  }

  /**
   * Bind a bank to a listed track: which bank this track's [HOT CUE] buttons were assigned
   * from. The manual prints no binding of a bank to a track — a bank is chosen in the [HOT
   * CUE BANK] category and its Hot Cues go to the buttons on the unit (p.42) — so this is
   * the model's own record of the choice (marked unsourced): it is what lets a screen name
   * the bank a track's buttons came from, and it restricts nothing, because any bank can be
   * loaded onto any track. A track the list does not hold and a bank the store does not hold
   * are both refused (null), so a binding always names something that is there.
   */
  bindHotCueBank(entryId, bankId) {
    const entry = this.entryAt(this.indexOf(entryId));
    if (!entry) return null;
    const bank = this.hotCueBanks.load(bankId);
    if (!bank) return null;
    entry.hotCueBankId = bank.id;
    return entry;
  }

  /** Drop a track's bank binding. */
  unbindHotCueBank(entryId) {
    const entry = this.entryAt(this.indexOf(entryId));
    if (!entry || !entry.hotCueBankId) return false;
    delete entry.hotCueBankId;
    return true;
  }

  /**
   * The bank a listed track's buttons came from, or null. A binding whose bank has left the
   * store reads as no bank: the name would otherwise point at a bank nothing can load. The
   * recorded id is left on the entry for `unbindHotCueBank` to clear.
   */
  hotCueBankFor(entryId) {
    const entry = this.entryAt(this.indexOf(entryId));
    return entry && entry.hotCueBankId ? this.hotCueBanks.load(entry.hotCueBankId) : null;
  }

  // ------------------------------------------------------------------ store

  /**
   * The library the store holds: what the user built on this storage device — the Tag
   * List, the playlists and the playlist the deck was standing on, and the History.
   * The tracks themselves belong to the device and not to the store, so they are not in
   * it; a record whose track is not on the media on the way back is dropped the same way
   * it is dropped live (manual p.41).
   */
  libraryState() {
    return {
      tags: [...this.tags],
      // An imported rekordbox playlist is restored from the import's own store, not this one.
      playlists: this.playlists.filter((playlist) => !playlist.rb).map((playlist) => ({
        id: playlist.id,
        name: playlist.name,
        entryIds: [...playlist.entryIds],
      })),
      currentPlaylistId: this.currentPlaylistId,
      history: this.history.map((record) => ({ ...record })),
    };
  }

  /**
   * Take the library back from `state`. Only what this list can hold comes back: a
   * tagged track, a playlist line or a History record whose entry is not on the media is
   * dropped, the Tag List's bound and the playlist bound are honoured, and a playlist
   * comes back even when every one of its lines was dropped — an empty playlist is a
   * playlist the user made, and only the tracks are the device's business. Returns what
   * came back, per list. A state that is not there leaves the library alone.
   */
  loadLibrary(state = null) {
    const restored = { tags: 0, playlists: 0, history: 0 };
    if (!state || typeof state !== 'object') return restored;
    // Nothing writes while the library is coming back: the store must never be handed a
    // half-built library by the very calls that are building it.
    this.restoring = true;
    try {
      // The Tag List, in the order it was registered (p.43).
      this.tags = [];
      for (const id of Array.isArray(state.tags) ? state.tags : []) {
        const entry = this.entryAt(this.indexOf(id));
        if (!entry || this.tags.includes(entry.id) || this.tags.length >= TAG_LIST_LIMIT) continue;
        this.tags.push(entry.id);
        restored.tags += 1;
      }

      // The playlists, with the lines this list still holds. A saved id is kept when it
      // is free, so the playlist the deck was standing on is still the one it stands on.
      this.playlists = [];
      this.playlistCounter = 0;
      for (const saved of Array.isArray(state.playlists) ? state.playlists : []) {
        if (this.playlists.length >= PLAYLIST_LIMIT) break;
        const playlist = {
          id: this.freePlaylistId(saved && saved.id),
          name: String((saved && saved.name) || '') || this.nextPlaylistName(PLAYLIST_FROM_LIST_NAME),
          entryIds: [],
        };
        this.playlists.push(playlist);
        for (const id of Array.isArray(saved && saved.entryIds) ? saved.entryIds : []) this.addToPlaylist(playlist.id, id);
        restored.playlists += 1;
      }
      this.currentPlaylistId = this.playlistById(state.currentPlaylistId) ? state.currentPlaylistId : null;

      // The History, newest first as it was saved. The line carries the name and the
      // artist the media holds now, so a renamed track does not keep a stale line (p.41).
      this.history = [];
      for (const record of Array.isArray(state.history) ? state.history : []) {
        if (this.history.length >= HISTORY_LIMIT) break;
        const entry = this.entryAt(this.indexOf(record && record.entryId));
        if (!entry) continue;
        this.history.push({
          entryId: entry.id,
          name: entry.name,
          artist: entry.artist,
          seconds: Number.isFinite(record && record.seconds) ? record.seconds : HISTORY_PLAY_SECONDS,
        });
        restored.history += 1;
      }
    } finally {
      this.restoring = false;
    }
    return restored;
  }

  /** A playlist id that is free, keeping the saved one when nothing holds it and minting past it. */
  freePlaylistId(saved) {
    const id = typeof saved === 'string' && saved ? saved : '';
    const numbered = /^playlist-(\d+)$/.exec(id);
    if (numbered) this.playlistCounter = Math.max(this.playlistCounter, Number(numbered[1]) + 1);
    if (id && !this.playlistById(id)) return id;
    while (this.playlistById(`playlist-${this.playlistCounter}`)) this.playlistCounter += 1;
    return `playlist-${this.playlistCounter++}`;
  }

  /**
   * The store the library is kept in: `{ read(key), write(key, value) }`, the shape the
   * deck keeps its Hot Cues in. A caller that hands in something which is not a store
   * changes nothing, `null` puts the in-memory one back, and setting a store is the
   * moment the library comes back — a store with nothing in it leaves the library that
   * is already in memory alone.
   */
  setStore(store = null) {
    if (store === null || store === undefined) {
      this.store = memoryStore();
      return this.store;
    }
    if (typeof store.read !== 'function' || typeof store.write !== 'function') return this.store;
    this.store = store;
    this.loadLibrary(this.readLibrary());
    return this.store;
  }

  /** What the store holds for the library, or null — including when the store itself throws. */
  readLibrary() {
    try {
      return this.store.read(MEDIA_STORE_KEY) || null;
    } catch {
      // A store that cannot be read is a store with nothing in it: the library goes on.
      return null;
    }
  }

  /**
   * Write the library through the store, so the next session has the playlists, the Tag
   * List and the History back. Every change to them writes, including the change that
   * empties one — a library the user emptied is a library, unlike a track's Hot Cues,
   * which are only written when there is something to write. A store that throws is
   * caught: what is lost is what was remembered, never the library being worked on.
   */
  saveLibrary() {
    if (this.restoring) return false;
    try {
      this.store.write(MEDIA_STORE_KEY, this.libraryState());
      return true;
    } catch {
      return false;
    }
  }

  toJSON() {
    return { currentIndex: this.currentIndex, entries: this.entries.map((entry) => ({ ...entry })) };
  }
}

/**
 * The demo library as media entries (src/audio/demo-track.js). It knows the names,
 * the artists and the tempos; a demo track's key and length only exist once it has
 * been rendered and analysed, so the seed leaves those empty and the deck fills them
 * in from the track on its first load.
 *
 * The render spec travels with the entry so the audio layer can synthesise a listed
 * track on demand — the deck has to start any track on its media, not only the ones
 * already played this session (manual p.75, p.19).
 */
export function demoMediaEntries() {
  return demoLibrary().map((spec, index) => ({
    id: `demo-${index}`,
    name: spec.name,
    artist: spec.artist,
    bpm: spec.bpm,
    key: '--',
    seconds: 0,
    source: 'demo',
    spec: {
      bpm: spec.bpm,
      seed: spec.seed,
      name: spec.name,
      artist: spec.artist,
      keySemitone: spec.keySemitone,
    },
  }));
}
