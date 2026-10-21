// Portions (c) Dinkum, MIT, see THIRD-PARTY-NOTICES.md. Other parts Copyright (c) 2026 M3DS AI. All rights reserved. See LICENSE.
import { Playhead, VINYL_SPEED_ADJUST_MODES } from './transport.js';
import { TempoControl, keySyncShift, isRelatedKey } from './tempo.js';
import { LoopState, AUTO_LOOP_BEATS } from './loop.js';
import { CueBank } from './hotcues.js';
import { BeatJumpState } from './beatjump.js';
import { BeatGrid, TapTempo } from './beatgrid.js';
import { MediaList, memoryStore, MEDIA_CONTINUE_WRAPS, PLAYLIST_FROM_TAGS_NAME, PLAYLIST_FROM_LIST_NAME, FILTER_BLOCKED_LEVELS, FILTER_BPM_DEFAULT, FILTER_BPM_STEPS, FILTER_BPM_LIMITS, FILTER_MY_TAG_MATCH, FILTER_RANGE_MAX, INGEST_SKIP_REASONS, fileNameOf, alphabetLetter, defaultFilter } from './media.js';
import { clamp, snapToStep, formatTime, TIME_MODES } from './units.js';

/** QUANTIZE BEAT VALUE: 1/8, 1/4, 1/2 or 1 beat (manual p.74), factory set to 1. */
export const QUANTIZE_BEATS = [0.125, 0.25, 0.5, 1];

/** AUTO CUE LEVEL: the sound pressure level Auto Cue treats as silence (manual p.74). */
export const AUTO_CUE_LEVELS = ['-78dB', '-72dB', '-66dB', '-60dB', '-54dB', '-48dB', '-42dB', '-36dB', 'MEMORY'];

/**
 * The colour [AUTO CUE] lights up in when [AUTO CUE LEVEL] is [MEMORY] (manual p.74):
 * "• [MEMORY] sets the cue point closest to the beginning of a track to an Auto Cue
 * point. [AUTO CUE] lights up in white on the screen." The manual prints no colour for
 * the dB levels, so those are left to the panel rather than invented here.
 */
export const AUTO_CUE_MEMORY_LIGHT = 'white';

/**
 * [BACKGROUND COLOR] (manual p.18): "Sets the icon's background color" for a storage
 * device, and "this setting is also applied to the colors for the SD memory card
 * indicator, USB indicator, and a part of the touch display". The manual prints no
 * colour list at all — only what the setting does — so these five are the model's own
 * palette and are not presented as the manual's values.
 */
export const DEVICE_COLORS = ['#00a6ff', '#00e07a', '#ff9b21', '#ff3b5c', '#ff5ecb'];

/**
 * The [SOURCE] indicator's colour in standby mode (manual p.15: "Lights up in the
 * relevant color for the storage device (SD, USB) being used (page 18), or in standby
 * mode"). The colour it takes for a storage device is that device's [BACKGROUND COLOR]
 * (p.18); the manual prints no colour for standby, so this one is the model's.
 */
export const SOURCE_STANDBY_COLOR = '#7f90ad';

/**
 * The unit's own connections and slots (manual p.17 rear panel, p.33 SD, p.34 USB). The
 * manual prints each of them and what it is for; a page has none of them, so the model
 * holds them as the inventory of what the rig cannot honour, with the page each is
 * printed on and why. `why` is the reason the panel reports, not a manual value.
 */
export const UNIT_PORTS = [
  { name: 'SD memory card slot', page: 33, why: 'a physical card slot' },
  { name: 'SD memory card indicator', page: 33, why: 'it blinks while a card is being read' },
  { name: 'USB port', page: 34, why: 'a physical socket for a storage device' },
  { name: 'USB STOP', page: 34, why: 'it disconnects a USB device from the unit' },
  { name: 'USB indicator', page: 34, why: 'it blinks while a USB device is being read' },
  { name: 'AUDIO OUT L/R', page: 17, why: 'analog output terminals; the rig sums one output in the page' },
  { name: 'DIGITAL OUT', page: 17, why: 'a coaxial S/PDIF terminal' },
  { name: 'LINK', page: 17, why: 'PRO DJ LINK is a LAN; the rig links its two decks in the page' },
  { name: 'USB (PC/Mac)', page: 17, why: 'a USB upstream port for a computer' },
];

/**
 * PLAY MODE: what the deck does at the end of a track (manual p.75). The manual prints the
 * values in the order "[CONTINUE], [SINGLE]" and stars [SINGLE], and the utility screen
 * draws its options band in the order the table prints, so the list is held the way the
 * manual writes it rather than the way the SINGLE/CONTINUE indicator reads.
 */
export const PLAY_MODES = ['CONTINUE', 'SINGLE'];

/** The DIRECTION FWD, REV, SLIP REV lever's three positions (manual p.16, p.64). */
export const DIRECTION_LEVER = ['FWD', 'REV', 'SLIP_REV'];

/**
 * How many beats the Emergency Loop plays at the end of the track. The manual
 * documents the loop and not its length (p.57), so the model holds a whole bar —
 * the shortest length the deck's own BEAT LOOP list offers that keeps a bar of
 * music running (manual p.55).
 */
export const EMERGENCY_LOOP_BEATS = 4;

/**
 * One step of frame search. The manual documents that SEARCH and the jog move the
 * pause position a frame at a time and gives no frame size (p.47), so the model
 * holds the deck's own frame unit, 1/75 s.
 */
export const FRAME_SECONDS = 1 / 75;

/**
 * Tracks the jog cycles through per whole turn in Super Fast Track Search. The
 * manual documents the operation and not its rate (p.47, p.49).
 */
export const SUPER_FAST_TRACKS_PER_TURN = 1;

/**
 * Seconds of track per whole turn of the jog in Super Fast Search, the wind that a
 * held SEARCH button and the platter give. The manual documents the operation and no
 * rate (p.47, p.49), so this is a choice: half a minute a turn reads as a wind
 * rather than a step, and a partial turn moves proportionally.
 */
export const SUPER_FAST_SECONDS_PER_TURN = 30;

/**
 * How close to the start of a track counts as standing on it, which is what the
 * second press of TRACK SEARCH backwards reads. The manual says "press the button
 * twice" and gives no window (p.47), so the model takes the playhead's own position
 * as the second press rather than timing the two presses.
 */
export const TRACK_START_SECONDS = 1e-3;

/**
 * The browse hierarchy this model holds (manual p.18–20, p.24–25, p.35–45): the
 * [SOURCE] screen at the top, the deck's track list below it, and the categories the
 * unit's own lists add — the [PLAYLIST] category a playlist built on the deck lives in
 * (p.45), the TAG LIST (p.43), the SEARCH screen (p.36) and the HISTORY list (p.41).
 * A storage device's deeper levels — the library's artist, album and folder
 * categories, MATCHING and HOT CUE BANK — are the library's business and are not held.
 */
export const BROWSE_LEVELS = ['SOURCE', 'TRACKS', 'PLAYLIST', 'TAGLIST', 'SEARCH', 'HISTORY'];

/** LOAD LOCK: whether another track can be loaded during playback (manual p.35, p.74). */
export const LOAD_LOCK_SETTINGS = ['UNLOCK', 'LOCK'];

/**
 * HOT CUE AUTO LOAD: whether a track's Hot Cues are called up when it is loaded
 * (manual p.59, p.74). The factory setting is [ON].
 */
export const HOT_CUE_AUTO_LOAD_SETTINGS = ['OFF', 'rekordbox SETTING', 'ON'];

/**
 * The A. HOT CUE indicator's colours (manual p.59, p.60): red for [ON], which calls up
 * Hot Cues from all tracks, and white for [rekordbox SETTING], which calls them up only
 * from tracks that carry the rekordbox hot-cue-auto-load flag.
 */
export const HOT_CUE_AUTO_LOAD_LIGHT = { ON: 'red', 'rekordbox SETTING': 'white' };

/**
 * PLAYER No. (manual p.76): "Sets the player number. ... [AUTO] is set by default" and
 * the manual also says the setting cannot be changed while a storage device is
 * connected. The rig's device is always connected — the [SOURCE] screen's one device is
 * the deck's own media list — so what the number holds here is the label the display
 * shows, and the deck takes a change because nothing in the rig depends on it.
 */
export const PLAYER_NUMBERS = ['AUTO', '1', '2', '3', '4', '5', '6'];

/** DUPLICATION (manual p.76): which players the unit's settings are copied to. */
export const DUPLICATION_TARGETS = ['ALL', 'PLAYER 1', 'PLAYER 2', 'PLAYER 3', 'PLAYER 4', 'PLAYER 5', 'PLAYER 6'];

/** MIDI CHANNEL (manual p.76): the MIDI channel, 1 to 16, factory set to 1. */
export const MIDI_CHANNELS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11', '12', '13', '14', '15', '16'];

/** AUTO STANDBY (manual p.77): OFF, ON — factory set to ON. */
export const AUTO_STANDBY_SETTINGS = ['OFF', 'ON'];

/**
 * The four hours without use AUTO STANDBY counts (manual p.78): "the unit enters
 * standby mode after four hours without use if no storage device and no PC/Mac are
 * connected and the unit is not in a PRO DJ LINK network".
 */
export const AUTO_STANDBY_SECONDS = 4 * 60 * 60;

/**
 * The items the manual marks with a dagger in the [UTILITY] settings table (p.74–76). The
 * dagger is the manual's own column and it decides two things: "The settings marked with †
 * in this table are copied" when [DUPLICATION] is executed (p.76), and "The settings marked
 * with † in the [UTILITY] settings table are saved" by My Settings (p.81). Fifteen of the
 * table's twenty-eight rows carry it: the eight of DJ SETTING, the two brightnesses and
 * LANGUAGE in DISPLAY (LCD), and the four of DISPLAY (INDICATOR). [SCREEN SAVER], [TOUCH
 * DISPLAY CALIBRATION], the three PRO DJ LINK items, [AUTO STANDBY], [OUTPUT ATT.],
 * [HISTORY NAME] and [DEFAULT] carry no dagger, so none of them travels in a My Settings
 * file or in a duplication — which is also why a duplication does not carry PLAYER No. to
 * the other players, since each of them needs its own number.
 */
export const UTILITY_DAGGER_ITEMS = [
  'LOAD LOCK',
  'QUANTIZE BEAT VALUE',
  'BEAT JUMP BEAT VALUE',
  'HOT CUE AUTO LOAD',
  'HOT CUE COLOR',
  'AUTO CUE LEVEL',
  'VINYL SPEED ADJUST',
  'PLAY MODE',
  'LCD BRIGHTNESS',
  'JOG LCD BRIGHTNESS',
  'LANGUAGE',
  'SLIP FLASHING',
  'ON AIR DISPLAY',
  'JOG RING BRIGHTNESS',
  'JOG RING INDICATOR',
];

/**
 * The settings the manual lists beside the daggered ones, in its own words and in both of
 * the places it lists them (p.76, p.81): "Time display mode, Auto Cue, jog mode, tempo
 * range, Master Tempo, Quantize, Beat Sync, and phase meter". The phase meter is the
 * panel's own display setting, so a caller that holds it adds it to the snapshot it saves.
 */
export const ALSO_SAVED_SETTINGS = [
  'Time display mode', 'Auto Cue', 'jog mode', 'tempo range',
  'Master Tempo', 'Quantize', 'Beat Sync', 'phase meter',
];

/**
 * The key My Settings are kept under in the deck's settings store (manual p.81). One
 * unit has one My Settings file, so the key is the deck's own and the store is what a
 * caller keeps the decks apart with.
 */
export const MY_SETTINGS_STORE_KEY = 'my-settings';

/**
 * The INFO screen's four rows (manual p.77): the label the manual prints, and the field
 * the deck holds for it. `unitInfoRows` says what each row can truthfully report.
 */
export const UNIT_INFO_FIELDS = [
  ['VERSION No.', 'version'],
  ['IP ADDRESS', 'address'],
  ['SERIAL No.', 'serial'],
  // LICENSE row removed from INFO (owner, 21 Oct 2026); licences are in /LICENSE and /THIRD-PARTY-NOTICES.md.
];

