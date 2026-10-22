// Copyright (c) 2026 M3DS AI. All rights reserved. See LICENSE.
// Independent player orchestration; provenance and behavioural recordings: docs/rewrite-deck.md.
const ALSO_SAVED_SETTINGS = ["Time display mode", "Auto Cue", "jog mode", "tempo range", "Master Tempo", "Quantize", "Beat Sync", "phase meter"];
const AUTO_CUE_LEVELS = ["-78dB", "-72dB", "-66dB", "-60dB", "-54dB", "-48dB", "-42dB", "-36dB", "MEMORY"];
const AUTO_CUE_MEMORY_LIGHT = "white";
const AUTO_STANDBY_SECONDS = 14400;
const AUTO_STANDBY_SETTINGS = ["OFF", "ON"];
const BROWSE_LEVELS = ["SOURCE", "TRACKS", "PLAYLIST", "TAGLIST", "SEARCH", "HISTORY"];
const DEVICE_COLORS = ["#00a6ff", "#00e07a", "#ff9b21", "#ff3b5c", "#ff5ecb"];
const DIRECTION_LEVER = ["FWD", "REV", "SLIP_REV"];
const DUPLICATION_TARGETS = ["ALL", "PLAYER 1", "PLAYER 2", "PLAYER 3", "PLAYER 4", "PLAYER 5", "PLAYER 6"];
const EMERGENCY_LOOP_BEATS = 4;
const FRAME_SECONDS = 1 / 75;
const HOT_CUE_AUTO_LOAD_LIGHT = { "ON": "red", "rekordbox SETTING": "white" };
const HOT_CUE_AUTO_LOAD_SETTINGS = ["OFF", "rekordbox SETTING", "ON"];
const INGEST_STATES = ["IDLE", "READING", "DONE"];
const LOAD_LOCK_SETTINGS = ["UNLOCK", "LOCK"];
const MIDI_CHANNELS = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "10", "11", "12", "13", "14", "15", "16"];
const MY_SETTINGS_STORE_KEY = "my-settings";
const PLAYER_NUMBERS = ["AUTO", "1", "2", "3", "4", "5", "6"];
const PLAY_MODES = ["CONTINUE", "SINGLE"];
const QUANTIZE_BEATS = [0.125, 0.25, 0.5, 1];
const SOURCE_STANDBY_COLOR = "#7f90ad";
const SUPER_FAST_SECONDS_PER_TURN = 30;
const SUPER_FAST_TRACKS_PER_TURN = 1;
const TRACK_START_SECONDS = 1e-3;
const UNIT_INFO_FIELDS = [["VERSION No.", "version"], ["IP ADDRESS", "address"], ["SERIAL No.", "serial"]];
const UNIT_PORTS = [{ "name": "SD memory card slot", "page": 33, "why": "a physical card slot" }, { "name": "SD memory card indicator", "page": 33, "why": "it blinks while a card is being read" }, { "name": "USB port", "page": 34, "why": "a physical socket for a storage device" }, { "name": "USB STOP", "page": 34, "why": "it disconnects a USB device from the unit" }, { "name": "USB indicator", "page": 34, "why": "it blinks while a USB device is being read" }, { "name": "AUDIO OUT L/R", "page": 17, "why": "analog output terminals; the rig sums one output in the page" }, { "name": "DIGITAL OUT", "page": 17, "why": "a coaxial S/PDIF terminal" }, { "name": "LINK", "page": 17, "why": "PRO DJ LINK is a LAN; the rig links its two decks in the page" }, { "name": "USB (PC/Mac)", "page": 17, "why": "a USB upstream port for a computer" }];
const UTILITY_DAGGER_ITEMS = ["LOAD LOCK", "QUANTIZE BEAT VALUE", "BEAT JUMP BEAT VALUE", "HOT CUE AUTO LOAD", "HOT CUE COLOR", "AUTO CUE LEVEL", "VINYL SPEED ADJUST", "PLAY MODE", "LCD BRIGHTNESS", "JOG LCD BRIGHTNESS", "LANGUAGE", "SLIP FLASHING", "ON AIR DISPLAY", "JOG RING BRIGHTNESS", "JOG RING INDICATOR"];
import { Playhead } from "./transport.js";
import { TempoControl, keySyncShift, isRelatedKey } from "./tempo.js";
import { LoopState, AUTO_LOOP_BEATS } from "./loop.js";
import { CueBank } from "./hotcues.js";
import { BeatJumpState } from "./beatjump.js";
import { BeatGrid, TapTempo } from "./beatgrid.js";
import { MediaList, memoryStore, defaultFilter, alphabetLetter, FILTER_BLOCKED_LEVELS, FILTER_BPM_STEPS, FILTER_BPM_LIMITS, FILTER_BPM_DEFAULT, FILTER_RANGE_MAX, FILTER_MY_TAG_MATCH, PLAYLIST_FROM_LIST_NAME, PLAYLIST_FROM_TAGS_NAME, INGEST_SKIP_REASONS, fileNameOf } from "./media.js";
import { clamp, formatTime, TIME_MODES } from "./units.js";
const idleIngest = () => ({ state: "IDLE", total: 0, read: 0, added: [], skipped: [] });
const copy = (x) => x == null ? x : JSON.parse(JSON.stringify(x));
function hotCueStoreKey(track) {
  return track?.name ? `${track.artist || ""}::${track.name || ""}` : null;
}
function memoryHotCueStore(initial = {}) {
  return memoryStore(initial);
}
class Deck {
  constructor({ id = "A", tempoRange = 10, vinylSpeedAdjust = 0, vinylSpeedAdjustMode = "TOUCH", quantize = true, media } = {}) {
    Object.assign(this, {
      "id": "A",
      "track": null,
      "mediaLoader": null,
      "loadedEntryId": null,
      "browseLevel": "TRACKS",
      "quantize": true,
      "quantizeBeats": 1,
      "timeMode": "REMAIN",
      "autoCue": false,
      "autoCueLevel": "MEMORY",
      "playMode": "SINGLE",
      "jogMode": "VINYL",
      "jogTouching": false,
      "jogOuter": false,
      "jogTension": 0.5,
      "directionLever": "FWD",
      "sync": false,
      "master": false,
      "cueSampler": false,
      "pauseSlipped": false,
      "cuePoint": 0,
      "autoLoopBeats": 4,
      "slipEnabled": false,
      "slipBeatLoop": false,
      "bendFrame": false,
      "mixerChannel": null,
      "frame": 0,
      "emergencyLoop": false,
      "pendingActiveLoop": null,
      "touchCue": null,
      "searchQuery": "",
      "searchResults": [],
      "trackSearchTurns": 0,
      "loadLock": "UNLOCK",
      "hotCueAutoLoad": "ON",
      "playerNumber": "AUTO",
      "duplication": "ALL",
      "midiChannel": "1",
      "autoStandby": "ON",
      "deviceColor": "#00a6ff",
      "calledMemory": null,
      "idleSeconds": 0,
      "unitInfo": {
        "version": null,
        "address": null,
        "serial": null,
        "license": null
      },
      "ingest": {
        "state": "IDLE",
        "total": 0,
        "read": 0,
        "added": [],
        "skipped": []
      },
      "playedSeconds": 0,
      "filter": {
        "bpm": null,
        "range": null,
        "key": null,
        "rating": null,
        "color": null,
        "myTags": [],
        "myTagMatch": "AND"
      },
      "filterOn": false,
      "alphabetJump": false
    });
    this.id = id;
    this.deviceColor = id === "B" ? DEVICE_COLORS[2] : DEVICE_COLORS[0];
    this.quantize = quantize;
    this.playhead = new Playhead({ vinylSpeedAdjust, vinylSpeedAdjustMode });
    this.tempo = new TempoControl({ range: tempoRange });
    this.loops = new LoopState();
    this.cues = new CueBank();
    this.beatJumpState = new BeatJumpState();
    this.tapTempo = new TapTempo();
    this.grid = new BeatGrid();
    this.media = media || new MediaList();
    this.hotCueStore = memoryHotCueStore();
    this.settingsStore = memoryStore();
  }
  get loaded() {
    return !!this.track;
  }
  get trackSeconds() {
    return this.playhead.trackSeconds;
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
    return this.grid.beatSeconds;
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
  get beatInBar() {
    return this.bar.beat;
  }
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
    return Math.abs(this.position - this.cuePoint) < FRAME_SECONDS;
  }
  get locked() {
    return this.emergencyLoop;
  }
  get lockLoop() {
    return this.emergencyLoop;
  }
  get trackNumber() {
    return this.loadedEntry ? this.media.indexOf(this.loadedEntryId) + 1 : 0;
  }
  get loadedEntry() {
    return this.media.byId(this.loadedEntryId);
  }
  nextEntry() {
    return this.media.entryAt(this.media.currentIndex + 1);
  }
  previousEntry() {
    return this.media.entryAt(this.media.currentIndex - 1);
  }
  get pitchRatio() {
    return this.tempo.masterTempo ? 2 ** (this.tempo.keyShift / 12) : this.rate * 2 ** (this.tempo.keyShift / 12);
  }
  get pitchShift() {
    return this.rate === 0 ? 1 : this.pitchRatio / Math.abs(this.rate);
  }
  timeDisplay() {
    const seconds = this.timeMode === "REMAIN" ? this.remaining : this.elapsed;
    return { mode: this.timeMode, seconds, text: formatTime(seconds, this.timeMode) };
  }
  beatCountdown() {
    const next = [...this.cues.memory, ...this.cues.values.filter((x) => typeof x === "number").map((at) => ({ at }))].sort((a, b) => a.at - b.at).find((x) => x.at > this.position);
    if (!next) return null;
    const seconds = next.at - this.position, totalBeats = seconds / this.beatSeconds;
    return { bars: Math.floor(totalBeats / 4), beats: totalBeats % 4, totalBeats, seconds: next.at };
  }
  phaseDeltaTo(other) {
    let d = this.phase - other.phase;
    return d - Math.round(d);
  }
  loadTrack(track, { entry = null } = {}) {
    if (!track) return null;
    this.saveHotCues();
    this.noteUse();
    this.releaseSync();
    this.track = track;
    this.cueSampler = false;
    this.pauseSlipped = false;
    this.playhead.pause();
    this.playhead.envelope = 0;
    this.playhead.trackSeconds = track.duration || track.seconds || track.buffer?.duration || 0;
    this.playhead.seek(0);
    this.grid = new BeatGrid(track.bpm || 120, track.gridOffset || track.offset || 0);
    this.loops = new LoopState();
    this.cues = new CueBank();
    this.cuePoint = 0;
    this.playedSeconds = 0;
    this.calledMemory = null;
    this.emergencyLoop = false;
    this.playhead.stopAtEnd = true;
    this.pendingActiveLoop = track.activeLoop || null;
    entry = entry || this.media.register(track);
    this.loadedEntryId = entry?.id || null;
    if (entry) this.media.selectEntry(entry);
    this.restoreHotCues(track);
    if (this.autoCue) this.applyAutoCue();
    return track;
  }
  eject() {
    this.noteUse();
    this.saveHotCues();
    this.playhead.pause();
    this.playhead.envelope = 0;
    this.track = null;
    this.playhead.stopAtEnd = true;
    this.playhead.trackSeconds = 0;
    this.playhead.seek(0);
    this.loops = new LoopState();
    this.cues = new CueBank();
    this.loadedEntryId = null;
    this.playedSeconds = 0;
    this.emergencyLoop = false;
    this.pendingActiveLoop = null;
  }
  setLoadLock(v) {
    if (LOAD_LOCK_SETTINGS.includes(v)) this.loadLock = v;
    return this.loadLock;
  }
  loadLockRefuses() {
    return this.loadLock === "LOCK" && this.playing;
  }
  setPlayerNumber(value) {
    if (PLAYER_NUMBERS.includes(value)) this.playerNumber = value;
    return this.playerNumber;
  }
  get playerLabel() {
    return this.playerNumber === "AUTO" ? this.id : this.playerNumber;
  }
  setDuplication(v) {
    if (DUPLICATION_TARGETS.includes(v)) this.duplication = v;
    return this.duplication;
  }
  setMidiChannel(v) {
    if (MIDI_CHANNELS.includes(String(v))) this.midiChannel = String(v);
    return this.midiChannel;
  }
  setAutoStandby(v) {
    if (AUTO_STANDBY_SETTINGS.includes(v)) this.autoStandby = v;
    return this.autoStandby;
  }
  noteUse() {
    this.idleSeconds = 0;
    return 0;
  }
  standbyDue() {
    return this.autoStandby === "ON" && this.idleSeconds >= AUTO_STANDBY_SECONDS;
  }
  setDeviceColor(v) {
    if (DEVICE_COLORS.includes(v)) this.deviceColor = v;
    return this.deviceColor;
  }
  cycleDeviceColor() {
    return this.setDeviceColor(DEVICE_COLORS[(DEVICE_COLORS.indexOf(this.deviceColor) + 1) % DEVICE_COLORS.length]);
  }
  sourceIndicator() {
    return { lit: !this.standbyDue(), color: this.standbyDue() ? SOURCE_STANDBY_COLOR : this.deviceColor, standby: this.standbyDue() };
  }
  unitInfoRows() {
    return UNIT_INFO_FIELDS.map(([label, k]) => ({ label, value: this.unitInfo[k] || "--", note: k === "version" && this.unitInfo[k] ? "the rig's own version; the unit's firmware version is not something a page has" : k === "address" && this.unitInfo[k] ? "the address this page was served from, not a PRO DJ LINK address" : { version: "a page has no firmware version of its own unless it is handed one", address: "a page has no PRO DJ LINK address", serial: "a page cannot read a hardware serial number" }[k] }));
  }
  setUnitInfo(info = {}) {
    for (const k of ["version", "address", "license"]) if (k in info) this.unitInfo[k] = info[k];
    return { ...this.unitInfo };
  }
  settingsSnapshot() {
    return { loadLock: this.loadLock, quantize: this.quantize, quantizeBeats: this.quantizeBeats, beatJumpBeats: this.beatJumpState.beats, hotCueAutoLoad: this.hotCueAutoLoad, hotCueColor: this.cues.colorSetting, autoCueLevel: this.autoCueLevel, vinylSpeedAdjustMode: this.playhead.vinylSpeedAdjustMode, playMode: this.playMode, timeMode: this.timeMode, autoCue: this.autoCue, jogMode: this.jogMode, tempoRange: this.tempo.range, masterTempo: this.tempo.masterTempo, sync: this.sync };
  }
  applySettings(s = {}) {
    const setters = { loadLock: "setLoadLock", quantizeBeats: "setQuantizeBeats", beatJumpBeats: "setBeatJumpSize", hotCueAutoLoad: "setHotCueAutoLoad", autoCueLevel: "setAutoCueLevel", vinylSpeedAdjustMode: "setVinylSpeedAdjustMode", playMode: "setPlayMode", timeMode: "setTimeMode", autoCue: "setAutoCue", jogMode: "setJogMode", tempoRange: "setTempoRange", masterTempo: "setMasterTempo", quantize: "setQuantize", sync: "setSync", playerNumber: "setPlayerNumber", duplication: "setDuplication", midiChannel: "setMidiChannel", autoStandby: "setAutoStandby" };
    for (const [k, method] of Object.entries(setters)) if (k in s) this[method](s[k]);
    if ("hotCueColor" in s) this.cues.setColorSetting(s.hotCueColor);
    return this.settingsSnapshot();
  }
  duplicateSettingsTo(other) {
    return other.applySettings(this.settingsSnapshot());
  }
  setSettingsStore(store) {
    this.settingsStore = store || memoryStore();
    return this.settingsStore;
  }
  saveSettings(extra = {}) {
    try {
      return !!this.settingsStore.write(MY_SETTINGS_STORE_KEY, { ...this.settingsSnapshot(), ...extra });
    } catch {
      return false;
    }
  }
  readSettings() {
    try {
      return this.settingsStore.read(MY_SETTINGS_STORE_KEY);
    } catch {
      return null;
    }
  }
  loadSettings() {
    const data = this.readSettings();
    return data ? this.applySettings(data) : null;
  }
  setMediaLoader(loader) {
    this.mediaLoader = loader;
    return loader;
  }
  loadFromMedia(index) {
    return this.loadEntry(this.media.entryAt(index));
  }
  // Decoding belongs to the panel; this provider answers synchronously from installed tracks.
  loadEntry(entry) {
    if (!entry || this.loadLockRefuses()) return null;
    this.noteUse();
    this.media.selectEntry(entry);
    if (!this.mediaLoader) return null;
    const result = this.mediaLoader(entry);
    if (!result || result.then) return null;
    this.loadTrack(result, { entry });
    return entry;
  }
  beginIngest(total = 0) {
    this.ingest = { ...idleIngest(), state: "READING", total };
    return copy(this.ingest);
  }
  ingestFile(source) {
    const result = this.media.ingest(source);
    this.ingest.read++;
    if (result.entry) this.ingest.added.push(result.entry.id);
    else this.ingest.skipped.push({ name: fileNameOf(source?.name), reason: result.skipped });
    return result;
  }
  skipIngest(name, reason = INGEST_SKIP_REASONS.UNREADABLE) {
    this.ingest.read++;
    this.ingest.skipped.push({ name: fileNameOf(name), reason });
    return reason;
  }
  endIngest() {
    this.ingest.state = "DONE";
    return copy(this.ingest);
  }
  get ingestState() {
    return this.ingest.state;
  }
  clearIngest() {
    this.ingest = idleIngest();
    return copy(this.ingest);
  }
  turnSelector(steps = 1) {
    this.noteUse();
    if (this.alphabetJump) return this.media.selectLetterWithin(this.browseEntries(), steps);
    return this.media.selectWithin(this.browseEntries(), steps);
  }
  pressSelector() {
    return this.loadEntry(this.media.current);
  }
  back({ hold = false } = {}) {
    this.browseLevel = hold ? "TRACKS" : "SOURCE";
    this.clearSearch();
    return this.browseLevel;
  }
  trackSearch(direction = 1) {
    if (this.locked) return null;
    if (direction < 0 && this.position > TRACK_START_SECONDS) {
      this.seek(0);
      return this.loadedEntry;
    }
    const entry = direction < 0 ? this.previousEntry() : this.nextEntry();
    return this.loadEntry(entry);
  }
  superFastTrackSearch(turns) {
    if (!Number.isFinite(turns)) return null;
    this.trackSearchTurns += turns * SUPER_FAST_TRACKS_PER_TURN;
    const steps = Math.trunc(this.trackSearchTurns);
    this.trackSearchTurns -= steps;
    return steps ? this.turnSelector(steps) : this.media.current;
  }
  searchTracks(query) {
    this.searchQuery = String(query || "");
    this.searchResults = this.media.searchTracks(this.searchQuery);
    if (this.searchResults.length) this.media.selectEntry(this.searchResults[0]);
    return this.searchResults;
  }
  clearSearch() {
    this.searchQuery = "";
    this.searchResults = [];
    return true;
  }
  openBrowse(level) {
    if (BROWSE_LEVELS.includes(level)) this.browseLevel = level;
    return this.browseLevel;
  }
  browseEntries() {
    const rows = this.browseLevel === "SEARCH" ? this.searchResults : this.browseLevel === "TAGLIST" ? this.taggedEntries : this.browseLevel === "HISTORY" ? this.historyEntries : this.browseLevel === "PLAYLIST" ? this.playlistEntries() : this.media.entries;
    return this.filteredEntries(rows);
  }
  filterAvailable() {
    return !FILTER_BLOCKED_LEVELS.includes(this.browseLevel);
  }
  tagTrack(e = this.media.current) {
    return this.media.tag(e?.id || e);
  }
  untagTrack(e = this.media.current) {
    return this.media.untag(e?.id || e);
  }
  toggleTag(e = this.media.current) {
    return this.media.toggleTag(e?.id || e);
  }
  clearTagList() {
    return this.media.clearTags();
  }
  get taggedEntries() {
    return this.media.taggedEntries;
  }
  get playlists() {
    return this.media.playlists || [];
  }
  get currentPlaylist() {
    return this.media.currentPlaylist;
  }
  selectPlaylist(id) {
    return this.media.selectPlaylist(id);
  }
  nextPlaylist(steps = 1) {
    return this.media.nextPlaylist(steps);
  }
  playlistEntries(id = this.media.currentPlaylistId) {
    return this.media.playlistEntries(id);
  }
  selectCreatedPlaylist(playlist) {
    if (playlist) this.media.selectPlaylist(playlist.id);
    return playlist;
  }
  createPlaylistFromTags(name = "") {
    return this.selectCreatedPlaylist(this.media.createPlaylist(name || PLAYLIST_FROM_TAGS_NAME, this.taggedEntries.map((e) => e.id)));
  }
  createPlaylistFromList(name = "") {
    return this.selectCreatedPlaylist(this.media.createPlaylist(name || PLAYLIST_FROM_LIST_NAME, this.browseEntries().map((e) => e.id)));
  }
  addToPlaylist(e = this.media.current, id = this.media.currentPlaylistId) {
    return this.media.addToPlaylist(id, e?.id || e);
  }
  removeFromPlaylist(e = this.media.current, id = this.media.currentPlaylistId) {
    return this.media.removeFromPlaylist(id, e?.id || e);
  }
  removePlaylist(id = this.media.currentPlaylistId) {
    return this.media.removePlaylist(id);
  }
  get history() {
    return this.media.history || [];
  }
  get historyEntries() {
    return this.media.historyEntries;
  }
  isPlayed(e) {
    return this.media.isPlayed(e?.id || e);
  }
  recordHistory() {
    return this.media.recordPlay(this.loadedEntryId, this.playedSeconds);
  }
  clearHistory() {
    return this.media.clearHistory();
  }
  get filterConditions() {
    return copy(this.filter);
  }
  setFilter(conditions = {}) {
    this.filterOn = true;
    Object.assign(this.filter, conditions);
    return this.filterConditions;
  }
  applyFilter() {
    this.filterOn = true;
    return this.filterConditions;
  }
  resetFilter() {
    this.filter = defaultFilter();
    this.filterOn = false;
    return this.filterConditions;
  }
  nudgeFilterBpm(step) {
    if (!FILTER_BPM_STEPS.includes(step)) return this.filter.bpm;
    this.filterOn = true;
    this.filter.bpm = clamp((this.filter.bpm || FILTER_BPM_DEFAULT) + step, ...FILTER_BPM_LIMITS);
    return this.filter.bpm;
  }
  setFilterRange(percent) {
    this.filterOn = true;
    this.filter.range = typeof percent === "number" && Number.isFinite(percent) ? Math.min(FILTER_RANGE_MAX, Math.abs(percent)) : percent;
    return this.filter.range;
  }
  filterFromMaster(track) {
    this.filterOn = true;
    this.filter.bpm = track?.bpm || null;
    this.filter.key = track?.key ?? null;
    return this.filterConditions;
  }
  filteredEntries(source) {
    return this.filterOn && this.filterAvailable() ? this.media.filterEntries(this.filter, source) : source;
  }
  setAlphabetJump(on) {
    this.alphabetJump = !!on;
    return this.alphabetJump;
  }
  toggleAlphabetJump() {
    return this.setAlphabetJump(!this.alphabetJump);
  }
  get alphabetLetter() {
    return alphabetLetter(this.media.current);
  }
  alphabetJumpTo(letter) {
    return this.media.jumpToLetter(letter, this.browseEntries());
  }
  play() {
    if (this.locked) return false;
    if (!this.loaded) return false;
    this.noteUse();
    this.cueSampler = false;
    if (this.pauseSlipped) {
      this.playhead.endSlip();
      this.pauseSlipped = false;
    }
    return this.playhead.play();
  }
  // Slip pause leaves the hidden transport running until Play is resumed.
  pause() {
    if (this.locked) return false;
    this.cueSampler = false;
    if (this.playing && this.slipEnabled && this.jogMode === "VINYL") {
      this.pauseSlipped = this.playhead.beginSlip();
    }
    return this.playhead.pause();
  }
  togglePlay() {
    return this.playing ? this.pause() : this.play();
  }
  cueDown() {
    if (this.locked) return null;
    if (!this.loaded) return null;
    if (this.playing) {
      this.playhead.pause();
      this.playhead.envelope = 0;
      this.playhead.seek(this.cuePoint);
      return "back-cue";
    }
    if (Math.abs(this.position - this.cuePoint) > FRAME_SECONDS) {
      this.cuePoint = this.snapToBeat(this.position);
      this.playhead.seek(this.cuePoint);
      return "set-cue";
    }
    this.cueSampler = true;
    this.playhead.play();
    return "cue-sampler-start";
  }
  cueUp() {
    if (this.cueSampler) {
      this.cueSampler = false;
      this.playhead.pause();
      this.playhead.envelope = 0;
      this.playhead.seek(this.cuePoint);
      return "cue-sampler-end";
    }
  }
  seek(seconds) {
    if (this.locked) return this.position;
    this.seekCount = (this.seekCount || 0) + 1;
    return this.playhead.seek(seconds);
  }
  searchBars(bars) {
    return this.seek(this.position + bars * 4 * this.beatSeconds);
  }
  search(direction = 1, { bars = 2, frames = 1 } = {}) {
    if (!this.playing) return this.frameSearch(direction, frames);
    const distanceInBars = direction * bars;
    return this.searchBars(distanceInBars);
  }
  frameSearch(direction = 1, frames = 1) {
    return this.seek(this.position + direction * frames / 75);
  }
  superFastSearch(turns) {
    if (this.locked) return null;
    if (!this.loaded) return null;
    return this.seek(Math.min(this.duration, this.position + turns * SUPER_FAST_SECONDS_PER_TURN));
  }
  touchWaveform(seconds) {
    const canStartHere = !this.locked && this.loaded;
    if (canStartHere) {
      this.seek(seconds);
      this.play();
      return this.position;
    }
    return null;
  }
  touchCueAt(seconds) {
    if (this.locked) return null;
    if (!this.loaded) return null;
    this.touchCue = clamp(seconds, 0, this.trackSeconds);
    return this.touchCue;
  }
  releaseTouchCue() {
    if (this.touchCue === null) return;
    const at = this.touchCue;
    this.touchCue = null;
    return at;
  }
  setCuePoint(seconds) {
    this.cuePoint = clamp(seconds, 0, this.trackSeconds);
    return this.cuePoint;
  }
  snapToBeat(seconds) {
    if (!this.quantize) return seconds;
    const step = this.beatSeconds * this.quantizeBeats;
    return Math.max(0, this.grid.offset + Math.round((seconds - this.grid.offset) / step) * step);
  }
  setQuantize(on) {
    this.quantize = !!on;
    return this.quantize;
  }
  setQuantizeBeats(beats) {
    if (QUANTIZE_BEATS.includes(beats)) this.quantizeBeats = beats;
    return this.quantizeBeats;
  }
  applyAutoCue() {
    if (!this.loaded) return null;
    this.cuePoint = this.autoCueLevel === "MEMORY" ? this.track?.memoryCues?.[0]?.at || 0 : this.track?.audibleStart || 0;
    this.playhead.seek(this.cuePoint);
    return this.cuePoint;
  }
  setAutoCue(on) {
    this.autoCue = !!on;
    if (this.autoCue && this.loaded) this.applyAutoCue();
    return this.autoCue;
  }
  toggleAutoCue() {
    return this.setAutoCue(!this.autoCue);
  }
  setAutoCueLevel(level) {
    if (AUTO_CUE_LEVELS.includes(level)) this.autoCueLevel = level;
    return this.autoCueLevel;
  }
  autoCueIndicator() {
    return { lit: this.autoCue, color: this.autoCueLevel === "MEMORY" ? AUTO_CUE_MEMORY_LIGHT : "red" };
  }
  setTimeMode(mode) {
    if (TIME_MODES.includes(mode)) this.timeMode = mode;
    return this.timeMode;
  }
  toggleTimeMode() {
    return this.setTimeMode(this.timeMode === "REMAIN" ? "ELAPSED" : "REMAIN");
  }
  setPlayMode(mode) {
    if (PLAY_MODES.includes(mode)) this.playMode = mode;
    return this.playMode;
  }
  setTempoSlider(v) {
    return this.tempo.moveFader(v);
  }
  cycleTempoRange(d = 1) {
    return this.tempo.nextRange(d);
  }
  setTempoRange(r) {
    return this.tempo.setRange(r);
  }
  tempoReset() {
    return this.tempo.setTempoReset(!this.tempo.tempoResetOn);
  }
  setMasterTempo(on) {
    return this.tempo.setMasterTempo(on);
  }
  setKeyShift(s) {
    return this.tempo.setKeyShift(s);
  }
  keySyncTo(t) {
    return this.setKeyShift(keySyncShift(this.track?.keySemitone, t?.keySemitone));
  }
  keyMatches(t) {
    if (!this.loaded) return false;
    return isRelatedKey((this.track?.keySemitone || 0) + this.tempo.keyShift, t?.keySemitone);
  }
  tapTempo(t) {
    const bpm = this.tapTempo.tap(t);
    if (bpm) this.setGridBpm(bpm);
    return bpm;
  }
  setGridBpm(bpm) {
    this.grid.bpm = clamp(Number(bpm), 40, 300);
    return this.grid.bpm;
  }
  shiftGridBars(bars) {
    return this.shiftGridBeats(4 * bars);
  }
  shiftGridBeats(beats) {
    this.grid.offset += beats * this.beatSeconds;
    return this.grid.offset;
  }
  snapGridToCue() {
    this.grid.offset = this.cuePoint;
    return this.grid.offset;
  }
  resetGrid() {
    this.grid = new BeatGrid(this.track?.bpm || 120, this.track?.gridOffset || this.track?.offset || 0);
    return this.grid.offset;
  }
  setSync(on) {
    this.sync = !!on;
    this.tempo.setSyncLock(this.sync);
    return this.sync;
  }
  releaseSync() {
    return this.setSync(false);
  }
  setMaster(on) {
    this.master = !!on;
    if (this.master) this.sync = false;
    this.tempo.setSyncLock(this.sync && !this.master);
    return this.master;
  }
  startAutoLoop(beats = this.autoLoopBeats) {
    if (this.locked) return null;
    const at = this.snapToBeat(this.position);
    this.autoLoopBeats = beats;
    this.playhead.beginSlip();
    this.loops.autoLoop(beats, at, this.beatSeconds);
    this.seek(at);
    return { in: this.loops.in, out: this.loops.out, beats };
  }
  fourBeatLoop() {
    return this.startAutoLoop(4);
  }
  eightBeatLoop() {
    return this.startAutoLoop(8);
  }
  fourBeatLoopButton() {
    if (this.locked) return null;
    return this.loops.active ? this.halveLoop() : this.fourBeatLoop();
  }
  eightBeatLoopButton() {
    if (this.locked) return null;
    return this.loops.active ? this.doubleLoop() : this.eightBeatLoop();
  }
  slipBeatLoopDown(beats = this.autoLoopBeats) {
    if (this.locked) return null;
    this.playhead.beginSlip();
    this.slipBeatLoop = true;
    return this.startAutoLoop(beats);
  }
  slipBeatLoopUp() {
    if (!this.slipBeatLoop) return;
    this.slipBeatLoop = false;
    this.exitLoop();
    this.playhead.endSlip();
    return true;
  }
  halveLoop() {
    return this.loops.halve(this.beatSeconds);
  }
  doubleLoop() {
    return this.loops.double(this.beatSeconds);
  }
  cycleAutoLoop(d = 1) {
    const i = AUTO_LOOP_BEATS.indexOf(this.autoLoopBeats);
    this.autoLoopBeats = AUTO_LOOP_BEATS[clamp(i + d, 0, AUTO_LOOP_BEATS.length - 1)];
    return this.autoLoopBeats;
  }
  loopIn() {
    if (this.locked) return null;
    if (this.loops.active) {
      this.loops.beginAdjust("IN");
      return "adjust";
    }
    this.cuePoint = this.snapToBeat(this.position);
    return this.loops.loopIn(this.cuePoint);
  }
  loopOut() {
    if (this.locked) return null;
    if (this.loops.active) {
      this.loops.beginAdjust("OUT");
      return "adjust";
    }
    return this.loops.loopOut(this.snapToBeat(this.position));
  }
  adjustLoopPoint(seconds, edge = this.loops.adjusting) {
    return edge === "IN" ? this.loops.adjustIn(seconds, FRAME_SECONDS, this.beatSeconds) : this.loops.adjustOut(seconds, FRAME_SECONDS, this.beatSeconds);
  }
  endLoopAdjust() {
    return this.loops.endAdjust();
  }
  reloop() {
    if (this.locked) return null;
    const r = this.loops.reloopOrExit(this.position);
    if (!r.exited) {
      this.seek(r.position);
    } else this.playhead.endSlip();
    return r;
  }
  exitLoop() {
    if (this.locked) return false;
    const active = this.loops.active;
    if (active) this.playhead.endSlip();
    this.loops.active = false;
    this.loops.adjusting = null;
    return active;
  }
  beatJump(direction, { size } = {}) {
    if (this.locked) return null;
    if (!this.loaded) return null;
    if (size !== void 0) this.setBeatJumpSize(size);
    if (this.locked) return this.position;
    const to = this.beatJumpState.jump(this.position, this.beatSeconds, direction, this.trackSeconds), delta = to - this.position;
    if (this.loops.active) this.loops.move(delta);
    return this.seek(to);
  }
  setBeatJumpSize(beats) {
    return this.beatJumpState.setSize(beats);
  }
  stepBeatJumpSize(direction = 1) {
    return this.beatJumpState.stepSize(direction);
  }
  beatJumpButton(direction = 1, { shift = false } = {}) {
    return shift ? this.stepBeatJumpSize(direction) : this.beatJump(direction);
  }
  hotCueDown(index) {
    if (!this.loaded || this.locked) return null;
    if (this.cues.callMode) return this.recallHotCue(index);
    if (this.cues.values[index] === null) {
      const result = this.cues.toggle(index, this.snapToBeat(this.position));
      this.saveHotCues();
      return result;
    }
    this.playhead.beginSlip();
    const value = this.cues.recall(index);
    if (this.cues.isLoop(index)) {
      this.loops.restore(value, this.beatSeconds);
      this.seek(value.in);
      this.play();
      return { action: "recall-loop", loop: value };
    }
    this.seek(value);
    return { action: "recall", seconds: value };
  }
  recallHotCue(index) {
    if (this.locked) return null;
    const value = this.cues.recall(index);
    let result;
    if (this.cues.isLoop(index)) {
      this.loops.restore(value, this.beatSeconds);
      this.seek(value.in);
      result = { action: "recall-loop", loop: value };
    } else {
      this.seek(value);
      result = { action: "recall", seconds: value };
    }
    return result;
  }
  hotCueRecall(index) {
    const value = this.cues.recall(index);
    this.pause();
    if (this.cues.isLoop(index)) {
      this.loops.restore(value, this.beatSeconds);
      this.seek(value.in);
    } else this.seek(value);
    this.cuePoint = this.position;
    return value;
  }
  hotCueUp() {
    if (this.playhead.slipping) {
      this.playhead.endSlip();
      return "slip-back";
    }
  }
  beginHotCueCall() {
    return this.cues.beginCall();
  }
  endHotCueCall() {
    return this.cues.endCall();
  }
  clearHotCue(index) {
    const r = this.cues.clear(index);
    this.saveHotCues();
    return r;
  }
  clearAllHotCues() {
    this.cues.clearAll();
    this.saveHotCues();
  }
  saveMemoryCue() {
    if (!this.loaded) return false;
    const r = this.loops.active ? this.cues.saveMemoryLoop(this.loops) : this.cues.saveMemory(this.position);
    this.saveHotCues();
    return r;
  }
  callMemoryCue(direction = 1) {
    const item = this.cues.callMemory(this.position, direction);
    if (!item) return null;
    this.calledMemory = item.at;
    if (item.loop) this.loops.restore(item.loop, this.beatSeconds);
    this.seek(item.at);
    return item.at;
  }
  callMemoryButton(direction = 1) {
    if (this.locked) return null;
    return this.loops.active ? direction < 0 ? this.halveLoop() : this.doubleLoop() : this.callMemoryCue(direction);
  }
  deleteMemoryCue(seconds = this.calledMemory === null ? this.position : this.calledMemory) {
    const i = this.cues.memory.findIndex((x) => Math.abs(x.at - seconds) < 1e-3);
    const r = this.cues.deleteMemory(i);
    this.saveHotCues();
    return r;
  }
  setHotCueAutoLoad(value) {
    if (HOT_CUE_AUTO_LOAD_SETTINGS.includes(value)) this.hotCueAutoLoad = value;
    return this.hotCueAutoLoad;
  }
  get aHotCue() {
    return HOT_CUE_AUTO_LOAD_LIGHT[this.hotCueAutoLoad] || null;
  }
  setHotCueStore(store) {
    this.hotCueStore = store || memoryHotCueStore();
    return this.hotCueStore;
  }
  hotCueKey(track = this.track) {
    return hotCueStoreKey(track);
  }
  readStoredHotCues(key) {
    try {
      return this.hotCueStore.read(key);
    } catch {
      return null;
    }
  }
  saveHotCues() {
    const key = this.hotCueKey();
    if (!key) return false;
    try {
      this.hotCueStore.write(key, this.cues.snapshot());
      return true;
    } catch {
      return false;
    }
  }
  restoreHotCues(track = this.track) {
    const data = this.readStoredHotCues(this.hotCueKey(track));
    if (this.hotCueAutoLoad !== "ON" && !(this.hotCueAutoLoad === "rekordbox SETTING" && track?.hotCueAutoLoad)) return 0;
    return data ? this.cues.restore(data) : 0;
  }
  setJogMode(mode) {
    if (["VINYL", "CDJ"].includes(mode)) this.jogMode = mode;
    return this.jogMode;
  }
  toggleJogMode() {
    return this.setJogMode(this.jogMode === "VINYL" ? "CDJ" : "VINYL");
  }
  setVinylSpeedAdjust(seconds) {
    this.playhead.vinylSpeedAdjust = clamp(Number(seconds), 0, 1.2);
    return this.playhead.vinylSpeedAdjust;
  }
  setVinylSpeedAdjustMode(mode) {
    return this.playhead.setVinylSpeedAdjustMode(mode);
  }
  setJogTension(value) {
    this.jogTension = clamp(Number(value), 0, 1);
    this.playhead.platterTension = this.jogTension;
    return this.jogTension;
  }
  touchJog({ outer = false } = {}) {
    if (this.locked) return null;
    this.jogTouching = true;
    this.jogOuter = outer;
    if (this.jogMode === "VINYL" && !outer) {
      this.playhead.jogTouch();
      return "scratch";
    }
    return "bend";
  }
  rotateJog(turns, { outer = false } = {}) {
    if (this.locked) return null;
    if (this.playing && this.jogMode === "VINYL" && this.jogTouching && !this.jogOuter && !outer) {
      this.playhead.jogRotate(turns);
      return "scratch";
    }
    if (!this.playing) {
      this.playhead.frameSearch(turns);
      return "frame-search";
    }
    this.releaseSync();
    this.playhead.setBend(this.playhead.bend + turns * 6);
    this.bendFrame = true;
    return "bend";
  }
  releaseJog() {
    const touched = this.playhead.scratching;
    this.jogTouching = false;
    this.jogOuter = false;
    this.bendFrame = false;
    this.playhead.releaseBend();
    this.playhead.jogRelease();
    return touched;
  }
  setSlip(on) {
    this.slipEnabled = !!on;
    this.playhead.slipEnabled = this.slipEnabled;
    if (!on) {
      this.playhead.endSlip();
      this.pauseSlipped = false;
    }
    return this.slipEnabled;
  }
  toggleSlip() {
    return this.setSlip(!this.slipEnabled);
  }
  slipLines() {
    return this.slipEnabled ? { current: { seconds: this.position, color: "yellow" }, background: this.playhead.slipping ? { seconds: this.playhead.slipPosition, color: "white" } : null } : null;
  }
  setDirectionLever(position) {
    if (this.locked) return this.direction;
    if (!DIRECTION_LEVER.includes(position)) return this.direction;
    if (position === "FWD") this.playhead.endSlip();
    this.directionLever = position;
    if (position === "SLIP_REV" || position === "REV" && this.slipEnabled) this.playhead.beginSlip();
    return this.playhead.setDirection(position === "FWD" ? 1 : -1);
  }
  setReverse(on) {
    return this.setDirectionLever(on ? "REV" : "FWD");
  }
  toggleReverse() {
    return this.setReverse(this.direction > 0);
  }
  instantDoublesFrom(other) {
    if (!other?.loaded) return null;
    this.loadTrack(other.track);
    Object.assign(this.tempo, other.tempo);
    this.seek(other.position);
    this.play();
    return { name: this.track.name, position: this.position, playing: this.playing };
  }
  engageActiveLoop() {
    const loop = this.pendingActiveLoop;
    if (!loop || !this.playing || this.position < loop.in || this.position >= loop.out) return false;
    this.loops.restore(loop, this.beatSeconds);
    this.pendingActiveLoop = null;
    return true;
  }
  endOfTrack() {
    if (this.playMode === "CONTINUE") {
      const next = this.nextEntry();
      if (next) {
        const r = this.loadEntry(next);
        if (r?.then) r.then((t) => t && this.play());
        else if (r) this.play();
        return "continue";
      }
    }
    return "stopped";
  }
  startEmergencyLoop() {
    if (!this.loaded) return null;
    const end = this.grid.beatToPosition(Math.floor(this.grid.positionToBeat(this.trackSeconds))), start = Math.max(0, end - EMERGENCY_LOOP_BEATS * this.beatSeconds);
    this.loops.autoLoop(EMERGENCY_LOOP_BEATS, start, this.beatSeconds);
    this.playhead.seek(start);
    this.playhead.play();
    this.playhead.stopAtEnd = false;
    this.emergencyLoop = true;
    return { in: start, out: end, beats: EMERGENCY_LOOP_BEATS };
  }
  // Model ticks update rate before transport, then fold a running loop back into its span.
  advance(dt) {
    if (!(dt > 0) || !Number.isFinite(dt)) return this.position;
    this.frame++;
    this.playhead.setRate(this.rate);
    const playing = this.playing;
    if (playing) {
      this.playedSeconds += dt;
      if (this.playedSeconds >= 60) this.recordHistory();
      this.idleSeconds = 0;
    } else this.idleSeconds += dt;
    this.playhead.stopAtEnd = !this.emergencyLoop;
    this.engageActiveLoop();
    this.playhead.advance(dt);
    this.engageActiveLoop();
    const wrapped = this.loops.wrap(this.position);
    if (wrapped.wrapped) this.playhead.seek(wrapped.position);
    if (this.bendFrame) this.bendFrame = false;
    else this.playhead.releaseBend();
    if (this.atEnd && playing) this.endOfTrack();
    return this.position;
  }
  state() {
    return { id: this.id, loaded: this.loaded, name: this.track?.name || "", artist: this.track?.artist || "", position: this.position, remaining: this.remaining, timeMode: this.timeMode, time: this.timeDisplay().text, playing: this.playing, bpm: this.bpm, pitchPercent: this.tempo.tempoPercent, range: this.tempo.range, masterTempo: this.tempo.masterTempo, tempoReset: this.tempo.tempoResetOn, keyShift: this.tempo.keyShift, beat: this.beat, bar: this.bar, beatInBar: this.beatInBar, phase: this.phase, beatCountdown: this.beatCountdown(), quantize: this.quantize, quantizeBeats: this.quantizeBeats, autoCue: this.autoCue, autoCueLevel: this.autoCueLevel, playMode: this.playMode, atEnd: this.atEnd, trackNumber: this.trackNumber, mediaIndex: this.media.currentIndex, mediaCount: this.media.length, browseLevel: this.browseLevel, browseEntries: this.browseEntries().map((e) => e.id), searchQuery: this.searchQuery, searchResults: this.searchResults.map((e) => e.id), playlists: this.playlists.map((p) => ({ id: p.id, name: p.name, count: p.entryIds.length })), currentPlaylist: this.media.currentPlaylistId || null, playlistEntries: this.playlistEntries().map((e) => e.id), tagged: this.taggedEntries.map((e) => e.id), history: this.history, historyEntries: this.historyEntries.map((e) => e.id), filter: this.filterConditions, filterOn: this.filterOn, filterAvailable: this.filterAvailable(), alphabetJump: this.alphabetJump, alphabetLetter: this.alphabetLetter, loadLock: this.loadLock, loadLockRefuses: this.loadLockRefuses(), hotCueAutoLoad: this.hotCueAutoLoad, aHotCue: this.aHotCue, hotCueBank: this.cues.bankId, playerNumber: this.playerNumber, playerLabel: this.playerLabel, duplication: this.duplication, midiChannel: this.midiChannel, autoStandby: this.autoStandby, standbyDue: this.standbyDue(), unitInfo: this.unitInfoRows(), ingest: copy(this.ingest), emergencyLoop: this.emergencyLoop, loopLocked: this.lockLoop, activeLoop: this.pendingActiveLoop, slipBeatLoop: this.slipBeatLoop, touchCue: this.touchCue, loop: { active: this.loops.active, in: this.loops.in, out: this.loops.out, beats: this.autoLoopBeats, adjusting: this.loops.adjusting }, beatJumpBeats: this.beatJumpState.beats, hotCues: [...this.cues.values], hotCueLight: this.cues.values.map((_, i) => this.cues.lightFor(i)), hotCueCall: this.cues.callMode, memoryCues: this.cues.memory.map((e) => e.at), sync: this.sync, master: this.master, slip: this.slipEnabled, reverse: this.direction < 0, directionLever: this.directionLever, jogMode: this.jogMode, jogTension: this.jogTension, vinylSpeedAdjust: this.playhead.vinylSpeedAdjust, vinylSpeedAdjustMode: this.playhead.vinylSpeedAdjustMode };
  }
}
export {
  ALSO_SAVED_SETTINGS,
  AUTO_CUE_LEVELS,
  AUTO_CUE_MEMORY_LIGHT,
  AUTO_STANDBY_SECONDS,
  AUTO_STANDBY_SETTINGS,
  BROWSE_LEVELS,
  DEVICE_COLORS,
  DIRECTION_LEVER,
  DUPLICATION_TARGETS,
  Deck,
  EMERGENCY_LOOP_BEATS,
  FRAME_SECONDS,
  HOT_CUE_AUTO_LOAD_LIGHT,
  HOT_CUE_AUTO_LOAD_SETTINGS,
  INGEST_STATES,
  LOAD_LOCK_SETTINGS,
  MIDI_CHANNELS,
  MY_SETTINGS_STORE_KEY,
  PLAYER_NUMBERS,
  PLAY_MODES,
  QUANTIZE_BEATS,
  SOURCE_STANDBY_COLOR,
  SUPER_FAST_SECONDS_PER_TURN,
  SUPER_FAST_TRACKS_PER_TURN,
  TRACK_START_SECONDS,
  UNIT_INFO_FIELDS,
  UNIT_PORTS,
  UTILITY_DAGGER_ITEMS,
  hotCueStoreKey,
  memoryHotCueStore
};
