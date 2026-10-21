// Portions (c) Dinkum, MIT, see THIRD-PARTY-NOTICES.md. Other parts Copyright (c) 2026 M3DS AI. All rights reserved. See LICENSE.
import { el, createButton, createKnob, createRotary, createSlider, setStyle, midiHandle } from './controls.js';
import { pointerFraction } from './orient.js';
import { isGesturing } from './fit.js';
import { RedrawGate, onScreen, invalidate } from './redraw.js';
import { renderRatio } from './quality.js';
import { BAND_COLORS } from '../core/waveform.js';
import { HOT_CUE_COLOR_SETTINGS, HOT_CUE_SLOTS, HOT_CUE_COLORS } from '../core/hotcues.js';
import { AUTO_CUE_LEVELS, PLAY_MODES, DIRECTION_LEVER, QUANTIZE_BEATS, BROWSE_LEVELS, HOT_CUE_AUTO_LOAD_SETTINGS, PLAYER_NUMBERS, DUPLICATION_TARGETS, MIDI_CHANNELS, AUTO_STANDBY_SETTINGS, UTILITY_DAGGER_ITEMS, DEVICE_COLORS, UNIT_PORTS } from '../core/deck.js';
import { FILTER_RATINGS, FILTER_COLORS, FILTER_BPM_DEFAULT, FILTER_RANGE_MAX, FILTER_BPM_STEPS, FILTER_TABS, FILTER_CONDITIONS, FILTER_CONDITION_TABS, FILTER_MASTER_CONDITIONS, FILTER_BLOCKED_CATEGORIES, filterConditionMarked, markedFilterConditions, markFilterCondition, unmarkFilterCondition } from '../core/media.js';
import { BEAT_JUMP_SIZES } from '../core/beatjump.js';
import { VINYL_SPEED_ADJUST_MODES } from '../core/transport.js';
import { AUTO_LOOP_BEATS } from '../core/loop.js';
import { KEY_SHIFT_LIMIT } from '../core/tempo.js';
import { formatBpm, formatClock, formatPosition, formatRemaining, formatTempoPercent, clamp } from '../core/units.js';

/**
 * DeckPanel — one CDJ-3000 on screen.
 *
 * Layout follows the hardware: the display across the top with the browse and
 * menu controls beside it, the eight HOT CUE buttons under the display, the
 * transport down the left, the jog in the middle and the tempo slider with
 * SYNC/KEY on the right.
 *
 * The display is the hardware's 9-inch touch display, so it is driven two ways
 * (manual p.24): everything drawn on it is a touch target — touching highlights,
 * touching again confirms (p.25) — and the rotary selector moves the same cursor.
 * One screen is drawn at a time: the Waveform screen (p.21–23), the [SOURCE]
 * screen (p.18), the browse and search screens (p.19–20, p.36), the list screens
 * the library holds — PLAYLIST (p.19, p.44–45), TAG LIST (p.43–44), HISTORY (p.41),
 * [HOT CUE BANK] (p.42) and TRACK FILTER (p.38–39) — the UTILITY screen (p.73–78)
 * and the SHORTCUT screen (p.79–80), plus the three screens the Waveform screen
 * opens — Beat Loop (p.55), Beat Jump (p.62–63) and Key Shift (p.70). BACK returns
 * to the next higher level and BACK held returns to the top (p.25).
 *
 * Two screens carry a menu of their own over the list they belong to: the History's
 * deletion menu, which [MENU/UTILITY] opens (p.41), and the Track Filter's editing
 * screen, which a press and hold of [TRACK FILTER/EDIT] opens (p.38, p.39).
 *
 * The panel decides when a control was pressed; the deck model decides what that
 * means. The browse hierarchy, the selector, the search screen, frame search, the
 * needle drop, the Active Loop and the Emergency Loop are all model state
 * (src/core/deck.js), so the screens read them rather than keeping a second copy.
 *
 * The library levels the model gained later (playlists, the Tag List, the History,
 * the Track Filter and Alphabet Jump) are read through guarded accessors, so a
 * panel built against a model that has not landed them yet still draws and still
 * says what is missing rather than throwing.
 */

const FONT = '"Helvetica Neue", Arial, sans-serif';
const ZOOM_SECONDS = 8;      // seconds of audio in the enlarged waveform at zoom 1
const WAVE_COLUMNS = 320;
const ZOOM_MIN = 0.25;
const ZOOM_MAX = 4;
const ZOOM_STEP = 1.25;

/** Press and hold is the CDJ's second function on one button: TIME MODE/AUTO CUE
 *  (manual p.53), the rotary selector's Zoom/Grid Adjust switch (p.22) and
 *  INSTANT DOUBLES on BEAT SYNC (p.67). */
const HOLD_MS = 500;
/** MENU/UTILITY press and hold that opens UTILITY (CDJ-3000 p.73: "press and hold for over 1 second"). */
const MENU_HOLD_MS = 1000;

/** SEARCH (manual p.47). A tap is the model's documented step; a hold winds. The
 *  manual gives no wind rate, so it is a panel constant rather than a quoted one. */
const SEARCH_TAP_MS = 220;
const SEARCH_WIND_RATE = 8;     // track seconds per second held
const FRAME_SEARCH_HZ = 25;     // frame steps per second while paused
const LOOP_ADJUST_STEP = 0.05;  // one SEARCH tap while a loop point is trimmed (p.55)
const LOOP_ADJUST_RATE = 1.5;   // track seconds per second held while trimming

/** The ten-second loop-adjust timeout (manual p.55). */
const LOOP_ADJUST_TIMEOUT_MS = 10000;

/** One platter turn is 1.8 s of audio — the same travel Playhead uses for a
 *  scratch and for frame search, so the jog display and the model agree. */
const PLATTER_SECONDS_PER_TURN = 1.8;

/** Grid Adjust (manual p.68). One selector step moves the beatgrid a quarter of a
 *  bar; the manual documents the half-beat buttons and [SHIFT GRID], not the
 *  selector's step size. */
const GRID_BARS_PER_STEP = 0.25;
const GRID_BPM_STEP = 0.1;

/** Rows a list screen shows at once; also what Page Jump steps by (manual p.37). */
const PAGE_ROWS = 11;

const SCREENS = [
  'WAVE', 'SOURCE', 'BROWSE', 'PLAYLIST', 'TAG_LIST', 'HISTORY', 'HOT_CUE_BANK', 'TRACK_FILTER',
  'UTILITY', 'SHORTCUT', 'KEY_SHIFT', 'BEAT_JUMP', 'BEAT_LOOP',
];

/** The panel's screens against the model's browse levels, where the two name the
 *  same thing (src/core/deck.js `BROWSE_LEVELS`). A screen with no entry either
 *  has no model level or carries the same name as one. */
const SCREEN_LEVELS = {
  SOURCE: 'SOURCE',
  BROWSE: 'TRACKS',
  // The library screens stand on the model's own browse levels (manual p.19, p.35–45);
  // the Track Filter narrows the track list, which is the level it is available on.
  PLAYLIST: 'PLAYLIST',
  TAG_LIST: 'TAGLIST',
  HISTORY: 'HISTORY',
  TRACK_FILTER: 'TRACKS',
};

/** Utility categories, in the manual's order (p.73–77). The items each one holds
 *  are the ones this player models; a category with none says so rather than
 *  looking empty. */
const UTILITY_CATEGORIES = ['DJ SETTING', 'DISPLAY (LCD)', 'DISPLAY (INDICATOR)', 'PRO DJ LINK', 'SYSTEM', 'INFO'];

/** The manual's page for each utility category, so a category with nothing
 *  modelled can say where its items are documented. */
const UTILITY_PAGES = [74, 75, 76, 76, 77, 77];

/**
 * The options band on the UTILITY screen (manual p.73–77). A value list the manual prints
 * sixteen of — MIDI CHANNEL (p.76) — is drawn in two of these columns so it fits the
 * screen; every other list keeps the single column it has always had.
 */
const OPTION_COLUMN_WIDTH = 95;
const OPTION_COLUMNS_MAX = 8;

/** How many skipped files the [SOURCE] screen names before it counts the rest (p.33). */
const INGEST_ROWS_SHOWN = 5;

/**
 * The row font sizes the browse screen's font size control steps through (manual p.19 item
 * 6, "Font size — Changes the font size"). The manual prints the control and not its sizes,
 * so the three steps are the panel's own and are commented as such rather than presented as
 * the manual's values.
 */
const BROWSE_FONT_SIZES = [13, 15, 17];

/**
 * A sentence split into the lines a column of the display can hold, so a note drawn under
 * a list does not run off the screen or over the values beside it.
 */
function wrapText(text, maxChars = 104) {
  const lines = [];
  let line = '';
  for (const word of String(text || '').split(' ')) {
    if (line && line.length + 1 + word.length > maxChars) {
      lines.push(line);
      line = word;
    } else {
      line = line ? `${line} ${word}` : word;
    }
  }
  if (line) lines.push(line);
  return lines;
}

/** What each category's items are and which of them the rig can honour (p.73–78). Each line
 *  is drawn under a category inside one 960px screen, so they stay inside the note budget. */
const UTILITY_NOTES = [
  'DJ SETTING (p.74–75): every item the manual lists is live here, and all eight carry its dagger.',
  'DISPLAY (LCD): the two brightnesses and the screen saver are live; LANGUAGE and TOUCH DISPLAY CALIBRATION print no value list.',
  'DISPLAY (INDICATOR) (p.76): the slip blink and the jog ring are live; ON AIR DISPLAY needs a mixer this rig has not got.',
  'PRO DJ LINK: PLAYER No., DUPLICATION and MIDI CHANNEL are held; the rig has no network, and none carries the dagger.',
  'SYSTEM: DEFAULT, AUTO STANDBY, OUTPUT ATT. and HISTORY NAME are live.',
  'INFO (p.77): read only, and showing what this page can truthfully know about itself.',
];

/** The manual's dagger column (p.74–76): the rows [DUPLICATION] copies and My Settings
 *  save. The list itself is the model's, so the panel and the deck agree on which rows
 *  travel; `dagger` is what the screen draws the mark from. */
const daggered = (label) => UTILITY_DAGGER_ITEMS.includes(label);

/** The value lists the manual gives (p.74–76). */
const LOAD_LOCK_VALUES = ['UNLOCK', 'LOCK'];
// The manual's three values, in the model's own order (manual p.74).
const HOT_CUE_AUTO_LOAD_VALUES = HOT_CUE_AUTO_LOAD_SETTINGS;
const SLIP_FLASHING_VALUES = ['OFF', 'ON'];
const JOG_RING_BRIGHTNESS_VALUES = ['OFF', '1', '2'];
const JOG_RING_INDICATOR_VALUES = ['OFF', 'ON'];
const LCD_BRIGHTNESS_VALUES = ['1', '2', '3', '4', '5'];
const SCREEN_SAVER_VALUES = ['OFF', 'ON'];
const WAVEFORM_COLOR_VALUES = ['BLUE', 'RGB', '3 BAND'];
const WAVEFORM_POSITION_VALUES = ['CENTER', 'LEFT'];

/** Alphabet Jump (manual p.37) offers A to Z, 0 to 9 and some symbols; the
 *  symbols the manual does not name are collected under one # key. */
const ALPHABET_CHARACTERS = [...'0123456789', ...'ABCDEFGHIJKLMNOPQRSTUVWXYZ', '#'];

/** JOG RING INDICATOR (p.76) blinks the ring "when the remaining time on the
 *  loaded track runs out". The manual gives no threshold, so the panel uses the
 *  same 30 s the time readout turns amber at. */
const JOG_RING_WARN_SECONDS = 30;

/** SCREEN SAVER (p.75) starts "after more than five minutes without use when no
 *  track is loaded". */
const SCREEN_SAVER_MS = 5 * 60 * 1000;
/** SCREEN SAVER's second rule (p.75): 100 minutes without use during pause, cue standby or at the end of a track. */
const SCREEN_SAVER_LOADED_MS = 100 * 60 * 1000;
/** UTILITY > DISPLAY (LCD) > LANGUAGE (p.75): the panel's languages, the ones the help is written in. */
const LANGUAGE_VALUES = ['ENGLISH', 'BAHASA INDONESIA'];
/** UTILITY > SYSTEM > OUTPUT ATT. (p.77): −12dB, −9dB, −6dB, −3dB, 0dB*. */
const OUTPUT_ATT_VALUES = ['−12dB', '−9dB', '−6dB', '−3dB', '0dB'];
/** HISTORY NAME holds up to 32 characters (p.77). */
const HISTORY_NAME_MAX = 32;

/** How bright the jog ring's illumination is drawn at each JOG RING BRIGHTNESS
 *  (p.76): OFF leaves the platter edge unlit, 1 is dim, 2 is the factory full. */
const JOG_RING_ALPHA = { OFF: 0, 1: 0.35, 2: 1 };

/** How far LCD BRIGHTNESS and JOG LCD BRIGHTNESS (p.75) dim what is drawn: the
 *  value list runs 1 to 5 with 3 as the factory setting, and the panel's own
 *  drawing is the 5 end of it. */
const LCD_DIM = { 1: 0.55, 2: 0.32, 3: 0.12, 4: 0.05, 5: 0 };

/** The display settings the panel holds itself, with the manual's value lists
 *  (p.75, p.76). They change what is painted and nothing musical. */
const PANEL_SETTINGS = {
  slipFlashing: SLIP_FLASHING_VALUES,
  jogRingBrightness: JOG_RING_BRIGHTNESS_VALUES,
  jogRingIndicator: JOG_RING_INDICATOR_VALUES,
  lcdBrightness: LCD_BRIGHTNESS_VALUES,
  jogLcdBrightness: LCD_BRIGHTNESS_VALUES,
  screenSaver: SCREEN_SAVER_VALUES,
  onAirDisplay: ['OFF', 'ON'],
};

const PANEL_SETTING_LABELS = {
  slipFlashing: 'SLIP FLASHING',
  jogRingBrightness: 'JOG RING BRIGHTNESS',
  jogRingIndicator: 'JOG RING INDICATOR',
  lcdBrightness: 'LCD BRIGHTNESS',
  jogLcdBrightness: 'JOG LCD BRIGHTNESS',
  screenSaver: 'SCREEN SAVER',
  onAirDisplay: 'ON AIR DISPLAY',
};

// The name a playlist gets when the model does not name it itself (manual p.45).
const PLAYLIST_PREFIX = 'PLAYLIST';

/**
 * The Track Filter conditions as the editing screen labels them (manual p.39: "BPM",
 * "RANGE", "KEY", "RATING", "COLOR" and the My Tag display). The conditions themselves are
 * the model's (`FILTER_CONDITIONS`), so the screen and `filterChecks` cannot disagree
 * about which ones there are.
 */
const FILTER_CONDITION_LABELS = { bpm: 'BPM', range: 'RANGE', key: 'KEY', rating: 'RATING', color: 'COLOR', myTags: 'MY TAG' };

/**
 * The control a condition's row carries when its set is the library's own rather than a
 * list the manual prints (p.39): KEY, RATING, COLOR and My Tag step through the values this
 * library carries, which is the panel's own [NEXT] chip the filter has always drawn. BPM
 * and RANGE carry the buttons the manual prints instead.
 */
const FILTER_CONDITION_CONTROLS = { key: 'filterkey', rating: 'filterrating', color: 'filtercolor', myTags: 'filtertag' };

/** The first of a list, or null — what a check box marks a condition with when the value
 *  has to come from the library rather than from a list the manual prints (p.39). */
function firstOf(list) {
  return list && list.length > 0 ? list[0] : null;
}

/** "A, B AND C" — the manual's own way of listing the categories it blocks (p.38). */
function andList(items) {
  if (items.length <= 1) return items[0] || '';
  return `${items.slice(0, -1).join(', ')} AND ${items[items.length - 1]}`;
}

/** The three waveform colour sets of WAVEFORM COLOR (manual p.80): one blue, the
 *  three primaries, and the band split this panel has always drawn. */
const WAVEFORM_COLORS = {
  BLUE: { low: '#2f7dff', mid: '#2f7dff', high: '#2f7dff' },
  RGB: { low: '#ff3b5c', mid: '#00e07a', high: '#2f7dff' },
  '3 BAND': BAND_COLORS,
};

const C = {
  bg: '#05070c',
  panel: '#10151f',
  panel2: '#161c28',
  line: '#232c40',
  text: '#eaf2ff',
  muted: '#7f90ad',
  dim: '#3d4a63',
  accent: '#00e07a',
  amber: '#ff9b21',
  danger: '#ff3b5c',
  select: '#1d4f78',
};

/** The display's design space: the 9-inch screen's 16:9, in logical pixels. Every
 *  screen draws in it; fitDisplay scales the bitmap under it. */
const SCREEN_W = 960;
const SCREEN_H = 540;

/** The unit's screen palette, read off the photograph and the manual's screenshots
 *  (p.21): white type on black, blue for this player, orange for the master. */
const SCREEN = {
  blue: '#2f9bff',
  orange: '#ff9b21',
  red: '#ff3b3b',
  green: '#35e06a',
  cue: '#ff6a1a',
  grey: '#6d727b',
  frame: '#3a3d44',
  tick: '#5b5f66',
  bar: '#d0d3d8',
};

/** Canvas layout of the Waveform screen (manual p.21–23), in the SCREEN_W×SCREEN_H
 *  design space, measured off the photograph's screen. Drawing and hit testing
 *  share these boxes, so a control drawn in one is touchable in the same place. */
const LAYOUT = {
  device: { x: 4, y: 4, w: 58, h: 58 },
  art: { x: 70, y: 6, w: 54, h: 54 },
  title: { x: 134, y: 4, w: 520, h: 58 },
  keys: { x: 672, y: 0, w: 284, h: 64 },
  countdown: { x: 4, y: 74, w: 86, h: 70 },
  strip: { x: 96, y: 76, w: 858, h: 66 },
  detail: { x: 0, y: 160, w: 960, h: 158 },
  zoom: { x: 858, y: 324, w: 96, h: 16 },
  gridKeys: { x: 0, y: 284, w: 960, h: 30 },
  gridTempo: { x: 0, y: 248, w: 960, h: 30 },
  info: { x: 0, y: 352, w: 960, h: 76 },
  overview: { x: 100, y: 456, w: 740, h: 50 },
};

/** The jog canvas, in the photograph's pixels: the platter's outer silver edge is a
 *  362px radius about (544, 1023). Inside JOG_TOP_RADIUS of that is the top of the
 *  platter; the dimpled rim outside it is the side, which bends the pitch (p.49). */
const JOG_SIZE = 724;
const JOG_TOP_RADIUS = 0.8;

/** Place a node on the face, in the photograph's pixels. */
function place(node, x, y, w, h) {
  node.style.left = `${x}px`;
  node.style.top = `${y}px`;
  if (w !== undefined) node.style.width = `${w}px`;
  if (h !== undefined) node.style.height = `${h}px`;
  return node;
}

/** Silk-screened legend, centred on (x, y); a newline breaks it the way the metal does. */
function silk(text, x, y, className = '') {
  return place(el('div', `silk ${className}`.trim(), text), x, y);
}


/** Beat counts are written the way the hardware writes them: 1/8, 1/4, 1/2, then
 *  whole beats (manual p.74). */
function formatBeats(beats) {
  const fractions = { 0.125: '1/8', 0.25: '1/4', 0.5: '1/2' };
  if (beats >= 1) return String(beats);
  return fractions[beats] || String(beats);
}

/** Write a control's label only when it changed: render() runs every frame. */
function setLabelOnce(control, text) {
  if (control.__label === text) return;
  control.__label = text;
  control.setLabel(text);
}

/** Turn a control's blink on only when it changed, so the class list is not
 *  rewritten every frame. */
function setBlinkOnce(control, on) {
  if (!control || control.__blink === Boolean(on)) return;
  control.__blink = Boolean(on);
  control.root.classList.toggle('blink', Boolean(on));
}

/**
 * Read a model collection — an array, a Set, a Map's values or a plain object — as
 * an array. The library lists are read this way because the model is free to hold
 * them as whatever shape suits it and the panel has to draw any of them.
 */
function asArray(value) {
  if (!value) return [];
  if (Array.isArray(value)) return value;
  if (typeof value === 'string') return [value];
  if (typeof value[Symbol.iterator] === 'function') return [...value];
  return Object.values(value);
}

/** Screen text in BAHASA INDONESIA (LANGUAGE, p.75): whole labels and common words the
 *  LCD draws. Button names printed on the hardware stay as printed. */
const ID_TEXT = new Map([
  ['NO TRACK', 'TIDAK ADA LAGU'], ['TRACK', 'LAGU'], ['TRACKS', 'LAGU'], ['PLAYLIST', 'DAFTAR PUTAR'], ['PLAYLISTS', 'DAFTAR PUTAR'],
  ['HISTORY', 'RIWAYAT'], ['SEARCH', 'CARI'], ['BROWSE', 'JELAJAH'], ['TAG LIST', 'DAFTAR TAG'], ['UTILITY', 'UTILITAS'],
  ['ARTIST', 'ARTIS'], ['TITLE', 'JUDUL'], ['ALBUM', 'ALBUM'], ['GENRE', 'GENRE'], ['KEY', 'KUNCI'], ['TIME', 'WAKTU'], ['RATING', 'PERINGKAT'],
  ['COMMENTS', 'KOMENTAR'], ['COLOR', 'WARNA'], ['FOLDER', 'FOLDER'], ['SETTINGS', 'PENGATURAN'], ['MY SETTINGS', 'PENGATURAN SAYA'],
  ['LANGUAGE', 'BAHASA'], ['SCREEN SAVER', 'SCREEN SAVER'], ['AUTO STANDBY', 'SIAGA OTOMATIS'], ['VERSION No.', 'No. VERSI'],
  ['ON', 'NYALA'], ['OFF', 'MATI'], ['LOADING', 'MEMUAT'], ['LOADED', 'DIMUAT'], ['CREATE PLAYLIST', 'BUAT DAFTAR PUTAR'], ['DELETE PLAYLIST', 'HAPUS DAFTAR PUTAR'],
  ['REMAIN', 'SISA'], ['ELAPSED', 'BERJALAN'], ['MASTER', 'MASTER'], ['SYNC', 'SYNC'],
]);
const ID_WORDS = [[/\bTRACKS\b/g, 'LAGU'], [/\bTRACK\b/g, 'LAGU'], [/\bPLAYLISTS?\b/g, 'DAFTAR PUTAR'], [/\bNOT AVAILABLE DURING PLAYBACK\b/g, 'TIDAK TERSEDIA SAAT DIPUTAR'], [/\bSAVED\b/g, 'TERSIMPAN'], [/\bLOADED\b/g, 'DIMUAT'], [/\bNOTHING SAVED\b/g, 'BELUM ADA YANG DISIMPAN']];
export function translateScreen(value, language) {
  if (language !== 'BAHASA INDONESIA' || typeof value !== 'string') return value;
  if (ID_TEXT.has(value)) return ID_TEXT.get(value);
  let out = value;
  for (const [re, to] of ID_WORDS) out = out.replace(re, to);
  return out;
}

export class DeckPanel {
  constructor(deck, engine, { onFocus } = {}) {
    this.deck = deck;
    this.engine = engine;
    this.onFocus = onFocus;
    this.jogAngle = 0;
    this.root = el('section', 'deck');
    this.root.tabIndex = 0;

    // Screens and the controls that walk them (manual p.18–25, p.73–80). The
    // browse hierarchy itself lives in the deck (Deck.browseLevel, Deck.media);
    // this is only which screen the panel has open.
    this.screenStack = ['WAVE'];
    this.cursor = {
      UTILITY: 0, BEAT_JUMP: 0, BEAT_LOOP: 0,
      // The list of playlists and the list of Hot Cue Banks are the two levels of the
      // library the model has no cursor for; every other list screen reads the deck's own
      // cursor (manual p.24, p.42, p.45).
      PLAYLIST: 0, HOT_CUE_BANK: 0,
    };
    this.utilityLevel = 0;          // 0 category, 1 item, 2 option (p.73)
    this.utilityCursor = [0, 0, 0];
    this.selectorMode = 'ZOOM';     // Zoom or Grid Adjust (p.22, p.68)
    this.pendingGridBars = 0;       // what [SHIFT GRID] applies (p.68)
    this.zoom = 1;
    this.meterMode = 'WAVEFORM';    // WAVEFORM/PHASE METER (p.22, p.80)
    this.browsePreview = true;
    this.browseInfo = true;
    // The browse screen's own font size (manual p.19 item 6), which the drawn control steps
    // through the panel's three sizes.
    this.browseFontSize = 15;

    // The library levels (manual p.19, p.38–45). The model holds the lists; the
    // panel holds which level of a list screen it has open, the way it holds which
    // screen is open.
    this.playlistLevel = 0;         // 0 the playlists, 1 the tracks in one (p.19, p.45)
    this.playlistFolder = [];       // the rekordbox folder the playlist list stands in (p.35, p.45)
    this.filterText = '';           // the Track Filter's conditions (p.38)
    this.filterEditing = false;     // the Track Filter editing screen is open (p.39)
    this.filterTab = FILTER_TABS[0]; // the tab the editing screen shows (p.39)
    // The History's own menu, which [MENU/UTILITY] opens on that screen alone (p.41):
    // "Select the History you want to delete in the History list and press the
    // [MENU/UTILITY] button. The deletion menu is displayed."
    this.historyMenu = false;
    this.historyMenuCursor = 0;
    // Alphabet Jump is the model's mode (Deck.alphabetJump, manual p.37); the panel
    // keeps the same flag as the fallback for a model that does not hold it.
    this.alphabetMode = false;
    this.alphabetLetter = 'A';
    this.shortcutLevel = 0;         // 0 item, 1 value (p.79–80)
    this.shortcutCursor = [0, 0];

    // The display settings the panel draws itself (manual p.75–76, p.80). They
    // change what is painted and nothing musical, so they sit with the panel's
    // other drawing state rather than in the deck model.
    this.slipFlashing = 'ON';       // p.76
    // ON AIR DISPLAY (p.76): with an On Air Display mixer connected, the screen shows
    // when this player's channel is on air. The rig's DJM-A9 is that mixer: the app sets
    // `onAir` from the channel fader and crossfader (app.js), ON draws the red frame.
    this.onAirDisplay = 'ON';
    this.onAir = false;
    this.jogRingBrightness = '2';   // p.76
    this.jogRingIndicator = 'ON';   // p.76
    this.lcdBrightness = '3';       // p.75
    this.jogLcdBrightness = '3';    // p.75
    this.screenSaver = 'ON';        // p.75
    this.waveColor = '3 BAND';      // WAVEFORM COLOR (p.80); the panel's own default
    this.wavePosition = 'CENTER';   // WAVEFORM CURRENT POSITION (p.80)

    // [BACKGROUND COLOR] (manual p.18) is the storage device's own setting — the manual
    // applies it to the device icon, the SD/USB indicators and a part of the display — so
    // the model holds the colour and its palette (Deck.deviceColor, DEVICE_COLORS) and the
    // panel reads it here. `deviceColors` is the palette the screen's own control walks.
    this.deviceColors = [...DEVICE_COLORS];

    // Held controls and the timers they run.
    this.callDeleteHeld = false;
    this.padPressed = false;
    this.searchHold = 0;
    this.searchHeldSince = 0;
    this.searchWound = false;
    this.frameAccumulator = 0;
    this.trackSearchHold = 0;
    this.trackSearchWound = false;
    this.syncHoldStart = 0;
    this.selectorHoldStart = 0;
    this.timeModeHoldStart = 0;
    this.backHoldStart = 0;
    // TAG TRACK/REMOVE (p.43–44) and TRACK FILTER/EDIT (p.38–39) each carry a hold
    // function on the same button, so both count their own press.
    this.tagHoldStart = 0;
    this.filterHoldStart = 0;
    this.needleDragging = false;
    this.heldRegion = null;
    this.regions = [];
    this.lastInteraction = performance.now();
    this.message = '';
    this.messageUntil = 0;
    // The two canvases are drawn only when what they show has changed (src/ui/redraw.js).
    this.displayGate = new RedrawGate(`deck ${deck.id} screen`);
    this.jogGate = new RedrawGate(`deck ${deck.id} jog`);
    // `clip` results by font, width and text: a name is fitted once, not every frame.
    this.clipCache = null;
    // The jog's unchanging metal, painted once per bitmap size (`jogLayers`).
    this.jogCache = null;

    this.build();
  }

  // ------------------------------------------------------------------ screens

  get screen() {
    return this.screenStack[this.screenStack.length - 1];
  }

  /**
   * The storage device's [BACKGROUND COLOR] (manual p.18), as the deck holds it. The model
   * owns the colour and its palette, so the device icon, the [SOURCE] indicator and the jog
   * artwork all read one value and the utility screen can change it (Deck.setDeviceColor).
   */
  get deviceColor() {
    return typeof this.deck.deviceColor === 'string' ? this.deck.deviceColor : DEVICE_COLORS[0];
  }

  set deviceColor(color) {
    if (typeof this.deck.setDeviceColor === 'function') this.deck.setDeviceColor(color);
    else this.deck.deviceColor = color;
  }

  /**
   * Open a screen. The [SOURCE] and browse screens are the model's browse levels
   * (Deck.browseLevel, manual p.18–19), so opening one moves the model's level too
   * rather than letting the panel and the deck disagree about where the cursor is.
   * The library list screens (playlist, Tag List, History, Track Filter) are opened
   * the same way: the model holds the list, the panel holds which level of it is
   * open.
   */
  openScreen(name) {
    this.noteInteraction();
    if (!SCREENS.includes(name) || name === this.screen) return this.screen;
    if (name === 'SOURCE') this.deck.back({ hold: true });
    if (name === 'BROWSE' && this.deck.browseLevel === 'SOURCE') this.deck.pressSelector();
    // A list screen always opens at its top level, and Alphabet Jump is a mode of the
    // list it was turned on from, so it never travels with a screen (p.37).
    this.setAlphabet(false);
    if (name === 'PLAYLIST') this.playlistLevel = 0;
    if (name === 'TRACK_FILTER') this.filterEditing = false;
    // The Track Filter's editing screen (p.39) cannot stand over a screen the manual
    // blocks the filter on (p.38), so moving to one of those closes it. The panel's own
    // [TRACK FILTER/EDIT] control refuses first; this is for a caller that opens the
    // editing screen directly.
    if (this.filterBlockedScreen(name)) this.filterEditing = false;
    if (name === 'SHORTCUT') this.shortcutLevel = 0;
    // The History's deletion menu belongs to the History screen, so it is closed whenever
    // another screen is opened over it (manual p.41).
    this.historyMenu = false;
    this.screenStack.push(name);
    this.syncBrowseLevel(name);
    return this.screen;
  }

  /**
   * The [SEARCH] button (manual p.15, p.36): "Press the [SEARCH] button. The SEARCH screen
   * appears. Enter a keyword using the keyboard. Tracks including the keyword are displayed
   * in the list." The screen is the track list narrowed to the search results — the model's
   * own SEARCH level, which `Deck.searchTracks` fills — so opening it is opening the browse
   * screen standing on that level, with the field ready for the keyword.
   */
  openSearchScreen() {
    this.noteInteraction();
    this.openScreen('BROWSE');
    // The model's SEARCH level is what the list draws from here, so a keyword typed on the
    // panel narrows the same list the hardware's SEARCH screen shows (manual p.36).
    if (typeof this.deck.openBrowse === 'function') this.deck.openBrowse('SEARCH');
    this.focusSearch();
    return this.screen;
  }

  /**
   * Tell the model which level the panel is on, when the model's hierarchy knows that
   * level (Deck.browseLevel, which the library levels extend, manual p.19, p.35–45). A
   * name the model does not hold is left alone: the panel's screen is the truth about
   * what is drawn, and the model's cursor is only moved through the calls it has.
   */
  syncBrowseLevel(name) {
    const level = SCREEN_LEVELS[name] || name;
    if (!BROWSE_LEVELS.includes(level)) return null;
    if (typeof this.deck.openBrowse === 'function') return this.deck.openBrowse(level);
    if (typeof this.deck.browseLevel === 'string') {
      this.deck.browseLevel = level;
      return level;
    }
    return null;
  }

  /** BACK returns to the next higher level (manual p.25). */
  back() {
    this.noteInteraction();
    // Alphabet Jump is a mode of the list under it, so BACK leaves the mode first
    // and the screen only on the press after it (manual p.25, p.37).
    if (this.alphabetOn) { this.setAlphabet(false); return this.screen; }
    // A menu open over a list is the first thing BACK leaves: the History's deletion menu
    // (p.41) and the Track Filter's editing screen (p.39) both sit over their list.
    if (this.screen === 'HISTORY' && this.historyMenu) {
      this.closeHistoryMenu();
      return this.screen;
    }
    // The PLAYLIST and TRACK FILTER screens have a level of their own: the tracks
    // in one playlist under the playlist list (p.19, p.45), and the editing screen
    // under the filter's result list (p.39).
    if (this.screen === 'PLAYLIST' && this.playlistLevel === 1) {
      this.playlistLevel = 0;
      return this.screen;
    }
    if (this.screen === 'PLAYLIST' && this.playlistFolder && this.playlistFolder.length) {
      this.playlistFolder = this.playlistFolder.slice(0, -1);
      this.cursor.PLAYLIST = 0;
      return this.screen;
    }
    // UTILITY: BACK goes up one level (option -> setting -> category) before it leaves
    // the screen (p.25 BACK, p.73 "press [BACK] to return to the previous level").
    if (this.screen === 'UTILITY' && this.utilityLevel > 0) {
      this.utilityLevel -= 1;
      return this.screen;
    }
    if (this.screen === 'TRACK_FILTER' && this.filterEditing) {
      this.filterEditing = false;
      return this.screen;
    }
    if (this.screen === 'SHORTCUT' && this.shortcutLevel === 1) {
      this.shortcutLevel = 0;
      return this.screen;
    }
    if (this.screen === 'SOURCE' || this.screen === 'BROWSE') {
      // The model's hierarchy: the track list sits under the [SOURCE] screen.
      if (this.screen === 'BROWSE') {
        this.deck.back();
        this.deck.clearSearch();
        this.screenStack[this.screenStack.length - 1] = 'SOURCE';
        return this.screen;
      }
      this.deck.clearSearch();
      this.closeScreens();
      return this.screen;
    }
    if (this.screenStack.length > 1) this.screenStack.pop();
    // The deck goes back to standing on its track list, so the next browse screen
    // opens on the whole library rather than on the level this one was left at.
    this.syncBrowseLevel('BROWSE');
    return this.screen;
  }

  /**
   * A hold on BACK returns to the top level of the hierarchy the screen is in (manual
   * p.25): the model walks its own browse levels up to [SOURCE], and the panel drops
   * every screen it pushed to get there. On a library screen this is what puts the
   * [SOURCE] list back; on the other screens only the waveform screen is under them.
   */
  topLevel() {
    this.noteInteraction();
    this.setAlphabet(false);
    this.playlistLevel = 0;
    this.filterEditing = false;
    this.shortcutLevel = 0;
    this.historyMenu = false;
    // The model's own hold: it walks its browse levels back to the top (p.25).
    this.deck.back({ hold: true });
    if (SCREEN_LEVELS[this.screen]) {
      this.screenStack = ['WAVE', 'SOURCE'];
      this.syncBrowseLevel('SOURCE');
      return this.screen;
    }
    this.closeScreens();
    return this.screen;
  }

  closeScreens() {
    this.deck.clearSearch();
    this.setAlphabet(false);
    this.playlistLevel = 0;
    this.filterEditing = false;
    this.historyMenu = false;
    this.screenStack = ['WAVE'];
    this.syncBrowseLevel('BROWSE');
  }

  // ------------------------------------------------------------------- build

  // --------------------------------------------------------------- the face
  //
  // The face is laid out in the pixels of the reference photograph
  // (references/cdj-3000-top.webp, 1090×1500, the unit seen from above): every
  // control sits where the photograph has it, at the size it has there, so the
  // face is checked by laying a screenshot over the photograph. The stylesheet
  // scales the whole face to the rig's millimetre scale in one step (`.deck`
  // zoom), which keeps the numbers here the photograph's own.

  build() {
    const face = this.root;
    // The chassis: the metal top plate, the front lip, and the display housing
    // standing proud of the plate at the back (the photograph looks down on it).
    face.append(
      place(el('div', 'chassis'), 3, 100, 1084, 1372),
      place(el('div', 'chassis-lip'), 12, 1466, 1066, 34),
      place(el('div', 'housing'), 165, 0, 757, 506),
    );
    this.buildHousing(face);
    this.buildSourceColumn(face);
    this.buildBrowseCluster(face);
    this.buildHotCueRow(face);
    this.buildLoopSection(face);
    this.buildJogSection(face);
    this.buildTransport(face);
    this.buildJog(face);
    this.buildTempoSection(face);
    face.append(
      silk('m3DS ai', 545, 1421, 'logo'),
      silk('MULTI PLAYER', 900, 1459, 'model-small'),
      silk('CDJ-3000', 1017, 1459, 'model'),
    );

    // Any touch on the panel is the user being there, which is what the
    // ten-second loop-adjust timeout counts (manual p.55).
    face.addEventListener('pointerdown', () => this.noteInteraction());
    face.addEventListener('pointerdown', () => this.onFocus && this.onFocus(this.deck.id));
  }

  /** A face button: the shared button behaviour, placed on the face. */
  hw(options, x, y, w, h) {
    const control = createButton({ ...options, size: 'face', className: `hw ${options.className || ''}`.trim() });
    place(control.root, x, y, w, h);
    if (options.title) control.root.title = options.title;
    this.root.append(control.root);
    return control;
  }

  /** A round face button, placed by its centre and radius. */
  hwRound(options, cx, cy, r) {
    return this.hw(options, cx - r, cy - r, r * 2, r * 2);
  }