/**
 * What each INFO row means once it has a value and once it has not (manual p.77). The
 * manual's INFO describes a physical unit, so a row a page cannot answer for says which
 * fact it is missing rather than showing an invented one.
 */
const UNIT_INFO_NOTES = {
  version: {
    known: 'the rig\'s own version; the unit\'s firmware version is not something a page has',
    unknown: 'a page has no firmware version of its own unless it is handed one',
  },
  address: {
    known: 'the address this page was served from, not a PRO DJ LINK address',
    unknown: 'a page has no PRO DJ LINK address',
  },
  serial: {
    known: 'the rig has no hardware serial number, and a page cannot read one',
    unknown: 'a page cannot read a hardware serial number',
  },
  license: {
    known: 'the licence this rig is published under; the unit\'s firmware licences are its own',
    unknown: 'the unit\'s software licences belong to its firmware',
  },
};

/** The states a set being read onto the list passes through (manual p.18, p.33). */
export const INGEST_STATES = ['IDLE', 'READING', 'DONE'];

/** An ingest record with nothing in it: no set has been read. */
function idleIngest() {
  return { state: 'IDLE', total: 0, read: 0, added: [], skipped: [] };
}

/**
 * A track's identity for HOT CUE AUTO LOAD: the name and the artist, which is what the
 * media list identifies a listed track by, so the cues follow the track rather than the
 * line it happens to be on. A track that carries no name has no identity and nothing is
 * remembered for it.
 */
export function hotCueStoreKey(track) {
  if (!track) return null;
  const key = `${track.artist || ''}::${track.name || ''}`;
  return key === '::' ? null : key;
}

/**
 * The hot cue store a deck starts with: `{ read(key), write(key, value) }` over a map,
 * so the model remembers a track's Hot Cues and loops without touching the DOM and the
 * tests can drive it. The browser's localStorage is the only persistence a web page
 * has, so the audio layer hands in a store that wraps it through `Deck.setHotCueStore`;
 * this one is what a deck uses until it is given something else.
 */
export function memoryHotCueStore(initial = {}) {
  return memoryStore(initial);
}

/**
 * Deck — one CDJ-3000, as a model.
 *
 * A track is `{ name, artist, bpm, key, keySemitone, duration, waveform }`; `bpm`
 * seeds the beat grid, which every quantised feature works against. `autoCueSeconds`
 * is where the first sound sits, which is all Auto Cue needs. The deck owns no
 * audio: it advances a playhead in audio seconds and publishes the numbers the
 * audio engine turns into sound (rate, loop range, direction, pitch ratio).
 *
 * The tracks it can play come from `Deck.media` (src/core/media.js), a list of what
 * the deck has been given — the demo library it boots with, plus every file that is
 * loaded on it. The deck cannot decode or synthesise anything, so turning a listed
 * entry into a playable track is `Deck.mediaLoader`, which the audio layer installs.
 *
 * Beside the music the deck holds the unit's own settings (manual p.74–77): the load
 * lock and the other UTILITY items, the PRO DJ LINK number, the MIDI channel and AUTO
 * STANDBY. One snapshot of them is what DUPLICATION copies to another player and what My
 * Settings save to a storage device (p.76, p.81).
 */
export class Deck {
  constructor({ id = 'A', tempoRange = 10, vinylSpeedAdjust = 0, vinylSpeedAdjustMode = 'TOUCH', quantize = true, media } = {}) {
    this.id = id;
    this.playhead = new Playhead({ vinylSpeedAdjust, vinylSpeedAdjustMode });
    this.tempo = new TempoControl({ range: tempoRange });
    this.loops = new LoopState();
    this.cues = new CueBank();
    this.beatJumpState = new BeatJumpState();
    this.tapTempo = new TapTempo();
    this.grid = new BeatGrid(120, 0);
    this.track = null;
    this.media = new MediaList(media);
    this.mediaLoader = null;
    this.loadedEntryId = null;
    this.browseLevel = 'TRACKS';
    this.quantize = quantize;
    this.quantizeBeats = 1;
    this.timeMode = 'REMAIN';
    this.autoCue = false;
    this.autoCueLevel = 'MEMORY';
    this.playMode = 'SINGLE';
    this.jogMode = 'VINYL';
    this.jogTouching = false;
    this.jogOuter = false;
    this.jogTension = 0.5;
    this.directionLever = 'FWD';
    this.sync = false;
    this.master = false;
    this.cueSampler = false;
    this.pauseSlipped = false;
    this.cuePoint = 0;
    this.autoLoopBeats = 4;
    this.slipEnabled = false;
    this.slipBeatLoop = false;
    this.bendFrame = false;
    this.mixerChannel = null;
    this.frame = 0;
    this.emergencyLoop = false;
    this.pendingActiveLoop = null;
    this.touchCue = null;
    this.searchQuery = '';
    this.searchResults = [];
    this.trackSearchTurns = 0;
    // LOAD LOCK and HOT CUE AUTO LOAD are UTILITY settings with factory values (manual
    // p.74): the lock is off, and a loaded track's Hot Cues are called up by default.
    this.loadLock = 'UNLOCK';
    this.hotCueAutoLoad = 'ON';
    this.hotCueStore = memoryHotCueStore();
    // The unit's own settings (manual p.76, p.77), each at the manual's factory value:
    // the number it answers to, the players a DUPLICATION is aimed at, its MIDI channel
    // and whether it stands by when it is left alone. They change nothing musical, which
    // is why they live beside the load lock rather than in a second model.
    this.playerNumber = 'AUTO';
    this.duplication = 'ALL';
    this.midiChannel = '1';
    this.autoStandby = 'ON';
    // The storage device's [BACKGROUND COLOR] (manual p.18), which is the colour the
    // device icon, the [SOURCE] indicator and the SD/USB indicators take. The manual
    // prints no colour list, so DEVICE_COLORS is the model's own palette and the two
    // decks start on different colours only so the rig can tell them apart.
    this.deviceColor = DEVICE_COLORS[id === 'B' ? 2 : 0];
    // The saved cue or loop point CUE/LOOP CALL last called up (manual p.52, p.57),
    // which is the point [DELETE] removes.
    this.calledMemory = null;
    // AUTO STANDBY counts the time the unit has been left alone (manual p.78), and the
    // deck has to be told when it was used, which is what `noteUse` is for.
    this.idleSeconds = 0;
    // What the INFO screen can truthfully report about this unit (manual p.77): the page
    // hands in what it knows of itself, and a field nothing was handed in for reads as
    // unknown rather than as an invented number.
    this.unitInfo = { version: null, address: null, serial: null, license: null };
    // My Settings live in a store of their own (manual p.81), the same `{ read, write }`
    // shape the library and the Hot Cues use.
    this.settingsStore = memoryStore();
    // The set being read onto the list (manual p.18, p.33).
    this.ingest = idleIngest();
    // How long the loaded track has actually run, which is what HISTORY records (p.41).
    this.playedSeconds = 0;
    this.filter = defaultFilter();
    this.filterOn = false;
    this.alphabetJump = false;
  }

  // ---------------------------------------------------------------- read model

  get loaded() {
    return this.track !== null;
  }

  get trackSeconds() {
    return this.track ? this.track.duration : 0;
  }

  get position() {
    return this.playhead.position;
  }

  get playing() {
    return this.playhead.playing;
  }

  get rate() {
    return this.tempo.rate;
  }

  get bpm() {
    return this.grid.bpm * this.rate;
  }

  get beatSeconds() {
    return 60 / this.bpm;
  }

  get remaining() {
    return Math.max(0, this.trackSeconds - this.position);
  }

  get elapsed() {
    return this.position;
  }

  get beat() {
    return this.grid.positionToBeat(this.position);
  }

  get bar() {
    return this.grid.barPosition(this.position);
  }

  /** Beat number inside the bar, 1-based, for the beat count display. */
  get beatInBar() {
    return this.grid.barPosition(this.position).beat;
  }

  /** Position inside the current beat, 0..1: the phase meter's beat reading (manual p.22). */
  get phase() {
    return this.grid.phase(this.position);
  }

  get atEnd() {
    return this.playhead.atEnd;
  }

  get direction() {
    return this.playhead.direction;
  }

  get atCuePoint() {
    return Math.abs(this.position - this.cuePoint) < 1e-6;
  }

  /**
   * True while the Emergency Loop holds the deck. "You cannot DJ during Emergency
   * Loop playback" (manual p.57): every control that plays, cues, loops, jumps,
   * scratches or searches a track is refused while this is set. The settings and the
   * browse and search screens stay live, because loading a track is what cancels it.
   */
  get locked() {
    return this.emergencyLoop;
  }

  /** The loop section is locked while the Emergency Loop runs — nothing but a load ends it (manual p.57). */
  get lockLoop() {
    return this.emergencyLoop;
  }

  /** The loaded track's number in the media list, 1-based, for the display (manual p.21). */
  get trackNumber() {
    return this.media.indexOf(this.loadedEntryId) + 1;
  }

  /** The entry the loaded track came from — the list line the deck is standing on. */
  get loadedEntry() {
    return this.media.entryAt(this.media.indexOf(this.loadedEntryId));
  }

  /**
   * The entry after the loaded one: the track CONTINUE plays and TRACK SEARCH jumps to.
   * Null when the loaded track is not in the list — a track that was deleted from it
   * while it played (manual p.44) leaves nothing to follow — or when the list ends
   * here and `MEDIA_CONTINUE_WRAPS` is off.
   */
  nextEntry() {
    const index = this.media.indexOf(this.loadedEntryId);
    if (index < 0) return null;
    const next = index + 1;
    if (next < this.media.length) return this.media.entryAt(next);
    return MEDIA_CONTINUE_WRAPS ? this.media.entryAt(0) : null;
  }

  /** The entry before the loaded one, which a second TRACK SEARCH backwards reaches. */
  previousEntry() {
    const index = this.media.indexOf(this.loadedEntryId);
    if (index < 0) return null;
    const previous = index - 1;
    if (previous >= 0) return this.media.entryAt(previous);
    return MEDIA_CONTINUE_WRAPS && this.media.length > 0 ? this.media.entryAt(this.media.length - 1) : null;
  }

  /** The pitch the deck sounds at while playing at its tempo, master tempo and key shift included. */
  get pitchRatio() {
    const shift = Math.pow(2, this.tempo.keyShift / 12);
    return this.tempo.masterTempo ? shift : this.rate * shift;
  }

  /**
   * What the audio engine is told: the sounding pitch relative to a plain vinyl read
   * at whatever speed the platter is actually moving, so 1 means "vinyl, no
   * stretching". It is relative rather than absolute because the speed carries more
   * than the tempo fader — the jog's pitch bend, the start/stop ramp and a scratch —
   * and none of those should push the deck into time-stretching: with MASTER TEMPO
   * off they are vinyl, and a scratch is vinyl whatever MASTER TEMPO says. MASTER
   * TEMPO undoes only the tempo fader's share of the pitch; KEY SHIFT
   * transposes on top of either.
   */
  get pitchShift() {
    const shift = Math.pow(2, this.tempo.keyShift / 12);
    if (!this.tempo.masterTempo || this.playhead.scratching) return shift;
    return this.rate > 0 ? shift / this.rate : shift;
  }

  /** The deck's time readout: which way it counts and what it reads (manual p.23). */
  timeDisplay() {
    return { mode: this.timeMode, seconds: this.timeMode === 'REMAIN' ? this.remaining : this.elapsed, text: formatTime(this.timeMode === 'REMAIN' ? this.remaining : this.elapsed, this.timeMode) };
  }

  /**
   * Beat countdown (manual p.21): bars and beats from the playback point to the
   * closest saved cue point ahead — memory cues, loops and Hot Cues all count.
   */
  beatCountdown() {
    const targets = this.cues.memory.map((entry) => entry.at);
    this.cues.values.forEach((value, index) => {
      if (value !== null) targets.push(this.cues.at(index));
    });
    const ahead = targets.filter((at) => at > this.position + 1e-9).sort((a, b) => a - b);
    if (ahead.length === 0) return null;
    const totalBeats = this.grid.positionToBeat(ahead[0]) - this.grid.positionToBeat(this.position);
    const bars = Math.floor(totalBeats / 4);
    return { bars, beats: totalBeats - bars * 4, totalBeats, seconds: ahead[0] };
  }

  /** Beat deviation from another deck, -0.5..0.5, for the phase meter (manual p.22). */
  phaseDeltaTo(other) {
    if (!other) return 0;
    let delta = other.grid.phase(other.position) - this.grid.phase(this.position);
    if (delta > 0.5) delta -= 1;
    if (delta < -0.5) delta += 1;
    return delta;
  }

  // ------------------------------------------------------------------ loading

  loadTrack(track, { entry = null } = {}) {
    if (!track) return null;
    // LOAD LOCK (manual p.35): a deck that is playing refuses the load and keeps the
    // track it has. Pausing first, or UNLOCK, is the manual's own way past it.
    if (this.loadLockRefuses()) return null;
    // A load is the unit being used, which is what AUTO STANDBY's idle clock counts (p.78).
    this.noteUse();
    // The track being replaced is remembered before the deck forgets it: its History
    // line if it ran long enough (manual p.41), and its Hot Cues and loops (p.59).
    this.recordHistory();
    this.saveHotCues();
    this.playedSeconds = 0;
    this.track = track;
    this.grid = new BeatGrid(track.bpm, track.gridOffset || 0);
    this.playhead.trackSeconds = track.duration;
    this.playhead.seek(0);
    this.playhead.pause();
    this.playhead.envelope = 0;
    this.playhead.stopAtEnd = true;
    this.cuePoint = 0;
    this.cues.clearAll();
    // The saved cue and loop points are the track's own (manual p.52), so the load
    // clears them before HOT CUE AUTO LOAD hands this track's own back (p.59).
    this.cues.clearMemory();
    // HOT CUE AUTO LOAD (manual p.59, p.60): a track the deck has been given before
    // comes back with the Hot Cues and loops it was left with.
    this.restoreHotCues(track);
    this.loops = new LoopState();
    this.sync = false;
    this.tempo.setSyncLock(false);
    this.cueSampler = false;
    this.pauseSlipped = false;
    this.slipBeatLoop = false;
    this.touchCue = null;
    this.emergencyLoop = false;
    // ACTIVE LOOP: a track that carries one starts loop playback by itself once the
    // playback point passes the set point (manual p.56).
    this.pendingActiveLoop = track.activeLoop ? { in: track.activeLoop.in, out: track.activeLoop.out } : null;
    // A track that arrives from outside the list — a file the engine installed, a
    // demo track the rig booted with — is registered in it, so what the deck has
    // played can be browsed and searched to afterwards. A track that came from a
    // listed entry keeps that entry's identity instead of being listed twice, and
    // the browse cursor follows the load, which is where a load from the list
    // leaves the hardware (manual p.24).
    const listed = entry && this.media.indexOf(entry.id) >= 0 ? entry : this.media.register(track, 'file');
    this.loadedEntryId = listed ? listed.id : null;
    this.media.selectIndex(this.media.indexOf(this.loadedEntryId));
    if (this.autoCue) this.applyAutoCue();
    return this.track;
  }

  eject() {
    this.recordHistory();
    this.saveHotCues();
    // Taking the track off is the unit being used, so AUTO STANDBY's clock restarts
    // rather than standing the deck by the moment the track leaves (manual p.78).
    this.noteUse();
    this.playedSeconds = 0;
    this.playhead.pause();
    this.playhead.envelope = 0;
    this.track = null;
    this.playhead.trackSeconds = 0;
    this.playhead.seek(0);
    this.playhead.stopAtEnd = true;
    this.cues.clearAll();
    this.cues.clearMemory();
    this.loops = new LoopState();
    this.loadedEntryId = null;
    this.emergencyLoop = false;
    this.pendingActiveLoop = null;
    this.slipBeatLoop = false;
    this.touchCue = null;
  }

  // --------------------------------------------------------------- load lock

  /**
   * LOAD LOCK (manual p.35, p.74): "When [LOAD LOCK] is set to [LOCK] in the [UTILITY]
   * settings, you cannot load another track while a track is playing. Set [LOAD LOCK]
   * to [UNLOCK] or press the [PLAY/PAUSE] button to pause playback and then load
   * another track." Browsing is not blocked — the cursor still moves over the list and
   * the highlight still follows it — and the load is refused by returning nothing, so
   * the deck keeps the track it has. The factory setting is [UNLOCK].
   */
  setLoadLock(value) {
    if (LOAD_LOCK_SETTINGS.includes(value)) this.loadLock = value;
    return this.loadLock;
  }

  /** Whether the lock is refusing a load right now: it takes a playing deck to refuse one. */
  loadLockRefuses() {
    return this.loadLock === 'LOCK' && this.playing;
  }

  // ------------------------------------------------------- the unit's settings
  //
  // PRO DJ LINK and SYSTEM (manual p.76, p.77): the settings a unit holds that have
  // nothing to do with the music. They live in the deck rather than in the panel, so
  // that the unit is one thing, and so that DUPLICATION and My Settings both read the
  // same snapshot of it.

  /** PLAYER No. (manual p.76): AUTO or 1 to 6, factory AUTO. */
  setPlayerNumber(value) {
    if (PLAYER_NUMBERS.includes(value)) this.playerNumber = value;
    return this.playerNumber;
  }

  /**
   * The number the display shows as the player (manual p.22, p.76). [AUTO] leaves the
   * player the id the rig gave it — the two decks are PLAYER A and PLAYER B in one page
   * — and a number is what the unit was told to answer to.
   */
  get playerLabel() {
    return this.playerNumber === 'AUTO' ? this.id : this.playerNumber;
  }

  /** DUPLICATION (manual p.76): the players a copy of these settings is aimed at. */
  setDuplication(value) {
    if (DUPLICATION_TARGETS.includes(value)) this.duplication = value;
    return this.duplication;
  }

  /** MIDI CHANNEL (manual p.76): 1 to 16, factory 1 — the channel the player's own
   *  MIDI output sends on (src/core/midi.js PlayerMidi), in CONTROL MODE (pp.71, 72). */
  /**
   * MIDI CHANNEL (manual p.76, values 1 to 16). The list above is the manual's labels as
   * strings because the panel prints them, while src/core/midi.js keeps the same list as
   * numbers, so a caller arriving from there hands over a number: both are accepted and
   * the label is what is stored.
   */
  setMidiChannel(value) {
    const label = typeof value === 'number' ? String(value) : value;
    if (MIDI_CHANNELS.includes(label)) this.midiChannel = label;
    return this.midiChannel;
  }

  /** AUTO STANDBY (manual p.77): OFF or ON, factory ON. */
  setAutoStandby(value) {
    if (AUTO_STANDBY_SETTINGS.includes(value)) this.autoStandby = value;
    return this.autoStandby;
  }

  /** The unit has been used: the idle clock AUTO STANDBY counts starts again (p.78). */
  noteUse() {
    this.idleSeconds = 0;
    return this.idleSeconds;
  }

  /**
   * Whether the unit is due to stand by (manual p.77, p.78): AUTO STANDBY on, four hours
   * without use, and nothing loaded. The manual's other two conditions — no storage
   * device and no PC/Mac connected, and not in a PRO DJ LINK network — belong to a
   * physical unit, and a page cannot switch the machine off, so this reports the part of
   * the rule the deck can hold; the panel says the rest.
   */
  standbyDue() {
    return this.autoStandby === 'ON' && !this.loaded && this.idleSeconds >= AUTO_STANDBY_SECONDS;
  }

  /**
   * [BACKGROUND COLOR] (manual p.18): the colour of the device the deck is reading, which
   * the manual applies to the device icon, the [SOURCE] indicator and the SD/USB
   * indicators. Only the colours in DEVICE_COLORS are accepted; the manual prints no list,
   * so any other value is the caller's own and is refused rather than stored.
   */
  setDeviceColor(color) {
    if (DEVICE_COLORS.includes(color)) this.deviceColor = color;
    return this.deviceColor;
  }

  /** The next [BACKGROUND COLOR] in the model's own palette (manual p.18). */
  cycleDeviceColor() {
    const index = DEVICE_COLORS.indexOf(this.deviceColor);
    this.deviceColor = DEVICE_COLORS[(index + 1) % DEVICE_COLORS.length];
    return this.deviceColor;
  }

  /**
   * The [SOURCE] indicator (manual p.15): "Lights up in the relevant color for the storage
   * device (SD, USB) being used (page 18), or in standby mode." The colour for a storage
   * device is that device's [BACKGROUND COLOR] (p.18). The rig's device is the page's own
   * library, so it is always connected and the indicator is always lit; the colour it
   * takes in standby (p.78) is the model's, because the manual prints none.
   */
  sourceIndicator() {
    if (this.standbyDue()) return { lit: true, color: SOURCE_STANDBY_COLOR, standby: true };
    return { lit: true, color: this.deviceColor, standby: false };
  }

  /**
   * The INFO screen's four rows (manual p.77): what this rig can truthfully report about
   * itself, and what it cannot. The manual's INFO is read-only and describes a physical
   * unit, so a row with nothing behind it says so — a page has no firmware version, no
   * PRO DJ LINK address, no hardware serial and no firmware licence — and a row the page
   * can answer for (the version and the address it was served from, the licence this rig
   * is published under) carries the value the page handed in.
   */
  unitInfoRows() {
    const info = this.unitInfo || {};
    return UNIT_INFO_FIELDS.map(([label, key]) => {
      const value = typeof info[key] === 'string' && info[key] ? info[key] : '--';
      return { label, value, note: UNIT_INFO_NOTES[key][value === '--' ? 'unknown' : 'known'] };
    });
  }

  /** What the page can tell the unit about itself, for the INFO screen (manual p.77). */
  setUnitInfo(info = {}) {
    if (!info || typeof info !== 'object') return this.unitInfo;
    // SERIAL No. is not one of them: a page cannot read a hardware serial number, so
    // the row is left saying that rather than showing a number that was made up.
    for (const key of ['version', 'address', 'license']) {
      if (typeof info[key] === 'string' && info[key]) this.unitInfo[key] = info[key];
    }
    return this.unitInfo;
  }

  /**
   * The settings DUPLICATION copies and My Settings save (manual p.76, p.81): the utility
   * items the manual marks with a dagger — `UTILITY_DAGGER_ITEMS` — plus the settings it
   * lists beside them, `ALSO_SAVED_SETTINGS`: the time display mode, Auto Cue, the jog mode,
   * the tempo range, master tempo, Quantize and Beat Sync. The phase meter is the panel's
   * own display setting, so a caller that holds it adds it to the snapshot it saves.
   *
   * The three PRO DJ LINK settings and AUTO STANDBY carry no dagger in the manual's table,
   * so they are not in the file and not in a copy either. That is the manual's own reason
   * as much as its rule: a player number is the one setting a duplication must not carry to
   * the other players, because each of them has to answer to its own.
   */
  settingsSnapshot() {
    return {
      loadLock: this.loadLock,
      quantize: this.quantize,
      quantizeBeats: this.quantizeBeats,
      beatJumpBeats: this.beatJumpState.beats,
      hotCueAutoLoad: this.hotCueAutoLoad,
      hotCueColor: this.cues.colorSetting,
      autoCueLevel: this.autoCueLevel,
      vinylSpeedAdjustMode: this.playhead.vinylSpeedAdjustMode,
      playMode: this.playMode,
      timeMode: this.timeMode,
      autoCue: this.autoCue,
      jogMode: this.jogMode,
      tempoRange: this.tempo.range,
      masterTempo: this.tempo.masterTempo,
      sync: this.sync,
    };
  }