  /**
   * The display housing (manual p.14 items 19–28): the six screen buttons along
   * its top edge, the SOURCE indicator above them, and the 9-inch touch display.
   */
  buildHousing(face) {
    face.append(silk('m3DS ai', 246, 44, 'rekordbox'), silk('— UTILITY', 842, 48, 'small'));
    // 25: the SOURCE indicator, lit in the device's colour (p.15, p.18).
    this.sourceLamp = place(el('div', 'source-lamp'), 484, 30, 118, 5);
    face.append(this.sourceLamp);

    this.sourceButton = this.hw({ label: 'SOURCE', className: 'screen-key', onClick: () => this.openScreen('SOURCE') }, 197, 60, 98, 27);
    this.browseButton = this.hw({ label: 'BROWSE', className: 'screen-key blue', onClick: () => this.openScreen('BROWSE') }, 317, 60, 98, 27);
    // SEARCH opens its own screen — "Press the [SEARCH] button. The SEARCH screen
    // appears" (p.36) — rather than a level of the list.
    this.libraryButtons = {
      tagList: this.hw({ label: 'TAG LIST', className: 'screen-key blue', onClick: () => this.openScreen('TAG_LIST') }, 437, 60, 98, 27),
      playlist: this.hw({ label: 'PLAY LIST', className: 'screen-key blue', onClick: () => this.openScreen('PLAYLIST') }, 556, 60, 98, 27),
      search: this.hw({ label: 'SEARCH', className: 'screen-key blue', onClick: () => this.openSearchScreen() }, 675, 60, 98, 27),
    };
    // MENU/UTILITY (p.36, p.73): a short press lists recently played tracks (HISTORY), a
    // press held for about a second opens UTILITY. A MIDI note held does the same.
    this.utilityButton = this.hw({ label: 'MENU', className: 'screen-key', onDown: () => this.menuDown(), onUp: () => this.menuUp() }, 794, 60, 97, 27);

    this.display = el('canvas', 'display-canvas');
    this.display.width = SCREEN_W;
    this.display.height = SCREEN_H;
    // The screens draw in a fixed SCREEN_W×SCREEN_H design space; the bitmap is
    // sized to what the canvas measures on screen (fitDisplay), so it is crisp at
    // every zoom without painting a phone-sized rig at desktop resolution.
    this.displayScale = 1;
    // Opaque: every screen paints its whole background, so the browser can composite
    // the canvas without blending it over the face under it.
    this.displayCtx = this.display.getContext('2d', { alpha: false });
    place(this.display, 217, 113, 656, 369);
    face.append(this.display);
    this.attachDisplayPointer();

    // The line under the glass is the rig's, not the unit's: what the last load
    // did, from NO TRACK to the tempo the analysis found. The file loader in
    // src/ui/app.js writes to it so a refused file says why where it was dropped.
    this.loadLabel = place(el('div', 'load-label', 'NO TRACK'), 217, 485, 656, 17);
    face.append(this.loadLabel);

    // The SEARCH and TRACK FILTER screens take typed text (p.36, p.38). The unit
    // draws a keyboard; the rig lays a text field over the foot of the screen
    // while one of those screens is open, and the computer's keyboard types.
    const field = (placeholder, run) => {
      const input = el('input', 'screen-field');
      input.type = 'search';
      input.placeholder = placeholder;
      input.addEventListener('keydown', (event) => {
        if (event.key !== 'Enter') return;
        event.stopPropagation();
        run(input.value);
      });
      input.addEventListener('input', () => {
        if (input.value.trim() === '') run('');
      });
      place(input, 233, 448, 420, 26);
      face.append(input);
      return input;
    };
    this.searchInput = field('SEARCH — type, then ENTER', (text) => this.runSearch(text));
    this.filterInput = field('TRACK FILTER — conditions, then ENTER', (text) => this.runFilter(text));
  }

  /**
   * The display is the touch display (manual p.24–25): a drawn control is touched
   * directly, the overall waveform plays from the touched point (p.46) and the
   * waveform strip switches to the phase meter (p.22 item 10).
   */
  attachDisplayPointer() {
    const at = (event) => {
      const { nx, ny } = pointerFraction(event, this.display);
      return { x: nx * SCREEN_W, y: ny * SCREEN_H };
    };
    this.display.addEventListener('pointerdown', (event) => {
      const { x, y } = at(event);
      this.noteInteraction();
      this.lastPointer = { x, y };
      const region = this.regionAt(x, y);
      if (region) {
        this.activateRegion(region);
        return;
      }
      if (this.screen !== 'WAVE') return;
      if (this.inBox(x, y, LAYOUT.overview)) {
        this.needleDragging = true;
        this.display.setPointerCapture(event.pointerId);
        this.needleTo(x);
        return;
      }
      if (this.inBox(x, y, LAYOUT.strip)) this.meterMode = this.meterMode === 'WAVEFORM' ? 'PHASE' : 'WAVEFORM';
    });
    this.display.addEventListener('pointermove', (event) => {
      if (!this.needleDragging) return;
      this.needleTo(at(event).x);
    });
    const release = () => {
      this.needleDragging = false;
      // Touch Cue ends with the finger (CDJ p.48): the preview stops and the
      // transport is exactly where it was.
      if (this.needleMonitoring) {
        this.needleMonitoring = false;
        if (this.onReleaseTouchCue) this.onReleaseTouchCue(this.deck);
      }
      const held = this.heldRegion;
      this.heldRegion = null;
      if (held) this.releaseRegion(held);
    };
    this.display.addEventListener('pointerup', release);
    this.display.addEventListener('pointercancel', release);
  }

  /**
   * The column left of the display (manual p.15 items 13–20): the USB port with
   * USB STOP, the SD card slot, TIME MODE/AUTO CUE, SLIP and QUANTIZE.
   *
   * A page has no sockets, so both media slots are where the computer's files go in:
   * a press on the USB port or the SD slot opens the file picker (src/ui/app.js wires
   * it to `onInsertMedia`), because a stick in the USB port is how a DJ brings music to
   * the unit and the port is the first place anyone presses. Dropping files anywhere
   * on the deck does the same. The demo tracks stay on the media list, where BROWSE
   * loads them like any other row.
   */
  buildSourceColumn(face) {
    face.append(
      silk('5V ⎓ 1A', 60, 192, 'tiny'),
      place(el('div', 'glyph-laptop'), 113, 118, 22, 16),
      silk('USB\nSTOP', 123, 157, 'small'),
      silk('SD', 97, 331, 'small'),
      place(el('div', 'glyph-sd'), 68, 320, 13, 17),
      silk('TIME\nMODE', 44, 388, 'tiny'),
      silk('AUTO\nCUE', 122, 388, 'tiny'),
      place(el('div', 'silk-dash'), 44, 373, 8, 2),
      place(el('div', 'silk-dash'), 112, 373, 12, 2),
    );
    const insertMedia = () => this.onInsertMedia && this.onInsertMedia();
    this.slotUsb = this.hw({ label: '', className: 'usb-port', title: 'USB — load music from this computer', onClick: insertMedia }, 25, 118, 68, 64);
    // The USB-A receptacle seen from above: the metal shell with its contact tongue,
    // sitting in the lit frame (references/cdj-3000-top.webp).
    this.slotUsb.root.append(el('span', 'usb-socket'));
    face.append(place(el('div', 'glyph-usb'), 50, 202, 20, 11));
    this.slotSd = this.hw({ label: '', className: 'sd-slot', title: 'SD — load music from this computer', onClick: insertMedia }, 22, 240, 121, 72);
    // USB STOP is pressed and held until the USB indicator stops blinking (p.34);
    // the page's library cannot be pulled out, so the hold reports that.
    this.hwRound({
      label: '',
      className: 'metal-round',
      onDown: () => { this.usbStopHeld = performance.now(); },
      onUp: () => {
        if (performance.now() - (this.usbStopHeld || 0) >= HOLD_MS) this.note('USB STOP: the page\'s library cannot be disconnected (p.34)');
        this.usbStopHeld = 0;
      },
    }, 123, 195, 20);

    // TIME MODE/AUTO CUE is one button with two functions: a press switches the
    // clock, a press and hold turns Auto Cue on and off (p.15, p.53).
    const buttons = {};
    buttons.timeMode = this.hwRound({
      label: '',
      className: 'metal-round',
      onDown: () => { this.timeModeHoldStart = performance.now(); },
      onUp: () => this.timeModeUp(),
    }, 83, 387, 16);
    buttons.slip = this.hw({ label: 'SLIP', className: 'red-key', toggle: true, onClick: () => this.deck.toggleSlip() }, 26, 441, 48, 26);
    buttons.quantize = this.hw({ label: 'QUANTIZE', className: 'red-key', toggle: true, onClick: () => this.deck.setQuantize(!this.deck.quantize) }, 92, 441, 48, 26);
    this.transportButtons = buttons;
  }

  /**
   * The cluster right of the display (manual p.15–16 items 29–33): BACK and TAG
   * TRACK/REMOVE above the rotary selector, TRACK FILTER/EDIT and SHORTCUT below.
   */
  buildBrowseCluster(face) {
    face.append(place(el('div', 'glyph-power'), 976, 110, 18, 20), place(el('div', 'selector-pad'), 918, 158, 114, 262));
    this.backButton = this.hw({ label: 'BACK', className: 'pad-key', onDown: () => { this.backHoldStart = performance.now(); }, onUp: () => this.backButtonUp() }, 925, 166, 46, 42);
    // TAG TRACK/REMOVE registers the highlighted track, and removes it on the Tag
    // List screen (p.43, p.44); a hold is its second function.
    this.libraryButtons.tag = this.hw({
      label: 'TAG TRACK\n/ REMOVE',
      className: 'pad-key tight',
      onDown: () => { this.tagHoldStart = performance.now(); },
      onUp: () => this.tagButtonUp(),
    }, 978, 166, 47, 42);
    // TRACK FILTER/EDIT applies the conditions on a press and opens the editing
    // screen on a press and hold (p.38, p.39).
    this.libraryButtons.filter = this.hw({
      label: '•TRACK\nFILTER\n—EDIT',
      className: 'pad-key',
      onDown: () => { this.filterHoldStart = performance.now(); },
      onUp: () => this.filterButtonUp(),
    }, 925, 368, 46, 44);
    this.libraryButtons.shortcut = this.hw({ label: 'SHORT\nCUT', className: 'pad-key', onClick: () => this.shortcutButtonPress() }, 978, 368, 47, 44);

    this.selector = createRotary({
      label: '',
      onTurn: (steps) => this.turnSelector(steps),
      onPress: () => this.selectorPress(),
      onHold: () => this.selectorHold(),
    });
    place(this.selector.root, 918, 228, 114, 114);
    face.append(this.selector.root);

    face.append(
      silk('MP3/AAC/WAV/\nAIFF/FLAC/ALAC', 975, 461, 'formats'),
      silk('VINYL SPEED ADJ.', 993, 503, 'label'),
      silk('TOUCH / BRAKE', 993, 523, 'tiny'),
      place(el('div', 'glyph-touch'), 902, 578, 22, 16),
      place(el('div', 'glyph-brake'), 1004, 578, 24, 16),
    );
    // VINYL SPEED ADJ. TOUCH/BRAKE sets how fast the transport stops and starts
    // (p.50).
    this.vinylKnob = createKnob({
      value: this.deck.playhead.vinylSpeedAdjust,
      min: 0,
      max: 1.2,
      onInput: (value) => this.deck.setVinylSpeedAdjust(value),
    });
    this.vinylKnob.root.classList.add('face-knob');
    place(this.vinylKnob.root, 971, 536, 48, 48);
    face.append(this.vinylKnob.root);
  }

  /** HOT CUE (manual p.15 item 12): CALL/DELETE and the eight pads A to H. */
  buildHotCueRow(face) {
    face.append(
      silk('HOT CUE', 545, 526, 'label'),
      place(el('div', 'silk-rule'), 165, 525, 338, 2),
      place(el('div', 'silk-rule'), 588, 525, 334, 2),
      silk('·CALL/', 36, 525, 'tiny'),
      silk('DELETE', 84, 525, 'tiny boxed'),
      place(el('div', 'silk-rule'), 113, 557, 38, 2),
    );
    // CALL/DELETE: alone it puts the pads into call-up mode, held with a pad it
    // deletes that pad (p.59–60).
    this.callDeleteButton = this.hw({ label: '', className: 'call-key', onDown: () => this.callDeleteDown(), onUp: () => this.callDeleteUp() }, 27, 537, 73, 41);
    this.hotCueButtons = [];
    for (let index = 0; index < 8; index += 1) {
      const name = String.fromCharCode(65 + index);
      const button = this.hw({
        label: name,
        className: 'cue-pad',
        onDown: () => this.hotCuePadDown(index),
        onUp: () => this.deck.hotCueUp(),
      }, Math.round(165 + index * 98.3), 537, 72, 41);
      // Each pad carries its own colour under the letter (the unit's factory
      // colours, the ones the photograph shows unlit).
      button.root.style.setProperty('--pad', HOT_CUE_COLORS[index]);
      this.hotCueButtons.push(button);
    }
  }

  /**
   * The loop bank (manual p.14–16 items 6–11, 35–37): IN/CUE, OUT and
   * RELOOP/EXIT, the two beat loops, BEAT JUMP, and CUE/LOOP CALL with DELETE and
   * MEMORY. The loop and jump sizes are set on the screen (p.55, p.62).
   */
  buildLoopSection(face) {
    face.append(
      silk('IN/CUE', 58, 601, 'label'), silk('OUT', 142, 601, 'label'), silk('RELOOP/EXIT', 242, 601, 'label'),
      place(el('div', 'silk-rule'), 90, 637, 20, 2), place(el('div', 'silk-rule'), 174, 637, 36, 2),
      place(el('div', 'silk-rule'), 274, 637, 50, 2), silk('LOOP', 345, 638, 'label'),
      silk('IN ADJUST', 58, 681, 'chip'), silk('OUT ADJUST', 142, 681, 'chip'),
      place(el('div', 'silk-rule'), 82, 725, 36, 2), place(el('div', 'silk-rule'), 166, 725, 36, 2),
      silk('BEAT LOOP', 243, 726, 'label'), silk('1/2X', 58, 758, 'chip'), silk('2X', 142, 758, 'chip'),
      silk('BEAT\nJUMP', 100, 803, 'tiny'),
      silk('CUE/LOOP\nCALL', 725, 606, 'label'), silk('DELETE', 824, 600, 'label narrow'), silk('MEMORY', 888, 600, 'label narrow'),
      place(el('div', 'silk-rule'), 713, 637, 30, 2), place(el('div', 'silk-rule'), 773, 637, 28, 2),
      place(el('div', 'silk-rule'), 851, 637, 18, 2),
    );
    const loopIn = this.hwRound({ label: '', className: 'loop-cap', onDown: () => this.deck.loopIn() }, 58, 638, 29);
    const loopOut = this.hwRound({ label: '', className: 'loop-cap', onDown: () => this.deck.loopOut() }, 142, 638, 29);
    const reloop = this.hwRound({ label: '', className: 'reloop', onDown: () => this.deck.reloop() }, 242, 638, 29);
    // [4 BEAT LOOP (1/2X)] and [8 BEAT LOOP (2X)] halve and double a running loop
    // rather than starting a new one (p.56).
    const loop4 = this.hwRound({ label: '4', className: 'beat-loop', onDown: () => this.beatLoopButton(4) }, 58, 725, 19);
    const loop8 = this.hwRound({ label: '8', className: 'beat-loop', onDown: () => this.beatLoopButton(8) }, 142, 725, 19);
    this.hw({ label: '◀︎', className: 'jump-key', onDown: () => this.beatJumpDown(-1) }, 35, 785, 44, 38);
    this.hw({ label: '▶︎', className: 'jump-key', onDown: () => this.beatJumpDown(1) }, 121, 785, 44, 38);
    // MEMORY saves the cue point or the running loop; CUE/LOOP CALL steps through
    // the saved list (p.52, p.57) and DELETE removes the point called up (p.53).
    this.hwRound({ label: '◀︎', className: 'call-round', onClick: () => this.callMemory(-1) }, 697, 638, 15);
    this.hwRound({ label: '▶︎', className: 'call-round', onClick: () => this.callMemory(1) }, 757, 638, 15);
    this.hwRound({ label: '', className: 'metal-round', onClick: () => this.deleteMemory() }, 826, 638, 24);
    this.hwRound({ label: '', className: 'metal-round', onClick: () => { if (!this.deck.saveMemoryCue()) this.note('MEMORY: nothing to save or already saved'); } }, 886, 638, 15);
    this.loopKeys = { loopIn, loopOut, reloop };
    // The beat loop buttons are two of the buttons SLIP FLASHING blinks while SLIP
    // is armed (p.64, p.76).
    this.loopButtons = { four: loop4, eight: loop8 };
  }

  /**
   * The column right of the jog (manual p.16 items 38–45): JOG MODE with the
   * VINYL/CDJ indicator, JOG ADJUST, BEAT SYNC/INST.DOUBLES, MASTER, KEY SYNC,
   * the tempo range and MASTER TEMPO.
   */
  buildJogSection(face) {
    face.append(place(el('div', 'key-frame'), 937, 611, 121, 52));
    this.jogModeLamp = place(el('div', 'jog-mode-lamp'), 941, 615, 54, 44);
    this.jogModeLamp.append(el('span', 'vinyl', 'VINYL'), el('span', 'cdj', 'CDJ'));
    face.append(this.jogModeLamp);
    this.hw({ label: 'JOG\nMODE', className: 'pad-key', onClick: () => this.deck.toggleJogMode() }, 1003, 617, 48, 40);

    // JOG ADJUST sets the platter weight (p.50). It is a feel control: the model
    // holds the value and nothing in the sound consumes it.
    face.append(silk('JOG ADJUST', 843, 695, 'label'), silk('LIGHT', 825, 770, 'micro'), silk('HEAVY', 866, 770, 'micro'));
    this.tensionKnob = createKnob({
      value: this.deck.jogTension,
      min: 0,
      max: 1,
      onInput: (value) => this.deck.setJogTension(value),
    });
    this.tensionKnob.root.classList.add('face-knob');
    place(this.tensionKnob.root, 819, 711, 48, 48);
    face.append(this.tensionKnob.root);

    face.append(silk('┏━ INST. DOUBLES', 993, 693, 'label'), place(el('div', 'key-frame'), 935, 705, 123, 108));
    // BEAT SYNC/INST.DOUBLES: a press syncs, a press and hold is INSTANT DOUBLES
    // (p.66, p.67).
    this.syncButton = this.hw({
      label: 'BEAT\nSYNC',
      className: 'pad-key sync-key',
      toggle: true,
      onDown: () => { this.syncHoldStart = performance.now(); },
      onClick: () => {
        const held = performance.now() - (this.syncHoldStart || 0);
        this.syncHoldStart = 0;
        if (held >= HOLD_MS) {
          const master = this.getMasterDeck ? this.getMasterDeck() : null;
          const doubled = master ? this.deck.instantDoublesFrom(master) : null;
          this.note(doubled ? `INSTANT DOUBLES: ${doubled.name}` : 'INSTANT DOUBLES: nothing on the master');
          this.syncButton.setLed(false);
          return;
        }
        if (this.onSync) this.onSync(this.deck.id);
      },
    }, 942, 717, 47, 37);
    this.masterButton = this.hw({ label: 'MASTER', className: 'pad-key master-key', toggle: true, onClick: () => this.onMaster && this.onMaster(this.deck.id) }, 1007, 717, 47, 37);
    this.keySyncButton = this.hw({ label: 'KEY SYNC', className: 'pad-key key-sync', onClick: () => this.onKeySync && this.onKeySync(this.deck.id) }, 964, 775, 67, 31);

    face.append(silk('TEMPO', 997, 859, 'label'), silk('±6 / ±10 / ±16 / WIDE', 997, 877, 'micro'));
    this.rangeButton = this.hwRound({ label: '', className: 'metal-round', onClick: () => this.deck.cycleTempoRange(1) }, 997, 897, 14);
    face.append(silk('MASTER\nTEMPO', 997, 946, 'label'));
    this.masterTempoButton = this.hwRound({ label: '', className: 'metal-round lamp-red', toggle: true, onClick: () => this.deck.setMasterTempo(!this.deck.tempo.masterTempo) }, 997, 977, 14);
  }

  /**
   * The transport column (manual p.14 items 1–5): the DIRECTION lever, TRACK
   * SEARCH, SEARCH, CUE and PLAY/PAUSE.
   */
  buildTransport(face) {
    const buttons = this.transportButtons;
    face.append(
      silk('DIRECTION', 92, 866, 'label'),
      place(el('div', 'lever-frame'), 28, 877, 126, 76),
      silk('SLIP REV', 122, 897, 'lever-legend'),
      silk('FWD', 122, 916, 'lever-legend'),
      silk('REV', 122, 936, 'lever-legend rev'),
    );
    // The DIRECTION lever has three positions (p.16, p.64). FWD and REV are its
    // two resting positions; SLIP REV is momentary — the lever falls back to FWD
    // when it is let go — so that position is held. The lever's handle is drawn at
    // the position the model holds, and each legend is the place to push it.
    this.leverHandle = place(el('div', 'lever-handle'), 33, 900, 58, 30);
    face.append(this.leverHandle);
    const zone = (position, y, h, options) => this.hw({ label: '', className: 'lever-zone', ...options }, 30, y, 122, h);
    this.leverButtons = DIRECTION_LEVER.map((position) => {
      if (position === 'SLIP_REV') {
        return zone(position, 879, 25, {
          onDown: () => this.deck.setDirectionLever('SLIP_REV'),
          onUp: () => this.deck.setDirectionLever('FWD'),
        });
      }
      return position === 'FWD'
        ? zone(position, 904, 23, { onClick: () => this.deck.setDirectionLever('FWD') })
        : zone(position, 927, 25, { onClick: () => this.deck.setDirectionLever('REV') });
    });

    // TRACK SEARCH (p.47): one way jumps to the next track, the other to the start
    // of the track that is playing, twice to the previous track. SEARCH winds while
    // held and frame-searches while paused.
    face.append(
      silk('TRACK SEARCH', 92, 997, 'label'), place(el('div', 'search-pill'), 30, 1008, 124, 58),
      silk('SEARCH', 92, 1085, 'label'), place(el('div', 'search-pill'), 30, 1098, 124, 58),
    );
    buttons.trackBack = this.hwRound({ label: '|◀︎◀︎', className: 'metal-search', onDown: () => this.trackSearchDown(-1), onUp: () => this.trackSearchUp() }, 58, 1037, 24);
    buttons.trackForward = this.hwRound({ label: '▶︎▶︎|', className: 'metal-search', onDown: () => this.trackSearchDown(1), onUp: () => this.trackSearchUp() }, 125, 1037, 24);
    buttons.searchBack = this.hwRound({ label: '◀︎◀︎', className: 'metal-search', onDown: () => this.searchDown(-1), onUp: () => this.searchUp() }, 58, 1127, 24);
    buttons.searchForward = this.hwRound({ label: '▶︎▶︎', className: 'metal-search', onDown: () => this.searchDown(1), onUp: () => this.searchUp() }, 125, 1127, 24);

    buttons.cue = this.hwRound({ label: 'CUE', className: 'big-key cue-key', onDown: () => this.deck.cueDown(), onUp: () => this.deck.cueUp() }, 92, 1253, 59);
    face.append(silk('PLAY / PAUSE', 92, 1334, 'label'));
    buttons.play = this.hwRound({ label: '▶︎/II', className: 'big-key play-key', onDown: () => this.pressPlay() }, 92, 1404, 59);
  }

  /**
   * The jog wheel (manual p.16 items 49–50, p.49): the platter with its jog
   * display, drawn on one canvas in the photograph's pixels. A touch inside the
   * platter's silver rim is the top of the jog; the dimpled rim outside it is the
   * side, which bends the pitch.
   */
  buildJog(face) {
    // One picture in three stacked canvases (`drawJog`): the metal with the legends,
    // which takes the touches; the parts that turn with the platter, turned by a CSS
    // transform; and the centre of the jog display over both.
    const layer = (className) => {
      const canvas = el('canvas', className);
      canvas.width = JOG_SIZE;
      canvas.height = JOG_SIZE;
      place(canvas, 544 - JOG_SIZE / 2, 1023 - JOG_SIZE / 2, JOG_SIZE, JOG_SIZE);
      return canvas;
    };
    this.jog = layer('jog-canvas');
    this.jogSpin = layer('jog-layer jog-spin');
    this.jogFace = layer('jog-layer');
    this.jogCtx = this.jog.getContext('2d');
    this.jogSpinCtx = this.jogSpin.getContext('2d');
    this.jogFaceCtx = this.jogFace.getContext('2d');
    this.jogScale = 1;
    face.append(
      this.jog,
      this.jogSpin,
      this.jogFace,
      place(el('div', 'jog-arc rev'), 250, 1262, 70, 70), silk('–\nREV', 276, 1323, 'label'),
      place(el('div', 'jog-arc fwd'), 768, 1262, 70, 70), silk('+\nFWD', 813, 1323, 'label'),
    );

    let touching = false;
    let lastAngle = 0;
    let outer = false;
    const angleOf = (event) => {
      // The fractions come back in the canvas's own frame whatever the shell
      // is doing to it (rotation, zoom, pinch), so the platter reads a turned
      // phone's circular gesture exactly like a held one.
      const { nx, ny } = pointerFraction(event, this.jog);
      const x = nx - 0.5;
      const y = ny - 0.5;
      return { angle: Math.atan2(y, x), radius: Math.hypot(x, y) * 2 };
    };
    this.jog.addEventListener('pointerdown', (event) => {
      const { angle, radius } = angleOf(event);
      if (radius > 1) return;
      outer = radius > JOG_TOP_RADIUS;
      touching = true;
      lastAngle = angle;
      this.jog.setPointerCapture(event.pointerId);
      this.jogTouchState = this.deck.touchJog({ outer });
      this.deck.playhead.slipEnabled = this.deck.slipEnabled;
      this.noteInteraction();
    });
    this.jog.addEventListener('pointermove', (event) => {
      if (!touching) return;
      const { angle } = angleOf(event);
      let delta = angle - lastAngle;
      if (delta > Math.PI) delta -= 2 * Math.PI;
      if (delta < -Math.PI) delta += 2 * Math.PI;
      lastAngle = angle;
      // Clockwise is forwards, as the metal prints it: +FWD on the right of the platter,
      // –REV on the left (manual p.16 item 49). The angle is measured with y pointing down,
      // so a clockwise turn is a positive delta and a positive turn for the model.
      const turns = delta / (2 * Math.PI);
      // SUPER FAST TRACK SEARCH: turning the platter while a TRACK SEARCH button is
      // held cycles through the tracks at the rotation direction (p.47, p.49).
      if (this.trackSearchHold) {
        this.trackSearchWound = true;
        this.deck.superFastTrackSearch(turns * this.trackSearchHold);
        return;
      }
      // SUPER FAST SEARCH: the same gesture with a SEARCH button held winds through
      // the track instead of the list (p.47, p.49).
      if (this.searchHold) {
        this.searchWound = true;
        this.deck.superFastSearch(turns);
        return;
      }
      // While a loop point is being trimmed the platter moves that point instead
      // of the playhead (p.55).
      if (this.deck.loops.adjusting) {
        this.deck.adjustLoopPoint(turns * PLATTER_SECONDS_PER_TURN);
        return;
      }
      if (!this.deck.playing || this.deck.playhead.scratching) this.jogAngle += turns * Math.PI * 2;
      this.deck.rotateJog(turns, { outer });
    });
    const release = () => {
      if (!touching) return;
      touching = false;
      this.deck.releaseJog();
    };
    this.jog.addEventListener('pointerup', release);
    this.jog.addEventListener('pointercancel', release);
    // MIDI MAP (browser extra): a relative encoder turns the platter, a note touches it.
    midiHandle(this.jog, {
      kind: 'jog',
      label: 'JOG',
      nudge: (ticks) => {
        const turns = ticks / 128;
        if (!this.deck.playing || this.deck.playhead.scratching) this.jogAngle += turns * Math.PI * 2;
        this.deck.rotateJog(turns, { outer: !touching });
      },
      press: () => { touching = true; outer = false; this.jogTouchState = this.deck.touchJog({ outer: false }); },
      release: () => release(),
    });
  }

  /**
   * The tempo slider and TEMPO RESET (manual p.16 items 46–48, p.47). The slider
   * runs from − at the top to + at the bottom, the way the metal prints it: pulling
   * it toward you speeds the track up.
   */
  buildTempoSection(face) {
    face.append(
      silk('TEMPO\nRESET', 894, 1268, 'label'),
      silk('0', 950, 1231, 'label'),
      silk('−', 941, 1065, 'label'),
      silk('+', 941, 1394, 'label'),
      place(el('div', 'tempo-scale'), 939, 1072, 3, 316),
    );
    this.tempoResetLamp = place(el('div', 'tempo-reset-lamp'), 926, 1227, 17, 6);
    face.append(this.tempoResetLamp);
    this.tempoResetButton = this.hwRound({ label: '', className: 'metal-round', onClick: () => this.deck.tempoReset() }, 894, 1230, 20);

    // The cap's centre runs from the − mark to the + mark (1065 to 1394 on the
    // photograph, the frame at 1019), and pulling it toward you speeds up (p.47).
    this.tempoFader = createSlider({
      className: 'tempo-slider',
      start: 46,
      travel: 329,
      min: -1,
      max: 1,
      detent: 0,
      ticks: 24,
      legend: 'TEMPO',
      onInput: (value) => this.deck.setTempoSlider(value),
    });
    place(this.tempoFader.root, 959, 1019, 73, 418);
    face.append(this.tempoFader.root);
  }

  /**
   * PLAY/PAUSE. A deck with nothing loaded has nothing to play, so the press is offered
   * to the app (`onPlayEmpty`), which holds it while the page is still installing the
   * demo tracks it boots with: the first press on a fresh page is also the gesture that
   * starts that install, and dropping it would make the rig look dead.
   */
  pressPlay() {
    if (!this.deck.loaded && this.onPlayEmpty) {
      this.onPlayEmpty(this.deck);
      return;
    }
    this.deck.togglePlay();
  }

  /** Tell the app which entry the deck now holds, so the model's own load path can
   *  answer for it without rendering again. */
  rememberTrack() {
    if (this.onTrackInstalled) this.onTrackInstalled(this.deck);
  }

  // -------------------------------------------------------------- interaction

  /** Every control press lands here: it is what the ten-second loop-adjust
   *  timeout counts as "the unit has not been touched" (manual p.55), and what
   *  AUTO STANDBY's four hours without use restarts (p.78). */
  noteInteraction() {
    this.lastInteraction = performance.now();
    if (typeof this.deck.noteUse === 'function') this.deck.noteUse();
  }

  /**
   * The deck's own load readout (the label beside the display). The file loader in
   * src/ui/app.js owns the file path, and this is what it drives while a whole set is
   * being read off a storage device (manual p.18, p.33): the count of files read
   * against the set's size, then what the read took and left out.
   */
  showIngest(ingest = null) {
    const state = ingest || (this.deck ? this.deck.ingest : null);
    if (!state) return null;
    if (state.state === 'READING') {
      this.loadLabel.textContent = `READING ${state.read}/${state.total}…`;
    } else if (state.state === 'DONE') {
      const added = state.added.length;
      const skipped = state.skipped.length;
      this.loadLabel.textContent = skipped > 0
        ? `${added} TRACK${added === 1 ? '' : 'S'} · ${skipped} SKIPPED`
        : `${added} TRACK${added === 1 ? '' : 'S'} ADDED`;
    }
    return this.loadLabel.textContent;
  }

  /** A short-lived line of feedback for an action the model refused. The screen's
   *  redraw key carries the line, so it is drawn the frame it is set. */
  note(text) {
    this.message = text;
    this.messageUntil = performance.now() + 2200;
  }

  /** The master deck, for the key match (p.23) and the phase meter (p.22). */
  masterTrack() {
    const master = this.getMasterDeck ? this.getMasterDeck() : null;
    if (!master || master === this.deck) return null;
    return master.track;
  }

  /** True when this deck's key is a related key of the master's (manual p.23). */
  get keyMatches() {
    const other = this.masterTrack();
    return Boolean(other) && this.deck.keyMatches(other);
  }

  /** EMERGENCY LOOP (manual p.57): the deck plays a bar loop by itself when it
   *  cannot start the next track at the end of the current one, and is locked until
   *  a track is loaded. The model owns the loop and the lock. */
  get emergencyLoop() {
    return this.deck.emergencyLoop;
  }

  /**
   * ACTIVE LOOP (manual p.56): a loop saved as such in rekordbox, armed when the
   * track is loaded and started by the deck once the playback point passes it. The
   * indicator is lit while it is armed and while it is the loop that is running.
   */
  get activeLoop() {
    if (this.deck.pendingActiveLoop) return true;
    const saved = this.deck.track && this.deck.track.activeLoop;
    const loops = this.deck.loops;
    if (!saved || !loops.active || loops.in === null) return false;
    return Math.abs(loops.in - saved.in) < 1e-3;
  }

  // ------------------------------------------------------------- media / list

  /** The deck's media list (src/core/media.js). */
  get media() {
    return this.deck.media || null;
  }

  /**
   * The rows the list screens show: the model's own lines for the level it is standing
   * on (Deck.browseEntries, manual p.19, p.24) — the whole library, a playlist, the Tag
   * List, the History, the search results or the filtered library. A model without that
   * call falls back to the media list and the search results.
   */
  browseEntries() {
    const deck = this.deck;
    if (typeof deck.browseEntries === 'function') return deck.browseEntries();
    const media = this.media;
    if (!media) return [];
    if (deck.searchQuery) return deck.searchResults;
    return media.entries;
  }

  /**
   * The highlighted row. The media list owns the cursor into its own lines (manual
   * p.24), so where it stands inside the lines this screen shows is the highlight —
   * which is what keeps the highlight on the row a playlist, the Tag List or the
   * filtered library actually has under it.
   */
  browseIndex() {
    const media = this.media;
    if (!media) return -1;
    if (typeof media.cursorIn === 'function') {
      const at = media.cursorIn(this.browseEntries());
      if (at >= 0) return at;
    }
    return media.currentIndex;
  }

  setBrowseCursor(index) {
    const media = this.media;
    if (!media) return null;
    const entries = this.browseEntries();
    const entry = entries[clamp(index, 0, Math.max(0, entries.length - 1))];
    if (entry && typeof media.selectEntry === 'function') return media.selectEntry(entry);
    return typeof media.selectIndex === 'function' ? media.selectIndex(index) : null;
  }

  /**
   * The browse screen's row font size (manual p.19 item 6, "Font size — Changes the font
   * size"). The list's own size is 15, which is what the screen draws until the control is
   * touched; the three sizes are the panel's, because the manual prints the control and not
   * the sizes it steps through.
   */
  get browseFont() {
    return BROWSE_FONT_SIZES.includes(this.browseFontSize) ? this.browseFontSize : BROWSE_FONT_SIZES[1];
  }

  /** The browse screen's font size control (manual p.19): the next size, and what it says. */
  cycleBrowseFontSize(direction = 1) {
    const index = BROWSE_FONT_SIZES.indexOf(this.browseFont);
    const next = (index + direction + BROWSE_FONT_SIZES.length) % BROWSE_FONT_SIZES.length;
    this.browseFontSize = BROWSE_FONT_SIZES[next];
    this.note(`FONT SIZE: ${this.browseFontSize} (p.19)`);
    return this.browseFontSize;
  }

  /** The SEARCH screen (manual p.36): the deck narrows its list to the tracks that
   *  include the keywords, and an empty query puts the whole list back. */
  runSearch(query) {
    const text = String(query || '').trim();
    if (!text) {
      this.deck.clearSearch();
      this.note('SEARCH CLEARED');
      return false;
    }
    const results = this.deck.searchTracks(text);
    this.note(`SEARCH: ${text} — ${results.length} TRACK${results.length === 1 ? '' : 'S'}`);
    return true;
  }

  // --------------------------------------------------------- library levels
  //
  // The levels the model holds — the [PLAYLIST] category, the Tag List, the History,
  // the Track Filter and Alphabet Jump (manual p.19, p.38–45) — are read through
  // these. The model owns the lists and the cursor into them (Deck.browseLevel,
  // Deck.browseEntries); the panel owns which screen is open and which level of the
  // PLAYLIST screen it stands on. Every call is guarded, so a model that does not
  // hold one of these levels leaves its screen empty rather than throwing.

  /** The model's playlists, in the shape the playlist screen draws. */
  playlists() {
    const all = asArray(this.media && this.media.playlists).map((playlist, index) => ({ raw: playlist, item: this.normalisePlaylist(playlist, index) }));
    // rekordbox folders are browse levels of their own (p.35, p.45): the list shows the
    // folders and playlists inside the folder it stands in; a folder row opens a level.
    const folder = this.playlistFolder || [];
    const out = [];
    const seen = new Set();
    for (const { raw, item } of all) {
      const path = raw && Array.isArray(raw.path) ? raw.path : null;
      if (!path || path.length < 2) { if (folder.length === 0) out.push(item); continue; }
      if (!folder.every((part, i) => path[i] === part) || path.length <= folder.length) continue;
      if (path.length === folder.length + 1) { out.push({ ...item, label: path[path.length - 1] }); continue; }
      const name = path[folder.length];
      if (seen.has(name)) { out.find((r) => r.folder && r.label === name).count += 1; continue; }
      seen.add(name);
      out.push({ id: `folder:${[...folder, name].join('/')}`, name: [...folder, name].join(' / '), label: name, folder: true, count: 1, entries: [] });
    }
    return out;
  }

  /**
   * One playlist as `{ id, name, entries }`. The model's playlists are
   * `{ id, name, entryIds }` (src/core/media.js); a model that holds a name, a list of
   * tracks or a map of name to tracks is read the same way, so the screen draws any of
   * them.
   */
  normalisePlaylist(value, index, name) {
    if (typeof value === 'string') return { id: value, name: value, entries: [] };
    const held = value || {};
    const ids = held.entryIds || held.entries || held.tracks || held.ids || (Array.isArray(held) ? held : []);
    return {
      id: held.id !== undefined ? held.id : (name || `playlist-${index}`),
      name: held.name || held.title || name || `${PLAYLIST_PREFIX} ${String(index + 1).padStart(3, '0')}`,
      entries: this.resolveEntries(ids),
    };
  }

  /** The playlist the deck is standing on: where a track it adds lands (manual p.45). */
  currentPlaylist() {
    const deck = this.deck;
    const held = deck.currentPlaylist !== undefined && deck.currentPlaylist !== null
      ? deck.currentPlaylist
      : (this.media ? this.media.currentPlaylist : null);
    if (!held) return null;
    if (typeof held === 'string') {
      return this.playlists().find((playlist) => playlist.name === held || playlist.id === held) || null;
    }
    return this.normalisePlaylist(held, 0);
  }

  /** A list of entry ids or entries, resolved to the listed entries they name. */
  resolveEntries(list) {
    const media = this.media;
    if (!media) return [];
    return asArray(list).map((item) => {
      if (typeof item === 'string') return media.entryAt(media.indexOf(item));
      if (item && item.id !== undefined) return media.entryAt(media.indexOf(item.id)) || item;
      return null;
    }).filter(Boolean);
  }

  /** The Tag List (manual p.43): up to 100 tracks, shared across players. */
  taggedEntries() {
    const deck = this.deck;
    if (Array.isArray(deck.taggedEntries)) return deck.taggedEntries;
    if (this.media && Array.isArray(this.media.taggedEntries)) return this.media.taggedEntries;
    return this.resolveEntries(this.media && (this.media.tags || this.media.tagged));
  }

  isTagged(entry) {
    if (!entry) return false;
    const media = this.media;
    if (media && typeof media.isTagged === 'function') return media.isTagged(entry.id);
    return this.taggedEntries().some((tagged) => tagged.id === entry.id);
  }

  /** The History, newest first (manual p.41). */
  historyEntries() {
    const deck = this.deck;
    if (Array.isArray(deck.historyEntries)) return deck.historyEntries;
    if (this.media && Array.isArray(this.media.historyEntries)) return this.media.historyEntries;
    return this.resolveEntries(this.media && this.media.history);
  }

  /** Whether a track has been recorded in the History — the green name (manual p.41). */
  isPlayed(entry) {
    const deck = this.deck;
    if (typeof deck.isPlayed === 'function') return deck.isPlayed(entry);
    const media = this.media;
    return Boolean(media && typeof media.isPlayed === 'function' && entry && media.isPlayed(entry.id));
  }

  /**
   * The History's deletion menu (manual p.41): "Select the History you want to delete in
   * the History list and press the [MENU/UTILITY] button. The deletion menu is displayed."
   * The two choices are drawn with what each of them does, because the manual prints them
   * that way and the choice is taken before the line is gone: "[DELETE]: Deletes the
   * selected History. [ALL DELETE]: Deletes all History lists."
   */
  historyMenuRows() {
    return [
      { id: 'historydelete', label: '[DELETE]', hint: 'DELETES THE SELECTED HISTORY LINE (p.41)' },
      { id: 'historyalldelete', label: '[ALL DELETE]', hint: 'DELETES ALL HISTORY LISTS (p.41)' },
    ];
  }