  /**
   * Put a snapshot back (manual p.76, p.82). Only the settings a My Settings file carries
   * are applied — the daggered items and the settings listed beside them — and each one is
   * applied through the setter that owns its value list, so a snapshot carrying something
   * this deck has never heard of, or a key a file from an earlier shape of this page still
   * holds, leaves that setting alone rather than putting the deck in a state its own screens
   * cannot draw. Returns the snapshot the deck holds after the call.
   */
  applySettings(snapshot = {}) {
    const held = snapshot && typeof snapshot === 'object' ? snapshot : {};
    this.setLoadLock(held.loadLock);
    this.setHotCueAutoLoad(held.hotCueAutoLoad);
    this.setAutoCueLevel(held.autoCueLevel);
    this.setVinylSpeedAdjustMode(held.vinylSpeedAdjustMode);
    this.setPlayMode(held.playMode);
    this.setTimeMode(held.timeMode);
    this.setJogMode(held.jogMode);
    // HOT CUE COLOR carries the manual's dagger like every other DJ SETTING row (p.74), so a
    // file that holds it puts it back through the bank's own setter.
    this.cues.setColorSetting(held.hotCueColor);
    if (held.quantize !== undefined) this.setQuantize(held.quantize);
    if (QUANTIZE_BEATS.includes(held.quantizeBeats)) this.setQuantizeBeats(held.quantizeBeats);
    if (Number.isFinite(held.beatJumpBeats)) this.beatJumpState.setSize(held.beatJumpBeats);
    if (held.tempoRange !== undefined) this.setTempoRange(held.tempoRange);
    if (held.masterTempo !== undefined) this.setMasterTempo(Boolean(held.masterTempo));
    if (held.sync !== undefined) this.setSync(Boolean(held.sync));
    if (held.autoCue !== undefined) this.setAutoCue(Boolean(held.autoCue));
    return this.settingsSnapshot();
  }

  /**
   * DUPLICATION (manual p.76): copy these settings to another player. "This cannot be
   * used on a player that is playing", so either player being in playback refuses the
   * copy, and the settings that travel are the ones My Settings saves. The rig's other
   * player is its other deck, which is what the caller hands in.
   */
  duplicateSettingsTo(other) {
    if (!other || typeof other.applySettings !== 'function') return false;
    if (other === this || this.playing || other.playing) return false;
    other.applySettings(this.settingsSnapshot());
    return true;
  }

  /**
   * Where My Settings are kept: `{ read(key), write(key, value) }`, the shape the library
   * and the Hot Cues already use (manual p.81). The default is in memory, so the model
   * stays free of the DOM; the audio layer hands in a store backed by the browser's
   * storage, which is the only persistence a page has. A caller that hands in something
   * which is not a store changes nothing, and `null` puts the in-memory one back.
   */
  setSettingsStore(store) {
    if (store === null || store === undefined) {
      this.settingsStore = memoryStore();
      return this.settingsStore;
    }
    if (typeof store.read !== 'function' || typeof store.write !== 'function') return this.settingsStore;
    this.settingsStore = store;
    return this.settingsStore;
  }

  /**
   * [SAVE] under MY SETTINGS (manual p.81): write the settings to the store the deck was
   * given — on the hardware that is the storage device chosen on the [SOURCE] screen,
   * and in the rig it is the page's own storage. `extra` is what the caller holds itself
   * and wants saved with them. A store that throws is caught: what is lost is what was
   * saved, never the deck being worked on.
   */
  saveSettings(extra = {}) {
    const snapshot = { ...this.settingsSnapshot(), ...(extra && typeof extra === 'object' ? extra : {}) };
    try {
      this.settingsStore.write(MY_SETTINGS_STORE_KEY, snapshot);
      return true;
    } catch {
      return false;
    }
  }

  /** What the store holds for My Settings, or null — including when the store throws. */
  readSettings() {
    try {
      return this.settingsStore.read(MY_SETTINGS_STORE_KEY) || null;
    } catch {
      return null;
    }
  }

  /**
   * [LOAD] under MY SETTINGS (manual p.82): "You cannot load the settings while a track
   * is playing", so a playing deck refuses and keeps the settings it has. Returns the
   * snapshot that was read and applied, or null when there was nothing to load.
   */
  loadSettings() {
    if (this.playing) return null;
    const snapshot = this.readSettings();
    if (!snapshot) return null;
    this.applySettings(snapshot);
    return snapshot;
  }

  // --------------------------------------------------------------- media list

  /**
   * The audio layer's way in: turn a listed entry into the track the deck installs.
   * The model holds no samples, so it cannot do this itself — `AudioEngine` renders a
   * demo entry and reinstalls a file entry through it, and the tests hand in a track
   * of their own. The loader has to answer straight away, because CONTINUE reaches it
   * inside a frame, where there is nothing to await.
   */
  setMediaLoader(loader) {
    this.mediaLoader = typeof loader === 'function' ? loader : null;
    return this.mediaLoader;
  }

  /**
   * Load the track at a list position — where the rotary selector's press (manual
   * p.24) and TRACK SEARCH both land. Returns the entry, or null when there is
   * nothing at that position or nothing that can turn it into a track; the deck keeps
   * whatever it had rather than half-loading.
   */
  loadFromMedia(index) {
    const entry = this.media.entryAt(index);
    if (!entry) return null;
    // The highlight follows the cursor whatever happens next — LOAD LOCK refuses the
    // load, not the browse (manual p.35) — so a locked deck still moves over the list.
    this.media.selectIndex(index);
    if (this.loadLockRefuses()) return null;
    const track = this.mediaLoader ? this.mediaLoader(entry) : null;
    // A track is what the deck can play: samples, grid and length. A loader that
    // answers with a promise has not answered — rendering and decoding are the audio
    // layer's to have finished — so it does not count as a track.
    if (!track || typeof track !== 'object' || typeof track.duration !== 'number') return null;
    this.loadTrack(track, { entry });
    return entry;
  }

  /**
   * Load a listed entry, or nothing. A track search is a jump, not a stop: a deck that
   * was playing keeps playing, which is what the button is for — the manual documents
   * the jump and not the transport state after it (p.47).
   */
  loadEntry(entry) {
    if (!entry) return null;
    const wasPlaying = this.playing;
    const loaded = this.loadFromMedia(this.media.indexOf(entry.id));
    if (loaded && wasPlaying) this.play();
    return loaded;
  }

  // ------------------------------------------------------------ reading a set
  //
  // A USB device or an SD card is read as a whole (manual p.18, p.33): the unit lists
  // every file on it and reads a track's audio only when that track is loaded. The
  // reading itself — the bytes, the decoder — is the caller's, because the model holds
  // no samples; what the deck owns is what reaches the list, in what order, and why
  // anything was left out.

  /**
   * A set is being read onto the deck: `total` is how many files it holds, which is what
   * the display counts against while the reading lasts.
   */
  beginIngest(total = 0) {
    this.ingest = {
      state: 'READING',
      total: Number.isFinite(total) ? Math.max(0, Math.trunc(total)) : 0,
      read: 0,
      added: [],
      skipped: [],
    };
    return this.ingest;
  }

  /**
   * One file of the set. Nothing is decoded: the file's own name and whatever its tags
   * could supply go onto the list, and the audio is read when the track is loaded — a
   * browser that decodes a whole set at once locks up, and the unit does not do it
   * either. A file the list refuses is recorded with the reason and the rest of the set
   * is read as usual.
   */
  ingestFile(source) {
    const outcome = this.media.ingest(source);
    this.ingest.read += 1;
    if (outcome.entry) this.ingest.added.push(outcome.entry.id);
    else this.ingest.skipped.push({ name: fileNameOf(source && source.name), reason: outcome.skipped });
    return outcome;
  }

  /**
   * A file of the set that never reached the list, with the reason — the bytes could not
   * be read, which is the one refusal only the caller can see. Returns the reason, so a
   * caller can report it as it goes.
   */
  skipIngest(name, reason = INGEST_SKIP_REASONS.UNREADABLE) {
    this.ingest.read += 1;
    this.ingest.skipped.push({ name: fileNameOf(name), reason });
    return reason;
  }

  /** The set has been read: the display stops counting and reports what it took. */
  endIngest() {
    this.ingest.state = 'DONE';
    return this.ingest;
  }

  /** The set being read, or the last one read (manual p.18, p.33). */
  get ingestState() {
    return this.ingest.state;
  }

  /** Forget the last set, so the [SOURCE] screen stops reporting it. */
  clearIngest() {
    this.ingest = idleIngest();
    return this.ingest;
  }

  /**
   * The rotary selector (manual p.24, p.37): turning it moves the cursor through the
   * lines the open screen is showing — the whole list, a filtered library, a playlist,
   * the Tag List, the search results or the History. In ALPHABET JUMP mode the same
   * turn jumps to the next line whose first character differs, which is what the mode
   * is for. The [SOURCE] screen has one source in this model — the deck's own media —
   * so there is nothing above the list to turn onto.
   */
  turnSelector(steps = 1) {
    if (this.browseLevel === 'SOURCE') return this.media.current;
    const lines = this.browseEntries();
    if (this.alphabetJump) return this.media.selectLetterWithin(lines, steps >= 0 ? 1 : -1);
    return this.media.selectWithin(lines, steps);
  }

  /** Pressing the rotary selector confirms: a highlighted track is loaded (manual p.24). */
  pressSelector() {
    if (this.browseLevel === 'SOURCE') {
      this.browseLevel = 'TRACKS';
      return this.media.current;
    }
    // The line the open screen is showing is the line the press loads, which is what lets
    // a History line or a playlist line be loaded back (manual p.41, p.45).
    const lines = this.browseEntries();
    const at = this.media.cursorIn(lines);
    const entry = at >= 0 ? lines[at] : this.media.current;
    return entry ? this.loadFromMedia(this.media.indexOf(entry.id)) : null;
  }

  /**
   * BACK (manual p.25): the next higher level, and — pressed and held — the top level
   * of the hierarchy. Every category the deck can stand on sits below the [SOURCE]
   * screen, so BACK from any of them shows the source screen.
   */
  back({ hold = false } = {}) {
    if (hold || this.browseLevel !== 'SOURCE') {
      this.browseLevel = 'SOURCE';
      return this.browseLevel;
    }
    return null;
  }

  /**
   * TRACK SEARCH (manual p.47). One way it jumps to the beginning of the next track.
   * The other way it jumps to the beginning of the track that is playing, and pressing
   * it twice jumps to the beginning of the previous track — which the model reads as
   * "a press with the playhead already at the start means the previous track", so no
   * timer is needed to tell the two presses apart. With nothing loaded either
   * direction loads the top of the list, the way a press of the selector would.
   */
  trackSearch(direction = 1) {
    if (this.locked) return null;
    if (direction > 0) return this.loadEntry(this.loaded ? this.nextEntry() : this.media.entryAt(0));
    if (this.loaded && this.position > TRACK_START_SECONDS) {
      this.seek(0);
      return 'start';
    }
    return this.loadEntry(this.loaded ? this.previousEntry() : this.media.entryAt(0));
  }

  /**
   * SUPER FAST TRACK SEARCH (manual p.47, p.49): turning the jog while a TRACK SEARCH
   * button is held cycles through the tracks at the rotation direction, loading each
   * one it passes — that is what the operation is for. The manual gives no rate, so
   * `SUPER_FAST_TRACKS_PER_TURN` holds one track a turn; part turns accumulate, so a
   * slow turn still steps when it reaches a whole one.
   */
  superFastTrackSearch(turns) {
    if (this.locked) return null;
    if (!Number.isFinite(turns) || turns === 0) return null;
    this.trackSearchTurns += turns * SUPER_FAST_TRACKS_PER_TURN;
    const steps = Math.trunc(this.trackSearchTurns);
    if (steps === 0) return null;
    this.trackSearchTurns -= steps;
    let loaded = null;
    for (let step = 0; step < Math.abs(steps); step += 1) {
      const next = steps > 0 ? this.nextEntry() : this.previousEntry();
      if (!next) break;
      loaded = this.loadEntry(next);
      if (!loaded) break;
    }
    return loaded;
  }

  /**
   * The SEARCH screen (manual p.36): a keyword, or several separated by spaces, and
   * the tracks that include them. The results stay on the deck for the browse level
   * to draw, and the cursor moves onto the first of them, which is what the list does
   * when it is narrowed. The loaded track is not touched: searching is browsing.
   */
  searchTracks(query) {
    this.searchQuery = String(query ?? '');
    this.searchResults = this.media.searchTracks(this.searchQuery);
    if (this.searchResults.length > 0) this.media.selectIndex(this.media.indexOf(this.searchResults[0].id));
    return this.searchResults;
  }

  /** Leaving the SEARCH screen puts the deck back on the whole list. */
  clearSearch() {
    this.searchQuery = '';
    this.searchResults = [];
    return true;
  }

  // ------------------------------------------------------- browse hierarchy

  /** Open one of the browse levels — the screen the button opens (manual p.19, p.35–45). */
  openBrowse(level) {
    if (BROWSE_LEVELS.includes(level)) this.browseLevel = level;
    // A list screen always has a highlighted line (manual p.37): when the cursor is not
    // standing on one of the lines this level shows — the Tag List holds nothing the
    // library cursor is on, say — it goes onto the first line, so the selector and the
    // press work off the screen that is open.
    const lines = this.browseEntries();
    if (this.media.cursorIn(lines) < 0) this.media.selectWithin(lines, 1);
    return this.browseLevel;
  }

  /**
   * The lines the browse screen draws where the deck is standing: the whole list at
   * [TRACKS], the playlist the deck is on at [PLAYLIST] (manual p.45), the tagged
   * tracks at [TAG LIST] (p.43), the search results at [SEARCH] (p.36) and the History
   * at [HISTORY] (p.41) — with the Track Filter narrowing the levels it is available
   * on. The selector and the LOAD both work off these lines, so what the screen shows
   * is what the deck moves over and loads from.
   */
  browseEntries() {
    const level = this.browseLevel;
    let lines;
    if (level === 'PLAYLIST') lines = this.media.playlistEntries();
    else if (level === 'TAGLIST') lines = this.media.taggedEntries;
    else if (level === 'SEARCH') lines = [...this.searchResults];
    else if (level === 'HISTORY') lines = this.media.historyEntries;
    else lines = [...this.media.entries];
    if (this.filterOn && this.filterAvailable()) return this.media.filterEntries(this.filter, lines);
    return lines;
  }

  /**
   * Track Filter "cannot be used" on the TAG LIST and SEARCH screens (manual p.38);
   * the manual also blocks the [MATCHING], [HOT CUE BANK] and [FOLDER] categories,
   * which are library categories this model does not hold.
   */
  filterAvailable() {
    return !FILTER_BLOCKED_LEVELS.includes(this.browseLevel);
  }

  // --------------------------------------------------------------- tag list

  /**
   * TAG TRACK/REMOVE (manual p.43, p.44): "Press the [TAG TRACK/REMOVE] button on the
   * Waveform screen to register the loaded track" — which is why the entry can be
   * handed in — and the Tag List refuses a track that is already on it.
   */
  tagTrack(entry = this.media.current) {
    const target = entry || (this.loaded ? this.loadedEntry : null);
    return target ? this.media.tag(target.id) : false;
  }

  untagTrack(entry = this.media.current) {
    const target = entry || (this.loaded ? this.loadedEntry : null);
    return target ? this.media.untag(target.id) : false;
  }

  /**
   * The single press on the BROWSE, PLAYLIST, SEARCH or Waveform screens: it removes a
   * track that is on the list and registers one that is not (manual p.44). On the Tag
   * List screen a press registers nothing and the hold is what removes, so that screen
   * calls `untagTrack` instead.
   */
  toggleTag(entry = this.media.current) {
    const target = entry || (this.loaded ? this.loadedEntry : null);
    return target ? this.media.toggleTag(target.id) : false;
  }

  /** [REMOVE ALL TRACKS] in the TAG LIST MENU (manual p.44). */
  clearTagList() {
    return this.media.clearTags();
  }

  get taggedEntries() {
    return this.media.taggedEntries;
  }

  // --------------------------------------------------------------- playlists

  get playlists() {
    return this.media.playlists;
  }

  /** The playlist the deck is standing on: where a line it adds lands (manual p.45). */
  get currentPlaylist() {
    return this.media.currentPlaylist;
  }

  selectPlaylist(id) {
    return this.media.selectPlaylist(id);
  }

  /** Turning through the [PLAYLIST] category. */
  nextPlaylist(steps = 1) {
    return this.media.nextPlaylist(steps);
  }

  playlistEntries(id = this.media.currentPlaylistId) {
    return this.media.playlistEntries(id);
  }

  /**
   * [CREATE PLAYLIST] (manual p.45): the Tag List is converted to a playlist named
   * [TAG LIST XXX], which appears in the [PLAYLIST] category. The conversion needs a
   * rekordbox library on the storage device and takes only the tracks it manages
   * (p.45); every track in this model's list is one it can play, so the whole Tag List
   * converts. A caller that names the playlist gets that name instead.
   */
  createPlaylistFromTags(name = '') {
    const playlist = this.media.createPlaylist(name || this.media.nextPlaylistName(PLAYLIST_FROM_TAGS_NAME), [...this.media.tags]);
    if (playlist) this.media.selectPlaylist(playlist.id);
    return playlist;
  }

  /**
   * Build a playlist from the lines the deck's list holds. The manual builds playlists
   * in rekordbox and only converts a Tag List on the unit (p.45), so this is the
   * model's own way of making one from the list the deck is showing — the same shape,
   * with the lines the list has rather than the lines the user tagged.
   */
  createPlaylistFromList(name = '') {
    const playlist = this.media.createPlaylist(name || this.media.nextPlaylistName(PLAYLIST_FROM_LIST_NAME), this.media.entries.map((entry) => entry.id));
    if (playlist) this.media.selectPlaylist(playlist.id);
    return playlist;
  }

  /** Add the highlighted track, or the loaded one, to the deck's current playlist. */
  addToPlaylist(entry = this.media.current, playlistId = this.media.currentPlaylistId) {
    const target = entry || (this.loaded ? this.loadedEntry : null);
    return target ? this.media.addToPlaylist(playlistId, target.id) : false;
  }

  removeFromPlaylist(entry = this.media.current, playlistId = this.media.currentPlaylistId) {
    const target = entry || (this.loaded ? this.loadedEntry : null);
    return target ? this.media.removeFromPlaylist(playlistId, target.id) : false;
  }

  removePlaylist(id = this.media.currentPlaylistId) {
    return this.media.removePlaylist(id);
  }

  // ----------------------------------------------------------------- history

  /** The History's lines, newest first (manual p.41). */
  get history() {
    return this.media.history;
  }

  /** The History's lines that are still listed, newest first, for loading one back. */
  get historyEntries() {
    return this.media.historyEntries;
  }

  /** Whether a track has been recorded in the History — the green name on the list (p.41). */
  isPlayed(entry) {
    const id = typeof entry === 'string' ? entry : entry && entry.id;
    return id ? this.media.isPlayed(id) : false;
  }

  /**
   * Record the loaded track in the History once it has run for approximately a minute
   * (manual p.41). Called from the clock and from a load, so a track that is replaced
   * keeps the line it earned and one that never got there does not get one.
   */
  recordHistory() {
    if (!this.loaded || !this.loadedEntryId) return null;
    return this.media.recordPlay(this.loadedEntryId, this.playedSeconds);
  }

  /** [DELETE] and [ALL DELETE] on the History list (manual p.41). */
  clearHistory() {
    return this.media.clearHistory();
  }

  // ------------------------------------------------------------ track filter

  /** The conditions the Track Filter is narrowing by (manual p.38–39). */
  get filterConditions() {
    return { ...this.filter, myTags: [...this.filter.myTags] };
  }

  /**
   * Mark the filter conditions — what the editing screen's check boxes and value
   * buttons do (manual p.39). Marking anything is what turns the filter on; the
   * conditions are And, and the And/Or setting lives inside the My Tag condition.
   */
  setFilter(conditions = {}) {
    const next = { ...this.filter, ...conditions };
    if (Array.isArray(conditions.myTags)) next.myTags = [...conditions.myTags];
    if (!FILTER_MY_TAG_MATCH.includes(next.myTagMatch)) next.myTagMatch = 'AND';
    if (Number.isFinite(next.bpm)) next.bpm = clamp(next.bpm, FILTER_BPM_LIMITS[0], FILTER_BPM_LIMITS[1]);
    if (Number.isFinite(next.range)) next.range = clamp(Math.abs(next.range), 0, FILTER_RANGE_MAX);
    this.filter = next;
    this.filterOn = true;
    return this.filterConditions;
  }

  /** The [TRACK FILTER/EDIT] press: narrow the list by the conditions already set (manual p.38). */
  applyFilter() {
    this.filterOn = true;
    return this.filterConditions;
  }

  /** [RESET] on the editing screen: nothing marked, and the BPM back to 130 (manual p.39). */
  resetFilter() {
    this.filter = defaultFilter();
    this.filterOn = false;
    return this.filterConditions;
  }

  /** The BPM condition's [−10], [−1], [+1] and [+10] buttons (manual p.39). */
  nudgeFilterBpm(step) {
    if (!FILTER_BPM_STEPS.includes(step)) return this.filter.bpm;
    const from = Number.isFinite(this.filter.bpm) ? this.filter.bpm : FILTER_BPM_DEFAULT;
    return this.setFilter({ bpm: from + step }).bpm;
  }

  /** RANGE, 0 to 6 percent (manual p.39). */
  setFilterRange(percent) {
    return this.setFilter({ range: percent }).range;
  }

  /** [MASTER PLAYER]: retrieve the BPM and key of the track playing on the master (manual p.39). */
  filterFromMaster(track) {
    if (!track) return null;
    return this.setFilter({ bpm: Number.isFinite(track.bpm) ? track.bpm : this.filter.bpm, key: track.key || this.filter.key });
  }

  /** The lines the filter narrows the library to, for a caller that wants them apart from the screen. */
  filteredEntries(source) {
    return this.media.filterEntries(this.filter, source);
  }

  // ---------------------------------------------------------- alphabet jump

  /**
   * ALPHABET JUMP (manual p.37): pressing and holding the rotary selector on a list in
   * alphabetical order turns the mode on and shows the first character of the
   * highlighted track; a turn of the selector then jumps the cursor to the next line
   * with a different first character. Page Jump is the same hold on any other list.
   */
  setAlphabetJump(on) {
    this.alphabetJump = Boolean(on);
    return this.alphabetJump;
  }

  toggleAlphabetJump() {
    return this.setAlphabetJump(!this.alphabetJump);
  }

  /** The character the display shows while Alphabet Jump is on (manual p.37). */
  get alphabetLetter() {
    return alphabetLetter(this.media.current);
  }

  /** The cursor jumps to the track or category whose first character is the displayed one (manual p.37). */
  alphabetJumpTo(letter) {
    return this.media.jumpToLetter(letter, this.browseEntries());
  }

  // ---------------------------------------------------------------- transport

  play() {
    if (this.locked) return false;
    if (!this.loaded) return false;
    this.noteUse();
    this.cueSampler = false;
    if (this.pauseSlipped) {
      this.pauseSlipped = false;
      this.playhead.endSlip();
    }
    return this.playhead.play();
  }

  pause() {
    if (this.locked) return false;
    this.cueSampler = false;
    // Slip Pause (manual p.64): in Vinyl mode the track keeps running in the
    // background through the pause and comes back where it would have reached.
    if (this.playhead.playing && this.slipEnabled && this.jogMode === 'VINYL') this.pauseSlipped = this.playhead.beginSlip();
    return this.playhead.pause();
  }

  togglePlay() {
    return this.playing ? this.pause() : this.play();
  }

  /** CUE, with the hardware's four behaviours (manual p.51–52). */
  cueDown() {
    if (this.locked) return null;
    if (!this.loaded) return null;
    if (this.playing) {
      this.playhead.seek(this.cuePoint);
      this.playhead.pause();
      this.cueSampler = false;
      return 'back-cue';
    }
    if (Math.abs(this.position - this.cuePoint) > 1e-6) {
      this.cuePoint = this.snapToBeat(this.position);
      this.playhead.seek(this.cuePoint);
      return 'set-cue';
    }
    // Paused on the cue point: holding CUE plays from it (cue point sampler).
    this.cueSampler = true;
    this.playhead.play();
    return 'cue-sampler-start';
  }

  cueUp() {
    if (this.locked) return null;
    if (!this.cueSampler) return null;
    this.cueSampler = false;
    this.playhead.pause();
    this.playhead.seek(this.cuePoint);
    return 'cue-sampler-end';
  }

  /** Search / needle drop. `quantize` is ignored here — search is free-running. */
  seek(seconds) {
    if (this.locked) return this.position;
    const target = clamp(seconds, 0, this.trackSeconds);
    // Counted, so the audio engine sends every seek to the DSP, however small: a BEAT
    // SYNC phase snap of a few ms is under the distance the engine reads as a jump.
    this.seekCount = (this.seekCount || 0) + 1;
    return this.playhead.seek(target);
  }