  /** [MENU/UTILITY] on the History screen: the deletion menu opens and closes (manual p.41). */
  historyMenuPress() {
    this.noteInteraction();
    if (this.historyMenu) return this.closeHistoryMenu();
    this.historyMenu = true;
    this.historyMenuCursor = 0;
    this.note('HISTORY MENU: [DELETE] REMOVES THE SELECTED LINE, [ALL DELETE] ALL HISTORY LISTS (p.41)');
    return this.historyMenu;
  }

  closeHistoryMenu() {
    this.historyMenu = false;
    this.historyMenuCursor = 0;
    return this.historyMenu;
  }

  /** The choice the selector is standing on in the deletion menu. */
  historyMenuChoice() {
    const rows = this.historyMenuRows();
    return rows[clamp(this.historyMenuCursor, 0, rows.length - 1)] || rows[0];
  }

  /**
   * Take the highlighted choice. The manual prints nothing about the menu staying open
   * after a choice, so it closes and the History is left with its cursor on a line that is
   * still there — which is what the screen has to show after a line goes.
   */
  confirmHistoryMenu() {
    const choice = this.historyMenuChoice();
    const result = choice.id === 'historyalldelete' ? this.deleteAllHistory() : this.deleteSelectedHistory();
    this.closeHistoryMenu();
    return result;
  }

  /**
   * [DELETE] (manual p.41): the line under the cursor goes. The model owns the delete
   * (`MediaList.deleteHistory`, which drops the recorded line and leaves the ordering, the
   * loaded track and its own cursor alone), and the panel owns the highlight: the deleted
   * line is no longer in the History, so the cursor is put back on a line that is there —
   * the one after it, or the last one — rather than on whatever the media list's cursor
   * happens to be pointing at.
   */
  deleteSelectedHistory() {
    const media = this.media;
    const lines = this.browseEntries();
    const at = clamp(this.browseIndex(), 0, Math.max(0, lines.length - 1));
    const entry = this.highlightedEntry();
    if (!entry) { this.note('HISTORY: NO LINE IS HIGHLIGHTED TO DELETE (p.41)'); return null; }
    if (!media || typeof media.deleteHistory !== 'function') { this.note('HISTORY: not modelled'); return null; }
    const removed = media.deleteHistory(entry.id);
    if (!removed) { this.note(`HISTORY: ${entry.name} IS NOT RECORDED (p.41)`); return null; }
    this.afterHistoryChange(at);
    this.note(`HISTORY: ${entry.name} DELETED (p.41)`);
    return removed;
  }

  /** [ALL DELETE] (manual p.41): every History list goes, which for one list is every line. */
  deleteAllHistory() {
    const deck = this.deck;
    const media = this.media;
    const removed = typeof deck.clearHistory === 'function' ? deck.clearHistory()
      : (media && typeof media.clearHistory === 'function' ? media.clearHistory() : null);
    if (removed === null || removed === undefined) { this.note('HISTORY: not modelled'); return null; }
    this.afterHistoryChange(0);
    this.note(`HISTORY: ALL HISTORY LISTS DELETED — ${removed} LINE${removed === 1 ? '' : 'S'} (p.41)`);
    return removed;
  }

  /** Put the cursor back on a History line that is still there (manual p.41). */
  afterHistoryChange(at = 0) {
    const lines = this.browseEntries();
    if (lines.length === 0) return null;
    return this.setBrowseCursor(clamp(at, 0, lines.length - 1));
  }

  // --------------------------------------------------------------- hot cue banks
  //
  // [HOT CUE BANK] (manual p.42) is a browse category, and the banks belong to the library
  // rather than to the deck: they are prepared in rekordbox, the unit lists them and sets
  // one on the [HOT CUE] (A to H) buttons, and "Hot Cue Banks cannot be edited via the
  // unit" (p.42). So this screen reads the store and writes nothing to it — there is no
  // [SAVE] and no [DELETE] on it — and every call is guarded the way the rest of the
  // library levels are, so a model that does not hold the store leaves the screen empty.

  /** The banks the store holds, in the order they were saved (manual p.42 step 2). */
  hotCueBanks() {
    const media = this.media;
    if (!media) return [];
    if (typeof media.listHotCueBanks === 'function') return asArray(media.listHotCueBanks());
    const store = media.hotCueBanks;
    return store && typeof store.list === 'function' ? asArray(store.list()) : [];
  }

  /**
   * One bank as the screen draws it: an id, the name it was saved under and the eight
   * [HOT CUE] slots, where a slot is a cue point, a loop or nothing. A bank the store
   * carries without a name is named by its id rather than drawn blank, and a bank with no
   * id at all cannot be named or loaded, so the store would not have it.
   */
  hotCueBankRows() {
    return this.hotCueBanks().map((bank, index) => {
      const held = bank || {};
      const cues = Array.isArray(held.cues) ? held.cues.slice(0, HOT_CUE_SLOTS) : [];
      return {
        id: held.id !== undefined && held.id !== null ? held.id : `bank-${index}`,
        name: held.name || String(held.id || `BANK ${index + 1}`),
        cues: Array.from({ length: HOT_CUE_SLOTS }, (_, slot) => (slot < cues.length ? cues[slot] : null)),
      };
    });
  }

  /** The bank the screen's cursor is standing on (manual p.42 step 3). */
  selectedHotCueBank() {
    const banks = this.hotCueBankRows();
    if (banks.length === 0) return null;
    return banks[clamp(this.cursor.HOT_CUE_BANK || 0, 0, banks.length - 1)];
  }

  /** The bank the [HOT CUE] buttons are holding, which `applyTo` records on the model (p.42). */
  holdingHotCueBank() {
    const cues = this.deck.cues;
    if (!cues || !cues.bankId) return null;
    return { id: cues.bankId, name: cues.bankName || cues.bankId };
  }

  /**
   * A touch on a bank row, or a press of the rotary selector (manual p.42 step 4): "Touch
   * the Hot Cue Bank, or press the rotary selector. Hot Cues registered in the Hot Cue
   * Bank are set to the [HOT CUE] (A to H) buttons on the unit." Selecting a bank is what
   * displays its Hot Cues (step 3), so the first touch moves the cursor onto the bank —
   * which is what shows them — and the touch or press on the selected bank applies it.
   */
  confirmHotCueBankRow() {
    const bank = this.selectedHotCueBank();
    if (!bank) { this.note('HOT CUE BANK: THE DEVICE HOLDS NO BANKS (p.42)'); return null; }
    return this.applyHotCueBank(bank.id);
  }

  /**
   * Step 4 of p.42 through the model: `HotCueBankStore.applyTo` puts the bank's Hot Cues on
   * the eight buttons and records which bank they came from. The manual's own limit is on
   * the screen rather than here — nothing writes a bank back, because "Hot Cue Banks cannot
   * be edited via the unit" (p.42).
   */
  applyHotCueBank(id) {
    const media = this.media;
    const store = media && media.hotCueBanks;
    if (!store || typeof store.applyTo !== 'function') { this.note('HOT CUE BANK: not modelled'); return null; }
    const bank = this.hotCueBankRows().find((held) => held.id === id);
    if (!bank) { this.note('HOT CUE BANK: THE DEVICE HOLDS NO BANK BY THAT NAME (p.42)'); return null; }
    const applied = store.applyTo(this.deck.cues, id);
    this.note(applied > 0
      ? `HOT CUE BANK: ${bank.name} SET ON THE [HOT CUE] (A TO H) BUTTONS — ${applied} CUE${applied === 1 ? '' : 'S'} (p.42)`
      : `HOT CUE BANK: ${bank.name} REGISTERS NO HOT CUES (p.42)`);
    return applied;
  }

  /** The conditions the Track Filter is narrowing by (manual p.38–39). */
  filterConditions() {
    const deck = this.deck;
    if (deck.filterConditions && typeof deck.filterConditions === 'object') return deck.filterConditions;
    const held = this.media && this.media.filter;
    return held && typeof held === 'object' ? held : {};
  }

  /** Whether the filter is narrowing the list (manual p.38). */
  get filterOn() {
    const deck = this.deck;
    if (typeof deck.filterOn === 'boolean') return deck.filterOn;
    const conditions = this.filterConditions();
    return Object.values(conditions).some((value) => (Array.isArray(value) ? value.length > 0 : value !== null && value !== undefined));
  }

  /**
   * The Track Filter's result list (manual p.38). The model narrows the library itself
   * where it holds the conditions; a model that holds the narrowed list, or only a
   * query, is read the way the SEARCH screen reads its results (p.36).
   */
  filterEntries() {
    const media = this.media;
    if (!media) return [];
    if (typeof media.filterEntries === 'function' && this.filterOn) return media.filterEntries(this.filterConditions(), media.entries);
    const held = media.filteredEntries || media.filterResults;
    if (held && typeof held !== 'string') return this.resolveEntries(held);
    const filter = media.filter;
    if (Array.isArray(filter)) return this.resolveEntries(filter);
    const query = typeof filter === 'string' ? filter : this.filterText;
    if (query && query.trim()) return media.searchTracks(query);
    return media.entries;
  }

  /** The conditions as the field shows them: the rig's own typing syntax (manual p.39). */
  filterQuery() {
    const conditions = this.filterConditions();
    const parts = [];
    if (Number.isFinite(conditions.bpm)) parts.push(`bpm=${conditions.bpm}`);
    if (Number.isFinite(conditions.range)) parts.push(`range=${conditions.range}`);
    if (conditions.key) parts.push(`key=${conditions.key}`);
    if (Number.isFinite(conditions.rating)) parts.push(`rating=${conditions.rating}`);
    if (conditions.color) parts.push(`color=${conditions.color}`);
    if (Array.isArray(conditions.myTags) && conditions.myTags.length > 0) parts.push(`tag=${conditions.myTags.join(',')}`);
    return parts.length > 0 ? parts.join(' ') : (this.filterText || '');
  }

  /**
   * Read the filter field (manual p.39). The unit has buttons where the rig has a
   * keyboard, so the field takes the conditions the editing screen's buttons set, as
   * `bpm=130 range=6 key=8A rating=4 color=BLUE tag=HOUSE,DISCO`, with a bare number
   * read as the BPM. An empty field, `reset` or `-` clears every condition.
   */
  parseFilterQuery(text) {
    const conditions = { bpm: null, range: null, key: null, rating: null, color: null, myTags: [] };
    const tokens = String(text == null ? '' : text).trim().split(/\s+/).filter(Boolean);
    let marked = false;
    for (const token of tokens) {
      const split = token.includes('=') ? token.split('=') : [null, token];
      const key = split[0] ? split[0].toLowerCase() : 'bpm';
      const value = split[1] || '';
      if (key === 'bpm' && Number.isFinite(Number(value)) && value !== '') { conditions.bpm = Number(value); marked = true; continue; }
      if (key === 'range' && Number.isFinite(Number(value))) { conditions.range = Math.abs(Number(value)); marked = true; continue; }
      if (key === 'key' && value) { conditions.key = value.toUpperCase(); marked = true; continue; }
      if (key === 'rating' && Number.isFinite(Number(value))) { conditions.rating = Number(value); marked = true; continue; }
      if (key === 'color' && value) { conditions.color = value.toUpperCase(); marked = true; continue; }
      if ((key === 'tag' || key === 'mytag') && value) {
        conditions.myTags = value.split(',').map((tag) => tag.trim().toUpperCase()).filter(Boolean);
        marked = true;
      }
    }
    return marked ? conditions : null;
  }

  /**
   * TRACK FILTER (manual p.38, p.39): the conditions narrow the library and the result
   * list is drawn on the TRACK FILTER screen. An empty field clears them.
   */
  runFilter(text) {
    const query = String(text == null ? '' : text).trim();
    this.filterText = query;
    const conditions = this.parseFilterQuery(query);
    const deck = this.deck;
    if (conditions) {
      if (typeof deck.setFilter === 'function') deck.setFilter(conditions);
      else if (this.media && typeof this.media.setFilter === 'function') this.media.setFilter(conditions);
      else { this.note('TRACK FILTER: not modelled'); return null; }
    } else if (typeof deck.resetFilter === 'function') {
      deck.resetFilter();
    } else if (this.media && typeof this.media.setFilter === 'function') {
      this.media.setFilter('');
    }
    this.openScreen('TRACK_FILTER');
    const count = this.filterEntries().length;
    this.note(conditions
      ? `TRACK FILTER: ${this.filterQuery()} — ${count} TRACK${count === 1 ? '' : 'S'} (p.38)`
      : `TRACK FILTER CLEARED — ${count} TRACKS (p.39)`);
    return this.filterQuery();
  }

  /** The playlist rows: one per playlist, with the number of tracks it holds. */
  playlistRows() {
    return this.playlists().map((playlist) => ({
      id: playlist.id,
      name: playlist.name,
      artist: `${playlist.entries.length} TRACK${playlist.entries.length === 1 ? '' : 'S'}`,
      playlist: true,
    }));
  }

  /**
   * The list the open screen is showing, with the cursor into it. The model owns the
   * cursor into its own lines — the whole list, a playlist, the Tag List, the History
   * or the filtered library (Deck.browseEntries, manual p.24) — so the highlight and
   * the LOAD both read it; the panel owns the cursor over the two lists the model has no
   * cursor for, the playlists and the Hot Cue Banks (p.42, p.45).
   */
  activeList() {
    if (this.screen === 'PLAYLIST' && this.playlistLevel === 0) {
      return { list: 'PLAYLIST', entries: this.playlistRows(), cursor: this.cursor.PLAYLIST };
    }
    if (this.screen === 'HOT_CUE_BANK') {
      return { list: 'HOT_CUE_BANK', entries: this.hotCueBankRows(), cursor: this.cursor.HOT_CUE_BANK };
    }
    return { list: this.screen, entries: this.browseEntries(), cursor: this.browseIndex() };
  }

  setListCursor(list, index) {
    if (list.list === 'PLAYLIST' && this.playlistLevel === 0) {
      this.cursor.PLAYLIST = index;
      return null;
    }
    if (list.list === 'HOT_CUE_BANK') {
      this.cursor.HOT_CUE_BANK = index;
      return null;
    }
    return this.setBrowseCursor(index);
  }

  /** The track under the cursor on whichever list is open (manual p.24). */
  highlightedEntry() {
    // A playlist row is a playlist and a bank row is a Hot Cue Bank, not a track, so
    // nothing is highlighted to load on those two levels (manual p.42, p.45).
    if (this.screen === 'PLAYLIST' && this.playlistLevel === 0) return null;
    if (this.screen === 'HOT_CUE_BANK') return null;
    const list = this.activeList();
    if (list.entries.length === 0) return null;
    return list.entries[clamp(list.cursor, 0, list.entries.length - 1)] || null;
  }

  /** The track the deck's own list has highlighted — what a playlist takes (p.44). */
  mediaHighlightedEntry() {
    const media = this.media;
    if (!media) return null;
    if (media.current) return media.current;
    return media.entryAt(media.currentIndex);
  }

  /** The screens that draw a list of names, which is where Alphabet Jump lives (p.37). */
  isAlphabeticalList() {
    return ['BROWSE', 'PLAYLIST', 'TAG_LIST', 'HISTORY', 'TRACK_FILTER'].includes(this.screen);
  }

  /** The first character of the highlighted track or category (manual p.37). */
  highlightedFirstCharacter() {
    const entry = this.highlightedEntry();
    return entry ? String(entry.name || '').trim().charAt(0).toUpperCase() : '';
  }

  /** The letters the open list has, which is the strip Alphabet Jump draws (p.37). */
  alphabetLetters() {
    const letters = [...new Set(this.activeList().entries
      .map((entry) => String(entry.name || '').trim().charAt(0).toUpperCase())
      .filter(Boolean))].sort();
    return letters.length > 0 ? letters : [...ALPHABET_CHARACTERS];
  }

  /** Whether Alphabet Jump is on: the model holds the mode (Deck.alphabetJump, p.37). */
  get alphabetOn() {
    if (typeof this.deck.setAlphabetJump === 'function') return Boolean(this.deck.alphabetJump);
    return this.alphabetMode;
  }

  /** Turn Alphabet Jump on or off, on the model where it holds the mode. */
  setAlphabet(on) {
    const wanted = Boolean(on);
    this.alphabetMode = wanted;
    if (typeof this.deck.setAlphabetJump === 'function') this.deck.setAlphabetJump(wanted);
    return wanted;
  }

  /**
   * Alphabet Jump (manual p.37): the cursor jumps to the track or category whose first
   * character is the letter on the strip. The model does the jump into its own list
   * where it holds one; the panel moves its own cursor over the list of playlists.
   */
  jumpToLetter(letter) {
    const character = String(letter || '').toUpperCase();
    this.alphabetLetter = character;
    if (typeof this.deck.alphabetJumpTo === 'function' && this.alphabetOn) {
      const jumped = this.deck.alphabetJumpTo(character);
      if (!jumped) this.note(`ALPHABET JUMP: nothing starting with ${character} (p.37)`);
      return jumped;
    }
    const media = this.media;
    const list = this.activeList();
    if (media && typeof media.jumpToLetter === 'function') {
      const jumped = media.jumpToLetter(character, list.entries);
      if (!jumped) this.note(`ALPHABET JUMP: nothing starting with ${character} (p.37)`);
      return jumped;
    }
    const index = list.entries.findIndex((entry) => String(entry.name || '').trim().charAt(0).toUpperCase() === character);
    if (index < 0) {
      this.note(`ALPHABET JUMP: nothing starting with ${character} (p.37)`);
      return null;
    }
    this.setListCursor(list, index);
    return list.entries[index];
  }

  /** Turning the selector while the strip is up moves the strip and the cursor (p.37). */
  stepAlphabet(direction) {
    const letters = this.alphabetLetters();
    const at = letters.indexOf(this.alphabetLetter);
    const index = ((at < 0 ? 0 : at) + direction + letters.length) % letters.length;
    this.alphabetLetter = letters[index];
    return this.jumpToLetter(this.alphabetLetter);
  }

  /** Page Jump (manual p.37): the cursor moves a page at a time. */
  pageJump(direction) {
    if (this.screen === 'BROWSE' || this.screen === 'SOURCE') {
      this.deck.turnSelector(direction * PAGE_ROWS);
      this.note('PAGE JUMP');
      return null;
    }
    const list = this.activeList();
    const index = clamp(list.cursor + direction * PAGE_ROWS, 0, Math.max(0, list.entries.length - 1));
    this.setListCursor(list, index);
    this.note('PAGE JUMP');
    return list.entries[index] || null;
  }

  /**
   * [CREATE PLAYLIST] on the PLAYLIST screen (manual p.44, p.45): the model builds an
   * empty playlist and the deck stands on it, so the [ADD] row then fills it with the
   * highlighted track — which is how a playlist is built from the unit, where there is
   * no rekordbox to build one in.
   */
  createPlaylistFromPanel() {
    const media = this.media;
    if (!media || typeof media.createPlaylist !== 'function') { this.note('PLAYLIST: not modelled'); return null; }
    const playlist = media.createPlaylist();
    if (!playlist) { this.note('PLAYLIST: the category is full (p.45)'); return null; }
    if (typeof media.selectPlaylist === 'function') media.selectPlaylist(playlist.id);
    this.note(`PLAYLIST: ${playlist.name} BUILT — [ADD] PUTS THE HIGHLIGHTED TRACK IN (p.45)`);
    return playlist.name;
  }

  /** [ADD TO PLAYLIST]: the highlighted track of the deck's own list goes into the
   *  playlist the deck is standing on (manual p.44, p.45). */
  addHighlightedToPlaylist() {
    const deck = this.deck;
    const media = this.media;
    const playlist = this.currentPlaylist();
    if (!playlist) { this.note('PLAYLIST: open or build one first (p.45)'); return null; }
    const entry = this.mediaHighlightedEntry();
    if (!entry) { this.note('PLAYLIST: no track highlighted'); return null; }
    let added = null;
    if (typeof deck.addToPlaylist === 'function') added = deck.addToPlaylist(entry, playlist.id);
    else if (media && typeof media.addToPlaylist === 'function') added = media.addToPlaylist(playlist.id, entry.id);
    else { this.note('PLAYLIST: not modelled'); return null; }
    this.note(added
      ? `PLAYLIST: ${entry.name} → ${playlist.name} (p.45)`
      : `PLAYLIST: ${entry.name} IS ALREADY IN ${playlist.name}`);
    return added;
  }

  /** [DELETE PLAYLIST] on the playlist list (the manual gives a list its own menu, p.41). */
  deleteHighlightedPlaylist() {
    const deck = this.deck;
    const media = this.media;
    const playlists = this.playlists();
    const playlist = playlists[clamp(this.cursor.PLAYLIST, 0, Math.max(0, playlists.length - 1))];
    if (!playlist || playlist.folder) return false;
    const removed = typeof deck.removePlaylist === 'function' ? deck.removePlaylist(playlist.id)
      : (media && typeof media.removePlaylist === 'function' ? media.removePlaylist(playlist.id) : null);
    if (!removed) { this.note('PLAYLIST: not modelled'); return false; }
    this.cursor.PLAYLIST = clamp(this.cursor.PLAYLIST, 0, Math.max(0, playlists.length - 2));
    this.note(`PLAYLIST: ${playlist.name} DELETED (p.41)`);
    return true;
  }

  /**
   * TAG TRACK/REMOVE (manual p.43, p.44). A press registers the highlighted track — or
   * the loaded track while the Waveform screen is up — and on the Tag List screen a
   * press registers nothing because that list only gives tracks back: the hold is what
   * removes one. The button carries a press and a hold, so how long it was down decides
   * which one it was; the keyboard's own binding never starts the timer, and that
   * counts as a press.
   */
  tagButtonUp() {
    const started = this.tagHoldStart || 0;
    this.tagHoldStart = 0;
    const held = started ? performance.now() - started : 0;
    this.noteInteraction();
    if (held >= HOLD_MS) return this.removeHighlightedTag();
    if (this.screen === 'TAG_LIST') {
      this.note('TAG LIST: HOLD TAG TRACK/REMOVE TO TAKE THE TRACK OFF THE LIST (p.44)');
      return null;
    }
    return this.tagHighlightedTrack();
  }

  tagHighlightedTrack() {
    const deck = this.deck;
    const media = this.media;
    // On the Waveform screen the button acts on the loaded track (manual p.43); on a
    // list screen it acts on the highlighted line (p.44).
    const entry = this.screen === 'WAVE'
      ? (deck.loadedEntry || this.mediaHighlightedEntry())
      : (this.highlightedEntry() || this.mediaHighlightedEntry());
    if (!entry) { this.note('TAG TRACK: no track highlighted'); return null; }
    const was = this.isTagged(entry);
    let result = null;
    if (typeof deck.toggleTag === 'function') result = deck.toggleTag(entry);
    else if (media && typeof media.toggleTag === 'function') result = media.toggleTag(entry.id);
    else if (media && typeof media.setTagged === 'function') result = media.setTagged(entry.id, !was);
    else { this.note('TAG LIST: not modelled'); return null; }
    if (result === false) {
      this.note(`TAG LIST: ${entry.name} COULD NOT BE REGISTERED — 100 TRACKS OR ALREADY ON IT (p.43)`);
      return null;
    }
    this.note(`TAG ${was ? 'REMOVE' : 'TRACK'}: ${entry.name} (p.43)`);
    return !was;
  }

  removeHighlightedTag() {
    const deck = this.deck;
    const media = this.media;
    const entry = this.highlightedEntry() || this.mediaHighlightedEntry();
    if (!entry) { this.note('TAG LIST: nothing highlighted'); return null; }
    const removed = typeof deck.untagTrack === 'function' ? deck.untagTrack(entry)
      : (media && typeof media.untag === 'function' ? media.untag(entry.id) : null);
    if (!removed) { this.note('TAG LIST: not modelled'); return null; }
    this.note(`TAG REMOVE: ${entry.name} (p.44)`);
    return false;
  }

  /** [REMOVE ALL TRACKS] in the TAG LIST MENU (manual p.44). */
  removeAllTagged() {
    const deck = this.deck;
    const media = this.media;
    const count = typeof deck.clearTagList === 'function' ? deck.clearTagList()
      : (media && typeof media.clearTags === 'function' ? media.clearTags() : null);
    if (count === null) { this.note('TAG LIST: not modelled'); return null; }
    this.note(`TAG LIST: ${count} TRACK${count === 1 ? '' : 'S'} REMOVED (p.44)`);
    return count;
  }

  /** [CREATE PLAYLIST] on the Tag List screen converts the list to a playlist named
   *  TAG LIST XXX, which then appears under PLAYLIST (manual p.44, p.45). */
  createPlaylistFromTagList() {
    const deck = this.deck;
    if (typeof deck.createPlaylistFromTags !== 'function') { this.note('TAG LIST: not modelled'); return null; }
    if (this.taggedEntries().length === 0) { this.note('TAG LIST: nothing to convert (p.45)'); return null; }
    const playlist = deck.createPlaylistFromTags();
    if (!playlist) { this.note('TAG LIST: the playlist could not be built (p.45)'); return null; }
    // The playlist it built is listed under PLAYLIST, not under the Tag List.
    this.playlistLevel = 0;
    this.note(`TAG LIST → ${playlist.name} (p.45)`);
    return playlist.name;
  }

  /**
   * Load a row of one of the library lists (manual p.24). The deck's own press is the
   * load path — it is the one that knows LOAD LOCK (p.35) and the track list — and the
   * panel's render path stands in for a model that has no press of its own.
   */
  async loadListEntry(entry) {
    if (!entry) return null;
    const deck = this.deck;
    if (typeof deck.loadEntry === 'function') {
      const loaded = deck.loadEntry(entry);
      if (loaded) {
        this.rememberTrack();
        this.closeScreens();
        return loaded;
      }
      // The load was refused: LOAD LOCK blocks loading another track during playback
      // (manual p.35, p.74), and the refusal belongs on the screen it was made from.
      if (this.loadRefused(entry)) return null;
    }
    await this.loadEntry(entry);
    return entry;
  }

  /** A press on one of the library lists loads the row under the cursor (p.24). */
  async confirmListRow() {
    const list = this.activeList();
    if (list.entries.length === 0) return null;
    return this.loadListEntry(list.entries[clamp(list.cursor, 0, list.entries.length - 1)]);
  }

  /**
   * A press on the PLAYLIST screen: open the highlighted playlist, build one on the
   * [CREATE PLAYLIST] row, delete one on the [DELETE PLAYLIST] row, and load the
   * highlighted track inside a playlist (manual p.19, p.24, p.44, p.45).
   */
  async confirmPlaylistRow() {
    if (this.playlistLevel === 1) return this.confirmListRow();
    const playlists = this.playlists();
    const cursor = this.cursor.PLAYLIST;
    // The two action rows sit after the playlists, where the screen draws them.
    if (cursor >= playlists.length + 1) return this.deleteHighlightedPlaylist();
    if (cursor >= playlists.length) return this.createPlaylistFromPanel();
    const playlist = playlists[cursor];
    if (!playlist) return this.createPlaylistFromPanel();
    if (playlist.folder) {
      this.playlistFolder = [...(this.playlistFolder || []), playlist.label];
      this.cursor.PLAYLIST = 0;
      this.note(`FOLDER: ${playlist.name} (p.45)`);
      return playlist.name;
    }
    const opened = typeof this.deck.selectPlaylist === 'function' ? this.deck.selectPlaylist(playlist.id)
      : (this.media && typeof this.media.selectPlaylist === 'function' ? this.media.selectPlaylist(playlist.id) : null);
    if (!opened) { this.note('PLAYLIST: not modelled'); return null; }
    this.playlistLevel = 1;
    this.note(`PLAYLIST: ${playlist.name} — ${playlist.entries.length} TRACK${playlist.entries.length === 1 ? '' : 'S'} (p.45)`);
    return playlist.name;
  }

  // ------------------------------------------- LOAD LOCK and HOT CUE AUTO LOAD
  //
  // The two DJ SETTING items the manual documents that the panel drives from a
  // control of its own (manual p.59, p.74). Both are read and written tolerantly:
  // the model may hold the manual's value or a plain switch, so the value is
  // written first and the switch only when the read-back disagrees.

  /** LOAD LOCK (manual p.74) as a switch, whichever way the model holds it. */
  get loadLockOn() {
    const held = this.deck.loadLock;
    if (typeof held === 'string') return held.toUpperCase() === 'LOCK';
    return held === true;
  }

  setLoadLock(on) {
    if (typeof this.deck.setLoadLock !== 'function') return null;
    this.deck.setLoadLock(on ? 'LOCK' : 'UNLOCK');
    return this.loadLockOn;
  }

  /** HOT CUE AUTO LOAD (manual p.74) as the manual's value, or null when the model
   *  does not hold the setting. */
  get hotCueAutoLoad() {
    const held = this.deck.hotCueAutoLoad;
    if (typeof held === 'string') {
      const upper = held.toUpperCase();
      if (upper === 'ON') return 'ON';
      if (upper.startsWith('REKORDBOX')) return 'rekordbox SETTING';
      return 'OFF';
    }
    if (held === true) return 'ON';
    return null;
  }

  setHotCueAutoLoad(value) {
    const wanted = HOT_CUE_AUTO_LOAD_VALUES.includes(value) ? value : 'OFF';
    if (typeof this.deck.setHotCueAutoLoad !== 'function') return null;
    this.deck.setHotCueAutoLoad(wanted);
    const read = this.hotCueAutoLoad;
    // A model that holds the setting as a switch answers ON for rekordbox SETTING
    // too, which is as close as a switch can hold the manual's three values.
    if (read === null || read === wanted || read === 'ON') return read;
    this.deck.setHotCueAutoLoad(wanted !== 'OFF');
    return this.hotCueAutoLoad;
  }

  /** 16: the A. HOT CUE indicator (manual p.74) — red while HOT CUE AUTO LOAD is ON
   *  and white for rekordbox SETTING (p.59, p.60). The model names the light where it
   *  holds one; a model that does not hold the setting leaves the chip on the panel's
   *  older rule, that a stored Hot Cue lights it. */
  hotCueAutoLoadChip() {
    const setting = this.hotCueAutoLoad;
    if (setting === 'ON') return { lit: true, color: C.danger };
    if (setting === 'rekordbox SETTING') return { lit: true, color: C.text };
    if (setting === 'OFF') return { lit: false, color: C.danger };
    const light = this.deck.aHotCue;
    if (light === 'red') return { lit: true, color: C.danger };
    if (light === 'white') return { lit: true, color: C.text };
    return { lit: false, color: C.danger };
  }

  /**
   * LOAD LOCK refused the load (manual p.35, p.74): "When [LOAD LOCK] is set to [LOCK],
   * you cannot load another track while a track is playing" — it must be set back to
   * UNLOCK or the deck paused first. The refusal is reported on the screen the manual
   * puts it on, the browse screen a load is made from, through the message line every
   * list screen carries.
   */
  loadRefused(entry) {
    const deck = this.deck;
    const refuses = typeof deck.loadLockRefuses === 'function' ? deck.loadLockRefuses() : (this.loadLockOn && deck.playing);
    if (!refuses) return false;
    this.note(`LOAD LOCK: ${entry && entry.name ? entry.name : 'TRACK'} NOT LOADED — UNLOCK OR PAUSE FIRST (p.35)`);
    return true;
  }

  /**
   * TRACK FILTER/EDIT released (manual p.38, p.39): a press narrows the list by the
   * conditions already set, a hold opens the editing screen. Like TAG TRACK/REMOVE, a
   * release with no press behind it is a press.
   *
   * "Track Filter cannot be used when" the TAG LIST or SEARCH screen is displayed, or the
   * [MATCHING], [HOT CUE BANK] or [FOLDER] category is displayed (p.38), so on those
   * screens the button says why it will not open the editing screen rather than opening it.
   */
  filterButtonUp() {
    const started = this.filterHoldStart || 0;
    this.filterHoldStart = 0;
    const held = started ? performance.now() - started : 0;
    this.noteInteraction();
    const blocked = this.filterBlocked();
    if (blocked) { this.note(this.filterRefusal(blocked)); return 'blocked'; }
    this.openScreen('TRACK_FILTER');
    if (held >= HOLD_MS) {
      this.filterEditing = true;
      this.note('TRACK FILTER EDIT — MARK A CHECK BOX TO ENABLE A CONDITION, HOLD [RESET] TO CLEAR THEM (p.39)');
      return 'edit';
    }
    // A press re-reads the field and narrows the list by what it says (p.38).
    this.runFilter(this.filterInput ? this.filterInput.value : this.filterText);
    return 'apply';
  }

  /**
   * Where the Track Filter cannot be used (manual p.38): "Track Filter cannot be used
   * when: The TAG LIST screen is displayed. The SEARCH screen is displayed. The [MATCHING]
   * category is displayed. The [HOT CUE BANK] category is displayed. The [FOLDER] category
   * is displayed." The panel can stand on the first two screens and on the [HOT CUE BANK]
   * category, so those are what it answers for; [MATCHING] and [FOLDER] are rekordbox
   * categories this rig does not hold, so they are named in the refusal rather than being
   * reachable.
   */
  /**
   * The keyboard's way into the editing screen (src/ui/app.js, shift+x). It takes the
   * same path a held [TRACK FILTER/EDIT] takes, so a screen the manual refuses refuses
   * this too rather than opening a screen the unit would not show (p.38).
   */
  openFilterEditor() {
    this.filterHoldStart = performance.now() - HOLD_MS;
    return this.filterButtonUp();
  }

  filterBlocked() {
    const blocked = this.filterBlockedScreen(this.screen);
    if (blocked) return blocked;
    // The model's own answer, for a level the panel is standing on without a screen of
    // its own (Deck.filterAvailable, src/core/deck.js). The manual's rule is about the
    // category being *displayed* (p.38), so the model is only asked while the browse
    // cluster is what the panel is showing: leaving the [HOT CUE BANK] category for the
    // waveform does not leave the category displayed, and the filter is available again.
    const browsing = ['BROWSE', 'PLAYLIST', 'TAG_LIST', 'HISTORY', 'HOT_CUE_BANK'].includes(this.screen);
    if (browsing && typeof this.deck.filterAvailable === 'function' && !this.deck.filterAvailable()) return `THE ${this.deck.browseLevel} SCREEN`;
    return null;
  }

  /** The same question about a screen by name, which is what opening one has to ask. */
  filterBlockedScreen(name) {
    if (name === 'TAG_LIST') return 'THE TAG LIST SCREEN';
    if (name === 'HOT_CUE_BANK') return 'THE [HOT CUE BANK] CATEGORY';
    // The SEARCH screen is the browse screen while a keyword is up (manual p.36).
    if (name === 'BROWSE' && this.deck.searchQuery) return 'THE SEARCH SCREEN';
    return null;
  }

  /** The refusal line, naming the whole of the manual's list and its page (p.38). */
  filterRefusal(reason) {
    // The categories are the model's own list (FILTER_BLOCKED_CATEGORIES, src/core/media.js),
    // so the sentence on the screen and the model cannot drift apart.
    return `TRACK FILTER: NOT AVAILABLE ON ${reason} — THE MANUAL BLOCKS IT ON THE TAG LIST AND SEARCH SCREENS AND THE ${andList(FILTER_BLOCKED_CATEGORIES)} CATEGORIES (p.38)`;
  }

  /** The BPM/KEY and MY TAG tabs (manual p.39), in the manual's order. */
  filterTabs() {
    return [...FILTER_TABS];
  }

  /** Which tab the editing screen shows; a tab the manual does not print leaves it alone. */
  setFilterTab(tab) {
    if (!FILTER_TABS.includes(tab)) return this.filterTab;
    this.filterTab = tab;
    this.note(`TRACK FILTER TAB: ${tab} (p.39)`);
    return this.filterTab;
  }

  /**
   * The rows of the open tab (manual p.39). The BPM/KEY tab's rows are the conditions the
   * manual prints under it — BPM, RANGE, KEY, RATING and COLOR — and the MY TAG tab's are
   * its And/Or search setting and the My Tag display. Each row carries the check box state,
   * the value it is narrowing by and the controls the manual prints for it, so the screen
   * and the tests read the same rows.
   */
  filterEditorRows(conditions = this.filterConditions()) {
    const names = FILTER_CONDITIONS.filter((name) => FILTER_CONDITION_TABS[name] === this.filterTab);
    const rows = names.map((name) => this.filterConditionRow(name, conditions));
    // The And/Or search setting is the MY TAG tab's own control and carries no check box:
    // the manual prints it as a setting — "Sets the And or Or search in the My Tag
    // category" — rather than as a condition that is marked (p.39).
    if (this.filterTab === 'MY TAG') {
      rows.unshift({
        name: 'myTagMatch',
        label: 'AND/OR',
        check: false,
        marked: true,
        value: conditions.myTagMatch === 'OR' ? 'OR' : 'AND',
        controls: [{ id: 'filtertagmatch', label: '[AND/OR]', w: 96 }],
      });
    }
    return rows;
  }

  /** One condition's row: its check box, the value it narrows by and its controls (p.39). */
  filterConditionRow(name, conditions = this.filterConditions()) {
    const row = {
      name,
      label: FILTER_CONDITION_LABELS[name] || name.toUpperCase(),
      check: true,
      marked: filterConditionMarked(conditions, name),
      value: this.filterConditionValue(name, conditions),
      controls: [],
    };
    if (name === 'bpm') {
      // "Touch [−10], [−1], [+1], or [+10] to set BPM" (manual p.39).
      row.controls = FILTER_BPM_STEPS.map((step) => ({
        id: 'filterbpm',
        // The manual prints a minus, not a hyphen, on [−10] and [−1].
        label: step < 0 ? `[−${Math.abs(step)}]` : `[+${step}]`,
        payload: step,
        w: 54,
      }));
    } else if (name === 'range') {
      // "RANGE: Narrows down tracks by the BPM range (0 to 6%)" (manual p.39).
      row.controls = Array.from({ length: FILTER_RANGE_MAX + 1 }, (_, percent) => ({
        id: 'filterrange', label: `[${percent}]`, payload: percent, w: 46, active: conditions.range === percent,
      }));
    } else {
      // KEY, RATING, COLOR and My Tag step through the values this library carries: the
      // manual prints no set for any of them, so the row is the value it is narrowing by
      // and the button that takes the next one.
      row.controls = [{ id: FILTER_CONDITION_CONTROLS[name], label: '[NEXT]', w: 70 }];
    }
    return row;
  }

  /** The value a condition's row shows (manual p.39): what it narrows by, or the manual's default. */
  filterConditionValue(name, conditions = this.filterConditions()) {
    if (name === 'bpm') return String(Number.isFinite(conditions.bpm) ? conditions.bpm : FILTER_BPM_DEFAULT);
    if (name === 'range') return `±${Number.isFinite(conditions.range) ? conditions.range : 0}%`;
    if (name === 'key') return conditions.key || 'ALL';
    if (name === 'rating') return Number.isFinite(conditions.rating) ? String(conditions.rating) : 'ALL';
    if (name === 'color') return conditions.color || 'ALL';
    const tags = Array.isArray(conditions.myTags) ? conditions.myTags : [];
    return tags.length > 0 ? tags.join(',') : 'ALL';
  }

  /**
   * The value a check box marks its condition with (manual p.39). BPM takes the manual's
   * default — "[RESET] to reset to the default setting (130 BPM)" — and RANGE the 0 its
   * printed window starts at; KEY, RATING, COLOR and My Tag take the first value this
   * library carries, because the manual prints no set for them, and a library carrying
   * none answers null so the screen can say so rather than mark a condition nothing can
   * match. RATING falls back to 0, the lowest rating the model prints, because a rating of
   * 0 is a rating.
   */
  filterConditionSeed(name) {
    const entries = this.media ? this.media.entries : [];
    if (name === 'bpm') return FILTER_BPM_DEFAULT;
    if (name === 'range') return 0;
    if (name === 'key') return firstOf(entries.map((entry) => entry.key).filter((key) => key && key !== '--'));
    if (name === 'rating') return firstOf(entries.map((entry) => entry.rating).filter((rating) => Number.isFinite(rating))) ?? 0;
    if (name === 'color') return firstOf(entries.map((entry) => entry.color).filter(Boolean)) || FILTER_COLORS[0];
    // The My Tag condition takes a list of tags, so the first one this library carries
    // marks it as the one-element list the model holds.
    const tag = firstOf(entries.flatMap((entry) => (Array.isArray(entry.myTags) ? entry.myTags : [])));
    return tag === null ? null : [tag];
  }