  searchBars(bars) {
    if (this.locked) return this.position;
    return this.seek(this.position + bars * 4 * this.grid.beatSeconds);
  }

  /**
   * SEARCH (manual p.47): while the track plays the buttons wind it forwards or
   * backwards; while it is paused the same buttons move the pause position a frame
   * at a time. `bars` is the winding step, which the manual does not give either.
   */
  search(direction = 1, { bars = 2, frames = 1 } = {}) {
    return this.playing ? this.searchBars(direction * bars) : this.frameSearch(direction, frames);
  }

  /** Frame search: the pause position moves one frame per step (manual p.47). */
  frameSearch(direction = 1, frames = 1) {
    return this.seek(this.position + direction * frames * FRAME_SECONDS);
  }

  /**
   * SUPER FAST SEARCH (manual p.47, p.49): turning the jog while a SEARCH button is
   * held winds through the track far faster than the two-bar step, at a rate that
   * follows the rotation. The manual gives no rate, so SUPER_FAST_SECONDS_PER_TURN
   * holds it and is commented as a choice rather than a documented value.
   */
  superFastSearch(turns) {
    if (this.locked || !this.loaded) return null;
    if (!Number.isFinite(turns) || turns === 0) return null;
    return this.seek(clamp(this.position + turns * SUPER_FAST_SECONDS_PER_TURN, 0, this.duration));
  }

  /**
   * The point touched on the overall waveform while paused — or while the top of the
   * jog wheel is pressed in Vinyl mode — plays the track from there (manual p.46).
   */
  touchWaveform(seconds) {
    if (this.locked) return null;
    if (!this.loaded) return null;
    this.seek(seconds);
    this.play();
    return this.position;
  }

  /**
   * TOUCH CUE (manual p.48): with a Touch Cue compatible mixer on the network and its
   * LINK CUE pressed, touching the overall waveform while a track plays monitors that
   * point in the headphones "without affecting the output sound" — so the playhead and
   * the transport are left exactly as they are and the monitored point is published
   * for the audio layer to route to the cue bus.
   */
  touchCueAt(seconds) {
    if (this.locked || !this.loaded) return null;
    this.touchCue = clamp(seconds, 0, this.trackSeconds);
    return this.touchCue;
  }

  /** The finger leaves the waveform: the monitor stops. */
  releaseTouchCue() {
    const at = this.touchCue;
    this.touchCue = null;
    return at;
  }

  setCuePoint(seconds) {
    this.cuePoint = clamp(seconds, 0, this.trackSeconds);
    return this.cuePoint;
  }

  /**
   * QUANTIZE snaps cue points, loop points and Hot Cues onto the grid at the
   * selected beat value (manual p.61, p.74). It is the only quantised edit.
   */
  snapToBeat(seconds) {
    if (!this.quantize) return seconds;
    const step = Math.max(this.quantizeBeats, 1e-6);
    return Math.max(0, this.grid.beatToPosition(snapToStep(this.grid.positionToBeat(seconds), step)));
  }

  setQuantize(on) {
    this.quantize = Boolean(on);
    return this.quantize;
  }

  setQuantizeBeats(beats) {
    if (QUANTIZE_BEATS.includes(beats)) this.quantizeBeats = beats;
    return this.quantizeBeats;
  }

  // ---------------------------------------------------------------- auto cue

  /** AUTO CUE: park the cue point immediately before the first sound (manual p.53). */
  applyAutoCue() {
    if (!this.track) return null;
    const at = this.track.autoCueSeconds ?? 0;
    this.cuePoint = clamp(at, 0, this.trackSeconds);
    this.playhead.seek(this.cuePoint);
    return this.cuePoint;
  }

  setAutoCue(on) {
    this.autoCue = Boolean(on);
    if (this.autoCue) this.applyAutoCue();
    return this.autoCue;
  }

  toggleAutoCue() {
    return this.setAutoCue(!this.autoCue);
  }

  setAutoCueLevel(level) {
    if (AUTO_CUE_LEVELS.includes(level)) this.autoCueLevel = level;
    return this.autoCueLevel;
  }

  /**
   * The [AUTO CUE] indicator (manual p.22, p.74): displayed when Auto Cue is turned on,
   * and it "lights up in white on the screen" when [AUTO CUE LEVEL] is [MEMORY] (p.74) —
   * the level at which the cue point is the track's own saved cue rather than a silence
   * threshold. The manual prints no colour for the dB levels, so `color` is null there and
   * the panel draws its own; it is the documented white or nothing, never an invented one.
   */
  autoCueIndicator() {
    return {
      lit: this.autoCue,
      color: this.autoCueLevel === 'MEMORY' ? AUTO_CUE_MEMORY_LIGHT : null,
    };
  }

  /** TIME MODE: the time display counts remaining or elapsed (manual p.15, p.23). */
  setTimeMode(mode) {
    if (TIME_MODES.includes(mode)) this.timeMode = mode;
    return this.timeMode;
  }

  toggleTimeMode() {
    return this.setTimeMode(this.timeMode === 'REMAIN' ? 'ELAPSED' : 'REMAIN');
  }

  setPlayMode(mode) {
    if (PLAY_MODES.includes(mode)) this.playMode = mode;
    return this.playMode;
  }

  // -------------------------------------------------------------------- tempo

  setTempoSlider(value) {
    // BEAT SYNC owns the tempo while it is on, and the synced tempo holds after it
    // is released until the fader catches the playback speed (manual p.66).
    return this.tempo.moveFader(value);
  }

  cycleTempoRange(direction = 1) {
    return this.tempo.nextRange(direction);
  }

  setTempoRange(range) {
    return this.tempo.setRange(range);
  }

  /** TEMPO RESET: a latch, not a nudge — the indicator lights while it is on (p.16, p.47). */
  tempoReset() {
    return this.tempo.setTempoReset(!this.tempo.tempoResetOn);
  }

  setMasterTempo(on) {
    return this.tempo.setMasterTempo(on);
  }

  setKeyShift(semitones) {
    return this.tempo.setKeyShift(semitones);
  }

  /** KEY SYNC: transpose onto the closest related key of the master deck (manual p.69). */
  keySyncTo(otherTrack) {
    if (!this.track || !otherTrack || this.track.keySemitone == null || otherTrack.keySemitone == null) return 0;
    return this.setKeyShift(keySyncShift(this.track.keySemitone, otherTrack.keySemitone));
  }

  /** True when this deck's key is a related key of the loaded master's (manual p.23). */
  keyMatches(otherTrack) {
    if (!this.track || !otherTrack || this.track.keySemitone == null || otherTrack.keySemitone == null) return false;
    return isRelatedKey(this.track.keySemitone, otherTrack.keySemitone);
  }

  tapTempo(timeSeconds) {
    const bpm = this.tapTempo.tap(timeSeconds);
    if (bpm) this.setGridBpm(bpm);
    return bpm;
  }

  setGridBpm(bpm) {
    this.grid = new BeatGrid(clamp(bpm, 40, 300), this.grid.offset);
    return this.grid.bpm;
  }

  shiftGridBars(bars) {
    this.grid = this.grid.shiftBars(bars);
    return this.grid.offset;
  }

  /** Grid Adjust [<1/2] [1/2>]: the beatgrid moves in half beats (manual p.68). */
  shiftGridBeats(beats) {
    return this.shiftGridBars(beats / 4);
  }

  /** [SNAP GRID(CUE)]: the first beat lands on the cue point (manual p.68). */
  snapGridToCue() {
    this.grid = new BeatGrid(this.grid.bpm, this.cuePoint);
    return this.grid.offset;
  }

  /** [RESET]: back to the beatgrid rekordbox analysed. */
  resetGrid() {
    this.grid = new BeatGrid(this.track ? this.track.bpm : this.grid.bpm, (this.track && this.track.gridOffset) || 0);
    return this.grid.offset;
  }

  // ------------------------------------------------------------------- sync

  setSync(on) {
    this.sync = Boolean(on);
    this.tempo.setSyncLock(this.sync);
    return this.sync;
  }

  releaseSync() {
    return this.setSync(false);
  }

  setMaster(on) {
    this.master = Boolean(on);
    if (this.master) this.sync = false;
    this.tempo.setSyncLock(this.sync);
    return this.master;
  }

  // ------------------------------------------------------------------- loops

  /** AUTO BEAT LOOP / 4 BEAT LOOP / 8 BEAT LOOP. */
  startAutoLoop(beats = this.autoLoopBeats) {
    if (this.locked) return null;
    this.autoLoopBeats = beats;
    const start = this.snapToBeat(this.position);
    // Slip Loop: the background keeps running under the loop (manual p.64).
    if (this.slipEnabled) this.playhead.beginSlip();
    this.loops.autoLoop(beats, start, this.grid.beatSeconds);
    this.seek(this.loops.in);
    return { in: this.loops.in, out: this.loops.out, beats };
  }

  fourBeatLoop() {
    return this.startAutoLoop(4);
  }

  eightBeatLoop() {
    return this.startAutoLoop(8);
  }

  /**
   * The [4 BEAT LOOP (1/2X)] button (manual p.54, p.56). One button, two documented
   * behaviours: "Press the [4 BEAT LOOP (1/2X)] button during playback. The track plays a
   * 4-beat loop from the point where you pressed the button" (p.54), and "Press the
   * [4 BEAT LOOP (1/2X)] ... button during loop playback. The loop length is reduced by
   * half each time you press the button" (p.56). The model picks between them, so the
   * panel only presses the button.
   */
  fourBeatLoopButton() {
    if (this.locked) return null;
    return this.loops.active ? this.halveLoop() : this.fourBeatLoop();
  }

  /** The [8 BEAT LOOP (2X)] button: a 8-beat loop, or twice the running one (manual p.54, p.56). */
  eightBeatLoopButton() {
    if (this.locked) return null;
    return this.loops.active ? this.doubleLoop() : this.eightBeatLoop();
  }

  /**
   * SLIP BEAT LOOP (manual p.64): holding a number of beats on the Waveform screen's
   * [BEAT LOOP] plays a loop of that length for as long as the number is held, with
   * normal playback continuing in the background when SLIP is armed. The finger
   * lifting is what ends it, so it is a press and a release rather than a toggle.
   */
  slipBeatLoopDown(beats = this.autoLoopBeats) {
    if (this.locked) return null;
    const loop = this.startAutoLoop(beats);
    if (!loop) return null;
    this.slipBeatLoop = true;
    return loop;
  }

  /** The finger leaves the [BEAT LOOP] number: the loop ends where the background reached. */
  slipBeatLoopUp() {
    if (!this.slipBeatLoop) return null;
    this.slipBeatLoop = false;
    // exitLoop hands the playhead back to the slip timeline when SLIP is armed, which
    // is what makes the loop a slip action rather than a loop (manual p.64).
    const left = this.exitLoop();
    return left ? this.position : null;
  }

  /** 4 BEAT LOOP (1/2X) on a running loop. */
  halveLoop() {
    return this.loops.halve(this.grid.beatSeconds);
  }

  /** 8 BEAT LOOP (2X) on a running loop. */
  doubleLoop() {
    return this.loops.double(this.grid.beatSeconds);
  }

  cycleAutoLoop(direction = 1) {
    const index = AUTO_LOOP_BEATS.indexOf(this.autoLoopBeats);
    const next = AUTO_LOOP_BEATS[clamp(index + direction, 0, AUTO_LOOP_BEATS.length - 1)];
    this.autoLoopBeats = next;
    if (this.loops.active) this.startAutoLoop(next);
    return next;
  }

  /**
   * LOOP IN/CUE. While a loop runs this is the in-point trim; otherwise it sets the
   * loop-in point and, because the button is shared with CUE, the cue point too
   * (manual p.51, p.54).
   */
  loopIn() {
    if (this.locked) return null;
    if (this.loops.active) return this.loops.beginAdjust('IN') ? 'adjust' : null;
    const at = this.snapToBeat(this.position);
    this.cuePoint = at;
    return this.loops.loopIn(at);
  }