  /**
   * A check box on the editing screen (manual p.39, "Mark the check boxes to enable the
   * filters"). Marking takes the value the condition narrows by and unmarking takes it
   * away, both through the model — `markFilterCondition` and `unmarkFilterCondition` — so
   * the boxes and the tests `filterChecks` builds cannot disagree about what is marked.
   */
  toggleFilterCondition(name) {
    const conditions = this.filterConditions();
    const marked = filterConditionMarked(conditions, name);
    let next = null;
    if (marked) {
      next = unmarkFilterCondition(conditions, name);
    } else {
      const seed = this.filterConditionSeed(name);
      if (seed === null) {
        this.note(`TRACK FILTER ${FILTER_CONDITION_LABELS[name] || name}: THIS LIBRARY CARRIES NONE TO MARK IT WITH (p.39)`);
        return null;
      }
      next = markFilterCondition(conditions, name, seed);
      // The model refuses a value it cannot hold; saying so is better than a box that
      // silently does not fill in.
      if (!next) {
        this.note(`TRACK FILTER ${FILTER_CONDITION_LABELS[name] || name}: ${JSON.stringify(seed)} IS NOT A VALUE IT CAN HOLD (p.39)`);
        return null;
      }
    }
    if (!next) return null;
    if (typeof this.deck.setFilter !== 'function') { this.note('TRACK FILTER: not modelled'); return null; }
    this.deck.setFilter(next);
    this.note(`TRACK FILTER: ${FILTER_CONDITION_LABELS[name] || name} ${marked ? 'UNMARKED' : `MARKED ${this.filterConditionValue(name, next)}`} (p.39)`);
    return next;
  }

  /** The line under the editing screen: how many conditions are marked, and how to mark one (p.39). */
  filterEditorNote(conditions = this.filterConditions()) {
    const marked = markedFilterConditions(conditions).length;
    const total = FILTER_CONDITIONS.length;
    if (this.filterTab === 'MY TAG') {
      return `${marked}/${total} CONDITIONS MARKED · AND/OR APPLIES INSIDE A MY TAG CATEGORY; BETWEEN CATEGORIES THE SEARCH IS ALWAYS AND (p.39)`;
    }
    return `${marked}/${total} CONDITIONS MARKED · MARK A CHECK BOX TO ENABLE ITS CONDITION (p.39)`;
  }

  /**
   * The Track Filter's editing controls (manual p.39): the BPM buttons, RANGE, the KEY,
   * RATING, COLOR and My Tag conditions, [MASTER PLAYER] and [RESET]. The unit sets a
   * condition by marking it and choosing a value; each of these marks one and hands the
   * value to the model, which is what narrows the list.
   */
  setFilterConditions(conditions) {
    const deck = this.deck;
    if (typeof deck.setFilter !== 'function') { this.note('TRACK FILTER: not modelled'); return null; }
    const next = deck.setFilter(conditions);
    this.note(`TRACK FILTER: ${this.filterQuery() || 'NONE'} — ${this.filterEntries().length} TRACKS (p.39)`);
    return next;
  }

  nudgeFilterBpm(step) {
    const deck = this.deck;
    if (typeof deck.nudgeFilterBpm !== 'function') { this.note('TRACK FILTER: not modelled'); return null; }
    const bpm = deck.nudgeFilterBpm(step);
    this.note(`TRACK FILTER BPM: ${bpm} (p.39)`);
    return bpm;
  }

  setFilterRange(percent) {
    const deck = this.deck;
    if (typeof deck.setFilterRange !== 'function') { this.note('TRACK FILTER: not modelled'); return null; }
    const range = deck.setFilterRange(percent);
    this.note(`TRACK FILTER RANGE: ±${range}% (p.39)`);
    return range;
  }

  /**
   * [MASTER PLAYER] (manual p.39): take the BPM and key of the track playing on the
   * master player as the conditions. The panel asks the rig who the master is.
   */
  filterFromMaster() {
    const deck = this.deck;
    const master = this.getMasterDeck ? this.getMasterDeck() : null;
    if (!master || !master.track) { this.note('TRACK FILTER: NO MASTER PLAYER TRACK (p.39)'); return null; }
    if (typeof deck.filterFromMaster !== 'function') { this.note('TRACK FILTER: not modelled'); return null; }
    const conditions = deck.filterFromMaster(master.track);
    this.note(`TRACK FILTER FROM MASTER: ${this.filterQuery()} (p.39)`);
    return conditions;
  }

  /**
   * [RESET] on the editing screen (manual p.39): "Press and hold to reset the filter
   * conditions to the default settings." The model's reset is the unmarked state, which is
   * what `defaultFilter` holds; the BPM row then shows the manual's 130 BPM default, the
   * one value the manual prints for the conditions.
   */
  resetFilterConditions() {
    const deck = this.deck;
    this.filterText = '';
    if (this.filterInput) this.filterInput.value = '';
    if (typeof deck.resetFilter !== 'function') { this.note('TRACK FILTER: not modelled'); return null; }
    const conditions = deck.resetFilter();
    this.note('TRACK FILTER: RESET (p.39)');
    return conditions;
  }

  /**
   * The condition buttons that step through a value list — RATING, COLOR and the My
   * Tag information (manual p.39). A condition cycles through 'ALL' and then the
   * values, so the button that marked it can also unmark it.
   */
  cycleFilterValue(field, values) {
    const conditions = this.filterConditions();
    const current = conditions[field];
    const list = ['ALL', ...values.map((value) => String(value))];
    const at = current === null || current === undefined ? 0 : list.indexOf(String(current));
    const next = list[(Math.max(0, at) + 1) % list.length];
    return this.setFilterConditions({ [field]: next === 'ALL' ? null : (field === 'rating' ? Number(next) : next) });
  }

  /** The KEY condition (manual p.39): the keys the library's tracks carry. A library
   *  that carries none says so rather than marking a condition nothing can match. */
  cycleFilterKey() {
    const keys = [...new Set((this.media ? this.media.entries : [])
      .map((entry) => entry.key)
      .filter((key) => key && key !== '--'))].sort();
    if (keys.length === 0) { this.note('TRACK FILTER KEY: THIS LIBRARY CARRIES NO KEYS (p.39)'); return null; }
    return this.cycleFilterValue('key', keys);
  }

  /** The My Tag condition (manual p.39): the My Tags the library's tracks carry. */
  cycleFilterMyTag() {
    const tags = [...new Set((this.media ? this.media.entries : [])
      .flatMap((entry) => (Array.isArray(entry.myTags) ? entry.myTags : [])))].sort();
    if (tags.length === 0) { this.note('TRACK FILTER MY TAG: THIS LIBRARY CARRIES NO MY TAGS (p.39)'); return null; }
    const conditions = this.filterConditions();
    const current = Array.isArray(conditions.myTags) && conditions.myTags.length > 0 ? conditions.myTags[0] : 'ALL';
    const list = ['ALL', ...tags];
    const at = Math.max(0, list.indexOf(current));
    const next = list[(at + 1) % list.length];
    return this.setFilterConditions({ myTags: next === 'ALL' ? [] : [next] });
  }

  /** The AND/OR setting of the My Tag condition (manual p.39). */
  toggleFilterMyTagMatch() {
    const conditions = this.filterConditions();
    const next = conditions.myTagMatch === 'OR' ? 'AND' : 'OR';
    this.setFilterConditions({ myTagMatch: next });
    this.note(`TRACK FILTER MY TAG: ${next} (p.39)`);
    return next;
  }

  focusFilter() {
    if (this.filterInput) this.filterInput.focus();
  }

  /** SHORTCUT opens and closes the shortcut screen (manual p.79). */
  shortcutButtonPress() {
    if (this.screen === 'SHORTCUT') this.back();
    else this.openScreen('SHORTCUT');
  }

  // ----------------------------------------------------------- selector input

  /**
   * The rotary selector (manual p.22, p.24, p.68). One turn does whatever the
   * screen it is on makes of it: it moves the deck's list cursor, zooms the
   * waveform in Zoom mode, adjusts the beatgrid in Grid Adjust mode, or changes the
   * value of the item open in the utility screen.
   */
  turnSelector(direction) {
    this.noteInteraction();
    // While the Alphabet Jump strip is up a turn moves the strip and jumps the
    // cursor with it, rather than stepping through the list (manual p.37).
    if (this.alphabetOn) { this.stepAlphabet(direction); return; }
    // The History's deletion menu is up, so the selector moves through its two choices
    // rather than through the list under it (manual p.41).
    if (this.screen === 'HISTORY' && this.historyMenu) {
      const rows = this.historyMenuRows().length;
      this.historyMenuCursor = (clamp(this.historyMenuCursor, 0, rows - 1) + direction + rows) % rows;
      return;
    }
    switch (this.screen) {
      case 'SOURCE':
      case 'BROWSE':
      // The library screens stand on the model's own levels, so the deck's own turn
      // moves the cursor through the lines they show (manual p.24, p.37, p.45).
      case 'TAG_LIST':
      case 'HISTORY':
      case 'TRACK_FILTER':
        this.deck.turnSelector(direction);
        break;
      case 'HOT_CUE_BANK':
        // The bank list is the library's and the model keeps no cursor for it, so the panel
        // moves its own — the same way it moves the cursor over the playlists (p.42, p.45).
        this.moveCursor('HOT_CUE_BANK', direction, Math.max(1, this.hotCueBankRows().length));
        break;
      case 'PLAYLIST':
        // Inside a playlist the deck moves its own cursor; over the list of playlists,
        // which is the one level it has no cursor for, the panel moves its own, and the
        // two rows that build and delete a playlist are part of that list (p.44, p.45).
        if (this.playlistLevel === 1) this.deck.turnSelector(direction);
        else this.moveCursor('PLAYLIST', direction, Math.max(1, this.playlists().length + 2));
        break;
      case 'SHORTCUT':
        this.turnShortcut(direction);
        break;
      case 'UTILITY':
        this.turnUtility(direction);
        break;
      case 'KEY_SHIFT':
        this.deck.setKeyShift(this.deck.tempo.keyShift + direction);
        break;
      case 'BEAT_JUMP':
        this.moveCursor('BEAT_JUMP', direction, BEAT_JUMP_SIZES.length);
        break;
      case 'BEAT_LOOP':
        this.moveCursor('BEAT_LOOP', direction, AUTO_LOOP_BEATS.length);
        break;
      default:
        if (this.selectorMode === 'GRID') this.pendingGridBars += direction * GRID_BARS_PER_STEP;
        else this.setZoom(this.zoom * (direction > 0 ? ZOOM_STEP : 1 / ZOOM_STEP));
    }
  }

  moveCursor(key, direction, count) {
    const current = this.cursor[key] || 0;
    this.cursor[key] = count > 0 ? (current + direction + count) % count : 0;
  }

  /**
   * The selector's press: confirm what is highlighted (manual p.24). On the browse
   * screens that is the deck's own press — a highlighted track is loaded — and the
   * panel only steps in when the audio layer cannot answer for the row, which is a
   * track that has never been rendered on this deck.
   */
  selectorPress() {
    this.noteInteraction();
    // The strip is the selector's own mode: a press leaves it (manual p.37).
    if (this.alphabetOn) {
      this.setAlphabet(false);
      this.note('ALPHABET JUMP OFF (p.37)');
      return this.screen;
    }
    // A press on the History's deletion menu takes the choice it is standing on (p.41).
    if (this.screen === 'HISTORY' && this.historyMenu) return this.confirmHistoryMenu();
    switch (this.screen) {
      case 'SOURCE':
        this.deck.pressSelector();
        this.openScreen('BROWSE');
        break;
      case 'BROWSE':
        this.confirmBrowse();
        break;
      case 'PLAYLIST':
        this.confirmPlaylistRow();
        break;
      case 'TAG_LIST':
      case 'HISTORY':
      case 'TRACK_FILTER':
        this.confirmListRow();
        break;
      case 'HOT_CUE_BANK':
        this.confirmHotCueBankRow();
        break;
      case 'SHORTCUT':
        this.activateShortcut();
        break;
      case 'UTILITY':
        this.activateUtility();
        break;
      case 'KEY_SHIFT':
        this.deck.setKeyShift(0); // [RESET] reverts to the original key (p.70)
        break;
      case 'BEAT_JUMP':
        this.deck.setBeatJumpSize(BEAT_JUMP_SIZES[this.cursor.BEAT_JUMP]);
        break;
      case 'BEAT_LOOP':
        this.startBeatLoop(this.cursor.BEAT_LOOP);
        break;
      default:
        this.deck.togglePlay();
    }
  }

  /** ENTER on the keyboard is the rotary selector, so it carries the same press and
   *  press-and-hold the drawn dial has (manual p.22, p.24, p.37, p.68). */
  selectorDown() {
    this.noteInteraction();
    this.selectorHoldStart = performance.now();
  }

  selectorUp() {
    // A press that was never started — the keyboard's own hold binding — has
    // nothing to release.
    if (!this.selectorHoldStart) return;
    const held = performance.now() - this.selectorHoldStart;
    this.selectorHoldStart = 0;
    if (held >= HOLD_MS) this.selectorHold();
    else this.selectorPress();
  }

  /**
   * The selector's press and hold: on the Waveform screen it switches Zoom and
   * Grid Adjust mode (manual p.22, p.68); on a list of names it is Alphabet Jump
   * (p.37); on a list with no names to jump by — the [SOURCE] screen's one device —
   * it is Page Jump, which moves the cursor a page at a time (p.37); anywhere else
   * it highlights the top level of the hierarchy (p.25).
   */
  selectorHold() {
    if (this.screen === 'WAVE') {
      this.toggleSelectorMode();
      return;
    }
    if (this.isAlphabeticalList()) {
      const on = this.setAlphabet(!this.alphabetOn);
      if (on) {
        // The strip opens on the first character of the highlighted track or
        // category, which is what the hardware shows (manual p.37).
        this.alphabetLetter = this.highlightedFirstCharacter();
        this.jumpToLetter(this.alphabetLetter);
        this.note(`ALPHABET JUMP ${this.alphabetLetter} — TURN TO JUMP, PRESS OR BACK TO LEAVE (p.37)`);
      } else {
        this.note('ALPHABET JUMP OFF (p.37)');
      }
      return;
    }
    if (this.screen === 'SOURCE' || this.screen === 'BROWSE') {
      this.pageJump(1);
      return;
    }
    this.topLevel();
  }

  toggleSelectorMode() {
    this.selectorMode = this.selectorMode === 'ZOOM' ? 'GRID' : 'ZOOM';
    this.note(this.selectorMode === 'ZOOM' ? 'SELECTOR: ZOOM' : 'SELECTOR: GRID ADJUST');
  }

  setZoom(value) {
    this.zoom = clamp(value, ZOOM_MIN, ZOOM_MAX);
  }

  startBeatLoop(index) {
    const beats = AUTO_LOOP_BEATS[clamp(index, 0, AUTO_LOOP_BEATS.length - 1)];
    this.deck.startAutoLoop(beats);
    this.closeScreens();
  }

  /**
   * The highlighted row, loaded (manual p.24). The deck's own load path first: it asks
   * the audio layer's loader for the track and it is the path that knows LOAD LOCK
   * (p.35). A row the audio layer cannot answer for yet is rendered by the panel through
   * the engine's demo path, and the deck registers the track it installs.
   */
  async confirmBrowse() {
    const index = this.browseIndex();
    const entry = this.browseEntries()[index] || (this.media ? this.media.entryAt(index) : null);
    if (!entry) return null;
    if (this.deck.loadFromMedia(this.media.indexOf(entry.id))) {
      this.closeScreens();
      return entry;
    }
    // A refused load is LOAD LOCK during playback (manual p.35, p.74), and the refusal
    // is reported on this screen — which is where the manual puts it — before the
    // panel's own render path could load the row anyway.
    if (this.loadRefused(entry)) return null;
    await this.loadEntry(entry);
    return entry;
  }

  async loadEntry(entry) {
    this.noteInteraction();
    if (this.deck.loadedEntry && entry.id === this.deck.loadedEntry.id && this.deck.track) {
      this.closeScreens();
      return;
    }
    if (typeof entry.load === 'function') {
      await entry.load(this.deck, this.engine);
      this.rememberTrack();
      this.closeScreens();
      return;
    }
    // A file that was read onto the list off a storage device is decoded when it is
    // chosen, not when it is listed (manual p.18, p.33): the audio layer's loader cannot
    // answer inside a frame where a decode cannot happen, so the app's decode path
    // answers for a file row here. A file that will not decode says so and leaves the
    // deck on whatever it was playing.
    if (entry.source === 'file' && typeof this.onFileEntry === 'function') {
      const loaded = await this.onFileEntry(entry);
      if (loaded) {
        this.rememberTrack();
        this.closeScreens();
        return;
      }
      this.loadLabel.textContent = 'DECODE FAILED';
      this.note(`LOAD: ${entry.name} — DECODE FAILED, NOT LOADED (p.19)`);
      return;
    }
    const spec = this.specFor(entry);
    if (!spec) {
      this.note('LOAD: no audio for this row');
      return;
    }
    this.loadLabel.textContent = 'RENDERING…';
    // A render that fails leaves the deck on whatever it was playing, the way the
    // file path does, rather than half way into a load.
    try {
      await this.engine.loadDemo(this.deck.id, spec);
    } catch (error) {
      this.loadLabel.textContent = 'LOAD FAILED';
      this.note('LOAD FAILED');
      return;
    }
    this.loadLabel.textContent = `${Math.round(this.deck.grid.bpm * 100) / 100} BPM DETECTED`;
    this.rememberTrack();
    this.closeScreens();
  }

  /** The demo spec behind a listed entry, matched on the name and artist the demo
   *  library was seeded with. */
  specFor(entry) {
    const specs = (this.engine && this.engine.demoSpecs) || [];
    return specs.find((spec) => spec.name === entry.name && (spec.artist || 'DEMO DECK') === (entry.artist || 'DEMO DECK')) || null;
  }

  /**
   * [BACKGROUND COLOR] (manual p.18): the next colour in the device's palette. The model
   * holds the palette, so the cycle is the model's own step; the panel's copy is only the
   * fallback for a model that does not hold it.
   */
  cycleDeviceColor() {
    if (typeof this.deck.cycleDeviceColor === 'function') {
      this.note(`[BACKGROUND COLOR]: ${this.deck.cycleDeviceColor()} — the device icon and the indicators (p.18)`);
      return this.deviceColor;
    }
    const index = this.deviceColors.indexOf(this.deviceColor);
    this.deviceColor = this.deviceColors[(index + 1) % this.deviceColors.length];
    return this.deviceColor;
  }

  /**
   * The unit's own connections and slots (manual p.17 rear panel, p.33 SD, p.34 USB): the
   * page names each one and why the rig has not got it, which is the honest answer for a
   * control that is a piece of hardware rather than a behaviour.
   */
  notePorts() {
    this.note(`UNIT PORTS: ${UNIT_PORTS.map((port) => `${port.name} — ${port.why} (p.${port.page})`).join('; ')}`);
  }

  /** Touching the overall waveform plays from that point and sliding moves the
   *  playback point (manual p.46); the enlarged waveform re-centres on it (p.22).
   *  With LINK CUE held on the mixer the same touch is Touch Cue instead (CDJ p.48,
   *  DJM p.31): the point plays in the headphones and the transport does not move. */
  needleTo(x) {
    const track = this.deck.track;
    if (!track) return;
    const ratio = clamp((x - LAYOUT.overview.x) / LAYOUT.overview.w, 0, 1);
    const seconds = ratio * track.duration;
    const monitored = this.onTouchCue ? this.onTouchCue(this.deck, seconds) : null;
    this.needleMonitoring = monitored !== null && monitored !== undefined;
    if (this.needleMonitoring) return;
    this.deck.touchWaveform(seconds);
  }

  // --------------------------------------------------------------- touch input

  regionAt(x, y) {
    for (let index = this.regions.length - 1; index >= 0; index -= 1) {
      const region = this.regions[index];
      if (this.inBox(x, y, region)) return region;
    }
    return null;
  }

  inBox(x, y, box) {
    return x >= box.x && x <= box.x + box.w && y >= box.y && y <= box.y + box.h;
  }

  /** Register a drawn control as a touch target. `hold` marks the ones whose
   *  release is an action too (Slip Beat Loop, manual p.64). */
  region(id, box, payload, { hold = false } = {}) {
    this.regions.push({ id, x: box.x, y: box.y, w: box.w, h: box.h, payload, hold });
    return box;
  }

  activateRegion(region) {
    if (region.hold) this.heldRegion = region;
    switch (region.id) {
      case 'back': this.back(); break;
      case 'top': this.topLevel(); break;
      case 'turn-left': this.selector.step(-1); break;
      case 'turn-right': this.selector.step(1); break;
      case 'row': this.touchRow(region.payload); break;
      case 'option': this.setUtilityOption(region.payload); break;
      case 'category': this.setUtilityCategory(region.payload); break;
      case 'screen': this.openScreen(region.payload); break;
      case 'grid': this.activateGrid(region.payload); break;
      case 'beatloop': this.beatLoopDown(region.payload); break;
      case 'jump': this.deck.beatJump(region.payload); break;
      case 'keyshift': this.deck.setKeyShift(region.payload === 'reset' ? 0 : this.deck.tempo.keyShift + region.payload); break;
      case 'preview': this.browsePreview = !this.browsePreview; break;
      // Touch Preview (manual p.40): touching a row's waveform monitors that track from
      // the touched point in the headphones without loading it; the release stops it.
      case 'previewwave': {
        const { entry, box } = region.payload;
        const fraction = clamp(((this.lastPointer ? this.lastPointer.x : box.x) - box.x) / box.w, 0, 1);
        this.previewTouching = true;
        if (this.onPreviewTouch) Promise.resolve(this.onPreviewTouch(entry, fraction)).catch(() => {});
        break;
      }
      case 'info': this.browseInfo = !this.browseInfo; break;
      // The browse screen's own font size (manual p.19 item 6).
      case 'fontsize': this.cycleBrowseFontSize(1); break;
      case 'search': this.focusSearch(); break;
      case 'clearsearch': this.runSearch(''); this.searchInput.value = ''; break;
      case 'bgcolor': this.cycleDeviceColor(); break;
      // The ports the manual prints that a page has not got (manual p.17, p.33, p.34).
      case 'ports': this.notePorts(); break;
      // [MY SETTINGS LOAD] on the [SOURCE] screen calls up the settings saved on the
      // storage device the screen is showing (manual p.18, p.81).
      case 'mysettingsload': this.loadMySettings(); break;
      // The library screens (manual p.37–45).
      case 'letter': this.jumpToLetter(region.payload); break;
      case 'alphabet-off': this.setAlphabet(false); break;
      case 'createplaylist': this.createPlaylistFromPanel(); break;
      case 'tagplaylist': this.createPlaylistFromTagList(); break;
      case 'deleteplaylist': this.deleteHighlightedPlaylist(); break;
      case 'addtoplaylist': this.addHighlightedToPlaylist(); break;
      case 'removealltagged': this.removeAllTagged(); break;
      // The Track Filter: the field (p.38) and the editing screen's controls (p.39). The
      // check boxes and the tabs are the editing screen's own, and [RESET] is a press and
      // hold, so its press only says so and its release is what resets.
      case 'filter': this.focusFilter(); break;
      case 'resetfilter': this.note('TRACK FILTER: HOLD [RESET] TO PUT THE CONDITIONS BACK TO THEIR DEFAULTS (p.39)'); break;
      case 'filtercheck': this.toggleFilterCondition(region.payload); break;
      case 'filtertab': this.setFilterTab(region.payload); break;
      // The History's deletion menu (p.41).
      case 'historydelete': this.confirmHistoryMenu(); break;
      case 'historyalldelete': this.confirmHistoryMenu(); break;
      case 'historymenuclose': this.closeHistoryMenu(); break;
      case 'filterbpm': this.nudgeFilterBpm(region.payload); break;
      case 'filterrange': this.setFilterRange(region.payload); break;
      case 'filterkey': this.cycleFilterKey(); break;
      case 'filterrating': this.cycleFilterValue('rating', FILTER_RATINGS); break;
      case 'filtercolor': this.cycleFilterValue('color', FILTER_COLORS); break;
      case 'filtertag': this.cycleFilterMyTag(); break;
      case 'filtertagmatch': this.toggleFilterMyTagMatch(); break;
      case 'masterplayer': this.filterFromMaster(); break;
      case 'shortcut': this.setShortcutValue(region.payload); break;
      default: break;
    }
  }

  /** The finger lifted off a held control. */
  releaseRegion(region) {
    if (region.id === 'beatloop') this.deck.slipBeatLoopUp();
    if (region.id === 'previewwave') {
      this.previewTouching = false;
      if (this.onPreviewRelease) this.onPreviewRelease();
    }
    // [RESET] on the Track Filter editing screen is the manual's press and hold (p.39).
    if (region.id === 'resetfilter') this.resetFilterConditions();
  }

  /**
   * [BEAT LOOP] on the Waveform screen (manual p.55, p.64): touching a number
   * starts a loop of that length, and with SLIP armed holding the number is Slip
   * Beat Loop — the loop plays for as long as it is held.
   */
  beatLoopDown(index) {
    const beats = AUTO_LOOP_BEATS[clamp(index, 0, AUTO_LOOP_BEATS.length - 1)];
    if (this.deck.slipEnabled && this.deck.playing) {
      this.deck.slipBeatLoopDown(beats);
      return;
    }
    this.startBeatLoop(index);
  }

  focusSearch() {
    this.searchInput.focus();
  }

  /** Touching an item highlights it and touching it again confirms it (p.25). */
  touchRow({ list, index }) {
    // The [SOURCE] screen's one device row opens the track list under it, which is
    // what pressing the selector does on the hardware (manual p.18, p.24).
    if (list === 'SOURCE') { this.selectorPress(); return; }
    // The deck's own lines: a touch moves the media list's cursor onto the row, and a
    // second touch loads it (manual p.24, p.25).
    if (['BROWSE', 'TAG_LIST', 'HISTORY', 'TRACK_FILTER'].includes(list)) {
      if (this.browseIndex() !== index) { this.setBrowseCursor(index); return; }
      this.confirmListRow();
      return;
    }
    // A bank row is a Hot Cue Bank, not a track (manual p.42): the first touch selects it —
    // which is what displays its Hot Cues — and the touch on the selected bank sets them on
    // the [HOT CUE] (A to H) buttons.
    if (list === 'HOT_CUE_BANK') {
      if ((this.cursor.HOT_CUE_BANK || 0) !== index) { this.cursor.HOT_CUE_BANK = index; return; }
      this.confirmHotCueBankRow();
      return;
    }
    if (list === 'UTILITY') {
      if (this.utilityCursor[1] !== index) { this.utilityCursor[1] = index; this.utilityLevel = 1; return; }
      this.utilityLevel = 2;
      this.utilityCursor[2] = 0;
      return;
    }
    // The list of playlists, which is the panel's own level: a touch highlights the
    // row, a second touch does what a press of the selector does on that screen
    // (manual p.44, p.45).
    if (list === 'PLAYLIST') {
      if (this.playlistLevel === 1) {
        if (this.browseIndex() !== index) { this.setBrowseCursor(index); return; }
        this.confirmPlaylistRow();
        return;
      }
      if (this.cursor.PLAYLIST !== index) { this.cursor.PLAYLIST = index; return; }
      this.confirmPlaylistRow();
      return;
    }
    if (list === 'SHORTCUT') {
      if ((this.shortcutCursor[0] || 0) !== index) { this.shortcutCursor[0] = index; this.shortcutLevel = 0; return; }
      this.activateShortcut();
      return;
    }
    if ((this.cursor[list] || 0) !== index) { this.cursor[list] = index; return; }
    this.confirmRow(list, index);
  }

  confirmRow(list, index) {
    if (list === 'BEAT_LOOP') { this.startBeatLoop(index); return; }
    if (list === 'BEAT_JUMP') { this.deck.setBeatJumpSize(BEAT_JUMP_SIZES[index]); return; }
  }

  // ------------------------------------------------------------------- holds

  /**
   * SEARCH (manual p.47): fast-forward and fast-reverse continue while the button
   * is held, and during pause the same buttons frame-search. The repeat runs from
   * the animation frame, so a dropped frame never leaves the deck winding.
   */
  searchDown(direction) {
    this.noteInteraction();
    this.searchHold = direction;
    this.searchHeldSince = performance.now();
    this.searchWound = false;
    this.frameAccumulator = 0;
  }

  searchUp() {
    const direction = this.searchHold;
    const wound = this.searchWound;
    this.searchHold = 0;
    this.searchWound = false;
    if (!direction || wound) return; // a hold already moved the deck
    // A tap is the model's own step for wherever the deck is: the two-bar search
    // while playing, one frame while paused (manual p.47), and a nudge of the loop
    // point while a loop is being trimmed (p.55).
    if (this.deck.loops.adjusting) this.deck.adjustLoopPoint(direction * LOOP_ADJUST_STEP);
    else this.deck.search(direction);
  }

  /** TRACK SEARCH (manual p.47): a press jumps, a press with the platter turning is
   *  Super Fast Track Search instead. */
  trackSearchDown(direction) {
    this.noteInteraction();
    this.trackSearchHold = direction;
    this.trackSearchWound = false;
  }

  trackSearchUp() {
    const direction = this.trackSearchHold;
    const wound = this.trackSearchWound;
    this.trackSearchHold = 0;
    this.trackSearchWound = false;
    if (!direction || wound) return;
    this.deck.trackSearch(direction);
  }

  /**
   * The [4 BEAT LOOP (1/2X)] and [8 BEAT LOOP (2X)] buttons (manual p.54, p.56): during
   * playback each starts a loop of its own length, and during loop playback the same button
   * halves or doubles the running one. The model picks between the two behaviours, so the
   * panel only presses the button.
   */
  beatLoopButton(beats) {
    this.noteInteraction();
    const resized = this.deck.loops.active;
    const result = beats === 4 ? this.deck.fourBeatLoopButton() : this.deck.eightBeatLoopButton();
    if (resized && result) this.note(`${beats === 4 ? '4 BEAT LOOP (1/2X)' : '8 BEAT LOOP (2X)'}: LOOP ${formatBeats(result.beats ?? Math.round((result.out - result.in) / this.deck.grid.beatSeconds * 100) / 100)} BEAT (p.56)`);
    return result;
  }

  /**
   * A [BEAT JUMP ◀︎] / [BEAT JUMP ▶︎] press (manual p.62): the playback point jumps by the
   * set number of beats, and with [CALL/DELETE] held the same button changes that number
   * instead. The model holds the rule; the panel only reports the hold.
   */
  beatJumpDown(direction) {
    this.noteInteraction();
    const size = this.deck.beatJumpButton(direction, { shift: this.callDeleteHeld });
    if (this.callDeleteHeld) this.note(`BEAT JUMP BEAT VALUE: ${formatBeats(this.deck.beatJumpState.beats)} (p.62, p.74)`);
    return size;
  }

  callMemory(direction) {
    this.noteInteraction();
    const at = this.deck.callMemoryButton(direction);
    if (at === null) {
      if (this.deck.loops.active) this.note('CUE/LOOP CALL: the loop cannot be resized any further (p.56)');
      else this.note('CUE/LOOP CALL: no saved point that way');
    }
    return at;
  }

  /**
   * [DELETE] (manual p.15, p.53, p.57): "Call up a saved cue point" — or a saved loop —
   * and "Press the [DELETE] button". The model removes the point the call-up stood on, so
   * the panel only reports what went.
   */
  deleteMemory() {
    this.noteInteraction();
    const at = this.deck.calledMemory === null ? this.deck.position : this.deck.calledMemory;
    const removed = this.deck.deleteMemoryCue();
    if (!removed) this.note('DELETE: no saved point was called up (p.53, p.57)');
    else this.note(`DELETE: saved point at ${formatPosition(at)} removed (p.53, p.57)`);
    return removed;
  }

  /**
   * A HOT CUE pad. CALL/DELETE held turns the press into DELETE (manual p.59);
   * otherwise the pad sets or recalls its cue, or calls it up in call-up mode
   * (p.58–60).
   */
  hotCuePadDown(index) {
    this.noteInteraction();
    this.padPressed = true;
    if (this.callDeleteHeld) {
      this.deck.clearHotCue(index);
      return 'delete';
    }
    return this.deck.hotCueDown(index);
  }

  callDeleteDown() {
    this.noteInteraction();
    this.callDeleteHeld = true;
    this.padPressed = false;
  }

  callDeleteUp() {
    this.callDeleteHeld = false;
    if (this.padPressed) { this.padPressed = false; return; } // the press deleted a pad
    this.callDeleteTap();
  }

  /**
   * CALL/DELETE is one button with two documented roles: it removes the called-up
   * saved cue point or loop (manual p.53, p.57) and it puts the Hot Cue buttons
   * into call-up mode (p.60). Which one it is depends on what is on the screen; the
   * state the model can answer is whether the playhead is standing on a saved point.
   */
  callDeleteTap() {
    const deck = this.deck;
    if (deck.cues.callMode) { deck.endHotCueCall(); return 'call-end'; }
    if (this.savedPointUnderPlayhead()) {
      deck.deleteMemoryCue();
      this.note('DELETE: saved point removed');
      return 'memory-delete';
    }
    if (deck.cues.values.some((value) => value !== null)) {
      deck.beginHotCueCall();
      return 'call-start';
    }
    return null;
  }

  savedPointUnderPlayhead() {
    const at = this.deck.position;
    return this.deck.cues.memory.some((entry) => Math.abs(entry.at - at) < 1e-3);
  }

  /** TIME MODE/AUTO CUE: press switches the clock, press and hold toggles Auto Cue
   *  (manual p.15, p.53). */
  timeModeUp() {
    const held = performance.now() - (this.timeModeHoldStart || 0);
    this.timeModeHoldStart = 0;
    this.noteInteraction();
    if (held >= HOLD_MS) {
      this.deck.toggleAutoCue();
      this.note(`AUTO CUE ${this.deck.autoCue ? 'ON' : 'OFF'}`);
      return;
    }
    this.deck.toggleTimeMode();
  }

  /**
   * MENU/UTILITY opens the utility screen and the same button closes it (p.73). On the
   * hardware a short press instead lists recently played tracks (p.36); the model
   * keeps no play history, so both press and hold open the utility screen rather than
   * a screen with nothing behind it.
   *
   * On the History screen the same button is that list's own menu rather than the utility
   * screen (manual p.41): "Select the History you want to delete in the History list and
   * press the [MENU/UTILITY] button. The deletion menu is displayed." Every other screen
   * keeps the button it has always had.
   */
  menuDown() {
    clearTimeout(this.menuTimer);
    this.menuHeld = false;
    this.menuTimer = setTimeout(() => { this.menuHeld = true; this.menuHold(); invalidate(); }, MENU_HOLD_MS);
  }

  menuUp() {
    clearTimeout(this.menuTimer); this.menuTimer = null;
    if (this.menuHeld) { this.menuHeld = false; return this.screen; }
    return this.menuShortPress();
  }

  /** Held: UTILITY opens (p.73); held again on UTILITY, it closes. */
  menuHold() {
    if (this.screen === 'UTILITY') { this.utilityLevel = 0; this.back(); }
    else this.openScreen('UTILITY');
    return this.screen;
  }

  /** Short press (p.36): recently played (HISTORY); on UTILITY it closes from any level;
   *  on HISTORY it is the list's own deletion menu (p.41). */
  menuShortPress() {
    if (this.screen === 'UTILITY') { this.utilityLevel = 0; this.back(); return this.screen; }
    if (this.screen === 'HISTORY') return this.historyMenuPress();
    this.openScreen('HISTORY');
    return this.screen;
  }

  utilityButtonPress() {
    if (this.screen === 'HISTORY') return this.historyMenuPress();
    // MENU/UTILITY closes the screen from any level (BACK is the one that steps up a level).
    if (this.screen === 'UTILITY') { this.utilityLevel = 0; this.back(); }
    else this.openScreen('UTILITY');
    return this.screen;
  }

  /** BACK: a press goes up one level, a press and hold jumps to the top (p.25). */
  backButtonUp() {
    const held = performance.now() - (this.backHoldStart || 0);
    this.backHoldStart = 0;
    if (held >= HOLD_MS) this.topLevel();
    else this.back();
  }

  // ---------------------------------------------------------------- utility

  utilityCategories() {
    return UTILITY_CATEGORIES.map((name, index) => ({ name, index }));
  }

  /** The DJ SETTING items (manual p.74–75), in the manual's order, with the value
   *  lists, the factory defaults it stars and the page each row is printed on. */
  utilityItems() {
    const deck = this.deck;
    return [
      {
        label: 'LOAD LOCK',
        page: 74,
        values: [...LOAD_LOCK_VALUES],
        current: this.loadLockOn ? 'LOCK' : 'UNLOCK',
        factory: 'UNLOCK',
        apply: (index) => this.setLoadLock(LOAD_LOCK_VALUES[index] === 'LOCK'),
      },
      {
        label: 'QUANTIZE BEAT VALUE',
        page: 74,
        values: QUANTIZE_BEATS.map(formatBeats),
        current: formatBeats(deck.quantizeBeats),
        factory: '1',
        apply: (index) => deck.setQuantizeBeats(QUANTIZE_BEATS[index]),
      },
      {
        label: 'BEAT JUMP BEAT VALUE',
        page: 74,
        values: BEAT_JUMP_SIZES.map(formatBeats),
        current: formatBeats(deck.beatJumpState.beats),
        factory: '16',
        apply: (index) => deck.setBeatJumpSize(BEAT_JUMP_SIZES[index]),
      },
      {
        label: 'HOT CUE AUTO LOAD',
        page: 74,
        values: [...HOT_CUE_AUTO_LOAD_VALUES],
        current: this.hotCueAutoLoad || 'OFF',
        factory: 'ON',
        apply: (index) => this.setHotCueAutoLoad(HOT_CUE_AUTO_LOAD_VALUES[index]),
      },
      {
        label: 'HOT CUE COLOR',
        page: 74,
        values: [...HOT_CUE_COLOR_SETTINGS],
        current: deck.cues.colorSetting,
        factory: 'OFF',
        apply: (index) => deck.cues.setColorSetting(HOT_CUE_COLOR_SETTINGS[index]),
      },
      {
        label: 'AUTO CUE LEVEL',
        page: 74,
        values: [...AUTO_CUE_LEVELS],
        current: deck.autoCueLevel,
        factory: 'MEMORY',
        apply: (index) => deck.setAutoCueLevel(AUTO_CUE_LEVELS[index]),
      },
      {
        label: 'VINYL SPEED ADJUST',
        page: 74,
        values: [...VINYL_SPEED_ADJUST_MODES],
        current: deck.playhead.vinylSpeedAdjustMode,
        factory: 'TOUCH',
        apply: (index) => deck.setVinylSpeedAdjustMode(VINYL_SPEED_ADJUST_MODES[index]),
      },
      {
        label: 'PLAY MODE',
        page: 75,
        values: [...PLAY_MODES],
        current: deck.playMode,
        factory: 'SINGLE',
        apply: (index) => deck.setPlayMode(PLAY_MODES[index]),
      },
    ];
  }