  /** LOOP OUT. While a loop runs this is the out-point trim instead (manual p.55). */
  loopOut() {
    if (this.locked) return null;
    if (this.loops.active) return this.loops.beginAdjust('OUT') ? 'adjust' : null;
    const at = this.snapToBeat(this.position);
    return this.loops.loopOut(at);
  }

  /** Jog or SEARCH movement while trimming a loop point. */
  adjustLoopPoint(seconds, edge = this.loops.adjusting) {
    if (edge === 'IN') return this.loops.adjustIn(seconds, this.grid.beatSeconds / 2, this.grid.beatSeconds);
    return this.loops.adjustOut(seconds, this.grid.beatSeconds / 2, this.grid.beatSeconds);
  }

  /** Pressing the trim button again, or ten seconds of silence, resumes the loop. */
  endLoopAdjust() {
    return this.loops.endAdjust();
  }

  /** RELOOP/EXIT. */
  reloop() {
    if (this.locked) return null;
    const result = this.loops.reloopOrExit(this.position);
    if (result.exited) {
      // Slip Loop: leaving the loop drops the playhead where the track would have run.
      if (this.playhead.slipping) this.playhead.endSlip();
    } else {
      this.seek(result.position);
    }
    return result;
  }

  exitLoop() {
    if (this.locked) return false;
    if (!this.loops.active) return false;
    this.loops.active = false;
    this.loops.adjusting = null;
    this.slipBeatLoop = false;
    if (this.playhead.slipping) this.playhead.endSlip();
    return true;
  }

  // --------------------------------------------------------------- beat jump

  beatJump(direction, { size } = {}) {
    if (this.locked) return null;
    if (!this.loaded) return null;
    if (size !== undefined) this.beatJumpState.setSize(size);
    const target = this.beatJumpState.jump(this.position, this.grid.beatSeconds, direction, this.trackSeconds);
    // LOOP MOVE: a running loop travels with the playhead (manual p.62).
    if (this.loops.active) this.loops.move(target - this.position);
    this.seek(target);
    return target;
  }

  setBeatJumpSize(beats) {
    return this.beatJumpState.setSize(beats);
  }

  stepBeatJumpSize(direction = 1) {
    return this.beatJumpState.stepSize(direction);
  }

  /**
   * A press of the [BEAT JUMP ◀] or [BEAT JUMP ▶] button (manual p.62): "Press the [BEAT
   * JUMP ◀] or [BEAT JUMP ▶] button during playback. The playback point jumps forward or
   * backward by the set number of beats", and — with [CALL/DELETE] held — "Press the [BEAT
   * JUMP ◀] or [BEAT JUMP ▶] button while pressing the [CALL/DELETE] button to change the
   * number of beats." So the held button picks the size instead of jumping, and the model
   * decides which, with the panel only reporting the hold.
   */
  beatJumpButton(direction = 1, { shift = false } = {}) {
    return shift ? this.stepBeatJumpSize(direction) : this.beatJump(direction);
  }

  // ---------------------------------------------------------------- hot cues

  hotCueDown(index) {
    if (this.locked) return null;
    if (!this.loaded) return null;
    const stored = this.cues.values[index];
    if (this.cues.callMode) {
      // CALL/DELETE call-up mode: pressing a blinking button calls its Hot Cue (p.60).
      if (stored === null) return null;
      this.cues.endCall();
      return this.recallHotCue(index);
    }
    if (stored === null) {
      const at = this.snapToBeat(this.position);
      // Set during loop playback, a Hot Cue holds the loop instead (manual p.58).
      const loop = this.loops.active ? { in: this.loops.in, out: this.loops.out } : null;
      return this.cues.toggle(index, at, loop);
    }
    return this.recallHotCue(index);
  }

  recallHotCue(index) {
    if (this.locked) return null;
    if (this.slipEnabled) {
      this.playhead.slipEnabled = true;
      this.playhead.beginSlip();
    }
    const value = this.cues.recall(index);
    if (value && typeof value === 'object') {
      this.loops.restore(value, this.grid.beatSeconds);
      this.seek(value.in);
      return { action: 'recall-loop', loop: { in: value.in, out: value.out } };
    }
    this.seek(value);
    return { action: 'recall', seconds: value };
  }

  /** Release of a hot cue button: in SLIP mode the playhead slips back. */
  hotCueUp() {
    if (this.playhead.slipping && this.slipEnabled) {
      this.playhead.endSlip();
      return 'slip-back';
    }
    return null;
  }

  /** CALL/DELETE alone: the buttons that hold something blink for call-up (manual p.60). */
  beginHotCueCall() {
    return this.cues.beginCall();
  }

  endHotCueCall() {
    return this.cues.endCall();
  }

  /** CALL/DELETE held with a HOT CUE button deletes that slot (manual p.59). */
  clearHotCue(index) {
    return this.cues.clear(index);
  }

  clearAllHotCues() {
    this.cues.clearAll();
  }

  /** MEMORY saves the cue point, or the loop while one is running (manual p.52, p.57). */
  saveMemoryCue() {
    if (!this.loaded) return false;
    if (this.loops.active) return this.cues.saveMemoryLoop({ in: this.loops.in, out: this.loops.out });
    return this.cues.saveMemory(this.position);
  }

  /** CUE/LOOP CALL: step to the next or previous saved cue or loop point. */
  callMemoryCue(direction = 1) {
    const entry = this.cues.callMemory(this.position, direction);
    if (!entry) return null;
    if (entry.loop) this.loops.restore(entry.loop, this.grid.beatSeconds);
    this.seek(entry.at);
    // The point that was called up is the one [DELETE] removes (manual p.53, p.57).
    this.calledMemory = entry.at;
    return entry.at;
  }

  /**
   * The [CUE/LOOP CALL ◀] and [CUE/LOOP CALL ▶] buttons (manual p.52, p.56, p.57). With a
   * loop running the same two buttons are the other half of the loop-length rule: "Press
   * the [4 BEAT LOOP (1/2X)] or [CUE/LOOP CALL ◀] button during loop playback. The loop
   * length is reduced by half each time you press the button" — and [CUE/LOOP CALL ▶]
   * doubles it (p.56). Otherwise they step through the saved points (p.52, p.57).
   */
  callMemoryButton(direction = 1) {
    if (this.locked) return null;
    if (this.loops.active) return direction < 0 ? this.halveLoop() : this.doubleLoop();
    return this.callMemoryCue(direction);
  }

  /**
   * [DELETE] (manual p.53, p.57): "Call up a saved cue point" (or a saved loop) and "Press
   * the [DELETE] button" — so the point it removes is the one CUE/LOOP CALL called up, not
   * wherever the playhead has since moved to. With nothing called up it falls back to the
   * point the playhead is standing on, which is where a call-up leaves it.
   */
  deleteMemoryCue(seconds = this.calledMemory === null ? this.position : this.calledMemory) {
    const index = this.cues.memory.findIndex((entry) => Math.abs(entry.at - seconds) < 1e-3);
    const removed = this.cues.deleteMemory(index);
    if (removed && this.calledMemory !== null && Math.abs(this.calledMemory - seconds) < 1e-3) this.calledMemory = null;
    return removed;
  }

  // ------------------------------------------------------ hot cue auto load

  /**
   * HOT CUE AUTO LOAD (manual p.59, p.60, p.74): whether a track's Hot Cues are called
   * up when it is loaded. [ON] "automatically calls up Hot Cues from all tracks when
   * loading them" and lights A. HOT CUE in red; [rekordbox SETTING] calls them up only
   * from tracks that carry the rekordbox hot-cue-auto-load flag and lights it in white;
   * [OFF] leaves them to the CALL/DELETE manual call-up. The factory setting is [ON].
   */
  setHotCueAutoLoad(value) {
    if (HOT_CUE_AUTO_LOAD_SETTINGS.includes(value)) this.hotCueAutoLoad = value;
    return this.hotCueAutoLoad;
  }

  /** The A. HOT CUE indicator's colour, or null when the setting is [OFF] (manual p.59, p.60). */
  get aHotCue() {
    return this.hotCueAutoLoad === 'OFF' ? null : HOT_CUE_AUTO_LOAD_LIGHT[this.hotCueAutoLoad];
  }

  /**
   * Where the deck keeps what it remembers about a track: `{ read(key), write(key,
   * value) }`. The default is in memory, so the model stays free of the DOM; the audio
   * layer hands in a store backed by the browser's storage, which is the only
   * persistence a web page has. A caller that hands in something which is not a store
   * changes nothing, and `null` puts the in-memory one back.
   */
  setHotCueStore(store) {
    if (store === null || store === undefined) {
      this.hotCueStore = memoryHotCueStore();
      return this.hotCueStore;
    }
    if (typeof store.read !== 'function' || typeof store.write !== 'function') return this.hotCueStore;
    this.hotCueStore = store;
    return this.hotCueStore;
  }

  /** The key the loaded track's Hot Cues are kept under: a track is its name and its artist. */
  hotCueKey(track = this.track) {
    return hotCueStoreKey(track);
  }

  /** What the store holds for a key, or null — including when the store itself throws. */
  readStoredHotCues(key) {
    try {
      return this.hotCueStore.read(key) || null;
    } catch {
      // A store that cannot be read is a store with nothing in it: the load goes on.
      return null;
    }
  }

  /**
   * Write the loaded track's Hot Cues, loops and saved points to the store, so the next
   * load of the same track has them back. A track the deck holds nothing on writes
   * nothing: that is what leaves what the store has for a track alone when it is loaded
   * with HOT CUE AUTO LOAD [OFF], where nothing was called up to be written back. A
   * store that throws is caught — what the deck loses is what it remembered, never the
   * track it was asked for.
   */
  saveHotCues() {
    const key = this.hotCueKey();
    if (!key) return false;
    const snapshot = this.cues.snapshot();
    const empty = snapshot.values.every((value) => value === null) && snapshot.memory.length === 0;
    if (empty) return false;
    try {
      this.hotCueStore.write(key, snapshot);
      return true;
    } catch {
      return false;
    }
  }

  /**
   * HOT CUE AUTO LOAD at a load (manual p.59, p.60): [ON] calls up the Hot Cues of every
   * track, [rekordbox SETTING] only those of a track carrying the rekordbox flag, and
   * [OFF] none — the CALL/DELETE manual call-up is what is left. Returns how many
   * buttons the store gave back.
   */
  restoreHotCues(track = this.track) {
    const key = hotCueStoreKey(track);
    if (!key || this.hotCueAutoLoad === 'OFF') return 0;
    if (this.hotCueAutoLoad === 'rekordbox SETTING' && !(track && track.hotCueAutoLoad)) return 0;
    const stored = this.readStoredHotCues(key);
    if (!stored) return 0;
    return this.cues.restore(stored);
  }

  // -------------------------------------------------------------------- jog

  setJogMode(mode) {
    this.jogMode = mode === 'CDJ' ? 'CDJ' : 'VINYL';
    return this.jogMode;
  }

  toggleJogMode() {
    return this.setJogMode(this.jogMode === 'VINYL' ? 'CDJ' : 'VINYL');
  }

  setVinylSpeedAdjust(seconds) {
    this.playhead.vinylSpeedAdjust = clamp(seconds, 0, 1.2);
    return this.playhead.vinylSpeedAdjust;
  }

  /** Which ramp the VINYL SPEED ADJ. knob drives (manual p.50, p.74). */
  setVinylSpeedAdjustMode(mode) {
    return VINYL_SPEED_ADJUST_MODES.includes(mode) ? this.playhead.setVinylSpeedAdjustMode(mode) : this.playhead.vinylSpeedAdjustMode;
  }

  /** JOG ADJUST: platter weight, 0 (lightest) to 1 (heaviest) — mechanical only. */
  setJogTension(value) {
    this.jogTension = clamp(value, 0, 1);
    this.playhead.platterTension = this.jogTension;
    return this.jogTension;
  }

  touchJog({ outer = false } = {}) {
    if (this.locked) return null;
    this.jogTouching = true;
    this.jogOuter = outer;
    if (this.jogMode === 'VINYL' && !outer) {
      this.playhead.slipEnabled = this.slipEnabled;
      this.playhead.jogTouch();
      return 'scratch';
    }
    return 'bend';
  }