  /**
   * DISPLAY (LCD) (manual p.75), in the manual's order: LCD BRIGHTNESS, JOG LCD BRIGHTNESS,
   * LANGUAGE, SCREEN SAVER, TOUCH DISPLAY CALIBRATION. The two brightnesses and the screen
   * saver are the ones that change what this panel paints. LANGUAGE and TOUCH DISPLAY
   * CALIBRATION are printed with no value list at all — the manual says only "Sets the
   * display language" and describes the calibration as a touch of the [+] the screen draws —
   * so they are marked unsourced rather than handed a language and a factory the manual
   * never printed.
   */
  lcdItems() {
    // SCREEN SAVER is the one row here that is only half of what the manual describes: the
    // panel counts its five minutes without use with no track loaded, and does not count the
    // hundred minutes the manual also gives for pause, cue standby and the end of a track.
    const screenSaver = this.panelSettingItem('screenSaver', { screenSaver: 'ON' }, 75);
    screenSaver.note = 'starts after 5 minutes without use with no track loaded, or 100 minutes without use during pause, cue standby or at the end of a track; using the unit cancels it (p.75)';
    return [
      ...['lcdBrightness', 'jogLcdBrightness'].map((name) => this.panelSettingItem(name, {
        lcdBrightness: '3',
        jogLcdBrightness: '3',
      }, 75)),
      {
        label: 'LANGUAGE',
        page: 75,
        values: [...LANGUAGE_VALUES],
        current: this.language || 'ENGLISH',
        factory: 'ENGLISH',
        apply: (index) => this.setLanguage(LANGUAGE_VALUES[index]),
        note: 'sets the display language: ENGLISH or BAHASA INDONESIA, the languages of this app (the screen text and the help follow it; button names printed on the hardware stay as printed) (p.75)',
      },
      screenSaver,
      this.unmodelledItem('TOUCH DISPLAY CALIBRATION', [], null, 'the manual prints no value list for it: it is the calibration the screen runs when the [+] it draws is touched (p.75), and a browser tab has no calibration grid', 75),
    ];
  }

  /**
   * DISPLAY (INDICATOR) (manual p.76), in the manual's order: SLIP FLASHING, ON AIR DISPLAY,
   * JOG RING BRIGHTNESS, JOG RING INDICATOR. The slip blink and the jog ring change what the
   * panel draws; ON AIR DISPLAY reports to a PRO DJ LINK mixer, which is a network this rig
   * has not got.
   */
  indicatorItems() {
    return [
      this.panelSettingItem('slipFlashing', { slipFlashing: 'ON' }, 76),
      this.panelSettingItem('onAirDisplay', { onAirDisplay: 'ON' }, 76),
      this.panelSettingItem('jogRingBrightness', { jogRingBrightness: '2' }, 76),
      this.panelSettingItem('jogRingIndicator', { jogRingIndicator: 'ON' }, 76),
    ];
  }

  /**
   * PRO DJ LINK (manual p.76): the player number, the duplication target and the MIDI
   * channel. All three are settings the unit holds and the panel writes into the deck,
   * which is what makes them more than a list of the manual's values: PLAYER No. is what
   * the display calls the player, DUPLICATION names the players a copy of these settings
   * goes to, and MIDI CHANNEL is the channel the unit would send on. The rig has no
   * PRO DJ LINK network, so a duplication only reaches the rig's other deck; the MIDI
   * channel is the channel this player's own MIDI output sends on (src/core/midi.js
   * PlayerMidi), in CONTROL MODE (pp.71, 72).
   */
  proDjLinkItems() {
    return [
      {
        label: 'PLAYER No.',
        page: 76,
        values: [...PLAYER_NUMBERS],
        current: this.playerNumber(),
        factory: 'AUTO',
        apply: (index) => this.setPlayerNumber(PLAYER_NUMBERS[index]),
        note: 'the number the display calls this player; the manual also holds it fixed while a storage device is connected, and the rig\'s device is always connected (p.76)',
      },
      {
        label: 'DUPLICATION',
        page: 76,
        values: [...DUPLICATION_TARGETS],
        current: this.duplication(),
        factory: 'ALL',
        apply: (index) => this.setDuplication(DUPLICATION_TARGETS[index]),
        note: 'copies the daggered settings to the other player in the rig; refused on a player that is playing (p.76)',
      },
      {
        label: 'MIDI CHANNEL',
        page: 76,
        values: [...MIDI_CHANNELS],
        current: this.midiChannel(),
        factory: '1',
        apply: (index) => this.setMidiChannel(MIDI_CHANNELS[index]),
        note: 'the channel this player\'s own MIDI output sends on, in CONTROL MODE (p.76, pp.71, 72), and the channel the classic MIDI mapping listens on for this deck',
      },
      {
        label: 'LINK (BROWSER)',
        page: 76,
        values: ['OFF', 'TABS', 'MY DEVICES'],
        current: this.onLinkState ? this.onLinkState() : 'OFF',
        factory: 'OFF',
        apply: (index) => { const v = ['OFF', 'TABS', 'MY DEVICES'][index]; const s = this.onLinkSet ? this.onLinkSet(v) : null; this.note(s ? `LINK: ${s}` : 'LINK: not available'); return v; },
        note: 'browser stand-in for the LINK port (p.17, p.76): TABS links tabs on this computer, MY DEVICES your other signed-in devices through the M3DS AI relay; there is no Ethernet PRO DJ LINK in a browser',
      },
      {
        label: 'MIDI MAP (EXTRA)',
        page: 71,
        values: ['OFF', 'ON'],
        current: this.onMidiMapState && this.onMidiMapState() ? 'ON' : 'OFF',
        factory: 'OFF',
        apply: (index) => { if (this.onMidiMapSet) this.onMidiMapSet(index === 1); this.note(index === 1 ? 'MIDI MAP ON: CLICK A CONTROL, MOVE ONE ON YOUR CONTROLLER (Esc leaves)' : 'MIDI MAP OFF'); return index; },
        note: 'CONTROL MODE (pp.71-72) is a USB MIDI/HID link to DJ software; in a browser the nearest is a MIDI controller driving this rig through MIDI MAP. HID needs the hardware',
      },
    ];
  }

  /**
   * INFO (manual p.77): read only, and showing what this rig can truthfully report about
   * itself. The model names the four rows and says for each one what it can answer and
   * what it cannot — a page has no firmware version, no PRO DJ LINK address, no hardware
   * serial and no firmware licence — so the screen reads like the unit's without
   * inventing a number for it.
   */
  infoItems() {
    const rows = typeof this.deck.unitInfoRows === 'function' ? this.deck.unitInfoRows() : [];
    if (rows.length === 0) return [this.unmodelledItem('INFO', ['--'], null, 'the model holds no unit information', 77)];
    return rows.map((row) => row.label === 'LICENSE' ? {
      label: row.label,
      page: 77,
      values: [row.value],
      current: row.value,
      factory: null,
      readOnly: true,
      note: 'opens the licence text (p.77)',
      apply: () => { window.open('/LICENSE', '_blank', 'noopener'); },
    } : ({
      label: row.label,
      page: 77,
      values: [row.value],
      current: row.value,
      // The manual prints no value list and no factory for INFO: it is four read-only rows.
      factory: null,
      readOnly: true,
      note: row.note,
      apply: () => this.note(`${row.label}: ${row.note} (p.77)`),
    }));
  }

  /**
   * An item the manual documents that this rig cannot honour (manual p.75–77). It is
   * listed with the values the manual prints, or with none when the manual prints none, and
   * choosing a value says why it cannot apply rather than pretending to have applied it.
   * `factory` is the manual's starred value or null: a row the manual stars no factory for
   * is left unstarred rather than being given one the manual never printed.
   */
  unmodelledItem(label, values, factory, why, page) {
    return {
      label,
      page,
      values: [...values],
      current: factory || '--',
      factory,
      readOnly: true,
      unsourced: values.length === 0,
      apply: () => this.note(`${label}: ${why}`),
    };
  }

  /** LANGUAGE (p.75): the panel's language, handed to the app so the help follows it. */
  setLanguage(value) {
    if (!LANGUAGE_VALUES.includes(value)) return this.language;
    this.language = value;
    if (this.onLanguage) this.onLanguage(value === 'BAHASA INDONESIA' ? 'id' : 'en');
    return this.language;
  }

  /** HISTORY NAME (p.77): up to 32 characters; a new name restarts the list number at 001. */
  editHistoryName(name = null) {
    let value = name;
    if (value === null && typeof window !== 'undefined' && typeof window.prompt === 'function') {
      value = window.prompt('HISTORY NAME (up to 32 characters)', this.historyName || 'HISTORY');
    }
    if (value === null || value === undefined) return this.historyName;
    const clean = String(value).replace(/[^\x20-\x7e]/g, '').trim().slice(0, HISTORY_NAME_MAX);
    if (!clean) return this.historyName;
    if (clean !== this.historyName) this.historyNumber = 1;
    this.historyName = clean;
    this.note(`HISTORY NAME: ${this.historyLabel()}`);
    return this.historyName;
  }

  historyLabel() {
    return `${this.historyName || 'HISTORY'} ${String(this.historyNumber || 1).padStart(3, '0')}`;
  }

  /** One utility row for a setting the panel holds itself. */
  panelSettingItem(name, factories, page) {
    return {
      label: PANEL_SETTING_LABELS[name],
      page,
      values: [...PANEL_SETTINGS[name]],
      current: this[name],
      factory: factories[name],
      apply: (index) => { this[name] = PANEL_SETTINGS[name][index]; },
    };
  }

  /**
   * Step one of the display settings the panel holds, from a control of its own
   * (manual p.75, p.76). The value list is the manual's; `wrap` is for the settings
   * the hardware cycles through, and the brightnesses clamp instead.
   */
  stepPanelSetting(name, direction = 1, { wrap = true } = {}) {
    const values = PANEL_SETTINGS[name];
    if (!values) return null;
    const index = Math.max(0, values.indexOf(this[name]));
    const next = wrap
      ? (index + direction + values.length) % values.length
      : clamp(index + direction, 0, values.length - 1);
    this[name] = values[next];
    this.note(`${PANEL_SETTING_LABELS[name]}: ${next} (p.75)`);
    return next;
  }

  /** LOAD LOCK from a control of its own (manual p.74): the switch, and the value
   *  list the utility screen shows. */
  cycleLoadLock() {
    const next = !this.loadLockOn;
    this.setLoadLock(next);
    this.note(`LOAD LOCK: ${this.loadLockOn ? 'LOCK' : 'UNLOCK'} (p.74)`);
    return this.loadLockOn;
  }

  /** HOT CUE AUTO LOAD cycled through the manual's three values (manual p.74). */
  cycleHotCueAutoLoad() {
    const current = this.hotCueAutoLoad || 'OFF';
    const index = Math.max(0, HOT_CUE_AUTO_LOAD_VALUES.indexOf(current));
    const next = HOT_CUE_AUTO_LOAD_VALUES[(index + 1) % HOT_CUE_AUTO_LOAD_VALUES.length];
    this.setHotCueAutoLoad(next);
    this.note(`HOT CUE AUTO LOAD: ${this.hotCueAutoLoad || next} (p.74)`);
    return this.hotCueAutoLoad || next;
  }

  /** [CREATE PLAYLIST] from the keyboard: on the Tag List screen it converts the
   *  list, anywhere else it builds a playlist on the PLAYLIST screen (p.44, p.45). */
  createPlaylistHere() {
    if (this.screen === 'TAG_LIST') return this.createPlaylistFromTagList();
    this.openScreen('PLAYLIST');
    return this.createPlaylistFromPanel();
  }

  /**
   * SYSTEM (manual p.77): AUTO STANDBY and DEFAULT are live, and OUTPUT ATT. and HISTORY
   * NAME are the unit's output stage and storage, which a page has not got — OUTPUT ATT. is
   * listed with the manual's values and marked read only, and HISTORY NAME, which the manual
   * gives a rule for and no value list, is marked unsourced. [DEFAULT] is the manual's own
   * action rather than a setting with values: it "restores the settings marked with † in this
   * table to the factory settings" and "is not available during playback", so it carries no
   * value list and no factory of its own.
   */
  systemItems() {
    return [
      {
        label: 'AUTO STANDBY',
        page: 77,
        values: [...AUTO_STANDBY_SETTINGS],
        current: this.autoStandby(),
        factory: 'ON',
        apply: (index) => this.setAutoStandby(AUTO_STANDBY_SETTINGS[index]),
        note: 'the deck counts four hours without use with nothing loaded; a page cannot switch the machine off, and the manual\'s other conditions belong to a physical unit (p.77, p.78)',
      },
      {
        label: 'OUTPUT ATT.',
        page: 77,
        values: [...OUTPUT_ATT_VALUES],
        current: OUTPUT_ATT_VALUES[OUTPUT_ATT_VALUES.indexOf(`${this.deck.outputAttDb === 0 ? '0' : '−' + Math.abs(this.deck.outputAttDb || 0)}dB`)] || '0dB',
        factory: '0dB',
        apply: (index) => { this.deck.outputAttDb = -Number(OUTPUT_ATT_VALUES[index].replace(/[^\d]/g, '')); this.note(`OUTPUT ATT. ${OUTPUT_ATT_VALUES[index]}`); },
        note: 'attenuates this player\'s output into the mixer; the manual\'s "invalid when DJ software is in use" is not modelled (p.77)',
      },
      {
        label: 'HISTORY NAME',
        page: 77,
        values: [],
        current: this.historyName || 'HISTORY',
        factory: null,
        action: true,
        apply: () => this.editHistoryName(),
        note: 'up to 32 characters; changing it resets the number after the name to 001 (p.77)',
      },
      {
        label: 'DEFAULT',
        page: 77,
        values: [],
        current: 'RESTORE',
        factory: null,
        action: true,
        apply: () => this.restoreUtilityDefaults(),
        note: 'the manual prints no setting values for [DEFAULT]: it restores the daggered rows to their factory settings, and it is not available during playback (p.77)',
      },
    ];
  }

  /**
   * The rows of one category, each carrying the manual's dagger column (p.74–76) so the
   * screen can draw which rows [DUPLICATION] copies and My Settings save, and so [DEFAULT]
   * knows which rows are its own to restore.
   */
  utilityItemsFor(category) {
    let items;
    switch (category) {
      case 0: items = this.utilityItems(); break;
      case 1: items = this.lcdItems(); break;
      case 2: items = this.indicatorItems(); break;
      case 3: items = this.proDjLinkItems(); break;
      case 4: items = this.systemItems(); break;
      case 5: items = this.infoItems(); break;
      default: return [];
    }
    return items.map((item) => ({ ...item, dagger: daggered(item.label) }));
  }

  /**
   * [DEFAULT] (manual p.77): "Restores the settings marked with † in this table to the
   * factory settings", and "This function is not available during playback". The daggered
   * rows are the whole of its scope — the eight of DJ SETTING, the two brightnesses and the
   * five display settings this panel paints — so the PRO DJ LINK rows, AUTO STANDBY, SCREEN
   * SAVER and the read-only rows are left where they stand, which is the manual's own scope
   * for it rather than every row the screen happens to hold.
   */
  restoreUtilityDefaults() {
    if (this.deck.playing) {
      this.note('DEFAULT: NOT AVAILABLE DURING PLAYBACK (p.77)');
      return false;
    }
    let restored = 0;
    for (let category = 0; category < UTILITY_CATEGORIES.length; category += 1) {
      for (const item of this.utilityItemsFor(category)) {
        if (!item.dagger || item.readOnly || item.values.length === 0) continue;
        const index = item.values.indexOf(item.factory);
        if (index >= 0) { item.apply(index); restored += 1; }
      }
    }
    this.note(`DEFAULT: SETTINGS RESTORED (p.77) — ${restored} OF ${UTILITY_DAGGER_ITEMS.length} DAGGERED ROWS`);
    return true;
  }

  // ---------------------------------------------------------------- shortcut

  /**
   * The shortcut screen's settings (manual p.80): the player settings, the device
   * settings and My Settings. Everything the panel or the model can answer is live;
   * [LOAD] and [SAVE] under MY SETTINGS need the storage device the rig has not got
   * (p.81), so they are drawn dim and say so.
   */
  shortcutItems() {
    const deck = this.deck;
    return [
      {
        label: 'WAVEFORM/PHASE METER',
        section: 'PLAYER SETTINGS',
        values: ['PHASE METER', 'WAVEFORM'],
        current: this.meterMode === 'PHASE' ? 'PHASE METER' : 'WAVEFORM',
        factory: 'WAVEFORM',
        apply: (index) => { this.meterMode = index === 0 ? 'PHASE' : 'WAVEFORM'; },
      },
      {
        label: 'HOT CUE AUTO LOAD',
        values: [...HOT_CUE_AUTO_LOAD_VALUES],
        current: this.hotCueAutoLoad || 'OFF',
        factory: 'ON',
        apply: (index) => this.setHotCueAutoLoad(HOT_CUE_AUTO_LOAD_VALUES[index]),
      },
      {
        label: 'LCD BRIGHTNESS',
        values: [...LCD_BRIGHTNESS_VALUES],
        current: this.lcdBrightness,
        factory: '3',
        apply: (index) => { this.lcdBrightness = LCD_BRIGHTNESS_VALUES[index]; },
      },
      {
        label: 'JOG LCD BRIGHTNESS',
        values: [...LCD_BRIGHTNESS_VALUES],
        current: this.jogLcdBrightness,
        factory: '3',
        apply: (index) => { this.jogLcdBrightness = LCD_BRIGHTNESS_VALUES[index]; },
      },
      {
        label: 'QUANTIZE BEAT VALUE',
        values: QUANTIZE_BEATS.map(formatBeats),
        current: formatBeats(deck.quantizeBeats),
        factory: '1',
        apply: (index) => deck.setQuantizeBeats(QUANTIZE_BEATS[index]),
      },
      {
        label: 'BEAT JUMP BEAT VALUE',
        values: BEAT_JUMP_SIZES.map(formatBeats),
        current: formatBeats(deck.beatJumpState.beats),
        factory: '16',
        apply: (index) => deck.setBeatJumpSize(BEAT_JUMP_SIZES[index]),
      },
      {
        label: 'WAVEFORM COLOR',
        section: 'DEVICE SETTINGS',
        values: [...WAVEFORM_COLOR_VALUES],
        current: this.waveColor,
        factory: 'BLUE',
        apply: (index) => { this.waveColor = WAVEFORM_COLOR_VALUES[index]; },
        note: 'the panel draws 3 BAND until this is changed',
      },
      {
        label: 'WAVEFORM CURRENT POSITION',
        values: [...WAVEFORM_POSITION_VALUES],
        current: this.wavePosition,
        factory: 'CENTER',
        apply: (index) => { this.wavePosition = WAVEFORM_POSITION_VALUES[index]; },
      },
      {
        label: 'MY SETTINGS LOAD',
        section: 'MY SETTINGS',
        page: 80,
        values: ['LOAD'],
        current: 'LOAD',
        // The manual prints no factory for [LOAD] and [SAVE]: they are the two actions of the
        // screen's My Settings section, not settings with value lists (p.80).
        factory: null,
        apply: () => this.loadMySettings(),
        note: 'refused while a track is playing (p.82)',
      },
      {
        label: 'MY SETTINGS SAVE',
        section: 'MY SETTINGS',
        page: 80,
        values: ['SAVE'],
        current: 'SAVE',
        factory: null,
        apply: () => this.saveMySettings(),
        note: 'writes to this page\'s own storage (p.81)',
      },
    ];
  }

  /**
   * The display settings this panel holds (manual p.75, p.76, p.80). They change what is
   * painted and nothing musical, so they sit in the panel rather than in the deck; the whole
   * block is what a caller moves around, and `savedDisplaySettings` is the part a My Settings
   * file carries.
   */
  displaySettings() {
    return {
      meterMode: this.meterMode,
      waveColor: this.waveColor,
      wavePosition: this.wavePosition,
      lcdBrightness: this.lcdBrightness,
      jogLcdBrightness: this.jogLcdBrightness,
      screenSaver: this.screenSaver,
      slipFlashing: this.slipFlashing,
      jogRingBrightness: this.jogRingBrightness,
      jogRingIndicator: this.jogRingIndicator,
    };
  }

  /**
   * The display settings a My Settings file carries (manual p.81): this panel's rows that
   * carry the manual's dagger — LCD BRIGHTNESS, JOG LCD BRIGHTNESS, SLIP FLASHING, JOG RING
   * BRIGHTNESS and JOG RING INDICATOR — plus the phase meter, which is one of the settings
   * the manual lists as saved beside the daggered ones. SCREEN SAVER (p.75) and the SHORTCUT
   * screen's WAVEFORM COLOR and WAVEFORM CURRENT POSITION (p.80) carry no dagger and are not
   * on that list, so they are this page's own and stay behind when the unit's settings are
   * saved or called back.
   */
  savedDisplaySettings() {
    const held = this.displaySettings();
    const saved = { meterMode: held.meterMode };
    for (const name of Object.keys(PANEL_SETTINGS)) {
      if (daggered(PANEL_SETTING_LABELS[name])) saved[name] = held[name];
    }
    return saved;
  }

  /** Put a saved block of display settings back, through the manual's own value lists. */
  applyDisplaySettings(display = {}) {
    const held = display && typeof display === 'object' ? display : {};
    for (const name of Object.keys(PANEL_SETTINGS)) {
      if (PANEL_SETTINGS[name].includes(held[name])) this[name] = held[name];
    }
    if (held.meterMode === 'PHASE' || held.meterMode === 'WAVEFORM') this.meterMode = held.meterMode;
    if (WAVEFORM_COLOR_VALUES.includes(held.waveColor)) this.waveColor = held.waveColor;
    if (WAVEFORM_POSITION_VALUES.includes(held.wavePosition)) this.wavePosition = held.wavePosition;
    return this.displaySettings();
  }

  /**
   * [SAVE] under MY SETTINGS (manual p.81): the utility settings the manual marks with a
   * dagger and the playback settings it lists beside them, plus the display settings this
   * panel holds that carry the dagger. On the hardware the file goes to the storage device
   * chosen on the [SOURCE] screen; here it goes to the store the deck was handed, which is
   * the page's own storage.
   */
  saveMySettings() {
    const deck = this.deck;
    if (typeof deck.saveSettings !== 'function') { this.note('MY SETTINGS: not modelled (p.81)'); return false; }
    const saved = deck.saveSettings({ display: this.savedDisplaySettings() });
    this.note(saved ? 'MY SETTINGS SAVED (p.81)' : 'MY SETTINGS: THE STORE REFUSED THE WRITE (p.81)');
    return saved;
  }

  /**
   * [LOAD] under MY SETTINGS (manual p.82): "You cannot load the settings while a track
   * is playing", which the deck itself refuses, so the panel only has to say why nothing
   * came back. The display settings the panel saved travel back with the unit's.
   */
  loadMySettings() {
    const deck = this.deck;
    if (typeof deck.loadSettings !== 'function') { this.note('MY SETTINGS: not modelled (p.82)'); return null; }
    const snapshot = deck.loadSettings();
    if (!snapshot) {
      this.note(deck.playing ? 'MY SETTINGS: NOT AVAILABLE DURING PLAYBACK (p.82)' : 'MY SETTINGS: NOTHING SAVED (p.82)');
      return null;
    }
    this.applyDisplaySettings(snapshot.display);
    this.note('MY SETTINGS LOADED (p.82)');
    return snapshot;
  }

  // ---------------------------------------------------- the unit's own settings
  //
  // PRO DJ LINK and SYSTEM (manual p.76, p.77). The deck holds the values and their
  // lists; the panel writes them and says what each one does in the rig, so a row that
  // cannot reach a network says so rather than pretending to have reached one.

  /** PLAYER No. (manual p.76) as the deck holds it. */
  playerNumber() {
    return typeof this.deck.playerNumber === 'string' ? this.deck.playerNumber : 'AUTO';
  }

  /** DUPLICATION (manual p.76) as the deck holds it. */
  duplication() {
    return typeof this.deck.duplication === 'string' ? this.deck.duplication : 'ALL';
  }

  /** MIDI CHANNEL (manual p.76) as the deck holds it. */
  midiChannel() {
    return typeof this.deck.midiChannel === 'string' ? this.deck.midiChannel : '1';
  }

  /** AUTO STANDBY (manual p.77) as the deck holds it. */
  autoStandby() {
    return typeof this.deck.autoStandby === 'string' ? this.deck.autoStandby : 'ON';
  }

  setPlayerNumber(value) {
    if (typeof this.deck.setPlayerNumber !== 'function') { this.note('PLAYER No.: not modelled'); return null; }
    this.deck.setPlayerNumber(value);
    this.note(`PLAYER No.: ${this.playerNumber()} — the display shows PLAYER ${this.deck.playerLabel || this.deck.id} (p.76)`);
    return this.playerNumber();
  }

  /**
   * DUPLICATION (manual p.76): the setting names the players the copy is aimed at, and the
   * copy itself is what the setting is for. The rig's players are its two decks, so the
   * app hands the deck a copy reaches to `onDuplicate`; the manual refuses the copy on a
   * player that is playing, which is what the deck reports back as false.
   */
  setDuplication(value) {
    if (typeof this.deck.setDuplication !== 'function') { this.note('DUPLICATION: not modelled'); return null; }
    this.deck.setDuplication(value);
    const copied = this.onDuplicate ? this.onDuplicate(this.deck, value) : null;
    if (copied === 'REFUSED') this.note('DUPLICATION: NOT AVAILABLE WHILE A PLAYER IS PLAYING (p.76)');
    else this.note(copied ? `DUPLICATION: SETTINGS COPIED TO ${copied} (p.76)` : `DUPLICATION: ${this.duplication()} — NO PLAYER ANSWERED (p.76)`);
    return this.duplication();
  }

  setMidiChannel(value) {
    if (typeof this.deck.setMidiChannel !== 'function') { this.note('MIDI CHANNEL: not modelled'); return null; }
    this.deck.setMidiChannel(value);
    this.note(`MIDI CHANNEL: ${this.midiChannel()} — the channel this player's MIDI output sends on (p.76)`);
    return this.midiChannel();
  }

  setAutoStandby(value) {
    if (typeof this.deck.setAutoStandby !== 'function') { this.note('AUTO STANDBY: not modelled'); return null; }
    this.deck.setAutoStandby(value);
    this.note(`AUTO STANDBY: ${this.autoStandby()} — four hours without use, with nothing loaded (p.77, p.78)`);
    return this.autoStandby();
  }

  turnShortcut(direction) {
    const items = this.shortcutItems();
    if (items.length === 0) return;
    if (this.shortcutLevel === 0) {
      this.shortcutCursor[0] = (this.shortcutCursor[0] + direction + items.length) % items.length;
      return;
    }
    const item = items[this.shortcutCursor[0]];
    if (!item) return;
    const count = item.values.length;
    this.shortcutCursor[1] = (this.shortcutCursor[1] + direction + count) % count;
    item.apply(this.shortcutCursor[1]);
  }

  activateShortcut() {
    const items = this.shortcutItems();
    const item = items[this.shortcutCursor[0]];
    if (!item) return null;
    if (this.shortcutLevel === 0) {
      this.shortcutLevel = 1;
      this.shortcutCursor[1] = Math.max(0, item.values.indexOf(item.current));
      return item.label;
    }
    this.shortcutLevel = 0;
    return item.label;
  }

  setShortcutValue({ item: index, option }) {
    const items = this.shortcutItems();
    const item = items[index];
    if (!item) return;
    this.shortcutCursor[0] = index;
    this.shortcutCursor[1] = clamp(option, 0, item.values.length - 1);
    this.shortcutLevel = 1;
    item.apply(this.shortcutCursor[1]);
  }

  turnUtility(direction) {
    if (this.utilityLevel === 0) {
      // The category list's cursor is utilityCursor[0] (what is drawn and what a press
      // opens, p.73); turning used to move an unused cursor, so the selector did nothing here.
      const n = UTILITY_CATEGORIES.length;
      this.utilityCursor[0] = (this.utilityCursor[0] + direction + n) % n;
      return;
    }
    const items = this.utilityItemsFor(this.utilityCursor[0]);
    if (this.utilityLevel === 1) {
      this.utilityCursor[1] = items.length > 0 ? (this.utilityCursor[1] + direction + items.length) % items.length : 0;
      return;
    }
    // An open item: turning the selector changes its value, the way the shortcut
    // screen's items work (manual p.80).
    const item = items[this.utilityCursor[1]];
    if (!item) return;
    const count = item.values.length;
    // An item the manual prints no values for has nothing to turn through; it is an action,
    // and pressing it is what runs it (p.75, p.77).
    if (count === 0) return;
    this.utilityCursor[2] = (this.utilityCursor[2] + direction + count) % count;
    item.apply(this.utilityCursor[2]);
  }

  setUtilityCategory(index) {
    this.utilityCursor[0] = clamp(index, 0, UTILITY_CATEGORIES.length - 1);
    this.utilityLevel = 1;
    this.utilityCursor[1] = 0;
  }

  activateUtility() {
    if (this.utilityLevel === 0) { this.utilityLevel = 1; this.utilityCursor[1] = 0; return; }
    if (this.utilityLevel === 1) {
      const items = this.utilityItemsFor(this.utilityCursor[0]);
      const item = items[this.utilityCursor[1]];
      if (!item) return;
      // [DEFAULT] and the INFO rows carry no value list in the manual (p.77): pressing one is
      // the whole of what it does, so it runs and the screen stays on the item's own level.
      if (item.values.length === 0) { item.apply(0); return item.label; }
      this.utilityLevel = 2;
      this.utilityCursor[2] = Math.max(0, item.values.indexOf(item.current));
      return;
    }
    this.utilityLevel = 1; // an option is chosen by turning; ENTER returns
  }

  setUtilityOption({ item: itemIndex, option }) {
    const items = this.utilityItemsFor(this.utilityCursor[0]);
    const item = items[itemIndex];
    if (!item) return;
    this.utilityCursor[1] = itemIndex;
    if (item.values.length === 0) { item.apply(0); return; }
    this.utilityCursor[2] = clamp(option, 0, item.values.length - 1);
    this.utilityLevel = 2;
    item.apply(this.utilityCursor[2]);
  }

  // ------------------------------------------------------------------ clock

  /**
   * One animation frame. `dt` drives the two hold behaviours the model does not
   * clock itself: SEARCH winding and the ten-second loop-adjust timeout.
   */
  /**
   * The frame's reads of the layout, taken before any panel writes to the DOM
   * (`src/ui/app.js` `frame` calls every panel's `measureLayout` first). A size read
   * after a class or style change forces the browser to lay the page out there
   * and then, once per read, so reads are batched ahead of all the writes.
   */
  measureLayout() {
    this.displayRect = this.display.getBoundingClientRect();
    this.jogRect = this.jog.getBoundingClientRect();
  }

  render(dt = 0) {
    const step = Number.isFinite(dt) ? dt : 0;
    this.advanceHolds(step);
    const now = performance.now();
    const display = this.fitCanvas(this.display, SCREEN_W, SCREEN_H, this.displayRect);
    const jog = this.fitJog();
    this.displayScale = display.scale;
    this.jogScale = jog.scale;
    if (this.displayGate.shouldDraw(this.displayKey(now), now, { visible: onScreen(this.displayRect), resized: display.resized })) this.drawDisplay();
    if (jog.resized || this.jogSpinPixels !== this.jogSpin.width) {
      this.drawJogSpin();
      this.jogSpinPixels = this.jogSpin.width;
    }
    if (this.jogGate.shouldDraw(this.jogKey(now), now, { visible: onScreen(this.jogRect), resized: jog.resized })) this.drawJog();
    this.turnJog();
    this.syncControls();
  }

  /** Size the jog's three canvases together: they are one picture in three layers. */
  fitJog() {
    const fit = this.fitCanvas(this.jog, JOG_SIZE, JOG_SIZE, this.jogRect);
    for (const layer of [this.jogSpin, this.jogFace]) {
      if (layer.width !== this.jog.width || layer.height !== this.jog.height) {
        layer.width = this.jog.width;
        layer.height = this.jog.height;
        fit.resized = true;
      }
    }
    return fit;
  }

  /**
   * Turn the platter: the dimpled rim and the playback point's notch follow the
   * playback point (p.26), or the hand during a scratch. The turning layer was drawn
   * once (`drawJogSpin`) and is turned by its CSS transform, which the browser's
   * compositor applies without repainting anything — a playing jog costs no canvas
   * work at all.
   */
  turnJog() {
    const deck = this.deck;
    if (!deck.playhead.scratching) {
      this.jogAngle = (deck.position / PLATTER_SECONDS_PER_TURN) * Math.PI * 2 * deck.direction;
    }
    const degrees = ((this.jogAngle * 180) / Math.PI) % 360;
    setStyle(this.jogSpin, 'transform', `rotate(${degrees.toFixed(2)}deg)`);
  }

  /**
   * What the screen draws that can change with nobody touching the rig: the playback
   * point (and the tempo and BPM it plays at), the master's phase under the phase
   * meter, a track arriving from a load, a set being read, a refusal's line running
   * out, the screen saver. Everything else on it is moved by a control, and a control
   * bumps the input epoch the gate adds (src/ui/redraw.js).
   */
  displayKey(now) {
    const deck = this.deck;
    const master = this.getMasterDeck ? this.getMasterDeck() : null;
    const ingest = deck.ingest;
    const message = this.message && now < this.messageUntil ? this.message : '';
    const idleFor = now - this.lastInteraction;
    const saver = this.screenSaver === 'ON' && ((!deck.track && idleFor >= SCREEN_SAVER_MS) || (deck.track && !deck.playing && idleFor >= SCREEN_SAVER_LOADED_MS));
    return `${deck.position}|${deck.playing}|${deck.bpm}|${deck.track ? deck.track.pcmId || deck.track.name : ''}|`
      + `${this.meterMode === 'PHASE' && master && master !== deck ? master.position : ''}|`
      + `${ingest ? `${ingest.state}:${ingest.read}` : ''}|${deck.media && deck.media.entries ? deck.media.entries.length : 0}|${message}|${saver}`;
  }

  /** What the jog's fixed layers draw that can change on its own: the last thirty
   *  seconds' blink, a track arriving, the cue point it marks and the legends' states.
   *  The platter's turn is not here: that is the turning layer's transform (`turnJog`). */
  jogKey(now) {
    const deck = this.deck;
    const warn = this.jogRingIndicator === 'ON' && Boolean(deck.track) && deck.remaining <= JOG_RING_WARN_SECONDS;
    const cueAt = deck.loops.active && deck.loops.in !== null ? deck.loops.in : deck.cuePoint;
    return `${warn ? Math.floor(now / 400) % 2 : '-'}|${deck.track ? deck.track.pcmId || deck.track.name : ''}|${cueAt}|${deck.direction}|`
      + `${deck.slipEnabled}|${deck.jogMode}|${deck.master}|${deck.sync}`;
  }

  /**
   * Size a canvas's bitmap to what it measures on the screen at the render pixel ratio,
   * and return the scale from its design space into that bitmap. The measure is the
   * drawn size — after the face's zoom, the rig's fit and a pinch — so a phone paints a
   * phone-sized bitmap and a pinch sharpens it. The ratio is the device's, or coarser
   * while the machine cannot keep up (`renderRatio`, src/ui/quality.js). The long side
   * of the bounding box is the design width's side whether or not the shell is turned.
   */
  fitCanvas(canvas, width, height, rect = canvas.getBoundingClientRect()) {
    const drawn = width >= height ? Math.max(rect.width, rect.height) : Math.min(rect.width, rect.height);
    const ratio = renderRatio();
    const pixelWidth = clamp(Math.round((drawn || width) * ratio), 64, 2 * width);
    const pixelHeight = Math.round(pixelWidth * (height / width));
    // Mid-gesture the bitmap is kept (src/ui/fit.js isGesturing): reallocating it at
    // every step of a pinch costs more than a moment of softness, and the frame after
    // the fingers lift sizes it for the new zoom.
    if (isGesturing() && canvas.width > 0) return { scale: canvas.width / width, resized: false };
    // A new size clears the bitmap, so the caller must draw it again this frame.
    const resized = canvas.width !== pixelWidth || canvas.height !== pixelHeight;
    if (resized) {
      canvas.width = pixelWidth;
      canvas.height = pixelHeight;
    }
    return { scale: pixelWidth / width, resized };
  }

  advanceHolds(dt) {
    const deck = this.deck;
    // The ten-second loop-adjust timeout (manual p.55): the deck resumes loop
    // playback once the controls have been left alone.
    if (deck.loops.adjusting && performance.now() - this.lastInteraction > LOOP_ADJUST_TIMEOUT_MS) deck.endLoopAdjust();
    if (!this.searchHold) return;
    if (performance.now() - this.searchHeldSince < SEARCH_TAP_MS) return;
    this.searchWound = true;
    const direction = this.searchHold;
    // While a loop point is trimmed, SEARCH moves that point (manual p.55).
    if (deck.loops.adjusting) { deck.adjustLoopPoint(direction * LOOP_ADJUST_RATE * dt); return; }
    if (deck.playing) { deck.seek(deck.position + direction * SEARCH_WIND_RATE * dt); return; }
    // Paused: frame search, one frame at a time (manual p.47).
    this.frameAccumulator += dt;
    const frames = Math.floor(this.frameAccumulator * FRAME_SEARCH_HZ);
    if (frames <= 0) return;
    this.frameAccumulator -= frames / FRAME_SEARCH_HZ;
    deck.frameSearch(direction, frames);
  }

  /** Push the model into the controls: LEDs, labels and the blinking pads. */
  syncControls() {
    const deck = this.deck;
    this.tempoFader.set(deck.tempo.slider);
    this.syncButton.setLed(deck.sync);
    this.masterButton.setLed(deck.master);
    this.masterTempoButton.setLed(deck.tempo.masterTempo);
    this.tempoResetButton.setLed(deck.tempo.tempoResetOn);
    // The TEMPO RESET indicator beside the slider's 0 (p.16 item 47).
    this.tempoResetLamp.classList.toggle('lit', deck.tempo.tempoResetOn);
    // The VINYL/CDJ indicator lights the mode JOG MODE selected (p.16 item 39).
    this.jogModeLamp.classList.toggle('vinyl-on', deck.jogMode === 'VINYL');
    // IN/CUE and OUT light while a loop is set and blink while it runs; RELOOP/EXIT
    // lights while there is a loop to return to (p.54, p.56). A point being trimmed
    // blinks on its own button (p.55).
    const loop = deck.loops;
    const hasLoop = loop.in !== null && loop.out !== null;
    this.loopKeys.loopIn.setLed(hasLoop || loop.in !== null);
    this.loopKeys.loopOut.setLed(hasLoop);
    this.loopKeys.reloop.setLed(hasLoop);
    setBlinkOnce(this.loopKeys.loopIn, loop.active && loop.adjusting !== 'OUT');
    setBlinkOnce(this.loopKeys.loopOut, loop.active && loop.adjusting !== 'IN');
    // The lever's handle stands at the position the model holds, and lights red
    // while the deck plays backwards (p.14 item 5: "Lights up during reverse
    // playback or Slip Reverse").
    const leverTop = { SLIP_REV: 881, FWD: 902, REV: 922 }[deck.directionLever] ?? 902;
    if (this.leverHandle.__top !== leverTop) {
      this.leverHandle.__top = leverTop;
      this.leverHandle.style.top = `${leverTop}px`;
    }
    this.leverHandle.classList.toggle('lit', deck.directionLever !== 'FWD');

    this.transportButtons.slip.setLed(deck.slipEnabled);
    // PLAY/PAUSE lights while playing and blinks while paused; CUE lights on the cue
    // point and blinks where pressing it would set a new one (p.46, p.51).
    this.transportButtons.play.setLed(deck.playing || Boolean(deck.track));
    this.transportButtons.cue.setLed(Boolean(deck.track));
    setBlinkOnce(this.transportButtons.cue, Boolean(deck.track) && !deck.playing && Math.abs(deck.position - deck.cuePoint) > 0.05);
    this.transportButtons.quantize.setLed(deck.quantize);
    this.transportButtons.timeMode.setLed(deck.autoCue);
    this.callDeleteButton.setLed(deck.cues.callMode);

    // The [SOURCE] indicator (manual p.15): "Lights up in the relevant color for the storage
    // device (SD, USB) being used (page 18), or in standby mode." The colour is the device's
    // [BACKGROUND COLOR] (p.18) and the standby colour is the model's (p.78); the rig's
    // device is the page's own library, so the indicator is lit for as long as the page is.
    const source = typeof deck.sourceIndicator === 'function'
      ? deck.sourceIndicator()
      : { lit: true, color: this.deviceColor, standby: false };
    if (this.sourceLamp.__indicator !== source.color) {
      this.sourceLamp.__indicator = source.color;
      this.sourceLamp.style.setProperty('--led', source.color);
    }
    this.sourceLamp.classList.toggle('lit', Boolean(source.lit));
    this.sourceLamp.classList.toggle('blink', Boolean(source.standby));

    // The slots in the utility column carry the same indicator: USB is the route
    // this rig plays from, and the SD slot is empty.
    if (this.slotUsb) {
      if (this.slotUsb.__indicator !== source.color) {
        this.slotUsb.__indicator = source.color;
        this.slotUsb.root.style.setProperty('--led', source.color);
      }
      this.slotUsb.setLed(source.lit);
      this.slotSd.setLed(false);
    }

    // SLIP FLASHING (manual p.76) decides whether the buttons that can be used for
    // slip blink while SLIP is armed. The six slip actions of p.64 are the ones with
    // a button of their own: slip pause (PLAY/PAUSE), slip loop (4 and 8 BEAT LOOP),
    // slip reverse (the lever's REV) and slip hot cue (the pads); slip scratch and
    // slip beat loop are the jog and the [BEAT LOOP] screen.
    const slipBlink = this.slipFlashing === 'ON' && deck.slipEnabled;
    setBlinkOnce(this.transportButtons.slip, slipBlink);
    setBlinkOnce(this.transportButtons.play, slipBlink || (Boolean(deck.track) && !deck.playing));
    setBlinkOnce(this.loopButtons.four, slipBlink);
    setBlinkOnce(this.loopButtons.eight, slipBlink);
    this.leverHandle.classList.toggle('blink', slipBlink);

    // The library and menu controls light while their screen is open, and TAG TRACK
    // lights while the track it would remove is on the Tag List (manual p.43).
    this.utilityButton.setLed(this.screen === 'UTILITY');
    // The SEARCH button lights while its screen is the one open, which is the browse list
    // standing on the model's SEARCH level or narrowed by a keyword (manual p.36).
    this.libraryButtons.search.setLed(this.screen === 'BROWSE' && (Boolean(deck.searchQuery) || deck.browseLevel === 'SEARCH'));
    this.libraryButtons.playlist.setLed(this.screen === 'PLAYLIST');
    this.libraryButtons.tagList.setLed(this.screen === 'TAG_LIST');
    this.libraryButtons.filter.setLed(this.screen === 'TRACK_FILTER');
    this.libraryButtons.shortcut.setLed(this.screen === 'SHORTCUT');
    // The SEARCH and TRACK FILTER screens lay their text field over the screen's foot.
    const searching = this.screen === 'BROWSE' && (Boolean(deck.searchQuery) || deck.browseLevel === 'SEARCH');
    this.searchInput.classList.toggle('shown', searching);
    this.filterInput.classList.toggle('shown', this.screen === 'TRACK_FILTER');
    this.libraryButtons.tag.setLed(this.isTagged(this.screen === 'WAVE' ? deck.loadedEntry : this.highlightedEntry()));

    // HOT CUE COLOR decides the light: green for a cue point and orange for a loop
    // with the setting off, the button's own colour with it on (manual p.58). In
    // call-up mode the buttons that hold something blink (p.60).
    this.hotCueButtons.forEach((button, index) => {
      const light = deck.cues.lightFor(index);
      if (button.__light !== light) {
        button.__light = light;
        if (light) button.root.style.setProperty('--led', light);
        else button.root.style.removeProperty('--led');
      }
      button.setLed(light !== null);
      button.root.classList.toggle('blink', (deck.cues.callMode && light !== null) || slipBlink);
    });

    // The selector's readout names what a turn does on this screen (manual p.22).
    setLabelOnce(this.selector, this.alphabetOn
      ? 'SELECTOR · A–Z'
      : this.screen === 'WAVE' ? (this.selectorMode === 'ZOOM' ? 'SELECTOR · ZOOM' : 'SELECTOR · GRID') : 'SELECTOR');
    const readout = this.selectorReadout();
    if (this.selector.__readout !== readout) {
      this.selector.__readout = readout;
      this.selector.setReadout(readout);
    }

    this.vinylKnob.set(deck.playhead.vinylSpeedAdjust);
    this.tensionKnob.set(deck.jogTension);
  }

  selectorReadout() {
    const media = this.media;
    const list = this.activeList();
    const position = `${Math.max(0, list.cursor) + 1}/${list.entries.length}`;
    // The strip's own readout is the character it is on (manual p.37).
    if (this.alphabetOn) return `ALPHABET ${this.alphabetLetter}`;
    switch (this.screen) {
      case 'SOURCE': return 'DEVICE 1/1';
      case 'BROWSE': return `TRACK ${position}`;
      case 'PLAYLIST':
        return this.playlistLevel === 1
          ? `${this.currentPlaylist() ? this.currentPlaylist().name : 'PLAYLIST'} ${position}`
          : `PLAYLIST ${Math.max(0, this.cursor.PLAYLIST) + 1}/${this.playlists().length + 2}`;
      case 'TAG_LIST': return `TAG ${position}`;
      case 'HISTORY': return `HISTORY ${position}`;
      case 'HOT_CUE_BANK': return `BANK ${position}`;
      case 'TRACK_FILTER': return `FILTER ${position}`;
      case 'UTILITY': return ['CATEGORY', 'SETTING', 'OPTION'][this.utilityLevel];
      case 'SHORTCUT': return this.shortcutLevel === 1 ? 'VALUE' : 'SETTING';
      case 'KEY_SHIFT': return `SHIFT ${this.deck.tempo.keyShift > 0 ? '+' : ''}${this.deck.tempo.keyShift}`;
      case 'BEAT_JUMP': return `JUMP ${formatBeats(BEAT_JUMP_SIZES[this.cursor.BEAT_JUMP])}`;
      case 'BEAT_LOOP': return `LOOP ${formatBeats(AUTO_LOOP_BEATS[this.cursor.BEAT_LOOP])}`;
      default: return this.selectorMode === 'ZOOM' ? `ZOOM ×${this.zoom.toFixed(2)}` : `GRID ${this.pendingGridBars >= 0 ? '+' : ''}${this.pendingGridBars.toFixed(2)} BAR`;
    }
  }

  // ---------------------------------------------------------------- drawing

  /** Text with the display's type scale in one place. With `measure` it returns the
   *  drawn width; measuring is a text layout of its own, so only the callers that
   *  place something after the text ask for it. */
  text(ctx, value, x, y, { size = 18, weight = 600, color = C.text, align = 'left', measure = false } = {}) {
    ctx.font = `${weight} ${size}px ${FONT}`;
    ctx.fillStyle = color;
    ctx.textAlign = align;
    value = translateScreen(value, this.language);
    ctx.fillText(value, x, y);
    ctx.textAlign = 'left';
    return measure ? ctx.measureText(value).width : 0;
  }

  /** Measure text without drawing it, with the display's font stack. */
  measure(ctx, value, { size = 15, weight = 600 } = {}) {
    ctx.font = `${weight} ${size}px ${FONT}`;
    return ctx.measureText(value).width;
  }

  /** A panel: the boxes every screen is built from. */
  box(ctx, { x, y, w, h }, { fill = C.panel, line = C.line } = {}) {
    ctx.fillStyle = fill;
    ctx.fillRect(x, y, w, h);
    if (line) {
      ctx.strokeStyle = line;
      ctx.lineWidth = 1;
      ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
    }
  }

  /** A drawn button. It is a touch target the moment it is drawn (manual p.24). */
  drawButton(ctx, id, label, box, { active = false, payload, color = C.text, hold = false } = {}) {
    this.box(ctx, box, { fill: active ? C.select : C.panel2, line: active ? C.accent : C.line });
    this.text(ctx, label, box.x + box.w / 2, box.y + box.h / 2 + 6, { size: 15, weight: 600, color, align: 'center' });
    this.region(id, box, payload, { hold });
    return box;
  }

  /** One indicator: bright in its own colour when on, dim when off (manual p.22–23). */
  drawChip(ctx, x, y, label, { lit = false, color = C.accent } = {}) {
    const width = this.measure(ctx, label, { size: 11, weight: 700 }) + 14;
    const box = { x, y, w: width, h: 20 };
    this.box(ctx, box, { fill: lit ? C.panel2 : '#0b0f16', line: lit ? color : C.line });
    this.text(ctx, label, x + 7, y + 15, { size: 11, weight: 700, color: lit ? color : C.dim });
    return width + 4;
  }

  drawDisplay() {
    const ctx = this.displayCtx;
    // The drawing happens in the 960x480 design space; the bitmap underneath is
    // the canvas's real pixel size and the design space is scaled into it.
    const scale = this.displayScale || 1;
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    ctx.clearRect(0, 0, SCREEN_W, SCREEN_H);
    ctx.fillStyle = C.bg;
    ctx.fillRect(0, 0, SCREEN_W, SCREEN_H);
    this.regions = [];

    switch (this.screen) {
      case 'SOURCE': this.drawSourceScreen(ctx); break;
      case 'BROWSE': this.drawBrowseScreen(ctx); break;
      case 'PLAYLIST': this.drawPlaylistScreen(ctx); break;
      case 'TAG_LIST': this.drawTagListScreen(ctx); break;
      case 'HISTORY': this.drawHistoryScreen(ctx); break;
      case 'HOT_CUE_BANK': this.drawHotCueBankScreen(ctx); break;
      case 'TRACK_FILTER': this.drawTrackFilterScreen(ctx); break;
      case 'UTILITY': this.drawUtilityScreen(ctx); break;
      case 'SHORTCUT': this.drawShortcutScreen(ctx); break;
      default: this.drawWaveScreen(ctx); break;
    }

    // Alphabet Jump draws over whichever list it was turned on from (manual p.37),
    // and the two brightness settings dim the finished screen (p.75).
    if (this.alphabetOn) this.drawAlphabetStrip(ctx);
    // ON AIR DISPLAY (p.76): a red frame round the screen while the channel is on air.
    if (this.onAirDisplay === 'ON' && this.onAir) {
      ctx.save(); ctx.strokeStyle = '#e0261b'; ctx.lineWidth = 8; ctx.strokeRect(4, 4, SCREEN_W - 8, SCREEN_H - 8); ctx.restore();
    }
    this.drawBrightness(ctx, this.lcdBrightness);
    this.drawScreenSaver(ctx);
  }

  // ------------------------------------------------------------ wave screen

  /**
   * The Waveform screen (manual p.21–23), laid out the way the unit draws it: the
   * track header with [BEAT LOOP], [KEY SHIFT] and [BEAT JUMP] at its right, the
   * beat countdown beside the waveform/phase meter strip, the enlarged waveform
   * across the width, the information row (player, track, A. HOT CUE, AUTO CUE,
   * time, play mode, tempo, range, BPM, MASTER/SYNC), and along the foot the beat
   * jump and quantize values, the overall waveform with its hot cue letters, MT and
   * the key. The numbers in the comments are the manual's callouts.
   */
  drawWaveScreen(ctx) {
    const deck = this.deck;
    this.drawTrackHeader(ctx);

    // 3: the beat countdown to the closest saved cue point (p.21).
    const countdown = deck.beatCountdown();
    const cd = LAYOUT.countdown;
    const bars = countdown ? `${String(countdown.bars).padStart(2, '0')}.${Math.floor(countdown.beats) + 1}` : '--.-';
    const barsWidth = this.text(ctx, bars, cd.x + 4, cd.y + 48, { size: 26, weight: 400, color: countdown ? SCREEN.blue : SCREEN.grey, measure: true });
    this.text(ctx, 'Bars', cd.x + 8 + barsWidth, cd.y + 48, { size: 11, weight: 500, color: SCREEN.grey });

    // 10: the waveform strip, or the phase meter on a touch (p.22, p.80).
    if (this.meterMode === 'PHASE') this.drawPhaseMeter(ctx, LAYOUT.strip);
    else this.drawWaveStrip(ctx, LAYOUT.strip);

    // 2: the enlarged waveform, and 1: the loop's beat count under it (p.21).
    this.drawDetailWave(ctx, LAYOUT.detail);

    // 11: the Zoom/Grid Adjust indicator (p.22).
    const zoom = LAYOUT.zoom;
    const zoomOn = this.selectorMode === 'ZOOM';
    const zoomWidth = this.measure(ctx, 'ZOOM', { size: 12, weight: 600 }) + 8;
    this.box(ctx, { x: zoom.x, y: zoom.y, w: zoomWidth, h: zoom.h }, { fill: 'transparent', line: zoomOn ? SCREEN.blue : SCREEN.frame });
    this.text(ctx, 'ZOOM', zoom.x + 4, zoom.y + 13, { size: 12, weight: 600, color: zoomOn ? SCREEN.blue : SCREEN.grey });
    this.text(ctx, '– GRID', zoom.x + zoomWidth + 4, zoom.y + 13, { size: 12, weight: 600, color: zoomOn ? SCREEN.grey : SCREEN.blue });

    // The Grid Adjust set lies over the foot of the enlarged waveform (p.68).
    if (this.selectorMode === 'GRID') this.drawGridRow(ctx, LAYOUT.gridKeys, LAYOUT.gridTempo);

    this.drawReadouts(ctx, LAYOUT.info);
    this.drawOverview(ctx, LAYOUT.overview);

    if (this.screen !== 'WAVE') this.drawOverlay(ctx);
  }

  /** 4–9: the device icon, the track information and the three screen keys (p.21–22). */
  drawTrackHeader(ctx) {
    const deck = this.deck;
    const track = deck.track;

    // 4: the device icon of the device chosen on the [SOURCE] screen (p.18, p.21).
    const icon = LAYOUT.device;
    this.box(ctx, icon, { fill: this.deviceColor, line: null });
    ctx.globalAlpha = 0.35;
    this.box(ctx, icon, { fill: '#000000', line: null });
    ctx.globalAlpha = 1;
    this.text(ctx, deck.playerLabel || deck.id, icon.x + 6, icon.y + 14, { size: 11, weight: 700, color: '#ffffff' });
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(icon.x + icon.w / 2 - 7, icon.y + 14, 14, 18);
    ctx.fillStyle = this.deviceColor;
    ctx.fillRect(icon.x + icon.w / 2 - 4, icon.y + 17, 3, 4);
    ctx.fillRect(icon.x + icon.w / 2 + 1, icon.y + 17, 3, 4);
    this.text(ctx, 'USB', icon.x + icon.w / 2, icon.y + icon.h - 8, { size: 13, weight: 600, color: '#ffffff', align: 'center' });

    // The artwork (p.21). The rig has no cover art, so the slot is drawn in the
    // device's colour with a note, the way the unit draws a track without one.
    const art = LAYOUT.art;
    this.box(ctx, art, { fill: track ? '#1b2230' : '#0d1118', line: track ? this.deviceColor : SCREEN.frame });
    this.text(ctx, '♪', art.x + art.w / 2, art.y + art.h / 2 + 10, { size: 28, weight: 400, color: track ? this.deviceColor : SCREEN.grey, align: 'center' });

    // 5, 6: the track information and the detailed information button (p.21).
    const title = LAYOUT.title;
    const name = track ? `♪ ${track.name}${track.artist ? ` — ${track.artist}` : ''}` : 'NO TRACK';
    this.text(ctx, this.clip(ctx, name, title.w, { size: 24, weight: 500 }), title.x, title.y + 24, { size: 24, weight: 500, color: '#ffffff' });
    if (track) {
      const line = `${formatClock(track.duration).slice(0, 5)}   ${deck.grid.bpm.toFixed(1)}   ${track.key || ''}`;
      const width = this.text(ctx, line, title.x + 22, title.y + 52, { size: 22, weight: 400, color: '#ffffff', measure: true });
      ctx.beginPath();
      ctx.arc(title.x + 38 + width, title.y + 45, 9, 0, Math.PI * 2);
      ctx.fillStyle = '#ffffff';
      ctx.fill();
      this.text(ctx, 'i', title.x + 38 + width, title.y + 50, { size: 13, weight: 800, color: '#000000', align: 'center' });
    }

    // 7, 8, 9: [BEAT LOOP], [KEY SHIFT], [BEAT JUMP] (p.55, p.62, p.70). Each opens
    // its screen; the underline lights while that screen is open.
    const keys = [
      { payload: 'BEAT_LOOP', lines: ['BEAT', 'LOOP'] },
      { payload: 'KEY_SHIFT', lines: ['KEY', 'SHIFT'] },
      { payload: 'BEAT_JUMP', lines: ['BEAT', 'JUMP'] },
    ];
    const slot = LAYOUT.keys;
    const width = (slot.w - 8) / 3;
    keys.forEach((key, index) => {
      const box = { x: slot.x + index * (width + 4), y: slot.y, w: width, h: slot.h };
      this.box(ctx, box, { fill: '#26282d', line: null });
      this.text(ctx, key.lines[0], box.x + box.w / 2, box.y + 26, { size: 16, weight: 600, color: '#ffffff', align: 'center' });
      this.text(ctx, key.lines[1], box.x + box.w / 2, box.y + 45, { size: 16, weight: 600, color: '#ffffff', align: 'center' });
      ctx.fillStyle = this.screen === key.payload ? SCREEN.blue : '#8a8d93';
      ctx.fillRect(box.x + box.w * 0.22, box.y + box.h - 5, box.w * 0.56, 2);
      this.region('screen', box, key.payload);
    });
  }

  /** Cut a line to a width with an ellipsis, so a long title never runs under the keys. */
  clip(ctx, text, width, font = {}) {
    // Fitting a long name measures it once per character it loses, and the names on
    // screen are the same from one frame to the next, so the answer is kept.
    const key = `${font.size}|${font.weight}|${width}|${text}`;
    if (!this.clipCache) this.clipCache = new Map();
    const known = this.clipCache.get(key);
    if (known !== undefined) return known;
    let fitted = text;
    if (this.measure(ctx, text, font) > width) {
      let cut = text;
      while (cut.length > 1 && this.measure(ctx, `${cut}…`, font) > width) cut = cut.slice(0, -1);
      fitted = `${cut}…`;
    }
    if (this.clipCache.size > 512) this.clipCache.clear();
    this.clipCache.set(key, fitted);
    return fitted;
  }

  /** The beat ticks of the grid across a waveform window, bar lines longer (p.21). */
  drawBeatTicks(ctx, box, start, span, { numbers = false } = {}) {
    const deck = this.deck;
    const track = deck.track;
    if (!track || !(deck.grid.beatSeconds > 0)) return;
    const from = start * track.duration;
    const to = (start + span) * track.duration;
    const first = Math.ceil(deck.grid.positionToBeat(from));
    const last = Math.floor(deck.grid.positionToBeat(to));
    if (last - first > 400) return;
    for (let beat = first; beat <= last; beat += 1) {
      const at = deck.grid.beatToPosition(beat);
      const x = box.x + ((at / track.duration - start) / span) * box.w;
      const downbeat = ((beat % 4) + 4) % 4 === 0;
      ctx.fillStyle = downbeat ? SCREEN.bar : SCREEN.tick;
      const length = downbeat ? 12 : 7;
      ctx.fillRect(x - 1, box.y, 2, length);
      ctx.fillRect(x - 1, box.y + box.h - length, 2, length);
      if (numbers && downbeat) {
        const bar = Math.floor(beat / 4) + 1;
        if (bar % 4 === 0) this.text(ctx, String(bar), x, box.y + box.h + 13, { size: 12, weight: 600, color: '#ffffff', align: 'center' });
      }
    }
  }

  /** Where the playback point sits across a window, from WAVEFORM CURRENT POSITION (p.80). */
  get waveAnchor() {
    return this.wavePosition === 'LEFT' ? 0.27 : 0.5;
  }

  /** 10: the waveform strip — the track at a wider zoom than the enlarged view (p.22). */
  drawWaveStrip(ctx, box) {
    const track = this.deck.track;
    if (!track) return;
    const anchor = this.waveAnchor;
    const span = Math.min(1, (ZOOM_SECONDS * 6) / this.zoom / track.duration);
    const start = this.deck.position / track.duration - span * anchor;
    const wave = { x: box.x, y: box.y + 14, w: box.w, h: box.h - 28 };
    this.drawWave(ctx, track.waveform.detail, wave.x, wave.y, wave.w, wave.h, start, span);
    this.drawBeatTicks(ctx, box, start, span);
    this.drawPointMarkers(ctx, box, start, span, { flags: false });
    const x = box.x + box.w * anchor;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(x - 1, box.y, 2, box.h);
  }

  /** 2: the enlarged waveform, with the beat grid, the saved points and the loop (p.21). */
  drawDetailWave(ctx, box) {
    const deck = this.deck;
    const track = deck.track;
    if (!track) {
      this.text(ctx, 'NO TRACK — LOAD FROM BROWSE, THE SD SLOT OR THE USB PORT', box.x + box.w / 2, box.y + box.h / 2 + 6, { size: 16, weight: 500, color: SCREEN.grey, align: 'center' });
      return;
    }
    const anchor = this.waveAnchor;
    const span = Math.min(1, ZOOM_SECONDS / this.zoom / track.duration);
    const start = deck.position / track.duration - span * anchor;
    const wave = { x: box.x, y: box.y + 16, w: box.w, h: box.h - 32 };

    // The running loop is shaded behind the waveform (p.54).
    const loop = deck.loops;
    if (loop.in !== null && loop.out !== null) {
      const left = box.x + ((loop.in / track.duration - start) / span) * box.w;
      const right = box.x + ((loop.out / track.duration - start) / span) * box.w;
      ctx.fillStyle = loop.adjusting ? 'rgba(255,155,33,0.22)' : loop.active ? 'rgba(255,155,33,0.16)' : 'rgba(255,255,255,0.06)';
      ctx.fillRect(left, box.y, right - left, box.h);
    }
    this.drawWave(ctx, track.waveform.detail, wave.x, wave.y, wave.w, wave.h, start, span);
    this.drawBeatTicks(ctx, box, start, span, { numbers: true });
    this.drawPointMarkers(ctx, box, start, span, { flags: true });

    // The playback point. SLIP (p.65): "the current playback point in Slip mode is
    // indicated by a yellow line on the overall and enlarged waveforms"; the manual
    // prints no colour for it otherwise, so the unit's white is used.
    const slip = typeof deck.slipLines === 'function' ? deck.slipLines() : null;
    const x = box.x + box.w * anchor;
    ctx.fillStyle = slip ? '#ffe600' : '#ffffff';
    ctx.fillRect(x - 1, box.y, 3, box.h);
    ctx.fillStyle = SCREEN.cue;
    ctx.beginPath();
    ctx.moveTo(x - 7, box.y + box.h + 8);
    ctx.lineTo(x + 8, box.y + box.h + 8);
    ctx.lineTo(x + 0.5, box.y + box.h - 4);
    ctx.fill();

    // 1: the number of beats set for a loop, beside the loop glyph (p.21).
    const loopText = `⟲ ${formatBeats(deck.autoLoopBeats)}`;
    this.text(ctx, loopText, x + 14, box.y + box.h + 13, { size: 13, weight: 600, color: loop.active ? SCREEN.orange : '#ffffff' });
    if (loop.adjusting) this.text(ctx, `${loop.adjusting} ADJUST`, x + 60, box.y + box.h + 13, { size: 12, weight: 700, color: SCREEN.orange });
    if (deck.slipBeatLoop) this.text(ctx, 'SLIP BEAT LOOP', x + 150, box.y + box.h + 13, { size: 12, weight: 700, color: SCREEN.orange });
  }

  /** The memory cue triangles and hot cue flags over a waveform window (p.21, p.52, p.58). */
  drawPointMarkers(ctx, box, start, span, { flags }) {
    const deck = this.deck;
    const total = deck.track.duration || 1;
    const xOf = (seconds) => box.x + ((seconds / total - start) / span) * box.w;
    const inside = (x) => x >= box.x - 8 && x <= box.x + box.w + 8;
    ctx.fillStyle = SCREEN.cue;
    for (const entry of deck.cues.memory) {
      const x = xOf(entry.at);
      if (!inside(x)) continue;
      ctx.beginPath();
      ctx.moveTo(x - 6, box.y);
      ctx.lineTo(x + 6, box.y);
      ctx.lineTo(x, box.y + 8);
      ctx.fill();
    }
    deck.cues.values.forEach((slot, index) => {
      if (slot === null) return;
      const at = typeof slot === 'object' ? slot.in : slot;
      const x = xOf(at);
      if (!inside(x)) return;
      const color = deck.cues.colorFor(index);
      ctx.fillStyle = color;
      ctx.fillRect(x - 1, box.y, 2, box.h);
      if (flags) {
        this.box(ctx, { x: x - 8, y: box.y - 2, w: 16, h: 16 }, { fill: color, line: null });
        this.text(ctx, String.fromCharCode(65 + index), x, box.y + 11, { size: 11, weight: 800, color: '#000000', align: 'center' });
        // A rekordbox Hot Cue name (its comment) reads beside the flag.
        const name = deck.cues.nameFor(index);
        if (name) this.text(ctx, this.clip(ctx, name, 120, { size: 11, weight: 600 }), x + 11, box.y + 11, { size: 11, weight: 600, color });
      }
    });
  }

  /**
   * 10: the phase meter (manual p.22, p.80), in the strip. It shows the bar and beat
   * deviation from the sync master: the master's bar on top, this player's under
   * it, a marker at the phase difference in beats, and the deviation beside them.
   */
  drawPhaseMeter(ctx, box) {
    const deck = this.deck;
    const master = this.getMasterDeck ? this.getMasterDeck() : null;
    const rows = [
      { label: 'MASTER', position: master ? master.position : 0, grid: master ? master.grid : deck.grid, color: SCREEN.orange },
      { label: `PLAYER ${deck.playerLabel || deck.id}`, position: deck.position, grid: deck.grid, color: SCREEN.blue },
    ];
    const cellsX = box.x + 90;
    const cellW = (box.w - 250) / 4;
    rows.forEach((row, index) => {
      const y = box.y + 8 + index * 30;
      this.text(ctx, row.label, box.x + 4, y + 16, { size: 12, weight: 700, color: row.color });
      const bar = row.grid.barPosition(row.position);
      for (let beat = 0; beat < 4; beat += 1) {
        const cell = { x: cellsX + beat * cellW + 2, y, w: cellW - 4, h: 22 };
        const lit = beat === bar.beat - 1;
        this.box(ctx, cell, { fill: lit ? row.color : '#15181e', line: SCREEN.frame });
        if (lit) {
          ctx.fillStyle = 'rgba(0,0,0,0.45)';
          ctx.fillRect(cell.x + cell.w * row.grid.phase(row.position), cell.y, cell.w * (1 - row.grid.phase(row.position)), cell.h);
        }
      }
    });
    const delta = master ? deck.phaseDeltaTo(master) : 0;
    const aligned = Math.abs(delta) < 0.02;
    const status = master ? `${delta >= 0 ? '+' : ''}${delta.toFixed(2)} BEAT` : 'NO MASTER';
    this.text(ctx, status, box.x + box.w - 8, box.y + 44, { size: 18, weight: 600, color: aligned ? SCREEN.green : SCREEN.orange, align: 'right' });
  }

  /** The Grid Adjust set (manual p.68): SNAP GRID(CUE), SHIFT GRID, <1/2, 1/2>, RESET. */
  drawGridRow(ctx, box, tempoBox) {
    const deck = this.deck;
    ctx.fillStyle = 'rgba(0,0,0,0.78)';
    ctx.fillRect(box.x, tempoBox.y - 6, box.w, box.y + box.h - tempoBox.y + 12);
    const buttons = [
      { payload: 'snap', label: '[SNAP GRID(CUE)]', w: 180, active: false },
      { payload: 'shift', label: '[SHIFT GRID]', w: 150, active: Math.abs(this.pendingGridBars) > 1e-6 },
      { payload: 'half-back', label: '[<1/2]', w: 90, active: false },
      { payload: 'half-forward', label: '[1/2>]', w: 90, active: false },
      { payload: 'reset', label: '[RESET]', w: 110, active: false },
    ];
    let x = box.x + 8;
    for (const button of buttons) {
      this.drawButton(ctx, 'grid', button.label, { x, y: box.y, w: button.w, h: box.h }, { active: button.active, payload: button.payload });
      x += button.w + 8;
    }

    // The grid tempo controls. The manual documents the beatgrid's position, not
    // its tempo (p.68); the model holds setGridBpm and tapTempo, so they are here
    // rather than nowhere.
    const tempoButtons = [
      { payload: 'bpm-down', label: '[BPM −]', w: 110 },
      { payload: 'bpm-up', label: '[BPM +]', w: 110 },
      { payload: 'tap', label: '[TAP]', w: 90 },
    ];
    let tx = tempoBox.x + 8;
    for (const button of tempoButtons) {
      this.drawButton(ctx, 'grid', button.label, { x: tx, y: tempoBox.y, w: button.w, h: tempoBox.h }, { payload: button.payload });
      tx += button.w + 8;
    }
    this.text(ctx, `GRID ${formatBpm(deck.grid.bpm)} BPM  ·  OFFSET ${deck.grid.offset.toFixed(3)}s  ·  SHIFT ${this.pendingGridBars >= 0 ? '+' : ''}${this.pendingGridBars.toFixed(2)} BAR`, tx + 12, tempoBox.y + 20, { size: 13, weight: 600, color: '#ffffff' });
  }

  /** The rotary selector as it is drawn on the list screens: its turns are touch targets
   *  so a list can be driven from the screen alone (manual p.24). */
  drawSelectorDial(ctx, box) {
    const centreX = box.x + 26;
    const centreY = box.y + box.h / 2;
    ctx.beginPath();
    ctx.arc(centreX, centreY, 17, 0, Math.PI * 2);
    ctx.fillStyle = C.panel2;
    ctx.fill();
    ctx.strokeStyle = C.line;
    ctx.lineWidth = 1;
    ctx.stroke();
    this.text(ctx, this.selectorMode === 'ZOOM' ? 'Z' : 'G', centreX, centreY + 6, { size: 15, weight: 700, color: C.accent, align: 'center' });
    this.drawButton(ctx, 'turn-left', '◀︎', { x: box.x + 50, y: box.y + 2, w: 28, h: box.h - 4 });
    this.drawButton(ctx, 'turn-right', '▶︎', { x: box.x + 82, y: box.y + 2, w: 28, h: box.h - 4 });
    this.text(ctx, 'SELECTOR', box.x + 50, box.y + box.h - 2, { size: 11, weight: 500, color: C.dim });
  }

  /** A small outlined indicator of the information row (p.22–23). */
  drawTag(ctx, label, x, y, { lit = true, color = '#ffffff', fill = false, w } = {}) {
    const width = w || this.measure(ctx, label, { size: 11, weight: 700 }) + 12;
    const box = { x, y, w: width, h: 20 };
    if (!lit) {
      this.box(ctx, box, { fill: 'transparent', line: '#2a2d33' });
      this.text(ctx, label, x + width / 2, y + 14, { size: 11, weight: 700, color: '#3a3d44', align: 'center' });
      return width;
    }
    this.box(ctx, box, { fill: fill ? color : 'transparent', line: color });
    this.text(ctx, label, x + width / 2, y + 14, { size: 11, weight: 700, color: fill ? '#000000' : color, align: 'center' });
    return width;
  }

  /** 14–25: the information row (manual p.22–23). */
  drawReadouts(ctx, box) {
    const deck = this.deck;
    const track = deck.track;
    const top = box.y;

    // 14: the player number, which PLAYER No. sets (p.22, p.76).
    const player = { x: 16, y: top + 4, w: 66, h: 64 };
    this.box(ctx, player, { fill: 'transparent', line: '#bfc3ca' });
    this.text(ctx, 'PLAYER', player.x + player.w / 2, player.y + 15, { size: 11, weight: 600, color: '#ffffff', align: 'center' });
    this.text(ctx, String(deck.playerLabel || deck.id), player.x + player.w / 2, player.y + 56, { size: 38, weight: 300, color: '#ffffff', align: 'center' });

    // 15: the track number.
    this.text(ctx, 'TRACK', 112, top + 19, { size: 11, weight: 600, color: '#ffffff' });
    this.text(ctx, deck.trackNumber > 0 ? String(deck.trackNumber).padStart(2, '0') : '--', 110, top + 60, { size: 40, weight: 300, color: '#ffffff' });

    // 16: A. HOT CUE follows HOT CUE AUTO LOAD (p.74); 17: AUTO CUE (p.53, p.74).
    const autoLoad = this.hotCueAutoLoadChip();
    this.drawTag(ctx, 'A.HOT CUE', 198, top + 10, { lit: autoLoad.lit, color: autoLoad.color || SCREEN.red, w: 84 });
    const autoCue = typeof deck.autoCueIndicator === 'function' ? deck.autoCueIndicator() : { lit: deck.autoCue, color: null };
    this.drawTag(ctx, 'AUTO CUE', 198, top + 36, { lit: autoCue.lit, color: autoCue.color === 'white' ? '#ffffff' : '#ffffff', w: 84 });

    // 18: the time display with the mode it is showing (p.15, p.23).
    const clock = deck.timeDisplay();
    this.text(ctx, deck.timeMode === 'REMAIN' ? 'REMAIN' : 'ELAPSED', 306, top + 14, { size: 11, weight: 600, color: '#ffffff' });
    const [main, fraction = ''] = formatClock(clock.seconds).split('.');
    const warn = deck.remaining < 30 && Boolean(track);
    const color = warn ? SCREEN.red : '#ffffff';
    const mainWidth = this.text(ctx, main, 300, top + 62, { size: 60, weight: 300, color, measure: true });
    if (fraction) this.text(ctx, `.${fraction}`, 302 + mainWidth, top + 62, { size: 28, weight: 300, color });

    // 19: SINGLE/CONTINUE (p.23, p.75).
    this.text(ctx, deck.playMode, 520, top + 14, { size: 11, weight: 600, color: '#ffffff' });

    // 20, 21: the playback speed and the range the slider works in (p.23).
    this.text(ctx, 'TEMPO', 618, top + 14, { size: 11, weight: 600, color: '#ffffff' });
    const range = deck.tempo.range === 'WIDE' ? 'WIDE' : `±${deck.tempo.range}`;
    this.drawTag(ctx, range, 690, top + 1, { lit: true, color: deck.tempo.tempoResetOn ? SCREEN.grey : '#ffffff', fill: !deck.tempo.tempoResetOn, w: 62 });
    const percent = formatTempoPercent(deck.tempo.tempoPercent).replace('%', '');
    const percentWidth = this.text(ctx, percent, 770, top + 60, { size: 44, weight: 300, color: '#ffffff', align: 'right', measure: true });
    this.text(ctx, '%', 774, top + 60, { size: 16, weight: 500, color: '#ffffff' });
    void percentWidth;

    // 22, 23: the BPM, with MASTER or SYNC in its corner (p.23).
    const bpmBox = { x: 800, y: top + 2, w: 144, h: 68 };
    this.box(ctx, bpmBox, { fill: 'transparent', line: '#bfc3ca' });
    this.text(ctx, 'BPM', bpmBox.x + 6, bpmBox.y + 15, { size: 11, weight: 600, color: '#ffffff' });
    if (deck.master) this.drawTag(ctx, 'MASTER', bpmBox.x + bpmBox.w - 64, bpmBox.y + 2, { color: SCREEN.orange, fill: true, w: 60 });
    else if (deck.sync) this.drawTag(ctx, 'SYNC', bpmBox.x + bpmBox.w - 50, bpmBox.y + 2, { color: SCREEN.blue, fill: true, w: 46 });
    const bpm = formatBpm(deck.bpm);
    const [whole, decimal = ''] = bpm.split('.');
    const bpmColor = deck.master ? SCREEN.orange : '#ffffff';
    const tenths = decimal.slice(0, 1);
    const tenthsWidth = this.measure(ctx, tenths, { size: 26, weight: 300 });
    this.text(ctx, whole, bpmBox.x + bpmBox.w - 10 - tenthsWidth - 6, bpmBox.y + 58, { size: 44, weight: 300, color: bpmColor, align: 'right' });
    this.text(ctx, `.${tenths}`, bpmBox.x + bpmBox.w - 10 - tenthsWidth - 6, bpmBox.y + 58, { size: 26, weight: 300, color: bpmColor });

    // A refusal or the Emergency Loop reads over the gap in the row (p.35, p.57).
    if (deck.locked) {
      this.text(ctx, 'EMERGENCY LOOP — LOAD A TRACK TO CANCEL', 300, top - 6, { size: 13, weight: 700, color: SCREEN.red });
    } else if (this.message && performance.now() < this.messageUntil) {
      const refusal = this.message.startsWith('LOAD LOCK');
      this.text(ctx, this.clip(ctx, this.message, 640, { size: 13, weight: 600 }), 300, top - 6, { size: 13, weight: 600, color: refusal ? SCREEN.red : SCREEN.orange });
    }
  }