  /**
   * Platter rotation for this frame, in turns. Vinyl mode scratches with the top
   * of the platter; the ring (and CDJ mode) pitch-bends; a paused deck moves the
   * pause position instead (Frame Search, manual p.49).
   */
  rotateJog(turns, { outer = false } = {}) {
    if (this.locked) return null;
    if (!this.playing) {
      this.playhead.frameSearch(turns);
      return 'frame-search';
    }
    if (this.jogMode === 'VINYL' && this.jogTouching && !outer && !this.jogOuter) {
      this.playhead.jogRotate(turns);
      return 'scratch';
    }
    this.playhead.setBend(clamp(this.playhead.bend + turns * 6, -1, 1));
    this.bendFrame = true;
    // Pitch bend on a synced deck drops Beat Sync and keeps only the BPM (manual p.66).
    if (this.sync) this.releaseSync();
    return 'bend';
  }

  releaseJog() {
    this.jogTouching = false;
    this.jogOuter = false;
    this.bendFrame = false;
    this.playhead.releaseBend();
    return this.playhead.jogRelease();
  }

  // ------------------------------------------------------- reverse / slip

  setSlip(on) {
    this.slipEnabled = Boolean(on);
    this.playhead.slipEnabled = this.slipEnabled;
    if (!this.slipEnabled) {
      this.pauseSlipped = false;
      if (this.playhead.slipping) this.playhead.endSlip();
    }
    return this.slipEnabled;
  }

  toggleSlip() {
    return this.setSlip(!this.slipEnabled);
  }

  /**
   * The two lines SLIP draws on the waveforms (manual p.65): "The current playback point
   * in Slip mode is indicated by a yellow line on the overall and enlarged waveforms on the
   * Waveform screen. The background playback point is indicated by a white line on the
   * overall waveform on the Waveform screen." So with Slip armed the current point is
   * yellow, and the hidden playhead — which only exists while a slip action runs — is a
   * white line behind it. Null when Slip is off, which is when the manual prints neither.
   */
  slipLines() {
    if (!this.slipEnabled) return null;
    return {
      current: { seconds: this.position, color: 'yellow' },
      background: this.playhead.slipping ? { seconds: this.playhead.slipPosition, color: 'white' } : null,
    };
  }

  /** DIRECTION FWD / REV / SLIP REV (manual p.16, p.46, p.64). */
  setDirectionLever(position) {
    if (this.locked) return this.playhead.direction;
    this.directionLever = DIRECTION_LEVER.includes(position) ? position : 'FWD';
    const reverse = this.directionLever !== 'FWD';
    if (reverse) this.playhead.beginSlip(this.directionLever === 'SLIP_REV');
    else if (this.playhead.slipping) this.playhead.endSlip();
    return this.playhead.setDirection(reverse ? -1 : 1);
  }

  setReverse(on) {
    return this.setDirectionLever(on ? 'REV' : 'FWD');
  }

  toggleReverse() {
    return this.setReverse(this.playhead.direction > 0);
  }

  // ------------------------------------------------------------ instant doubles

  /**
   * INSTANT DOUBLES (manual p.67): BEAT SYNC/INST.DOUBLES held on another player starts
   * the track that is on the sync master here, from the same position — "both players
   * are playing the same track, in the same position, simultaneously". The tempo fader,
   * the key shift and master tempo come across with it, because two decks on one track
   * at different speeds are not simultaneous a second later; the manual documents the
   * track and the position, and leaves the rest of the playback settings to the model.
   */
  instantDoublesFrom(other) {
    if (this.locked || !other || !other.loaded) return null;
    // A load is a load: LOAD LOCK refuses this one too (manual p.35).
    if (this.loadLockRefuses()) return null;
    if (!this.loadTrack(other.track)) return null;
    this.setTempoSlider(other.tempo.slider);
    this.setMasterTempo(other.tempo.masterTempo);
    this.setKeyShift(other.tempo.keyShift);
    this.seek(other.position);
    this.play();
    return { name: this.track.name, position: this.position, playing: this.playing };
  }

  // ------------------------------------------------------------- end of track

  /**
   * ACTIVE LOOP (manual p.56): a loop saved as such in rekordbox starts playing by
   * itself once the playback point passes its set point. It is armed when the track is
   * loaded and disarmed when it takes over, so leaving it with RELOOP/EXIT does not
   * start it again; a seek that lands past the whole loop leaves it armed for the next
   * pass.
   */
  engageActiveLoop() {
    const loop = this.pendingActiveLoop;
    if (!loop || !this.playing) return false;
    if (this.position < loop.in || this.position >= loop.out) return false;
    this.pendingActiveLoop = null;
    this.loops.restore(loop, this.grid.beatSeconds);
    return true;
  }

  /**
   * END OF TRACK (manual p.57, p.75). PLAY MODE decides what happens when the track
   * runs out: [SINGLE] stops playback there, [CONTINUE] loads the next track in the
   * media list and plays it from its start. When that next track cannot be started —
   * there is none, or nothing can turn the listed entry into a track — the unit plays
   * an Emergency Loop instead of falling silent.
   */
  endOfTrack() {
    if (this.playMode !== 'CONTINUE') return 'stopped';
    const loaded = this.loadEntry(this.nextEntry());
    if (!loaded) return this.startEmergencyLoop();
    this.play();
    return 'continued';
  }

  /**
   * EMERGENCY LOOP (manual p.57): "The unit automatically plays a beat loop if it
   * cannot start playing the next track when the end of the current is reached." It
   * runs at the end of the track, its length is a whole bar (`EMERGENCY_LOOP_BEATS`,
   * since the manual gives no length), and the deck is locked for as long as it lasts —
   * "You cannot DJ during Emergency Loop playback. Load a track to cancel the Emergency
   * Loop."
   */
  startEmergencyLoop() {
    if (!this.loaded) return null;
    // The last whole bar of the track: the beat grid says where the last beat is, so
    // the loop lands on the beat rather than on whatever sample the file ends on.
    const lastBeat = Math.floor(this.grid.positionToBeat(this.trackSeconds));
    const start = Math.max(0, this.grid.beatToPosition(lastBeat - EMERGENCY_LOOP_BEATS));
    this.loops.autoLoop(EMERGENCY_LOOP_BEATS, start, this.grid.beatSeconds);
    this.emergencyLoop = true;
    // The playhead is standing on the end of the track, where the transport's end stop
    // left it: the loop is what brings it back, so that stop is lowered while it runs.
    this.playhead.stopAtEnd = false;
    this.playhead.seek(this.loops.in);
    this.playhead.play();
    return { in: this.loops.in, out: this.loops.out, beats: EMERGENCY_LOOP_BEATS };
  }

  // ------------------------------------------------------------------- clock

  /**
   * Advance the transport by `dt` seconds of wall clock. Returns the position, so
   * a caller driving an offline render can step the deck itself.
   */
  advance(dt) {
    if (dt <= 0) return this.position;
    // A pitch bend lasts for the frame it was turned in; letting go snaps back.
    if (!this.bendFrame) this.playhead.releaseBend();
    this.playhead.setRate(this.rate);
    // AUTO STANDBY counts the time the unit has been left alone (manual p.78): a deck
    // that is playing is in use, and every control press restarts the clock through
    // `noteUse`, which the panel and the app call.
    if (!this.playhead.playing) this.idleSeconds += dt;
    // HISTORY counts the time the track has actually run (manual p.41): the seconds the
    // transport was playing, not the wall clock the deck has been switched on for.
    if (this.playhead.playing) this.playedSeconds += dt;
    this.playhead.advance(dt);
    this.bendFrame = false;
    // A track that has run for a minute is recorded, and it is recorded before the end
    // of the track can replace it with the next one.
    this.recordHistory();
    // An Active Loop takes over as soon as the playback point passes its set point, so
    // it engages before the loop wrap has its say (manual p.56).
    this.engageActiveLoop();
    const wrapped = this.loops.wrap(this.playhead.position);
    if (wrapped.wrapped) {
      this.playhead.position = wrapped.position;
      if (!this.playhead.slipping) this.playhead.slipPosition = wrapped.position;
    }
    // The end of the track is where PLAY MODE and the Emergency Loop live (manual p.57,
    // p.75). Only the forward end counts: running backwards into the start of a track
    // is not the end of it.
    if (this.playhead.atEnd && this.playhead.direction > 0) this.endOfTrack();
    this.frame += 1;
    return this.position;
  }

  state() {
    return {
      id: this.id,
      loaded: this.loaded,
      name: this.track ? this.track.name : '',
      artist: this.track ? this.track.artist : '',
      position: this.position,
      remaining: this.remaining,
      timeMode: this.timeMode,
      time: this.timeDisplay().text,
      playing: this.playing,
      bpm: this.bpm,
      pitchPercent: this.tempo.tempoPercent,
      range: this.tempo.range,
      masterTempo: this.tempo.masterTempo,
      tempoReset: this.tempo.tempoResetOn,
      keyShift: this.tempo.keyShift,
      beat: this.beat,
      bar: this.bar,
      beatInBar: this.beatInBar,
      phase: this.phase,
      beatCountdown: this.beatCountdown(),
      quantize: this.quantize,
      quantizeBeats: this.quantizeBeats,
      autoCue: this.autoCue,
      autoCueLevel: this.autoCueLevel,
      playMode: this.playMode,
      atEnd: this.atEnd,
      trackNumber: this.trackNumber,
      mediaIndex: this.media.currentIndex,
      mediaCount: this.media.length,
      browseLevel: this.browseLevel,
      browseEntries: this.browseEntries().map((entry) => entry.id),
      searchQuery: this.searchQuery,
      searchResults: this.searchResults.map((entry) => entry.id),
      playlists: this.media.playlists.map((playlist) => ({ id: playlist.id, name: playlist.name, count: playlist.entryIds.length })),
      currentPlaylist: this.media.currentPlaylistId,
      playlistEntries: this.playlistEntries().map((entry) => entry.id),
      tagged: [...this.media.tags],
      history: this.media.history.map((record) => ({ ...record })),
      historyEntries: this.historyEntries.map((entry) => entry.id),
      filter: this.filterConditions,
      filterOn: this.filterOn,
      filterAvailable: this.filterAvailable(),
      alphabetJump: this.alphabetJump,
      alphabetLetter: this.alphabetLetter,
      loadLock: this.loadLock,
      loadLockRefuses: this.loadLockRefuses(),
      hotCueAutoLoad: this.hotCueAutoLoad,
      aHotCue: this.aHotCue,
      hotCueBank: this.cues.bankId,
      // The unit's own settings (manual p.76, p.77) and what the last read of a set did
      // (p.18, p.33), so the panel and the tests read one snapshot of the unit.
      playerNumber: this.playerNumber,
      playerLabel: this.playerLabel,
      duplication: this.duplication,
      midiChannel: this.midiChannel,
      autoStandby: this.autoStandby,
      standbyDue: this.standbyDue(),
      unitInfo: this.unitInfoRows(),
      ingest: {
        state: this.ingest.state,
        total: this.ingest.total,
        read: this.ingest.read,
        added: [...this.ingest.added],
        skipped: this.ingest.skipped.map((entry) => ({ ...entry })),
      },
      emergencyLoop: this.emergencyLoop,
      loopLocked: this.lockLoop,
      activeLoop: this.pendingActiveLoop ? { ...this.pendingActiveLoop } : null,
      slipBeatLoop: this.slipBeatLoop,
      touchCue: this.touchCue,
      loop: { active: this.loops.active, in: this.loops.in, out: this.loops.out, beats: this.autoLoopBeats, adjusting: this.loops.adjusting },
      beatJumpBeats: this.beatJumpState.beats,
      hotCues: [...this.cues.values],
      hotCueLight: this.cues.values.map((value, index) => this.cues.lightFor(index)),
      hotCueCall: this.cues.callMode,
      memoryCues: this.cues.memory.map((entry) => entry.at),
      sync: this.sync,
      master: this.master,
      slip: this.slipEnabled,
      reverse: this.playhead.direction < 0,
      directionLever: this.directionLever,
      jogMode: this.jogMode,
      jogTension: this.jogTension,
      vinylSpeedAdjust: this.playhead.vinylSpeedAdjust,
      vinylSpeedAdjustMode: this.playhead.vinylSpeedAdjustMode,
    };
  }
}