  /**
   * The foot of the Waveform screen: 12 and 13, the beat jump and quantize values
   * (p.22); 26, the overall waveform with its hot cue letters and memory points
   * (p.23); 24, MT, and 25, the key, green when it matches the master's (p.23).
   */
  drawOverview(ctx, overview) {
    const deck = this.deck;
    const track = deck.track;

    // 13: QUANTIZE and its beat value, shown while Quantize is on (p.22).
    if (deck.quantize) {
      this.box(ctx, { x: 16, y: overview.y - 14, w: 66, h: 22 }, { fill: 'transparent', line: SCREEN.red });
      this.text(ctx, 'QUANTIZE', 49, overview.y - 5, { size: 9, weight: 700, color: SCREEN.red, align: 'center' });
      this.text(ctx, formatBeats(deck.quantizeBeats), 49, overview.y + 6, { size: 11, weight: 700, color: SCREEN.red, align: 'center' });
    }
    // 12: the beat jump value (p.22).
    const jump = { x: 16, y: overview.y + 14, w: 66, h: 40 };
    this.box(ctx, jump, { fill: 'transparent', line: '#bfc3ca' });
    this.text(ctx, 'BEAT JUMP', jump.x + jump.w / 2, jump.y + 12, { size: 9, weight: 700, color: '#ffffff', align: 'center' });
    this.text(ctx, formatBeats(deck.beatJumpState.beats), jump.x + jump.w / 2, jump.y + 34, { size: 22, weight: 400, color: '#ffffff', align: 'center' });

    // 24: MT (p.23), and 25: the key with any shift (p.23, p.70).
    this.drawTag(ctx, 'MT', 876, overview.y - 12, { lit: deck.tempo.masterTempo, color: SCREEN.red, w: 66 });
    this.text(ctx, 'KEY', 909, overview.y + 26, { size: 11, weight: 600, color: '#ffffff', align: 'center' });
    const shift = deck.tempo.keyShift;
    const key = `${track ? track.key || '--' : '--'}${shift ? (shift > 0 ? ` +${shift}` : ` ${shift}`) : ''}`;
    this.text(ctx, key, 909, overview.y + 56, { size: 26, weight: 400, color: this.keyMatches ? SCREEN.green : '#ffffff', align: 'center' });

    if (!track) return;
    const total = track.duration || 1;
    const xOf = (seconds) => overview.x + (seconds / total) * overview.w;

    // The played part of the overview is dimmed and the red bar under it grows with
    // the playback point, the way the unit draws progress (p.23).
    this.drawOverviewWave(ctx, track, overview);
    const now = xOf(deck.position);
    ctx.fillStyle = 'rgba(0,0,0,0.45)';
    ctx.fillRect(overview.x, overview.y, now - overview.x, overview.h);

    // The loop span (p.54).
    const loop = deck.loops;
    if (loop.in !== null && loop.out !== null) {
      ctx.fillStyle = loop.adjusting ? 'rgba(255,155,33,0.55)' : 'rgba(255,155,33,0.35)';
      ctx.fillRect(xOf(loop.in), overview.y, Math.max(2, xOf(loop.out) - xOf(loop.in)), overview.h);
    }

    // The time scale: a minute tick with its label under the progress bar.
    const bar = overview.y + overview.h;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(overview.x, bar, overview.w, 3);
    ctx.fillStyle = SCREEN.red;
    ctx.fillRect(overview.x, bar, now - overview.x, 3);
    for (let minute = 1; minute * 60 < total; minute += 1) {
      const x = xOf(minute * 60);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(x - 1, bar + 3, 2, 8);
      this.text(ctx, `${minute}:00`, x - 4, bar + 15, { size: 10, weight: 500, color: '#9da2aa', align: 'right' });
    }

    // Memory points under the bar, hot cue letters over the waveform (p.52, p.58).
    ctx.fillStyle = SCREEN.cue;
    for (const entry of deck.cues.memory) {
      const x = xOf(entry.at);
      ctx.beginPath();
      ctx.moveTo(x - 6, overview.y - 12);
      ctx.lineTo(x + 6, overview.y - 12);
      ctx.lineTo(x, overview.y - 3);
      ctx.fill();
    }
    deck.cues.values.forEach((slot, index) => {
      if (slot === null) return;
      const at = typeof slot === 'object' ? slot.in : slot;
      const x = xOf(at);
      const color = deck.cues.colorFor(index);
      this.box(ctx, { x: x - 7, y: overview.y - 18, w: 14, h: 14 }, { fill: color, line: null });
      this.text(ctx, String.fromCharCode(65 + index), x, overview.y - 7, { size: 10, weight: 800, color: '#000000', align: 'center' });
    });

    // The cue point and the playback point. SLIP (p.65) draws the current point
    // yellow and the background point white.
    ctx.fillStyle = SCREEN.cue;
    const cueX = xOf(deck.cuePoint);
    ctx.beginPath();
    ctx.moveTo(cueX - 6, bar + 12);
    ctx.lineTo(cueX + 6, bar + 12);
    ctx.lineTo(cueX, bar + 3);
    ctx.fill();
    const slip = typeof deck.slipLines === 'function' ? deck.slipLines() : null;
    if (slip && slip.background) {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(xOf(slip.background.seconds) - 1, overview.y - 2, 2, overview.h + 4);
    }
    ctx.fillStyle = slip ? '#ffe600' : '#ffffff';
    ctx.fillRect(now - 1, overview.y - 2, 2, overview.h + 4);
  }

  /** The device icon: the player number and the colour set by [BACKGROUND COLOR]
   *  (manual p.18, p.21). It is drawn at whatever size the screen gives it, so the browse
   *  screen's small icon and the waveform screen's larger one are the same drawing. */
  drawDeviceIcon(ctx, box, { interactive = false } = {}) {
    this.box(ctx, box, { fill: C.panel2, line: this.deviceColor });
    const square = box.h - 16;
    ctx.fillStyle = this.deviceColor;
    ctx.fillRect(box.x + 8, box.y + 8, square, square);
    this.text(ctx, this.deck.id, box.x + 8 + square / 2, box.y + box.h / 2 + Math.round(box.h * 0.2), { size: Math.max(11, Math.round(box.h * 0.5)), weight: 700, color: C.bg, align: 'center' });
    this.text(ctx, 'MEDIA', box.x + box.h + 2, box.y + box.h / 2 + Math.round(box.h * 0.15), { size: Math.max(11, Math.round(box.h * 0.38)), weight: 600, color: C.text });
    if (interactive) this.region('bgcolor', box);
  }

  // ------------------------------------------------------------- other screens

  drawListHeader(ctx, title, breadcrumb) {
    this.box(ctx, { x: 0, y: 0, w: SCREEN_W, h: 52 }, { fill: C.panel, line: C.line });
    this.text(ctx, title, 24, 34, { size: 22, weight: 700 });
    this.text(ctx, breadcrumb, 220, 33, { size: 15, weight: 500, color: C.muted });
    const back = { x: SCREEN_W - 210, y: 12, w: 96, h: 28 };
    this.drawButton(ctx, 'back', '[BACK]', back);
    const top = { x: SCREEN_W - 106, y: 12, w: 86, h: 28 };
    this.drawButton(ctx, 'top', '[TOP]', top);
  }

  /** The [SOURCE] screen (manual p.18, p.35). The model holds one source — the
   *  deck's own media list — and the hardware's storage devices are not modelled, so
   *  the screen shows that one device and the information behind it. */
  drawSourceScreen(ctx) {
    const media = this.media;
    const count = media ? media.length : 0;
    this.drawListHeader(ctx, 'SOURCE', 'THE DECK\'S MEDIA · SELECTOR PRESS OPENS IT');
    this.text(ctx, 'DEVICE', 24, 78, { size: 12, weight: 700, color: C.muted });

    const row = { x: 20, y: 88, w: 520, h: 34 };
    this.box(ctx, row, { fill: C.select, line: C.accent });
    this.text(ctx, 'PLAYER', row.x + 12, row.y + 23, { size: 14, weight: 700, color: C.accent });
    this.text(ctx, 'MEDIA', row.x + 90, row.y + 23, { size: 16, weight: 600 });
    this.text(ctx, `${count} TRACKS`, row.x + row.w - 12, row.y + 23, { size: 14, weight: 500, color: C.muted, align: 'right' });
    this.region('row', row, { list: 'SOURCE', index: 0 });

    // The information block: [BACKGROUND COLOR] is real, and so is [MY SETTINGS LOAD],
    // which calls up the utility and other settings saved on the storage device
    // (manual p.18, p.81) — in the rig, the page's own storage.
    const info = { x: 560, y: 88, w: 380, h: 220 };
    this.box(ctx, info, { fill: C.panel });
    this.text(ctx, 'DEVICE INFO', info.x + 14, info.y + 26, { size: 13, weight: 700, color: C.muted });
    this.text(ctx, 'MEDIA', info.x + 14, info.y + 54, { size: 18, weight: 700 });
    this.text(ctx, `PLAYER ${this.deck.playerLabel || this.deck.id} · ${count} TRACKS`, info.x + 14, info.y + 76, { size: 14, weight: 500, color: C.muted });
    const colourRow = { x: info.x + 14, y: info.y + 100, w: 220, h: 30 };
    this.box(ctx, colourRow, { fill: C.panel2, line: this.deviceColor });
    ctx.fillStyle = this.deviceColor;
    ctx.fillRect(colourRow.x + 6, colourRow.y + 7, 16, 16);
    this.text(ctx, '[BACKGROUND COLOR]', colourRow.x + 30, colourRow.y + 21, { size: 13, weight: 600 });
    this.region('bgcolor', colourRow);
    const settingsRow = { x: info.x + 14, y: info.y + 138, w: 220, h: 30 };
    this.box(ctx, settingsRow, { fill: C.panel2, line: C.accent });
    this.text(ctx, '[MY SETTINGS LOAD]', settingsRow.x + 10, settingsRow.y + 21, { size: 13, weight: 600 });
    this.region('mysettingsload', settingsRow);
    this.text(ctx, 'saved on this page\'s storage (p.81, p.82)', info.x + 14, info.y + 190, { size: 12, weight: 400, color: C.dim });

    // What reading this device did (manual p.33): the unit reads the whole device and
    // lists what it can play, so the screen says how many files it took and names the
    // ones it left out, which is what a set with a bad file looks like afterwards.
    this.drawIngestBlock(ctx, { x: 20, y: 132, w: 520, h: 176 });

    // The unit's own connections and slots (manual p.17 rear panel, p.33 SD, p.34 USB). A
    // page has none of them, so the screen names them with the page each is printed on
    // rather than drawing a port that does nothing; the rig's storage is the page's own
    // media list, which is the device row above. Touching the block says why each is missing.
    const ports = { x: 560, y: 316, w: 380, h: 116 };
    this.box(ctx, ports, { fill: C.panel });
    this.text(ctx, 'UNIT PORTS — NONE OF THEM ON A PAGE (p.17, p.33, p.34)', ports.x + 12, ports.y + 22, { size: 12, weight: 700, color: C.muted });
    const portLabels = UNIT_PORTS.map((port) => `${port.name} p.${port.page}`);
    for (let line = 0; line < Math.ceil(portLabels.length / 2); line += 1) {
      this.text(ctx, portLabels.slice(line * 2, line * 2 + 2).join(' · '), ports.x + 12, ports.y + 44 + line * 15, { size: 11, weight: 400, color: C.dim });
    }
    this.region('ports', ports);

    this.drawSelectorDial(ctx, { x: 20, y: SCREEN_H - 56, w: 120, h: 34 });
    this.text(ctx, 'TURN TO MOVE · PRESS TO OPEN · BACK RETURNS', 160, SCREEN_H - 34, { size: 13, weight: 500, color: C.muted });
    // A load made from this screen is refused by LOAD LOCK during playback, and the
    // refusal is reported here as well as on the browse screen (manual p.35).
    this.drawListFooter(ctx, '');
  }

  /**
   * What reading a storage device did (manual p.18, p.33). The unit reads the whole
   * device — that is what the [SOURCE] screen is for — so the screen reports the read:
   * the count while it lasts, what it took, and each file it left out with the reason,
   * which is the only place a skipped file is named.
   */
  drawIngestBlock(ctx, box) {
    const ingest = this.deck.ingest;
    if (!ingest || ingest.state === 'IDLE') return null;
    const reading = ingest.state === 'READING';
    const shown = Math.min(ingest.skipped.length, INGEST_ROWS_SHOWN);
    // The block is as tall as what it has to say: five reasons and the count of the rest,
    // so a set with one bad file does not leave a screen of empty panel behind (p.18).
    const area = { ...box, h: 56 + shown * 20 + (ingest.skipped.length > shown ? 20 : 0) };
    this.box(ctx, area, { fill: C.panel, line: reading ? C.accent : C.line });
    this.text(ctx, reading ? `READING DEVICE ${ingest.read}/${ingest.total}` : 'LAST READ', area.x + 12, area.y + 24, { size: 13, weight: 700, color: reading ? C.accent : C.muted });
    this.text(ctx, `${ingest.added.length} ADDED · ${ingest.skipped.length} SKIPPED (p.33)`, area.x + 12, area.y + 48, { size: 13, weight: 600 });
    ingest.skipped.slice(0, INGEST_ROWS_SHOWN).forEach((skip, index) => {
      this.text(ctx, `${skip.name} — ${skip.reason}`, area.x + 12, area.y + 74 + index * 20, { size: 12, weight: 500, color: C.amber });
    });
    if (ingest.skipped.length > shown) {
      this.text(ctx, `and ${ingest.skipped.length - shown} more`, area.x + 12, area.y + 74 + shown * 20, { size: 11, weight: 400, color: C.dim });
    }
    return ingest;
  }

  /** The browse screen (manual p.19–20) and the SEARCH screen (p.36): the same list,
   *  narrowed to the search results while a keyword is up. */
  drawBrowseScreen(ctx) {
    const deck = this.deck;
    const entries = this.browseEntries();
    const cursor = this.browseIndex();
    // The SEARCH screen is the same list narrowed to the keyword (manual p.36), which is what
    // the model's SEARCH level holds, so either one makes this the SEARCH screen.
    const searching = Boolean(deck.searchQuery) || deck.browseLevel === 'SEARCH';
    const crumb = deck.searchQuery
      ? `SEARCH "${deck.searchQuery}" · ${entries.length} TRACKS`
      : searching ? 'SEARCH · TYPE A KEYWORD (p.36)' : `MEDIA · ${entries.length} TRACKS`;
    this.drawListHeader(ctx, searching ? 'SEARCH' : 'BROWSE', crumb);

    // 2: the device icon of the device chosen on the [SOURCE] screen (manual p.19, p.20),
    // drawn in the device's [BACKGROUND COLOR] (p.18).
    this.drawDeviceIcon(ctx, { x: 24, y: 54, w: 150, h: 28 });

    const preview = { x: SCREEN_W - 150, y: 58, w: 130, h: 24 };
    this.drawButton(ctx, 'preview', '[PREVIEW]', preview, { active: this.browsePreview });
    const info = { x: SCREEN_W - 286, y: 58, w: 126, h: 24 };
    this.drawButton(ctx, 'info', '[INFO]', info, { active: this.browseInfo });
    // 6: "Font size — Changes the font size" (manual p.19). The row text is the list's own
    // size, so this is the one drawn control the font size changes.
    this.drawButton(ctx, 'fontsize', `[FONT ${this.browseFont}]`, { x: 424, y: 58, w: 126, h: 24 });
    // [HISTORY] and [HOT CUE BANK] are categories of the browse list on the unit (manual
    // p.41, p.42); the rig's list is the tracks themselves, so the two categories are
    // reached from this row instead of a level above it.
    if (!searching) {
      this.drawButton(ctx, 'screen', '[HISTORY]', { x: 184, y: 58, w: 110, h: 24 }, { payload: 'HISTORY' });
      this.drawButton(ctx, 'screen', '[HOT CUE BANK]', { x: 300, y: 58, w: 118, h: 24 }, { payload: 'HOT_CUE_BANK' });
    }
    if (searching) {
      this.drawButton(ctx, 'clearsearch', '[CLEAR]', { x: SCREEN_W - 400, y: 58, w: 106, h: 24 });
    } else {
      this.drawButton(ctx, 'search', '[SEARCH]', { x: SCREEN_W - 400, y: 58, w: 106, h: 24 });
    }

    const listTop = 92;
    if (entries.length === 0) {
      // On the SEARCH screen with nothing typed the list is empty because there is no
      // keyword yet, which is what the manual's first step does (p.36).
      const empty = searching
        ? (deck.searchQuery ? 'NO TRACK MATCHES THAT SEARCH' : 'TYPE A KEYWORD — THE TRACKS THAT INCLUDE IT ARE LISTED (p.36)')
        : 'THE MEDIA LIST IS EMPTY';
      this.text(ctx, empty, 24, listTop + 20, { size: 15, weight: 500, color: C.dim });
    }
    // The rows are the shared list: the same one the playlist, Tag List, History and
    // Track Filter screens draw (manual p.19–20).
    this.drawTrackRows(ctx, entries, cursor, { list: 'BROWSE', columns: this.browseInfo && !this.browsePreview, nameSize: this.browseFont });

    // The LOAD LOCK state is shown where it applies, on the screen a load is made
    // from: with the setting on, another track cannot be loaded during playback
    // (manual p.35, p.74).
    if (this.loadLockOn) {
      this.drawChip(ctx, 560, 58, 'LOAD LOCK', { lit: true, color: C.danger });
    }

    // The preview column (manual p.19): what the deck knows about the highlighted
    // row before it is loaded.
    if (this.browsePreview) {
      const entry = entries[cursor];
      const panel = { x: 740, y: listTop, w: 200, h: 120 };
      this.box(ctx, panel, { fill: C.panel });
      this.text(ctx, 'PREVIEW', panel.x + 12, panel.y + 22, { size: 12, weight: 700, color: C.muted });
      this.text(ctx, entry ? String(entry.name || '--') : '--', panel.x + 12, panel.y + 48, { size: 16, weight: 700 });
      this.text(ctx, entry ? String(entry.artist || '--') : '', panel.x + 12, panel.y + 68, { size: 13, weight: 400, color: C.muted });
      this.text(ctx, entry && entry.bpm ? `${formatBpm(entry.bpm)} BPM` : 'NO TEMPO', panel.x + 12, panel.y + 92, { size: 14, weight: 600, color: C.accent });
    }

    // The playback status display (manual p.20).
    const status = deck.track
      ? `${deck.playing ? 'PLAYING' : 'PAUSED'} · ${deck.track.name} · ${formatPosition(deck.position)}`
      : 'NO TRACK LOADED';
    this.text(ctx, status, 24, SCREEN_H - 30, { size: 14, weight: 600, color: deck.playing ? C.accent : C.muted });
    // A refused load — LOAD LOCK while playing — is reported on this line (p.35).
    this.drawListFooter(ctx, 'PRESS THE SELECTOR OR TOUCH A ROW TWICE TO LOAD · HOLD THE SELECTOR FOR ALPHABET JUMP (p.37)');
    this.drawSelectorDial(ctx, { x: SCREEN_W - 140, y: SCREEN_H - 52, w: 120, h: 34 });
  }

  /** The utility screen: categories, the settings with their values, and the
   *  options for the selected setting (manual p.73–75). */
  drawUtilityScreen(ctx) {
    this.drawListHeader(ctx, 'UTILITY', 'MENU/UTILITY OR BACK CLOSES');
    const categories = this.utilityCategories();
    const items = this.utilityItemsFor(this.utilityCursor[0]);
    const item = items[this.utilityCursor[1]];

    this.text(ctx, 'CATEGORY', 24, 76, { size: 12, weight: 700, color: C.muted });
    this.text(ctx, 'SETTING', 260, 76, { size: 12, weight: 700, color: C.muted });
    this.text(ctx, 'VALUE', 620, 76, { size: 12, weight: 700, color: C.muted });
    this.text(ctx, 'OPTIONS', 720, 76, { size: 12, weight: 700, color: C.muted });

    const rowHeight = 30;
    const top = 86;
    // The options band, sized before it is drawn: the note under the list has to know how
    // far the values reach (manual p.76).
    const optionColumns = item && item.values.length > OPTION_COLUMNS_MAX ? 2 : 1;
    const optionRows = item ? Math.ceil(item.values.length / optionColumns) : 0;
    categories.forEach((category, index) => {
      const y = top + index * rowHeight;
      const row = { x: 20, y, w: 220, h: rowHeight - 2 };
      const selected = index === this.utilityCursor[0];
      const active = selected && this.utilityLevel === 0;
      this.box(ctx, row, { fill: active ? C.select : C.panel, line: active ? C.accent : C.line });
      this.text(ctx, category.name, row.x + 10, y + 20, { size: 14, weight: 600, color: selected ? C.text : C.muted });
      this.region('category', row, index);
    });

    if (items.length === 0) {
      this.text(ctx, 'NOTHING MODELLED IN THIS CATEGORY', 260, top + 22, { size: 14, weight: 500, color: C.dim });
    }
    items.forEach((entry, index) => {
      const y = top + index * rowHeight;
      const row = { x: 250, y, w: 360, h: rowHeight - 2 };
      const selected = index === this.utilityCursor[1];
      const active = selected && this.utilityLevel === 1;
      this.box(ctx, row, { fill: active ? C.select : C.panel, line: active ? C.accent : C.line });
      this.text(ctx, entry.label, row.x + 10, y + 20, { size: 14, weight: 600, color: selected ? C.text : C.muted });
      // The manual's dagger column and the page each row is printed on (p.74–77), drawn
      // beside the label the way the table prints them.
      if (entry.dagger) this.text(ctx, '†', row.x + row.w - 92, y + 20, { size: 14, weight: 700, color: selected ? C.accent : C.muted });
      this.text(ctx, `p.${entry.page}`, row.x + row.w - 46, y + 20, { size: 11, weight: 400, color: C.dim });
      this.region('row', row, { list: 'UTILITY', index });
    });
    if (item) this.text(ctx, item.current, 630, top + this.utilityCursor[1] * rowHeight + 20, { size: 14, weight: 700, color: C.accent });

    if (item) {
      // A value list longer than the screen is tall — MIDI CHANNEL has sixteen values —
      // is drawn in two columns inside the options band, so every value the manual prints
      // stays on the screen and stays reachable (manual p.76).
      item.values.forEach((value, index) => {
        const column = Math.floor(index / (optionRows || 1));
        const y = top + (index % (optionRows || 1)) * rowHeight;
        const row = { x: 720 + column * (optionColumns === 1 ? 0 : OPTION_COLUMN_WIDTH + 10), y, w: optionColumns === 1 ? 200 : OPTION_COLUMN_WIDTH, h: rowHeight - 2 };
        const current = value === item.current;
        const active = current && this.utilityLevel === 2;
        this.box(ctx, row, { fill: active ? C.select : C.panel, line: current ? C.accent : C.line });
        this.text(ctx, value, row.x + 10, y + 20, { size: 14, weight: 600, color: current ? C.text : C.muted });
        if (item.readOnly) {
          // Read-only items carry no factory mark: the manual marks a default that can
          // be restored, and these cannot be set at all (p.75–77).
          if (index === 0) this.text(ctx, 'READ ONLY', row.x + row.w - 78, y + 20, { size: 11, weight: 500, color: C.dim });
        } else if (value === item.factory) {
          this.text(ctx, '*', row.x + row.w - 14, y + 20, { size: 14, weight: 700, color: C.muted });
        }
        this.region('option', row, { item: this.utilityCursor[1], option: index });
      });
      this.text(ctx, item.readOnly ? `${item.label} — read only` : item.factory ? `${item.label} — factory ${item.factory} *` : `${item.label} — no factory in the manual`, 720, top + optionRows * rowHeight + 24, { size: 12, weight: 500, color: C.dim });
      // A row the manual prints no value list for says so where the options would stand,
      // rather than being handed a value the manual never printed (p.75, p.77).
      if (item.values.length === 0) this.text(ctx, 'NO VALUE LIST IN THE MANUAL', 720, top + 22, { size: 12, weight: 500, color: C.dim });
    }
    // What the open setting means in this rig, which is where the rows that cannot reach
    // a network — and the ones that show what a page can truthfully know — say so
    // (manual p.76, p.77). It is wrapped, because these notes are a sentence long and the
    // column beside them is a list of values.
    if (item && item.note) {
      const lines = wrapText(item.note);
      const y = top + Math.max(items.length, optionRows) * rowHeight + 42;
      lines.forEach((line, index) => this.text(ctx, line, 250, y + index * 16, { size: 12, weight: 400, color: C.muted }));
    }

    this.text(ctx, 'SELECTOR MOVES · PRESS OPENS THE VALUE · BACK GOES UP', 24, SCREEN_H - 44, { size: 13, weight: 500, color: C.muted });
    // The category's own note: the items the panel models, and the ones the manual
    // documents that need hardware this rig has not got (p.73–78).
    const note = UTILITY_NOTES[this.utilityCursor[0]] || '';
    this.text(ctx, `p.${UTILITY_PAGES[this.utilityCursor[0]]} · ${note}`, 24, SCREEN_H - 24, { size: 11, weight: 400, color: C.dim });
    this.drawListFooter(ctx, '† IS THE MANUAL\'S COLUMN: [DUPLICATION] COPIES AND MY SETTINGS SAVE THE DAGGERED ROWS (p.76, p.81) · [DEFAULT] RESTORES THEM (p.77)');
  }

  /**
   * The track rows every list screen draws (manual p.19–20, p.41, p.43): the
   * headings, the window of rows and the touch targets. The browse, playlist, Tag
   * List, History and Track Filter screens are all this list with a different
   * header, so they share it rather than keeping five copies.
   */
  drawTrackRows(ctx, entries, cursor, { list, top = 92, rows = PAGE_ROWS, nameColor = C.text, loaded = true, columns = true, nameSize = 15 } = {}) {
    const deck = this.deck;
    const rowHeight = 30;
    if (columns) {
      this.text(ctx, '#', 24, top - 6, { size: 12, weight: 700, color: C.muted });
      this.text(ctx, 'TRACK', 60, top - 6, { size: 12, weight: 700, color: C.muted });
      this.text(ctx, 'ARTIST', 400, top - 6, { size: 12, weight: 700, color: C.muted });
      this.text(ctx, 'BPM', 600, top - 6, { size: 12, weight: 700, color: C.muted });
      this.text(ctx, 'KEY', 690, top - 6, { size: 12, weight: 700, color: C.muted });
      this.text(ctx, 'TIME', 760, top - 6, { size: 12, weight: 700, color: C.muted });
    }
    const window = this.visibleWindow(entries.length, cursor, rows);
    for (let offset = 0; offset < rows && window.start + offset < entries.length; offset += 1) {
      const index = window.start + offset;
      const entry = entries[index];
      const y = top + offset * rowHeight;
      const row = { x: 20, y, w: 700, h: rowHeight - 2 };
      const selected = index === cursor;
      this.box(ctx, row, { fill: selected ? C.select : C.panel, line: selected ? C.accent : C.line });
      // The playing track is ticked, the way the list marks what is loaded (p.20).
      const playing = loaded && deck.loadedEntry && entry.id === deck.loadedEntry.id;
      this.text(ctx, playing ? '▶︎' : String(index + 1), row.x + 8, y + 21, { size: 14, weight: 700, color: playing ? C.accent : C.muted });
      this.text(ctx, String(entry.name || '--'), row.x + 40, y + 21, { size: nameSize, weight: 600, color: nameColor });
      if (columns) {
        this.text(ctx, String(entry.artist || '--'), 400, y + 21, { size: 14, weight: 400, color: C.muted });
        this.text(ctx, entry.bpm ? formatBpm(entry.bpm) : '--', 600, y + 21, { size: 14, weight: 500, color: C.muted });
        this.text(ctx, String(entry.key || '--'), 690, y + 21, { size: 14, weight: 500, color: C.muted });
        this.text(ctx, entry.seconds ? formatPosition(entry.seconds) : '--', 760, y + 21, { size: 14, weight: 500, color: C.muted });
      }
      this.region('row', row, { list, index });
      // [PREVIEW] on the browse screen shows each row's waveform in the track list (manual
      // p.19 item 5, p.40 step 4); touching it is Touch Preview (step 5).
      if (list === 'BROWSE' && this.browsePreview) {
        const strip = { x: 400, y: y + 3, w: 310, h: rowHeight - 8 };
        this.box(ctx, strip, { fill: '#05070b', line: C.line });
        const peaks = this.previewPeaks ? this.previewPeaks(entry) : null;
        if (peaks && peaks.length) {
          ctx.fillStyle = C.accent;
          const mid = strip.y + strip.h / 2;
          for (let i = 0; i < strip.w; i += 2) {
            const p = peaks[Math.floor((i / strip.w) * peaks.length)] || 0;
            const h = Math.max(1, p * (strip.h - 2));
            ctx.fillRect(strip.x + i, mid - h / 2, 1.5, h);
          }
        } else {
          this.text(ctx, 'TOUCH TO PREVIEW', strip.x + 8, strip.y + 16, { size: 11, weight: 600, color: C.dim });
        }
        this.region('previewwave', strip, { entry, box: strip }, { hold: true });
      }
    }
    return window;
  }

  /**
   * The line under a list screen: what its controls do, or the message the panel
   * has for the user while it lasts — which is where the LOAD LOCK refusal appears,
   * on the screen a load is made from (manual p.35).
   */
  drawListFooter(ctx, hint, { x = 24, y = SCREEN_H - 12 } = {}) {
    if (this.message && performance.now() < this.messageUntil) {
      const refusal = this.message.startsWith('LOAD LOCK');
      this.text(ctx, this.message, x, y, { size: 13, weight: 700, color: refusal ? C.danger : C.amber });
      return;
    }
    this.text(ctx, hint, x, y, { size: 12, weight: 400, color: C.dim });
  }

  /** The rotary selector dial and its two turn targets, as the list screens draw
   *  them (manual p.24). */
  drawListSelector(ctx) {
    this.drawSelectorDial(ctx, { x: SCREEN_W - 150, y: SCREEN_H - 52, w: 120, h: 34 });
  }

  /**
   * The PLAYLIST screen (manual p.19, p.44–45): the playlists the library holds and
   * then the tracks in one. The selector's press builds a playlist on the
   * [CREATE PLAYLIST] row and adds the deck's highlighted track on the [ADD] row
   * inside a playlist, which is how a playlist is built from the unit.
   */
  drawPlaylistScreen(ctx) {
    const playlists = this.playlists();
    if (this.playlistLevel === 1) { this.drawPlaylistTracks(ctx); return; }
    const cursor = this.cursor.PLAYLIST;
    this.drawListHeader(ctx, 'PLAYLIST', `${playlists.length} PLAYLIST${playlists.length === 1 ? '' : 'S'} · A PRESS OPENS ONE (p.45)`);
    if (playlists.length === 0) {
      this.text(ctx, 'NO PLAYLISTS — [CREATE PLAYLIST] BUILDS ONE, THEN [ADD] FILLS IT', 24, 116, { size: 15, weight: 500, color: C.dim });
    }
    const rowHeight = 30;
    const top = 92;
    playlists.forEach((playlist, index) => {
      const y = top + index * rowHeight;
      const row = { x: 20, y, w: 520, h: rowHeight - 2 };
      const selected = index === cursor;
      this.box(ctx, row, { fill: selected ? C.select : C.panel, line: selected ? C.accent : C.line });
      this.text(ctx, String(index + 1), row.x + 8, y + 21, { size: 14, weight: 700, color: C.muted });
      this.text(ctx, playlist.folder ? `▸ ${playlist.label}` : (playlist.label || playlist.name), row.x + 40, y + 21, { size: 15, weight: 600 });
      this.text(ctx, playlist.folder ? `FOLDER · ${playlist.count}` : `${playlist.entries.length} TRACK${playlist.entries.length === 1 ? '' : 'S'}`, row.x + row.w - 12, y + 21, { size: 14, weight: 500, color: C.muted, align: 'right' });
      this.region('row', row, { list: 'PLAYLIST', index });
    });
    // The two rows that build and delete a playlist (manual p.41, p.44, p.45).
    const actionsY = top + playlists.length * rowHeight;
    this.drawButton(ctx, 'createplaylist', '[CREATE PLAYLIST]', { x: 20, y: actionsY, w: 250, h: rowHeight - 2 }, { active: cursor === playlists.length });
    this.drawButton(ctx, 'deleteplaylist', '[DELETE PLAYLIST]', { x: 280, y: actionsY, w: 250, h: rowHeight - 2 }, { active: cursor === playlists.length + 1 });
    this.drawListFooter(ctx, 'TURN TO MOVE · PRESS TO OPEN · [CREATE PLAYLIST] BUILDS ONE (p.44, p.45) · HOLD BACK FOR THE TOP (p.25)');
    this.drawListSelector(ctx);
  }

  /** The tracks in one playlist (manual p.19, p.45), with the row that adds the track
   *  highlighted in the deck's own list to it. */
  drawPlaylistTracks(ctx) {
    const playlist = this.currentPlaylist();
    const entries = this.browseEntries();
    const name = playlist ? playlist.name : '--';
    this.drawListHeader(ctx, 'PLAYLIST', `${name} · ${entries.length} TRACK${entries.length === 1 ? '' : 'S'} · PRESS A ROW TO LOAD IT`);
    if (entries.length === 0) {
      this.text(ctx, 'THIS PLAYLIST IS EMPTY — [ADD] PUTS THE HIGHLIGHTED TRACK IN', 24, 116, { size: 15, weight: 500, color: C.dim });
    }
    this.drawTrackRows(ctx, entries, this.browseIndex(), { list: 'PLAYLIST' });
    const highlighted = this.mediaHighlightedEntry();
    const add = { x: 20, y: 92 + PAGE_ROWS * 30, w: 520, h: 26 };
    this.drawButton(ctx, 'addtoplaylist', `[ADD ${highlighted ? highlighted.name : 'HIGHLIGHTED TRACK'}]`, add);
    this.drawListFooter(ctx, 'PRESS A ROW TO LOAD IT · [ADD] TAKES THE TRACK HIGHLIGHTED IN BROWSE (p.44, p.45)');
    this.drawListSelector(ctx);
  }

  /**
   * The Tag List (manual p.43–45): the tracks registered with TAG TRACK/REMOVE, the
   * 100-track cap the model holds, and the two menu actions the manual names —
   * [CREATE PLAYLIST], which converts the list to a playlist named TAG LIST XXX, and
   * [REMOVE ALL TRACKS].
   */
  drawTagListScreen(ctx) {
    const entries = this.browseEntries();
    this.drawListHeader(ctx, 'TAG LIST', `${entries.length}/100 TRACKS · TAG TRACK/REMOVE REGISTERS THE HIGHLIGHTED TRACK (p.43)`);
    if (entries.length === 0) {
      this.text(ctx, 'THE TAG LIST IS EMPTY — HIGHLIGHT A TRACK AND PRESS TAG TRACK', 24, 116, { size: 15, weight: 500, color: C.dim });
    }
    this.drawTrackRows(ctx, entries, this.browseIndex(), { list: 'TAG_LIST' });
    const actionsY = 92 + PAGE_ROWS * 30;
    this.drawButton(ctx, 'tagplaylist', '[CREATE PLAYLIST]', { x: 20, y: actionsY, w: 250, h: 26 });
    this.drawButton(ctx, 'removealltagged', '[REMOVE ALL TRACKS]', { x: 280, y: actionsY, w: 250, h: 26 });
    this.drawListFooter(ctx, 'A HOLD ON TAG TRACK REMOVES THE HIGHLIGHTED TRACK · THE LIST IS SHARED ACROSS PLAYERS (p.43, p.44)');
    this.drawListSelector(ctx);
  }

  /**
   * The History (manual p.41): the tracks played, newest first, with the recorded ones
   * in green — which is every row of a History, since a row is only there because it
   * was recorded. A History is created when a storage device is connected and deleted
   * from its own menu, which the rig has no storage device for.
   */
  drawHistoryScreen(ctx) {
    const entries = this.browseEntries();
    this.drawListHeader(ctx, 'HISTORY', `${this.historyLabel()} · ${entries.length} TRACKS · NEWEST FIRST (p.41)`);
    if (entries.length === 0) {
      this.text(ctx, 'NOTHING PLAYED YET — A HISTORY RECORDS TRACKS PLAYED FOR ABOUT A MINUTE (p.41)', 24, 116, { size: 15, weight: 500, color: C.dim });
    }
    this.drawTrackRows(ctx, entries, this.browseIndex(), { list: 'HISTORY', nameColor: C.accent });
    // The deletion menu [MENU/UTILITY] opens over this list (manual p.41). It is modal:
    // the rows under it stop being touch targets while it is up, so a touch on the menu
    // cannot land on the list behind it.
    if (this.historyMenu) {
      this.regions = this.regions.filter((region) => region.id !== 'row');
      this.drawHistoryMenu(ctx);
      return;
    }
    this.drawListFooter(ctx, 'PRESS A ROW TO LOAD IT · [MENU/UTILITY] OPENS THE HISTORY MENU (p.41)');
    this.drawListSelector(ctx);
  }

  /**
   * The History's deletion menu (manual p.41): the two choices, each drawn with what it
   * does before it is taken — "[DELETE]: Deletes the selected History. [ALL DELETE]:
   * Deletes all History lists." — and the line naming what the choice will delete.
   */
  drawHistoryMenu(ctx) {
    const rows = this.historyMenuRows();
    const lines = this.browseEntries();
    const at = clamp(this.browseIndex(), 0, Math.max(0, lines.length - 1));
    const selected = lines[at] || null;
    // The menu sits over the list the way the hardware draws it, so the screen behind it
    // is dimmed rather than redrawn.
    ctx.fillStyle = 'rgba(5,7,12,0.86)';
    ctx.fillRect(0, 0, SCREEN_W, SCREEN_H);
    const box = { x: 220, y: 120, w: 520, h: 176 };
    this.box(ctx, box, { fill: C.panel, line: C.accent });
    this.text(ctx, 'HISTORY MENU', box.x + 14, box.y + 26, { size: 18, weight: 700 });
    this.text(ctx, 'MENU/UTILITY OPENS AND CLOSES IT (p.41)', box.x + 14, box.y + 46, { size: 11, weight: 400, color: C.muted });
    this.text(ctx, selected
      ? `SELECTED: ${selected.name}`
      : 'NOTHING IS SELECTED IN THE HISTORY', box.x + 14, box.y + 68, { size: 13, weight: 600, color: selected ? C.accent : C.dim });
    rows.forEach((row, index) => {
      const y = box.y + 80 + index * 34;
      const target = { x: box.x + 14, y, w: box.w - 28, h: 28 };
      const current = index === clamp(this.historyMenuCursor, 0, rows.length - 1);
      this.box(ctx, target, { fill: current ? C.select : C.panel2, line: current ? C.accent : C.line });
      this.text(ctx, row.label, target.x + 10, y + 19, { size: 14, weight: 700, color: C.text });
      this.text(ctx, row.hint, target.x + 110, y + 19, { size: 11, weight: 500, color: C.muted });
      this.region(row.id, target);
    });
    this.drawButton(ctx, 'historymenuclose', '[CANCEL]', { x: box.x + 14, y: box.y + box.h - 34, w: box.w - 28, h: 22 });
  }

  /**
   * The [HOT CUE BANK] category (manual p.42): "Press the [BROWSE] button. The BROWSE
   * screen appears. Select [HOT CUE BANK] in the category. The Hot Cue Bank list is
   * displayed." The list is what the store holds, the selected bank's Hot Cues are drawn
   * beside it — step 3 of the page, "Hot Cues registered in the selected Hot Cue Bank are
   * displayed" — and a touch or a press of the selector sets them on the [HOT CUE] (A to H)
   * buttons (step 4).
   *
   * The manual is as plain about the other half: "Hot Cue Banks cannot be edited via the
   * unit. You will need to use rekordbox for editing" (p.42). So the screen draws no
   * [SAVE] and no [DELETE] — the only control on it sets a bank on the buttons — and the
   * line under the list says where a bank is edited. An empty store is a state of the
   * screen and says so, rather than being an error.
   */
  drawHotCueBankScreen(ctx) {
    const banks = this.hotCueBankRows();
    const cursor = clamp(this.cursor.HOT_CUE_BANK || 0, 0, Math.max(0, banks.length - 1));
    const bank = banks[cursor] || null;
    this.drawListHeader(ctx, 'HOT CUE BANK', `${banks.length} BANK${banks.length === 1 ? '' : 'S'} · A TOUCH OR A PRESS OF THE SELECTOR SETS ONE ON A TO H (p.42)`);
    if (banks.length === 0) {
      this.text(ctx, 'NO HOT CUE BANKS ON THIS DEVICE — THEY ARE PREPARED IN LIBRARY SOFTWARE (p.42)', 24, 116, { size: 15, weight: 500, color: C.dim });
    }
    const rowHeight = 30;
    const top = 92;
    const window = this.visibleWindow(banks.length, cursor, PAGE_ROWS);
    for (let offset = 0; offset < PAGE_ROWS && window.start + offset < banks.length; offset += 1) {
      const index = window.start + offset;
      const held = banks[index];
      const y = top + offset * rowHeight;
      const row = { x: 20, y, w: 420, h: rowHeight - 2 };
      const selected = index === cursor;
      this.box(ctx, row, { fill: selected ? C.select : C.panel, line: selected ? C.accent : C.line });
      this.text(ctx, String(index + 1), row.x + 8, y + 21, { size: 14, weight: 700, color: C.muted });
      this.text(ctx, held.name, row.x + 40, y + 21, { size: 15, weight: 600 });
      // How many of the eight buttons the bank registers, which is what step 4 will set.
      const set = held.cues.filter((slot) => slot !== null).length;
      this.text(ctx, `${set}/${HOT_CUE_SLOTS}`, row.x + row.w - 12, y + 21, { size: 14, weight: 500, color: C.muted, align: 'right' });
      this.region('row', row, { list: 'HOT_CUE_BANK', index });
    }
    this.drawHotCueBankCues(ctx, { x: 470, y: 58, w: 470, h: 366 }, bank);
    this.drawListFooter(ctx, 'BANKS ARE EDITED IN LIBRARY SOFTWARE — THE UNIT CANNOT EDIT THEM (p.42) · TURN TO MOVE, TOUCH A BANK TWICE OR PRESS THE SELECTOR TO SET IT');
    this.drawListSelector(ctx);
  }

  /**
   * The Hot Cues the selected bank registers (manual p.42 step 3), one line per [HOT CUE]
   * button: the cue point's position, the span of a loop, or nothing. The bank the buttons
   * are holding is named at the foot of the panel, which is what `applyTo` recorded on the
   * model, so the screen never claims a bank is on the buttons when it is not.
   */
  drawHotCueBankCues(ctx, box, bank) {
    this.box(ctx, box, { fill: C.panel });
    this.text(ctx, 'HOT CUES IN THE SELECTED BANK', box.x + 12, box.y + 22, { size: 12, weight: 700, color: C.muted });
    if (!bank) {
      this.text(ctx, 'NO BANK SELECTED', box.x + 12, box.y + 52, { size: 18, weight: 700, color: C.dim });
      this.text(ctx, 'SELECT A BANK TO SEE THE HOT CUES IT REGISTERS (p.42)', box.x + 12, box.y + 76, { size: 13, weight: 500, color: C.dim });
      return;
    }
    this.text(ctx, bank.name, box.x + 12, box.y + 50, { size: 18, weight: 700 });
    bank.cues.forEach((slot, index) => {
      const y = box.y + 68 + index * 26;
      const label = String.fromCharCode(65 + index);
      this.box(ctx, { x: box.x + 12, y, w: 34, h: 22 }, { fill: C.panel2, line: slot !== null ? C.accent : C.line });
      this.text(ctx, label, box.x + 29, y + 16, { size: 13, weight: 700, color: slot !== null ? C.text : C.dim, align: 'center' });
      this.text(ctx, this.hotCueSlotText(slot), box.x + 58, y + 16, { size: 13, weight: 500, color: slot !== null ? C.text : C.dim });
    });
    const holding = this.holdingHotCueBank();
    this.text(ctx, holding ? `A TO H HOLD: ${holding.name}` : 'A TO H HOLD: NO BANK', box.x + 12, box.y + box.h - 34, { size: 13, weight: 600, color: holding ? C.accent : C.dim });
    this.text(ctx, 'TOUCH THE BANK OR PRESS THE SELECTOR TO SET THESE ON A TO H (p.42)', box.x + 12, box.y + box.h - 14, { size: 12, weight: 400, color: C.muted });
  }

  /** One bank slot as a line of text: a cue point, the span of a loop, or nothing. */
  hotCueSlotText(slot) {
    if (slot === null || slot === undefined) return 'EMPTY';
    if (typeof slot === 'object') return `LOOP ${formatPosition(slot.in)} – ${formatPosition(slot.out)}`;
    return `CUE ${formatPosition(slot)}`;
  }

  /**
   * The Track Filter (manual p.38, p.39): the conditions, the result list, and the
   * editing screen a press and hold of TRACK FILTER/EDIT opens — [MASTER PLAYER], the
   * BPM buttons and RANGE, the KEY, RATING, COLOR and My Tag conditions and [RESET].
   * The filter is unavailable while the TAG LIST, SEARCH, MATCHING, HOT CUE BANK or
   * FOLDER category is displayed (p.38), and the model says so through
   * Deck.filterAvailable.
   */
  drawTrackFilterScreen(ctx) {
    const conditions = this.filterConditions();
    const query = this.filterQuery();
    const entries = this.browseEntries();
    const available = typeof this.deck.filterAvailable === 'function' ? this.deck.filterAvailable() : true;
    this.drawListHeader(ctx, 'TRACK FILTER', query
      ? `${query} · ${entries.length} TRACK${entries.length === 1 ? '' : 'S'}`
      : `ALL ${entries.length} TRACKS · NO CONDITIONS MARKED`);
    this.drawButton(ctx, 'filter', query ? `[FIELD: ${query}]` : '[FILTER FIELD]', { x: 20, y: 58, w: 320, h: 24 }, { active: Boolean(query) });
    if (!available) {
      // The manual's own exception: the filter cannot be used on these screens (p.38).
      this.text(ctx, 'THE FILTER IS UNAVAILABLE ON THIS CATEGORY (p.38)', 360, 74, { size: 12, weight: 500, color: C.danger });
    }

    let top = 92;
    let rows = PAGE_ROWS;
    if (this.filterEditing) {
      // The editing screen takes the room the manual's parts need, and the result list
      // under it shows what is left rather than running under the footer.
      top = this.drawFilterEditor(ctx, conditions);
      rows = Math.max(2, Math.floor((SCREEN_H - 34 - top) / 30));
    }

    if (entries.length === 0) {
      this.text(ctx, 'NO TRACK MATCHES THOSE CONDITIONS — HOLD [RESET] TO CLEAR THEM', 24, top + 20, { size: 15, weight: 500, color: C.dim });
    }
    this.drawTrackRows(ctx, entries, this.browseIndex(), { list: 'TRACK_FILTER', top, rows });
    this.drawListFooter(ctx, 'TYPE CONDITIONS IN THE FIELD (bpm=130 range=6 key=8A) · HOLD FILTER/EDIT FOR THE EDITING SCREEN, WHERE [RESET] IS HELD (p.38, p.39)');
    this.drawListSelector(ctx);
  }

  /**
   * The Track Filter's editing screen (manual p.39): the parts the manual numbers are
   * [MASTER PLAYER], a check box per condition ("Mark the check boxes to enable the
   * filters"), the conditions themselves, [RESET] — "Press and hold to reset the filter
   * conditions to the default settings" — and the BPM/KEY and MY TAG tabs. Under BPM/KEY
   * the BPM is stepped by [−10], [−1], [+1] and [+10], RANGE narrows by a BPM range of 0 to
   * 6 percent and KEY, RATING and COLOR narrow by related key, rating and colour; under MY
   * TAG the And/Or search setting and the My Tag display are.
   *
   * Each check box marks and unmarks its condition through the model (`markFilterCondition`,
   * `unmarkFilterCondition`), so the boxes and the tests `filterChecks` builds read the same
   * state. Returns the y the result list starts at.
   */
  drawFilterEditor(ctx, conditions) {
    const box = { x: 20, y: 88, w: 920, h: 196 };
    this.box(ctx, box, { fill: C.panel2, line: C.accent });
    this.text(ctx, 'TRACK FILTER EDIT (p.39)', box.x + 12, box.y + 16, { size: 13, weight: 700, color: C.accent });

    // 5: the two tabs. 1: [MASTER PLAYER], which retrieves the BPM and key of the track
    // playing on the master player. 4: [RESET], which is a press and hold.
    this.filterTabs().forEach((tab, index) => {
      const at = { x: box.x + 12 + index * 116, y: box.y + 26, w: 110, h: 22 };
      this.drawButton(ctx, 'filtertab', `[${tab}]`, at, { active: tab === this.filterTab, payload: tab });
    });
    this.drawButton(ctx, 'masterplayer', '[MASTER PLAYER]', { x: box.x + 260, y: box.y + 26, w: 150, h: 22 }, {
      active: markedFilterConditions(conditions).some((name) => FILTER_MASTER_CONDITIONS.includes(name)),
    });
    this.drawButton(ctx, 'resetfilter', '[RESET]', { x: box.x + 420, y: box.y + 26, w: 100, h: 22 }, { hold: true });
    this.text(ctx, 'HOLD [RESET] TO PUT THE CONDITIONS BACK TO THEIR DEFAULTS (p.39)', box.x + 534, box.y + 42, { size: 11, weight: 400, color: C.dim });

    // 2 and 3: the check boxes and the conditions of the open tab.
    this.filterEditorRows(conditions).forEach((row, index) => {
      const y = box.y + 58 + index * 26;
      if (row.check !== false) {
        const check = { x: box.x + 12, y, w: 18, h: 18 };
        this.box(ctx, check, { fill: row.marked ? C.select : C.panel, line: row.marked ? C.accent : C.line });
        // A marked box is filled rather than ticked: the glyph is not in every font, and
        // the fill is what the hardware shows.
        if (row.marked) {
          ctx.fillStyle = C.accent;
          ctx.fillRect(check.x + 4, check.y + 4, 10, 10);
        }
        this.region('filtercheck', check, row.name);
      }
      this.text(ctx, row.label, box.x + 40, y + 14, { size: 13, weight: 600, color: row.marked ? C.text : C.muted });
      this.text(ctx, row.value, box.x + 150, y + 14, { size: 13, weight: 700, color: row.marked ? C.accent : C.dim });
      let x = box.x + 260;
      for (const control of row.controls) {
        const width = control.w || 54;
        this.drawButton(ctx, control.id, control.label, { x, y, w: width, h: 20 }, { active: control.active, payload: control.payload });
        x += width + 6;
      }
    });
    this.text(ctx, this.filterEditorNote(conditions), box.x + 12, box.y + box.h - 8, { size: 11, weight: 400, color: C.dim });
    return box.y + box.h + 8;
  }

  /**
   * The shortcut screen (manual p.79–80): the player settings, the device settings and My
   * Settings. Every item is live: the ones this player models, and MY SETTINGS [LOAD] and
   * [SAVE], which write and read the settings through the deck's own store — the page's
   * storage is the storage device this rig has (p.81, p.82).
   */
  drawShortcutScreen(ctx) {
    const items = this.shortcutItems();
    this.drawListHeader(ctx, 'SHORTCUT', 'SHORTCUT OR BACK CLOSES · TURN TO MOVE · PRESS OPENS THE VALUE (p.79)');
    let y = 92;
    let section = null;
    items.forEach((item, index) => {
      if (item.section && item.section !== section) {
        section = item.section;
        this.text(ctx, section, 24, y + 12, { size: 12, weight: 700, color: C.muted });
        y += 22;
      }
      const selected = index === this.shortcutCursor[0];
      const row = { x: 20, y, w: 400, h: 26 };
      this.box(ctx, row, { fill: selected ? C.select : C.panel, line: selected ? C.accent : C.line });
      this.text(ctx, item.label, row.x + 10, y + 18, { size: 14, weight: 600, color: item.dim ? C.dim : selected ? C.text : C.muted });
      this.text(ctx, item.current, 440, y + 18, { size: 14, weight: 700, color: item.dim ? C.dim : C.accent });
      if (item.note) this.text(ctx, item.note, 620, y + 18, { size: 11, weight: 400, color: C.dim });
      this.region('row', row, { list: 'SHORTCUT', index });
      // The value list of the item that is open (manual p.80).
      if (selected && this.shortcutLevel === 1) {
        item.values.forEach((value, option) => {
          const optionRow = { x: 700, y: y + option * 26, w: 220, h: 24 };
          const current = value === item.current;
          this.box(ctx, optionRow, { fill: current ? C.select : C.panel, line: current ? C.accent : C.line });
          this.text(ctx, value, optionRow.x + 10, optionRow.y + 17, { size: 13, weight: 600, color: current ? C.text : C.muted });
          if (value === item.factory) this.text(ctx, '*', optionRow.x + optionRow.w - 14, optionRow.y + 17, { size: 13, weight: 700, color: C.muted });
          this.region('shortcut', optionRow, { item: index, option });
        });
      }
      y += 30;
    });
    this.drawListFooter(ctx, 'WAVEFORM COLOR: THE MANUAL\'S FACTORY IS BLUE, AND THE PANEL DRAWS 3 BAND UNTIL IT IS CHANGED · MY SETTINGS SAVE TO THIS PAGE\'S STORAGE AND LOAD REFUSES DURING PLAYBACK (p.80, p.81, p.82)');
    this.drawListSelector(ctx);
  }

  /**
   * The Alphabet Jump strip (manual p.37): the character the cursor would jump to, one
   * touch target per character the open list has, with the character the model is
   * showing at the top. A list whose names share an initial has one letter; a list with
   * no names falls back to the whole alphabet, 0 to 9 and # for the rest.
   */
  drawAlphabetStrip(ctx) {
    // The strip draws the letters the list actually has, which is what the model jumps
    // between (manual p.37).
    const letters = this.alphabetLetters();
    const columns = letters.length > 12 ? 2 : 1;
    const perColumn = Math.ceil(letters.length / columns);
    const cellWidth = 40;
    const cellHeight = 15;
    const step = 17;
    const panel = { x: SCREEN_W - 108, y: 78, w: 100, h: 356 };
    this.box(ctx, panel, { fill: C.panel, line: C.accent });
    this.text(ctx, this.alphabetLetter, panel.x + 8, panel.y + 20, { size: 18, weight: 700, color: C.accent });
    this.text(ctx, 'ALPHABET', panel.x + 34, panel.y + 20, { size: 10, weight: 700, color: C.muted });
    letters.forEach((character, index) => {
      const column = Math.floor(index / perColumn);
      const line = index % perColumn;
      const box = { x: panel.x + 6 + column * (cellWidth + 6), y: panel.y + 30 + line * step, w: cellWidth, h: cellHeight };
      const current = character === this.alphabetLetter;
      this.box(ctx, box, { fill: current ? C.select : C.panel2, line: current ? C.accent : C.line });
      this.text(ctx, character, box.x + box.w / 2, box.y + 12, { size: 11, weight: 700, color: current ? C.text : C.muted, align: 'center' });
      this.region('letter', box, character);
    });
    this.drawButton(ctx, 'alphabet-off', '[LEAVE A–Z]', { x: panel.x, y: panel.y + panel.h + 4, w: panel.w, h: 20 });
  }

  /**
   * LCD BRIGHTNESS and JOG LCD BRIGHTNESS (manual p.75) dim what is drawn. The panel
   * paints at the top of the manual's 1 to 5 scale, so the factory 3 is a light wash
   * over the screen rather than a blackout.
   */
  drawBrightness(ctx, value, { width = SCREEN_W, height = SCREEN_H } = {}) {
    const dim = LCD_DIM[value] || 0;
    if (dim <= 0) return;
    ctx.fillStyle = `rgba(0, 0, 0, ${dim})`;
    ctx.fillRect(0, 0, width, height);
  }

  /** SCREEN SAVER (manual p.75): with the setting on, the screen goes dark after
   *  more than five minutes without use when no track is loaded. The manual's other
   *  case — one hundred minutes during pause or at the end of a track — is not
   *  modelled: a deck parked on a cue point is a deck in use. */
  drawScreenSaver(ctx) {
    if (this.screenSaver !== 'ON' || this.deck.track) return;
    if (performance.now() - this.lastInteraction < SCREEN_SAVER_MS) return;
    ctx.fillStyle = C.bg;
    ctx.fillRect(0, 0, SCREEN_W, SCREEN_H);
    this.text(ctx, 'SCREEN SAVER — TOUCH TO WAKE (p.75)', 24, SCREEN_H - 24, { size: 14, weight: 600, color: C.dim });
  }

  visibleWindow(count, cursor, rows) {
    if (count <= rows) return { start: 0 };
    const half = Math.floor(rows / 2);
    return { start: clamp(cursor - half, 0, Math.max(0, count - rows)) };
  }

  // ------------------------------------------------------------- overlays

  drawOverlay(ctx) {
    ctx.fillStyle = 'rgba(5,7,12,0.86)';
    ctx.fillRect(0, 0, SCREEN_W, SCREEN_H);
    const box = { x: 190, y: 76, w: 580, h: 330 };
    this.box(ctx, box, { fill: C.panel, line: C.accent });
    if (this.screen === 'KEY_SHIFT') this.drawKeyShift(ctx, box);
    else if (this.screen === 'BEAT_JUMP') this.drawBeatJump(ctx, box);
    else if (this.screen === 'BEAT_LOOP') this.drawBeatLoop(ctx, box);
    const back = { x: box.x + box.w - 100, y: box.y + 12, w: 88, h: 28 };
    this.drawButton(ctx, 'back', '[BACK]', back);
  }

  /** [KEY SHIFT]: [−] and [+] move a semitone at a time, [RESET] reverts (manual p.70). */
  drawKeyShift(ctx, box) {
    const deck = this.deck;
    const shift = deck.tempo.keyShift;
    this.text(ctx, 'KEY SHIFT', box.x + 20, box.y + 36, { size: 20, weight: 700 });
    this.text(ctx, 'one semitone per press · [RESET] reverts (manual p.70)', box.x + 20, box.y + 58, { size: 13, weight: 400, color: C.muted });
    const key = deck.track ? `${deck.track.key || '--'}${deck.track.keyName ? ` ${deck.track.keyName}` : ''}` : '--';
    this.text(ctx, `KEY ${key} ${shift ? (shift > 0 ? `+${shift}` : shift) : ''}`, box.x + 20, box.y + 110, { size: 34, weight: 700, color: C.accent });
    this.text(ctx, `limit ±${KEY_SHIFT_LIMIT} semitones`, box.x + 20, box.y + 134, { size: 12, weight: 400, color: C.dim });
    const minus = { x: box.x + 20, y: box.y + 170, w: 120, h: 40 };
    const reset = { x: box.x + 160, y: box.y + 170, w: 120, h: 40 };
    const plus = { x: box.x + 300, y: box.y + 170, w: 120, h: 40 };
    this.drawButton(ctx, 'keyshift', '[ − ]', minus, { payload: -1 });
    this.drawButton(ctx, 'keyshift', '[RESET]', reset, { payload: 'reset' });
    this.drawButton(ctx, 'keyshift', '[ + ]', plus, { payload: 1 });
    this.text(ctx, 'The selector turns the same way while this screen is open.', box.x + 20, box.y + 250, { size: 13, weight: 500, color: C.muted });
  }

  /** The Beat Jump screen: the size list and the two jump directions (p.62–63). */
  drawBeatJump(ctx, box) {
    const deck = this.deck;
    this.text(ctx, 'BEAT JUMP', box.x + 20, box.y + 36, { size: 20, weight: 700 });
    this.text(ctx, 'touching a size sets it · [◀︎] and [▶︎] jump (manual p.62)', box.x + 20, box.y + 58, { size: 13, weight: 400, color: C.muted });
    BEAT_JUMP_SIZES.forEach((size, index) => {
      const row = { x: box.x + 20 + index * 66, y: box.y + 80, w: 60, h: 34 };
      const selected = size === deck.beatJumpState.beats;
      this.drawButton(ctx, 'row', formatBeats(size), row, { active: selected, payload: { list: 'BEAT_JUMP', index } });
    });
    const back = { x: box.x + 20, y: box.y + 150, w: 150, h: 44 };
    const forward = { x: box.x + 190, y: box.y + 150, w: 150, h: 44 };
    this.drawButton(ctx, 'jump', '[◀︎ JUMP]', back, { payload: -1 });
    this.drawButton(ctx, 'jump', '[JUMP ▶︎]', forward, { payload: 1 });
    this.text(ctx, `JUMP ${formatBeats(deck.beatJumpState.beats)} BEAT`, box.x + 20, box.y + 232, { size: 18, weight: 700, color: C.accent });
    this.text(ctx, 'A jump during loop playback moves the loop with it (p.62).', box.x + 20, box.y + 258, { size: 13, weight: 500, color: C.muted });
  }

  /** The Beat Loop screen: touching a number starts a loop of that length, and
   *  holding it with SLIP armed is Slip Beat Loop (manual p.55, p.64). */
  drawBeatLoop(ctx, box) {
    const deck = this.deck;
    this.text(ctx, 'BEAT LOOP', box.x + 20, box.y + 36, { size: 20, weight: 700 });
    this.text(ctx, 'touch a number to loop · hold it with SLIP armed for Slip Beat Loop (p.55, p.64)', box.x + 20, box.y + 58, { size: 13, weight: 400, color: C.muted });
    AUTO_LOOP_BEATS.forEach((beats, index) => {
      const column = index % 5;
      const line = Math.floor(index / 5);
      const row = { x: box.x + 20 + column * 108, y: box.y + 84 + line * 48, w: 96, h: 40 };
      const selected = beats === deck.autoLoopBeats;
      this.drawButton(ctx, 'beatloop', formatBeats(beats), row, { active: selected, payload: index, hold: true });
    });
    this.text(ctx, 'The manual does not list the selectable beat values, so this is the list the loop section uses (p.55, p.74).', box.x + 20, box.y + 240, { size: 12, weight: 400, color: C.dim });
  }

  // ------------------------------------------------------------- grid adjust

  activateGrid(action) {
    const deck = this.deck;
    switch (action) {
      case 'snap':
        deck.snapGridToCue();
        this.pendingGridBars = 0;
        this.note('SNAP GRID: first beat on the cue point');
        break;
      case 'shift':
        deck.shiftGridBars(this.pendingGridBars);
        this.note(`SHIFT GRID: ${this.pendingGridBars.toFixed(2)} bar`);
        this.pendingGridBars = 0;
        break;
      case 'half-back':
        deck.shiftGridBeats(-0.5);
        break;
      case 'half-forward':
        deck.shiftGridBeats(0.5);
        break;
      case 'reset':
        deck.resetGrid();
        this.pendingGridBars = 0;
        this.note('GRID RESET');
        break;
      case 'bpm-down':
        deck.setGridBpm(deck.grid.bpm - GRID_BPM_STEP);
        break;
      case 'bpm-up':
        deck.setGridBpm(deck.grid.bpm + GRID_BPM_STEP);
        break;
      case 'tap':
        if (!deck.tapTempo(performance.now() / 1000)) this.note('TAP: keep tapping');
        break;
      default:
        break;
    }
  }

  // ------------------------------------------------------------------ drawing

  /** WAVEFORM COLOR (manual p.80): the three sets the setting offers. The panel
   *  draws 3 BAND, which is the band split it has always drawn, until it is changed
   *  on the shortcut screen. */
  bandColors() {
    return WAVEFORM_COLORS[this.waveColor] || WAVEFORM_COLORS['3 BAND'];
  }

  /**
   * The overall waveform (p.23) never moves — only the progress drawn over it does —
   * so it is painted once into a bitmap at the screen's pixel scale and copied each
   * frame. The bitmap is repainted when the track, the waveform colours or the
   * screen's size change.
   */
  drawOverviewWave(ctx, track, box) {
    // The bitmap needs a real canvas to paint into and the context's scale to paint
    // at; a context that has neither (a recording one) is drawn into directly.
    const transform = typeof ctx.getTransform === 'function' ? ctx.getTransform() : null;
    if (!transform || typeof document === 'undefined') {
      this.drawWave(ctx, track.waveform.overview, box.x, box.y, box.w, box.h, 0, 1, { mirror: false });
      return;
    }
    const scale = Math.hypot(transform.a, transform.b);
    const colors = this.bandColors();
    const key = `${box.w}x${box.h}@${scale}:${colors.low}:${colors.mid}:${colors.high}`;
    let cache = this.overviewCache;
    if (!cache || cache.track !== track || cache.key !== key) {
      const canvas = cache ? cache.canvas : document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(box.w * scale));
      canvas.height = Math.max(1, Math.round(box.h * scale));
      const paint = canvas.getContext('2d');
      paint.setTransform(scale, 0, 0, scale, 0, 0);
      this.drawWave(paint, track.waveform.overview, 0, 0, box.w, box.h, 0, 1, { mirror: false });
      cache = { canvas, track, key };
      this.overviewCache = cache;
    }
    ctx.drawImage(cache.canvas, box.x, box.y, box.w, box.h);
  }

  /**
   * Paint a band-split waveform over [start, start + span] of the track (fractions
   * of its length). A window that runs off either end of the track leaves that part
   * empty, so the playback point stays where the screen puts it at the very start
   * and end of a track. `mirror` draws about the centre line (the enlarged views);
   * without it the bars stand on the baseline (the overall waveform, p.23).
   */
  drawWave(ctx, band, x, y, width, height, start, span, { mirror = true } = {}) {
    const columns = Math.min(WAVE_COLUMNS * 2, Math.max(32, Math.floor(width / 2)));
    const half = mirror ? height / 2 : height;
    const baseline = mirror ? y + half : y + height;
    const colors = this.bandColors();
    if (this.waveColor === 'RGB') {
      this.drawWaveRgb(ctx, band, x, width, columns, half, baseline, start, span, mirror);
      return;
    }
    const bands = [
      { data: band.low, color: colors.low, scale: 1 },
      { data: band.mid, color: colors.mid, scale: 0.7 },
      { data: band.high, color: colors.high, scale: 0.45 },
    ];
    const last = band.all.length - 1;
    const barWidth = Math.max(1, width / columns - 0.5);
    // One path and one fill per band, drawn low to high so each band lies over the
    // one below it, as it would bar by bar: the columns never overlap, so the order
    // across columns does not matter. A fillRect and a fillStyle change per bar is
    // thousands of canvas calls a frame across the two decks' views.
    for (const { data, color, scale } of bands) {
      ctx.beginPath();
      for (let column = 0; column < columns; column += 1) {
        const ratio = start + (span * column) / columns;
        if (ratio < 0 || ratio > 1) continue;
        const index = Math.floor(ratio * last);
        const total = band.all[index] || 0;
        if (total <= 0.001) continue;
        const value = (data[index] || 0) * scale;
        if (value <= 0.002) continue;
        const barX = x + (width * column) / columns;
        const barHeight = value * half * total;
        ctx.rect(barX, baseline - barHeight, barWidth, mirror ? barHeight * 2 : barHeight);
      }
      ctx.fillStyle = color;
      ctx.fill();
    }
  }


  /**
   * WAVEFORM COLOR RGB (manual p.80), drawn the way rekordbox's RGB waveform is: one bar
   * per column whose colour mixes the band energies — red for LOW, green for MID, blue
   * for HIGH — so a kick reads red, a vocal green/yellow, hats blue/white, and the bar's
   * height is the column's overall level. Colours are bucketed so a frame is a few dozen
   * fills instead of one per bar.
   */
  drawWaveRgb(ctx, band, x, width, columns, half, baseline, start, span, mirror) {
    const last = band.all.length - 1;
    const barWidth = Math.max(1, width / columns - 0.5);
    const buckets = new Map();
    const q = (v) => Math.round(Math.max(0, Math.min(1, v)) * 7);
    for (let column = 0; column < columns; column += 1) {
      const ratio = start + (span * column) / columns;
      if (ratio < 0 || ratio > 1) continue;
      const index = Math.floor(ratio * last);
      const total = band.all[index] || 0;
      if (total <= 0.001) continue;
      const low = band.low[index] || 0; const mid = (band.mid[index] || 0) * 1.3; const high = (band.high[index] || 0) * 1.8;
      const peak = Math.max(low, mid, high, 1e-6);
      const key = `${q(low / peak)}${q(mid / peak)}${q(high / peak)}`;
      const barHeight = total * half;
      if (!buckets.has(key)) buckets.set(key, []);
      buckets.get(key).push([x + (width * column) / columns, barHeight]);
    }
    for (const [key, bars] of buckets) {
      const [r, g, b] = key.split('').map((d) => Math.round(60 + (Number(d) / 7) * 195));
      ctx.beginPath();
      for (const [barX, barHeight] of bars) ctx.rect(barX, baseline - barHeight, barWidth, mirror ? barHeight * 2 : barHeight);
      ctx.fillStyle = `rgb(${r},${g},${b})`;
      ctx.fill();
    }
  }

  /**
   * The jog wheel (manual p.16 items 49–50, p.26), drawn in the photograph's pixels
   * about the canvas centre: the silver outer edge (r 362–343), the dimpled rim that
   * turns with the platter (343–290), the bright inner rim, the grooved platter top,
   * and the jog display in the middle (r 112) with the MODE, SLIP, VINYL, SYNC, BEAT
   * SYNC and MASTER legends printed round it, each lit in its colour while that
   * state is on.
   */
  drawJog() {
    const scale = this.jogScale || 1;
    const size = JOG_SIZE;
    const c = size / 2;
    const deck = this.deck;
    const R = JOG_DISPLAY_RADIUS;

    // The fixed layer: the metal (painted once per size, `jogLayers`) and on the jog
    // display's disc the ring illumination and the legends.
    let ctx = this.jogCtx;
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    ctx.clearRect(0, 0, size, size);
    ctx.drawImage(this.jogLayers(ctx.canvas.width).base, 0, 0, size, size);

    // The jog display (manual p.26, drawn after its figure): a dark disc with the
    // legends on its rim, the jog ring illumination as a band across it, the grey
    // playback point ring with its turning notch (the turning layer), and the artwork
    // in its red frame with the cue/loop/Hot Cue point marked on the frame (the top
    // layer). The jog ring illumination (p.76): JOG RING BRIGHTNESS sets how bright it
    // is, JOG RING INDICATOR blinks it through the last thirty seconds of the track,
    // and it takes the SLIP colour while Slip is on.
    const warn = this.jogRingIndicator === 'ON' && Boolean(deck.track) && deck.remaining <= JOG_RING_WARN_SECONDS;
    const blink = !warn || Math.floor(performance.now() / 400) % 2 === 0;
    const ringAlpha = (JOG_RING_ALPHA[this.jogRingBrightness] ?? JOG_RING_ALPHA['2']) * (blink ? 1 : 0.12);
    if (ringAlpha > 0) {
      ctx.save();
      ctx.beginPath();
      ctx.arc(c, c, R - 3, 0, Math.PI * 2);
      ctx.clip();
      ctx.globalAlpha = ringAlpha;
      ctx.fillStyle = deck.slipEnabled ? SCREEN.red : '#1f86e8';
      ctx.fillRect(c - R, c - R * 0.34, R * 2, R * 0.68);
      ctx.restore();
    }

    // The legends, on a thin ring line broken where each one is printed (p.26).
    ctx.strokeStyle = '#4a4c51';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(c, c, R * 0.86, 0, Math.PI * 2);
    ctx.stroke();
    const legends = [
      { label: 'MODE', at: -90, lit: true, color: '#9ea1a7' },
      { label: 'VINYL', at: -48, lit: deck.jogMode === 'VINYL', color: SCREEN.blue },
      { label: 'MASTER', at: 48, lit: deck.master, color: SCREEN.orange },
      { label: 'BEAT SYNC', at: 90, lit: true, color: '#9ea1a7' },
      { label: 'SYNC', at: 132, lit: deck.sync, color: '#ffffff' },
      { label: 'SLIP', at: -132, lit: deck.slipEnabled, color: SCREEN.red },
    ];
    ctx.font = `700 10px ${FONT}`;
    ctx.textAlign = 'center';
    for (const legend of legends) {
      const radians = (legend.at * Math.PI) / 180;
      const bottom = legend.at > 0;
      ctx.save();
      ctx.translate(c + Math.cos(radians) * R * 0.86, c + Math.sin(radians) * R * 0.86);
      ctx.rotate(radians + (bottom ? -Math.PI / 2 : Math.PI / 2));
      const width = this.legendWidth(ctx, legend.label) + 8;
      ctx.fillStyle = '#1a1a1c';
      ctx.fillRect(-width / 2, -7, width, 14);
      ctx.fillStyle = legend.lit ? legend.color : '#45474c';
      ctx.fillText(legend.label, 0, 4);
      ctx.restore();
    }
    ctx.textAlign = 'left';

    // The top layer: the artwork, the cue mark and the dimming over the whole disc.
    ctx = this.jogFaceCtx;
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    ctx.clearRect(0, 0, size, size);
    const ring = (outer, inner, fill) => jogRing(ctx, c, outer, inner, fill);
    // The artwork (item 2): the rig has no cover art, so the disc carries the
    // track's name on the device's colour.
    const art = ctx.createLinearGradient(c - 60, c - 60, c + 60, c + 60);
    art.addColorStop(0, deck.track ? this.deviceColor : '#1a1c20');
    art.addColorStop(1, deck.track ? '#2a0f33' : '#0d0e10');
    ring(R * 0.55, 0, deck.track ? SCREEN.red : '#2a2b2f');
    ring(R * 0.47, 0, art);
    if (deck.track) {
      ctx.save();
      ctx.beginPath();
      ctx.arc(c, c, R * 0.46, 0, Math.PI * 2);
      ctx.clip();
      const name = deck.track.name.toUpperCase();
      this.text(ctx, this.clip(ctx, name, 96, { size: 12, weight: 800 }), c, c + 8, { size: 12, weight: 800, color: '#ffffff', align: 'center' });
      if (deck.track.artist) this.text(ctx, this.clip(ctx, deck.track.artist.toUpperCase(), 90, { size: 10, weight: 700 }), c, c - 6, { size: 10, weight: 700, color: '#ffd23a', align: 'center' });
      ctx.restore();

      // Item 6: the cue/loop/Hot Cue point, a mark on the frame at its angle.
      const cueAt = deck.loops.active && deck.loops.in !== null ? deck.loops.in : deck.cuePoint;
      // It sits where the notch will stand when the track reaches that point.
      const cueTurn = (cueAt / PLATTER_SECONDS_PER_TURN) * Math.PI * 2 * deck.direction;
      ctx.save();
      ctx.translate(c, c);
      ctx.rotate(cueTurn);
      ctx.fillStyle = SCREEN.orange;
      ctx.fillRect(-4, -R * 0.56, 8, R * 0.1);
      ctx.restore();
    }

    // JOG LCD BRIGHTNESS (p.75) dims the jog display the way LCD BRIGHTNESS dims the
    // main screen: the top layer's dimming lies over the two layers under it.
    ctx.save();
    ctx.beginPath();
    ctx.arc(c, c, R, 0, Math.PI * 2);
    ctx.clip();
    this.drawBrightness(ctx, this.jogLcdBrightness, { width: size, height: size });
    ctx.restore();
  }

  /**
   * The turning layer, drawn at the platter's zero turn: the dimpled rim, and the jog
   * display's grey playback point ring with its notch (p.26 item 4). The ring is round,
   * so turning it with the notch changes nothing but the notch. Drawn once per bitmap
   * size; `turnJog` turns it.
   */
  drawJogSpin() {
    const scale = this.jogScale || 1;
    const size = JOG_SIZE;
    const c = size / 2;
    const R = JOG_DISPLAY_RADIUS;
    const ctx = this.jogSpinCtx;
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    ctx.clearRect(0, 0, size, size);
    ctx.drawImage(this.jogLayers(ctx.canvas.width).rim, 0, 0, size, size);
    jogRing(ctx, c, R * 0.72, R * 0.55, '#d9dadc');
    ctx.fillStyle = '#000000';
    ctx.fillRect(c - 5, c - R * 0.74, 10, R * 0.2);
  }

  /** A jog legend's printed width, measured once per label. */
  legendWidth(ctx, label) {
    if (!this.legendWidths) this.legendWidths = new Map();
    let width = this.legendWidths.get(label);
    if (width === undefined) {
      width = ctx.measureText(label).width;
      this.legendWidths.set(label, width);
    }
    return width;
  }

  /**
   * The jog's metal as two bitmaps at the jog canvas's pixel size: `base`, everything
   * that never moves — the silver edge, the dark rim bed, the bright inner rim, the
   * grooved platter with its sheen and the jog display's dark disc — and `rim`, the
   * finger dimples alone on a clear ground, which `drawJog` turns with the platter.
   * The dimples sit between r 293 and r 341, inside the rim bed and clear of every
   * fixed part, so drawing them over the finished base is what painting them in
   * order was. Repainted only when the bitmap size changes.
   */
  jogLayers(pixels) {
    if (this.jogCache && this.jogCache.pixels === pixels) return this.jogCache;
    const size = JOG_SIZE;
    const c = size / 2;
    const scale = pixels / size;
    const layer = () => {
      const bitmap = document.createElement('canvas');
      bitmap.width = pixels;
      bitmap.height = pixels;
      const ctx = bitmap.getContext('2d');
      ctx.setTransform(scale, 0, 0, scale, 0, 0);
      return { bitmap, ctx };
    };

    const base = layer();
    let ctx = base.ctx;
    const metal = (outer, inner, spin = 0) => {
      const gradient = ctx.createConicGradient(spin, c, c);
      [['#8d9097', 0], ['#e9ebee', 0.12], ['#9a9ea5', 0.25], ['#dfe2e6', 0.4], ['#8a8e95', 0.52], ['#eceef0', 0.66], ['#979aa1', 0.8], ['#dadde1', 0.92], ['#8d9097', 1]]
        .forEach(([color, stop]) => gradient.addColorStop(stop, color));
      jogRing(ctx, c, outer, inner, gradient);
    };
    // The silver outer edge, the side of the jog, and the dark bed of the dimpled rim.
    metal(362, 343);
    jogRing(ctx, c, 343, 341, '#4a4c50');
    jogRing(ctx, c, 341, 290, '#2b2c2f');
    // The bright inner rim and the platter top with its fine grooves.
    metal(290, 283, 0.6);
    jogRing(ctx, c, 283, 112, '#0b0b0c');
    ctx.strokeStyle = 'rgba(255,255,255,0.035)';
    ctx.lineWidth = 1;
    for (let r = 118; r < 282; r += 3) {
      ctx.beginPath();
      ctx.arc(c, c, r, 0, Math.PI * 2);
      ctx.stroke();
    }
    // A soft sheen across the platter, fixed to the room rather than the platter.
    const sheen = ctx.createLinearGradient(c - 280, c - 280, c + 280, c + 280);
    sheen.addColorStop(0, 'rgba(255,255,255,0.07)');
    sheen.addColorStop(0.45, 'rgba(255,255,255,0)');
    sheen.addColorStop(1, 'rgba(255,255,255,0.03)');
    jogRing(ctx, c, 283, 112, sheen);
    // The jog display's dark disc, under everything drawn on it each frame.
    jogRing(ctx, c, JOG_DISPLAY_RADIUS, 0, '#1a1a1c');

    // The dimpled rim: dark metal with the oval finger dimples, drawn about the centre
    // at the platter's zero turn.
    const rim = layer();
    ctx = rim.ctx;
    ctx.translate(c, c);
    for (let i = 0; i < 24; i += 1) {
      ctx.save();
      ctx.rotate((i / 24) * Math.PI * 2);
      const dimple = ctx.createRadialGradient(0, -318, 2, 0, -316, 26);
      dimple.addColorStop(0, '#46484d');
      dimple.addColorStop(0.7, '#2f3034');
      dimple.addColorStop(1, '#1d1e21');
      ctx.fillStyle = dimple;
      ctx.beginPath();
      ctx.ellipse(0, -317, 19, 24, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#18191b';
      for (const dot of [-1, 1]) {
        ctx.beginPath();
        ctx.arc(dot * 30, -330, 2.2, 0, Math.PI * 2);
        ctx.arc(dot * 26, -304, 2.2, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    this.jogCache = { pixels, base: base.bitmap, rim: rim.bitmap };
    return this.jogCache;
  }
}

/** The jog display's radius in the photograph's pixels (manual p.26). */
const JOG_DISPLAY_RADIUS = 112;

/** Fill the ring between two radii about the jog's centre (a disc when `inner` is 0). */
function jogRing(ctx, c, outer, inner, fill) {
  ctx.beginPath();
  ctx.arc(c, c, outer, 0, Math.PI * 2);
  if (inner > 0) ctx.arc(c, c, inner, 0, Math.PI * 2, true);
  ctx.fillStyle = fill;
  ctx.fill('evenodd');
}
