// Portions (c) Dinkum, MIT, see THIRD-PARTY-NOTICES.md. Other parts Copyright (c) 2026 M3DS AI. All rights reserved. See LICENSE.
import { RekordboxImport } from './rekordbox-import.js';
import { requireBootToken, assertLive } from '../core/guard.js';
import { cloudFlags, loadCloudSettings, saveCloudSettings, loadCloudMidiMap, saveCloudMidiMap } from '../core/cloud.js';
import { Rig } from '../core/rig.js';
import { AudioEngine } from '../audio/engine.js';
import { isSupportedAudioFile, FALLBACK_BPM } from '../audio/library.js';
import { AUTO_CUE_LEVELS } from '../core/deck.js';
import { readAudioTags, fileNameOf, TAG_READ_BYTES } from '../core/media.js';
import { DeckPanel } from './deck-panel.js';
import { MixerPanel } from './mixer-panel.js';
import { EfxPanel } from './efx-panel.js';
import { Efx1000, faderPosition, FADER_SOURCES, FADER_TARGETS } from '../core/efx1000.js';
import { RmxPanel } from './rmx-panel.js';
import { Rmx1000 } from '../core/rmx1000.js';
import { MidiSettings, MidiOut, PlayerMidi } from '../core/midi.js';
import { el } from './controls.js';
import { attachOrientation } from './orient.js';
import { attachFit, isGesturing } from './fit.js';
import { createRigPlayback } from './rig-playback.js';
import { attachMobile } from './mobile.js';
import { attachInvalidation, invalidate, drawCount } from './redraw.js';
import { QualityGovernor, useGovernor } from './quality.js';
import { diagnostics } from '../core/diagnostics.js';
import { attachDiagnostics } from './diagnostics-hud.js';
import { createAudioPanel, bluetoothNote } from './audio-panel.js';
import { attachHelpMenu, openChangelog } from './help-menu.js';
import { createWallpaper } from './wallpaper.js';
import { maybePromptPhone } from './phone-prompt.js';
import { ProLink, makeLinkCode, normaliseLinkCode } from '../core/prolink.js';
import { StreamRecorder } from '../audio/stream-recorder.js';
import { openRecDialog } from './rec-dialog.js';
import { MidiMapper, MIDI_MAP_ACTIONS } from '../core/midi-map.js';
import { createMidiMapMode } from '../ui/midi-map-mode.js';
import { createDjmIo } from './djm-io.js';
import { createMpPanel } from './mp-panel.js';
import { buildSettingsFile, parseSettingsFile, applySettingsFile, describeLoad, settingsFileName } from '../core/settings-file.js';
import { createPerformanceView } from './performance-view.js';

const AUDIO_ACCEPT = 'audio/*,.mp3,.wav,.flac,.m4a,.aac,.ogg,.oga,.opus,.webm,.aif,.aiff';

/**
 * Every file this rig has read off a storage device, keyed by the media entry it landed
 * on. A listed file is decoded when it is chosen rather than when it is listed (manual
 * p.18, p.33), so a row has to keep hold of the file it came from; the entry itself is
 * the model's and carries metadata only, which is why the handle lives here.
 *
 * The key carries the deck as well as the entry: each deck's media list numbers its own
 * rows, so a `file-2` on deck A and a `file-2` on deck B are two different files.
 */
const fileSources = new Map();
// The rekordbox XML import (src/ui/rekordbox-import.js); created once the rig exists.
let rekordbox = null;
const fileKey = (deckId, entryId) => `${deckId}:${entryId}`;

/**
 * App — builds the rig on screen and runs the clock.
 *
 * One animation frame does everything: advance the model, push the model into the
 * audio graph, redraw. Nothing in the musical path waits on the audio clock, so a
 * dropped frame costs a redraw, never a beat.
 */
await requireBootToken();
assertLive('app');
const rig = new Rig({ tempoRange: 10 });
let performanceView = null;
let rigPlayback = null;
const engine = new AudioEngine(rig);
// `?decoder=wasm` decodes MP3 and FLAC with the vendored WebAssembly decoders even where
// the browser has WebCodecs: the path a Safari without WebCodecs takes, exercised anywhere.
const pageOptions = new URLSearchParams(window.location.search);
if (pageOptions.get('decoder') === 'wasm') engine.loader.wasm = true;
// `?threads=N` caps the threads a file's first pass is split across (1: one piece), to
// compare a split load with a whole one on the same machine.
if (Number(pageOptions.get('threads')) > 0) engine.loader.threads = Number(pageOptions.get('threads'));

const deckPanels = new Map();
/**
 * Every track this rig has installed, keyed by the media list entry it came from
 * (`trackKey`).
 *
 * The deck turns a listed entry into a track through a loader the audio layer
 * installs (src/core/deck.js `setMediaLoader`), and that loader has to answer
 * inside a frame, where decoding a file cannot. So the rig answers from what it
 * has already installed — a track played once can be selected again — and
 * synthesises a listed demo entry on demand through `engine.renderDemoEntry`,
 * which is what CONTINUE and the browse screen's LOAD both need (manual p.19,
 * p.75). A file entry needs the asynchronous decode path, so it only answers
 * once it has been loaded through the panel.
 *
 * An installed track answers only while the worklet still holds its samples
 * (`engine.holds`): the engine keeps a budget of spare tracks and drops the least
 * recently played past it, and a dropped track is decoded or rendered again.
 */
const installedTracks = new Map();
/**
 * The key a track is remembered under. Each deck numbers its own file rows from
 * `file-0`, so a file entry is keyed with its deck as well, or deck 1's first file
 * and deck 2's first file would answer for each other. The demo rows are the same
 * two specs on both decks, so they share one key, and a demo track either deck has
 * rendered is the other deck's too.
 */
const trackKey = (deckId, entry) => fileKey(deckId, entry.id);
let mixerPanel = null;
// The EFX-1000 in the rig (src/core/efx1000.js), patched to the DJM-A9's MULTI I/O.
const efxUnit = new Efx1000();
rig.efx = efxUnit;
let efxPanel = null;
let efxAttaching = false;
// The RMX-1000 remix station (src/core/rmx1000.js), on the same MULTI I/O loop (FX LOOP patch).
const rmxUnit = new Rmx1000();
rig.rmx = rmxUnit;
let rmxPanel = null;
let rmxAttaching = false;
// The unit's MIDI section and its output (manual p57, p80): the settings model is
// handed to the mixer panel, the output is what a port is attached to.
const midiSettings = new MidiSettings();
const midiOut = new MidiOut({ settings: midiSettings });
/**
 * Each player's own MIDI output (CDJ-3000 manual p.76: MIDI CHANNEL, 1 to 16,
 * factory 1). The unit sends the chart's messages on the channel its UTILITY
 * setting names, so every deck has its own sender beside the mixer's, and all of
 * them share whatever port the page was granted.
 */
const playerMidi = new Map(rig.decks.map((deck) => [deck.id, new PlayerMidi({ deck })]));
let focused = rig.decks[0].id;
let last = performance.now();
let lastAudio = null;
let powered = false;
let hud = null;
/**
 * Render quality under load (src/ui/quality.js): the canvases draw at a coarser pixel
 * ratio, and at worst less often, while the machine misses frames and while that
 * helps. The level a machine settles on is remembered across sessions.
 */
const quality = useGovernor(new QualityGovernor({
  store: {
    read() {
      try { return JSON.parse(window.localStorage.getItem('cdj:quality')); } catch { return null; }
    },
    write(level) {
      try { window.localStorage.setItem('cdj:quality', JSON.stringify(level)); } catch { /* kept for this session only */ }
    },
  },
  // A new level resizes every canvas on the next frame; everything is drawn again.
  onChange: (level) => {
    diagnostics.gauge('page.quality', level.name);
    invalidate();
  },
  log: (level, event, detail) => diagnostics.log(level, event, detail),
}));
diagnostics.gauge('page.quality', quality.current.name);
// The decks start empty (no bundled tracks). A press
// of PLAY/PAUSE lands on an empty deck. The first press on a fresh page is usually
// PLAY itself — it is also the gesture that starts the install — so the press is held
// here and honoured the moment that deck has something to play.
let booted = false;
const playWhenBooted = new Set();

/**
 * A store the browser's storage backs: the only persistence a web page has, and the
 * shape the deck's own store takes — `{ read(key), write(key, value) }`. A blocked or
 * full storage answers nothing rather than throwing, which loses only what was
 * remembered.
 */
function browserStore(namespace) {
  return {
    read(key) {
      try {
        const raw = window.localStorage.getItem(`${namespace}:${key}`);
        return raw === null ? null : JSON.parse(raw);
      } catch {
        return null;
      }
    },
    write(key, value) {
      try {
        window.localStorage.setItem(`${namespace}:${key}`, JSON.stringify(value));
      } catch {
        // Private mode or a full quota: the library stays in memory.
      }
    },
  };
}

function build() {
  const stage = document.getElementById('stage');
  for (const deck of rig.decks) {
    const panel = new DeckPanel(deck, engine, { onFocus: setFocus });
    panel.onSync = (id) => {
      const result = rig.pressSync(id);
      if (result.message) panel.note(result.message);
      return result.on;
    };
    panel.onMaster = (id) => rig.pressMaster(id);
    panel.onKeySync = (id) => {
      const target = rig.deck(id);
      const master = rig.masterDeck;
      if (target && master && target !== master) target.keySyncTo(master.track);
    };
    // The display colours the key green when it is a related key of the master's
    // and draws the phase meter against it, so the panel asks the rig who the
    // master is rather than guessing (manual p.22, p.23).
    panel.getMasterDeck = () => rig.masterDeck;
    // LINK CUE (DJM-A9 p.31) arms Touch Cue on the player it monitors (CDJ-3000
    // p.48), so the panel asks the mixer before it treats a waveform touch as a
    // preview instead of its own play-from-here. The mixer model owns the call.
    panel.onTouchCue = (deck, seconds) => rig.mixer.touchCueAt(deck, seconds);
    panel.onReleaseTouchCue = (deck) => rig.mixer.releaseTouchCue(deck);
    // The loader runs inside a frame, so it answers from what is already
    // installed and synthesises a listed demo entry on demand — the deck can
    // start any track on its media, which is what CONTINUE needs at the end of
    // a track and what the browse screen's LOAD needs for a row never played
    // (manual p.19, p.75). A file entry needs the asynchronous decode path, so
    // it only answers once it has been loaded through the panel.
    deck.setMediaLoader((entry) => {
      const key = trackKey(deck.id, entry);
      const known = installedTracks.get(key);
      if (known && engine.holds(known)) return known;
      // Its samples were dropped from the budget: forget it, so a long session does
      // not keep the waveform of every track it ever played.
      if (known) installedTracks.delete(key);
      return null;
    });
    panel.onTrackInstalled = (target) => rememberTrack(target);
    // UTILITY > LANGUAGE (p.75) drives the help's language.
    panel.onLanguage = (lang) => {
      try { localStorage.setItem(HELP_LANG_KEY, lang); } catch {}
      renderHelp(lang);
    };
    panel.language = helpLang() === 'id' ? 'BAHASA INDONESIA' : 'ENGLISH';
    // Touch Preview (CDJ-3000 p.40): LINK CUE on the mixer picks this player, then a touch
    // on a browse row's waveform plays that track in the headphones from the touched point.
    panel.onPreviewTouch = (entry, fraction) => touchPreview.start(deck, panel, entry, fraction);
    panel.onPreviewRelease = () => touchPreview.stop();
    panel.previewPeaks = (entry) => touchPreview.peaksFor(deck, entry);
    panel.onPlayEmpty = (target) => holdPlay(target);
    // A row that came off a storage device is decoded when it is chosen, not when it is
    // listed (manual p.18, p.33): the loader above cannot decode inside a frame, so the
    // panel asks here for the file the row was read from and the decode path answers.
    panel.onFileEntry = async (entry) => {
      let file = fileSources.get(fileKey(deck.id, entry.id));
      // A rekordbox row reads its audio from the chosen music folder, then takes the
      // collection's beatgrid, Hot Cues, memory cues and loops (rekordbox XML import).
      if (!file && entry.rb) {
        try { file = await rekordbox.fileFor(entry); } catch { file = null; }
        if (!file) {
          panel.note('FILE NOT FOUND - CHOOSE MUSIC FOLDER (REKORDBOX)');
          setStatus(`deck ${deckNumber(deck.id)}: ${entry.name} — its file is not in the chosen music folder`);
          return false;
        }
      }
      if (!file) return false;
      const ok = await loadFile(deck, panel, file, entry);
      if (ok && entry.rb && rekordbox.apply(deck, entry)) {
        panel.loadLabel.textContent = `${deck.grid.bpm.toFixed(2)} BPM REKORDBOX`;
      }
      return ok;
    };
    // DUPLICATION (manual p.76): the rig's players are its two decks, so a copy aimed at
    // ALL reaches the other deck, and one aimed at a number reaches the deck whose
    // PLAYER No. answers to it. The deck refuses the copy while either player is playing,
    // which is the manual's own rule.
    panel.onDuplicate = (source, value) => {
      const wanted = String(value || '').replace('PLAYER ', '');
      const target = rig.decks.find((candidate) => candidate !== source && (value === 'ALL' || candidate.playerLabel === wanted));
      // Linked players (other tabs, other devices through the relay) get the copy over PRO DJ LINK.
      const remote = proLink && proLink.enabled && !source.playing ? proLink.duplicate(source, value === 'ALL' ? 'ALL' : wanted, source.settingsSnapshot()) : 0;
      if (!target) return remote ? `${remote} LINKED PLAYER${remote === 1 ? '' : 'S'}` : null;
      const local = source.duplicateSettingsTo(target);
      if (!local) return 'REFUSED';
      return `PLAYER ${target.playerLabel}${remote ? ` + ${remote} LINKED` : ''}`;
    };
    // What the INFO screen can truthfully report about this page (manual p.77): the
    // version the page carries, the address it was served from and the licence this rig
    // is published under. A hardware serial number is not something a page can read, so
    // nothing is handed in for it and the deck's own row says so.
    if (typeof deck.setUnitInfo === 'function') {
      const meta = document.querySelector('meta[name="app-version"]');
      deck.setUnitInfo({
        version: meta ? meta.content : null,
        address: window.location.host || null,
        license: 'MIT',
      });
    }
    // MY SETTINGS (manual p.81): the settings a unit saves to a storage device. The page
    // has one storage, so each deck gets its own corner of it.
    if (typeof deck.setSettingsStore === 'function') deck.setSettingsStore(browserStore(`cdj:${deck.id}:settings`));
    // The library levels the panel draws — the playlists and the Tag List — are
    // remembered across reloads the same way the deck's Hot Cues are, through a
    // store. The audio layer owns the Hot Cue store; this offers one to the media
    // model where it takes one, and a model without the setter keeps its library in
    // memory.
    const media = deck.media;
    if (media && typeof media.setStore === 'function') media.setStore(browserStore(`cdj:${deck.id}:media`));
    // Hot Cue Banks come from a storage device rather than from the unit (manual p.42), so
    // the store the bank category lists from is handed in here too: without it a bank saved
    // in one session is gone by the next, and the category would only ever be empty.
    if (media && typeof media.setHotCueBankStore === 'function') {
      media.setHotCueBankStore(browserStore(`cdj:${deck.id}:banks`));
    }
    // HOT CUE AUTO LOAD (manual p.59-60, p.74) remembers a track's Hot Cues, loops and
    // saved points by track, so the deck needs somewhere to keep them across a reload.
    // localStorage is the only persistence a page has; the model takes any store.
    if (typeof deck.setHotCueStore === 'function') deck.setHotCueStore(browserStore(`cdj:${deck.id}:cues`));
    deckPanels.set(deck.id, panel);
    attachFileLoader(deck, panel);
  }
  mixerPanel = new MixerPanel(rig.mixer, rig, engine, {
    // The mixer's settings are the panel's own model (manual p75-p88). The page hands in
    // the store they are kept in — the unit reads the OWNER SETTING back at power-on
    // ("the [MY SETTINGS] saved as [OWNER SETTING] are the default settings when you turn
    // the unit on", p78) and OWNER SETTING / MY SETTINGS SAVE and LOAD write and read it
    // explicitly (p78, p79) — and the MIDI section behind the two MY SETTINGS items that
    // belong to it (p80).
    store: browserStore('cdj:mixer:settings'),
    midi: midiSettings,
  });
  // MY SETTINGS SAVE TO FILE / LOAD FROM FILE (browser extra for the storage device,
  // DJM-A9 p79, p85-86; CDJ-3000 p.81-82).
  mixerPanel.onMidiMapping = () => { openMidiMapDialog(); return null; };
  mixerPanel.onMidiStartStop = (start) => djmIo.startStop(start);
  mixerPanel.onProDjLinkRemote = () => promptLinkRelay();
  mixerPanel.onPhonesOutput = () => { phonesOutput.open(); return null; };
  mixerPanel.onEfxLink = () => { efxLink.open(); return null; };
  mixerPanel.onSettingsFile = (key) => settingsFile[key === 'my.saveFile' ? 'save' : 'pick']();
  // Decks flank the mixer at the top of the rig. The remaining hardware shares
  // the centre column below the mixer, in DOM order as well as on the desk.
  const [leftDeck, rightDeck] = [...deckPanels.values()];
  // The EFX-1000 sits below the DJM-A9, on the mixer's SEND/RETURN.
  efxPanel = new EfxPanel(efxUnit, { getMeter: () => engine.efxMeter || null });
  const centre = document.createElement('div');
  centre.className = 'rig-centre';
  // The RMX-1000 sits under the mixer, patched into the same SEND/RETURN (FX LOOP).
  rmxPanel = new RmxPanel(rmxUnit, {
    getMeter: () => engine.rmxMeter || null,
    onLoadBank: (bank, files) => loadRmxBank(bank, files),
    returnConnected: () => (typeof rig.mixer.insertOn === 'function' ? rig.mixer.insertOn() : rig.mixer.insertOn) || rig.mixer.channels.some(c => c.inputSource === 'RETURN' && c.fader > 0),
    enableReturn: () => rig.mixer.setInsert(true),
    getFxLoop: () => rmxUnit.fxLoop,
    onFxLoop: (v) => { rmxUnit.setFxLoop(v); engine.setFxLoop(rmxUnit.fxLoop); },
  });
  for (const type of ['pointerdown','click']) rmxPanel.root.addEventListener(type, () => powerOn(), true);
  centre.append(mixerPanel.root, efxPanel.root, rmxPanel.root);
  stage.append(leftDeck.root, centre, rightDeck.root);
  // MIDI MAP mode scopes (browser extra): binding ids are relative to these.
  for (const [id, panel] of deckPanels) panel.root.dataset.midiScope = `deck${id}`;
  mixerPanel.root.dataset.midiScope = 'mixer';
  // MIDI OUT (manual p57, p80): the model holds its settings whether or not a port
  // exists, and takes one if the browser offers it. Web MIDI is permission-gated and
  // absent in a headless browser, so a missing port is the honest state, not a fault.
  if (typeof navigator !== 'undefined' && typeof navigator.requestMIDIAccess === 'function') {
    navigator.requestMIDIAccess({ sysex: false })
      .then((access) => {
        // MIDI controller input (extra): every input port drives the rig through the mapper.
        const listen = () => {
          for (const input of access.inputs.values()) {
            input.onmidimessage = (event) => { efxLink.thru(event.data); if (djmIo.handleIn(event.data, input.name, event.timeStamp)) return; if (efxUnit.receive(event.data)) { invalidate(); return; } if (midiMapMode.handle(event.data, input.name)) { invalidate(); return; } if (midiMapMode.active) return; const r = midiMapper.handle(event.data); if (r) { midiMapLast = `${midiMapper.last} → ${r.action || r.learned}`; invalidate(); midiMapDialogRefresh(); } };
          }
          midiInputNames = [...access.inputs.values()].map((i) => i.name);
          midiMapMode.setInputs(midiInputNames);
          midiMapDialogRefresh();
        };
        listen();
        access.onstatechange = listen;
        djmIo.setMidiAccess(access);
        efxLink.access = access;
        // EFX-1000 MIDI TRANSMIT (p24-26) goes out of the DJM I/O's chosen MIDI OUT port.
        efxUnit.onMidi = (bytes) => { const port = djmIo.clock.port; if (port) port.send(bytes); };
        // RMX-1000 MIDI messages (p22-23) go out of the same port when its MIDI out is on.
        rmxUnit.onMidi = (bytes) => { const port = djmIo.clock.port; if (port) port.send(bytes); };
        const output = access.outputs.values().next().value;
        if (output) {
          const port = { send: (data) => output.send(data), name: output.name };
          midiOut.setPort(port);
          if (mixerPanel) mixerPanel.midiOut = midiOut;
          // OUTPUT ATT. is ignored while the player is under MIDI/HID control (CDJ-3000 p.77).
          for (const d of rig.decks) d.midiControlActive = true;
          for (const sender of playerMidi.values()) {
            sender.setPort(port);
            // CONTROL MODE (manual pp.71, 72): the player sends only while it is on,
            // and the rig's reading is that a page holding a MIDI port is the unit
            // plugged into a computer.
            sender.setControlMode(true);
          }
        }
      })
      .catch(() => {});
  }
}

/** Remember the track a deck installed, against the list entry it came from. */
function rememberTrack(deck) {
  if (deck && deck.loadedEntry && deck.track) installedTracks.set(trackKey(deck.id, deck.loadedEntry), deck.track);
  // A load finishes on its own time, not on an input: the screens draw it now.
  invalidate();
}

/** The deck's number as the header's view switch names it: the players sit on mixer
 *  channels 1 and 2, left to right. */
const deckNumber = (id) => rig.decks.findIndex((deck) => deck.id === id) + 1;

function setFocus(id) {
  focused = id;
  for (const [deckId, panel] of deckPanels) panel.root.classList.toggle('focused', deckId === id);
}

/** PLAY/PAUSE on an empty deck: held while the demo tracks install, ignored after. */
function holdPlay(deck) {
  setStatus(`deck ${deckNumber(deck.id)}: no track loaded — drag audio files onto the deck, or press USB/SD to choose them`);
}

/** PLAY/PAUSE from the keyboard, through the same hold the panel's key uses. */
function pressPlay(deck) {
  const panel = deckPanels.get(deck.id);
  if (panel) panel.pressPlay();
  else deck.togglePlay();
}

async function powerOn() {
  setStatus('starting audio…');
  // Installing the demo tracks needs the graph to exist, not to be running. A browser
  // may hold the resume until a gesture it trusts (mobile Safari: a finger lifting),
  // so the resume is left to finish on its own and never gates the install; an
  // install that waited on it would leave both decks empty, and PLAY dead, for as long
  // as the browser withheld the sound.
  try {
    await engine.init();
  } catch (error) {
    // No AudioWorklet, or a context the browser refused: the rig cannot make a sound,
    // and saying so beats a silent PLAY. The next gesture tries again.
    setStatus(`audio could not start: ${(error && error.message) || error}`);
    window.addEventListener('pointerdown', wake);
    window.addEventListener('keydown', wake);
    return;
  }
  markPowered();
  engine.resume().catch(() => {});
  phonesOutput.restore().catch(() => {});
  if (globalThis.__cdjAudioPanel) globalThis.__cdjAudioPanel.restore().catch(() => {});
  // The decks start empty: the player brings the music (drag files in, or USB/SD).
  booted = true;
  playWhenBooted.clear();
  // A rig that is ready says nothing: the status line is for what is happening.
  setStatus('');
}

function setStatus(text) {
  const node = document.getElementById('status');
  if (node) node.textContent = text;
}

// ------------------------------------------------------------------ file load

/**
 * The deck is live: the animation frame starts driving the engine. Loading a
 * file by hand is as good as the first gesture that wakes the page.
 */
function markPowered() {
  powered = true;
}

/**
 * Give a deck a file loader: a hidden input behind the deck's SD slot and the whole deck
 * as a drop target. Both routes go through the same code, so a file never has two paths
 * where only one of them reports why it did not load. The panel owns the load readout
 * (the file loader lives here so a failed decode can say so on that line).
 *
 * Both routes take a whole set, the way the unit reads a USB device or an SD card
 * (manual p.18, p.33): the picker takes many files and the drop target takes everything
 * that is dropped on it.
 */
function attachFileLoader(deck, panel) {
  const input = el('input', 'file-input');
  input.type = 'file';
  input.multiple = true;
  input.accept = AUDIO_ACCEPT;
  input.addEventListener('change', () => {
    const files = [...input.files];
    input.value = ''; // so the same file can be chosen twice
    if (files.length) loadFiles(deck, panel, files);
  });
  panel.root.append(input);
  // The deck's SD slot is where the computer's files go in (DeckPanel.buildSourceColumn).
  panel.onInsertMedia = () => input.click();

  const root = panel.root;
  root.addEventListener('dragover', (event) => {
    event.preventDefault();
    root.classList.add('drag-over');
  });
  root.addEventListener('dragleave', (event) => {
    if (!root.contains(event.relatedTarget)) root.classList.remove('drag-over');
  });
  root.addEventListener('drop', (event) => {
    event.preventDefault();
    root.classList.remove('drag-over');
    const files = [...((event.dataTransfer && event.dataTransfer.files) || [])];
    if (files.length) loadFiles(deck, panel, files);
  });
}

/**
 * One file is a load; a whole set is a read onto the media list. A single file is what
 * the rig has always loaded — it plays, because that is what the user asked for by
 * picking one — and a set is the device the unit is handed: the tracks are listed and
 * nothing plays (manual p.18, p.33), because a deck holds one track and a set is not a
 * request to play any of them in particular.
 */
function loadFiles(deck, panel, files) {
  return files.length === 1 ? loadFile(deck, panel, files[0]) : ingestSet(deck, panel, files);
}

/**
 * Read a set onto the deck's media list (manual p.18, p.33): one entry per file, in the
 * order the set was handed over, carrying the file's own name and whatever its tags could
 * supply. Nothing is decoded here — the audio is read when a track is chosen, because a
 * browser that decodes two hundred files at once locks up — so this reads each file's head
 * for its tags and hands the rest to the model.
 *
 * A file the list cannot take is skipped with its reason and the set carries on. The count
 * is on the deck's display while the reading lasts, and the reasons stay on the [SOURCE]
 * screen afterwards.
 */
async function ingestSet(deck, panel, files) {
  deck.beginIngest(files.length);
  panel.showIngest();
  setStatus(`deck ${deckNumber(deck.id)}: reading ${files.length} files…`);
  // Reading a set needs the graph to exist, the way a load does, so a drop starts output
  // as soon as the browser allows it.
  await engine.init();
  markPowered();
  engine.resume().catch(() => {});

  for (const file of files) {
    let tags = null;
    try {
      tags = await readTagsFor(file);
    } catch {
      // The file's bytes could not be read at all, so there is nothing to list it by.
      deck.skipIngest(file.name);
      panel.showIngest();
      continue;
    }
    const outcome = deck.ingestFile({ name: file.name, type: file.type, tags });
    if (outcome.entry) fileSources.set(fileKey(deck.id, outcome.entry.id), file);
    panel.showIngest();
  }

  const ingest = deck.endIngest();
  panel.showIngest(ingest);
  reportIngest(deck, ingest);
  return ingest;
}

/**
 * A file's tags, read from its head only (`TAG_READ_BYTES`): the tag blocks of the
 * formats read here sit at the front, so reading a whole set costs a few hundred kilobytes
 * each rather than the set's full size. Nothing here is decoded and nothing here throws on
 * a file with no tags — that file simply lists with its name alone.
 */
async function readTagsFor(file) {
  const head = typeof file.slice === 'function' ? file.slice(0, TAG_READ_BYTES) : file;
  return readAudioTags(await head.arrayBuffer());
}

/** What reading a set did, on the status line where a load's failures are reported. */
function reportIngest(deck, ingest) {
  const skipped = ingest.skipped;
  const added = `${ingest.added.length} track${ingest.added.length === 1 ? '' : 's'}`;
  if (skipped.length === 0) {
    setStatus(`deck ${deckNumber(deck.id)}: ${added} added to the media list`);
    return;
  }
  const reasons = skipped.slice(0, 3).map((entry) => `${entry.name} — ${entry.reason}`).join(', ');
  setStatus(`deck ${deckNumber(deck.id)}: ${added} added, ${skipped.length} skipped — ${reasons}${skipped.length > 3 ? `, and ${skipped.length - 3} more` : ''}`);
}

/**
 * Decode, analyse and install a local file. Every failure ends on the deck
 * display with a reason, and the deck keeps whatever it was playing: a file that
 * will not load never leaves the deck half-set-up.
 *
 * `entry` is the media row the file was read from, when it has one: the track is named
 * what that row is named, so the line the set already put on the list is the line the
 * loaded track fills in rather than a second line under a different artist.
 */
async function loadFile(deck, panel, file, entry = null) {
  const label = panel.loadLabel;
  if (!isSupportedAudioFile(file.name, file.type)) {
    label.textContent = 'UNSUPPORTED FILE';
    setStatus(`deck ${deckNumber(deck.id)}: ${file.name} — not an audio file`);
    return false;
  }
  // A file that came in on its own is read for its tags the same way a set is, so the
  // line it lands on is the line a set would have given it.
  let tags = null;
  if (!entry) {
    try {
      tags = await readTagsFor(file);
    } catch {
      tags = null;
    }
  }
  const name = entry ? entry.name : fileNameOf(file.name);
  const artist = entry ? entry.artist : (tags && tags.artist) || 'FILE';

  label.textContent = 'LOADING…';
  setStatus(`deck ${deckNumber(deck.id)}: loading ${file.name}…`);
  // Loading only needs the graph to exist, not to be running, so a load never waits
  // on the browser's autoplay policy. The resume is a gesture away — a click or a
  // drop — and starts output when it is allowed to.
  await engine.init();
  markPowered();
  engine.resume().catch(() => {});

  // The engine hands the file to the track worker, which decodes and analyses it in
  // one pass; the readout follows it. A file only the browser can decode says which
  // stage it is at instead.
  const started = performance.now();
  const onProgress = (fraction, stage) => {
    label.textContent = stage === 'LOADING' ? `LOADING ${Math.min(99, Math.floor(fraction * 100))}%` : `${stage}…`;
  };
  let loaded;
  try {
    loaded = await engine.loadFile(deck.id, file, { name, artist, onProgress });
    rememberTrack(deck);
  } catch (error) {
    const message = String((error && error.message) || error);
    if (error && error.tooLong) {
      label.textContent = 'TOO LONG';
      setStatus(`deck ${deckNumber(deck.id)}: ${file.name} — ${message}`);
      diagnostics.log('warn', 'load.refused', { file: file.name, bytes: file.size, reason: message });
      return false;
    }
    const empty = /no audio samples/.test(message);
    label.textContent = empty ? 'NO AUDIO' : 'DECODE FAILED';
    setStatus(`deck ${deckNumber(deck.id)}: ${file.name} ${empty ? 'has no samples' : 'could not be decoded'}`);
    diagnostics.error('load.decode', error, { file: file.name, bytes: file.size });
    return false;
  }
  const { track, meta } = loaded;
  diagnostics.log('info', 'load.file', {
    deck: deck.id,
    file: file.name,
    mb: Math.round(file.size / 1048576),
    seconds: Math.round(track.duration),
    ms: Math.round(performance.now() - started),
    container: meta.container,
    codec: meta.codec,
    decoder: meta.decoder,
    rate: meta.rate,
    held: meta.whole ? 'whole' : 'window',
    segments: meta.segments,
    bpm: Math.round(track.bpm * 100) / 100,
    detected: track.gridDetected,
  });

  // The file is remembered against the line it landed on, so the row can be loaded again
  // from the browse screen without going back to the picker.
  const listed = deck.loadedEntry;
  if (listed) fileSources.set(fileKey(deck.id, listed.id), file);

  // The bpm handed to the engine carries the fallback: a file the tempo
  // estimator cannot read installs on the 120 BPM grid, and the display says so.
  label.textContent = track.gridDetected
    ? `${track.bpm.toFixed(2)} BPM DETECTED`
    : `${FALLBACK_BPM} BPM FALLBACK`;
  setStatus(`deck ${deckNumber(deck.id)}: ${track.name} — ${formatClock(track.duration)}`);
  return true;
}

function formatClock(seconds) {
  const total = Math.max(0, Math.round(seconds));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

/**
 * How far the rig moves this frame. While sound is running it is the audio clock's
 * advance, not the wall clock's: the deck model and the worklet then keep the same
 * time whatever the main thread does. A frame held up by a pinch, a layout or a busy
 * phone would otherwise have to choose between a capped step, which leaves the model
 * behind the music until the drift check drags the audio back to it — heard as a
 * skip — and an uncapped one on the wrong clock. Without running audio (before the
 * first gesture, or while the system has the context suspended) nothing is heard, and
 * the wall clock, capped, is enough.
 */
function frameSeconds(now) {
  const ctx = powered ? engine.ctx : null;
  const audio = ctx && ctx.state === 'running' ? ctx.currentTime : null;
  const dt = audio !== null && lastAudio !== null
    ? Math.max(0, audio - lastAudio)
    : Math.min(0.1, Math.max(0, (now - last) / 1000));
  lastAudio = audio;
  last = now;
  return dt;
}

/**
 * Run one phase of the frame, timed, with its exceptions caught. An unfenced throw
 * anywhere in the frame ends the animation loop — the rig freezes on screen while the
 * audio plays on — so each phase is fenced: a fault is logged (once, with a repeat
 * count, however many frames it recurs on), the status line says where to look, and
 * the other phases and the next frame carry on.
 */
function timed(name, run, subject, arg) {
  const start = performance.now();
  try {
    run(subject, arg);
  } catch (error) {
    diagnostics.count('frame.errors');
    const entry = diagnostics.error(`frame.${name}`, error);
    if (!entry.detail.repeats) {
      console.error(`[cdj] ${name} threw`, error);
      setStatus(`something went wrong in ${name} — press \` for diagnostics`);
    }
  }
  diagnostics.phase(name, performance.now() - start);
}

const advanceRig = (dt) => rig.advance(dt);
const updateAudio = (dt) => engine.update(dt);
const pollMidi = () => { for (const sender of playerMidi.values()) sender.poll(); };
const measurePanels = () => {
  // Every layout read first, then every write: see DeckPanel.measureLayout.
  for (const panel of deckPanels.values()) panel.measureLayout();
  if (mixerPanel) mixerPanel.measureLayout();
};
const renderDeck = (panel, dt) => panel.render(dt);
const renderMixer = () => { if (mixerPanel) mixerPanel.render(); };
/**
 * EFX-1000 every frame: its clocks (jog memory, rhythm close), the BPM counter's feeds —
 * AUTO hears the deck on the MULTI I/O send, or the PRO DJ LINK master when no local deck
 * plays (EFX-1000 p20); MIDI follows the DJM's clock-in follower (p23) — the parameters
 * and the beat anchor for the processor, and the face.
 */
const runEfx = () => {
  efxUnit.tick();
  const deck = rig.multiIoDeck();
  let bpm = deck ? deck.bpm : null;
  if (!deck && proLink && proLink.enabled) { const remote = proLink.remoteMaster(); if (remote && remote.playing) bpm = remote.bpm; }
  efxUnit.feedAutoBpm(bpm);
  // Fader effect (p19): the chosen DJM-A9 fader drives the jog break, DEPTH or MIX.
  if (efxUnit.faderFx) efxUnit.faderInput(faderPosition(rig.mixer, efxUnit.faderSource)); else if (efxUnit.faderValue !== null || efxUnit.faderJog) efxUnit.releaseFader();
  if (djmIo && djmIo.follower && djmIo.follower.bpm) efxUnit.feedMidiClock(djmIo.follower.bpm);
  if (powered && engine.ctx && !engine.efx && !efxAttaching) {
    efxAttaching = true;
    engine.attachEfx1000().catch((error) => diagnostics.error('efx1000.attach', error)).finally(() => { efxAttaching = false; });
  }
  if (engine.efx) {
    const ctx = engine.ctx;
    const anchor = deck && deck.bpm > 0 ? ctx.currentTime - (deck.phase || 0) * (60 / deck.bpm) : null;
    engine.updateEfx1000(efxUnit.params(), anchor);
  }
  if (efxPanel) efxPanel.render();
  efxPersist();
};
/**
 * RMX-1000 every frame: NUDGE, the AUTO BPM feed (the deck on the MULTI I/O send, or
 * the PRO DJ LINK master), attach, the FX LOOP patch, parameters + one-shot events +
 * the beat anchor for the processor (QUANTIZE locks to it), the face and MY SETTINGS.
 */
const runRmx = () => {
  rmxUnit.tick();
  const deck = rig.multiIoDeck();
  let bpm = deck ? deck.bpm : null;
  let anchorDeck = deck;
  if (!deck && proLink && proLink.enabled) { const remote = proLink.remoteMaster(); if (remote && remote.playing) bpm = remote.bpm; }
  rmxUnit.feedAutoBpm(bpm);
  if (powered && engine.ctx && !engine.rmx && !rmxAttaching) {
    rmxAttaching = true;
    engine.attachRmx1000().catch((error) => diagnostics.error('rmx1000.attach', error)).finally(() => { rmxAttaching = false; });
  }
  if (engine.rmx) {
    if (engine.fxLoop !== rmxUnit.fxLoop) engine.setFxLoop(rmxUnit.fxLoop);
    const ctx = engine.ctx;
    const anchor = anchorDeck && anchorDeck.bpm > 0 ? ctx.currentTime - (anchorDeck.phase || 0) * (60 / anchorDeck.bpm) : null;
    engine.updateRmx1000(rmxUnit.params(), rmxUnit.drainEvents(), anchor);
  } else if (rmxUnit.events.length) {
    // Keep the first user's pad hit while audio starts, bounded during a failed init.
    rmxUnit.events = rmxUnit.events.slice(-256);
  }
  if (rmxPanel) rmxPanel.render();
  rmxPersist();
};
/**
 * SD card stand-in (RMX-1000 p12-13): decode up to four audio files into a BANK's SLOT1-4
 * at the engine's rate, mixed to mono; the model caps the BANK at 16 s.
 */
async function loadRmxBank(bank, files) {
  const rate = engine.ctx ? engine.ctx.sampleRate : 48000;
  const Offline = globalThis.OfflineAudioContext || globalThis.webkitOfflineAudioContext;
  const decoder = engine.ctx || (Offline ? new Offline(1, 1, rate) : null);
  if (!decoder) return 'NO AUDIO DECODER';
  const slots = [];
  for (const file of files) {
    try {
      const audio = await decoder.decodeAudioData(await file.arrayBuffer());
      const mono = new Float32Array(audio.length);
      for (let c = 0; c < audio.numberOfChannels; c += 1) { const d = audio.getChannelData(c); for (let i = 0; i < d.length; i += 1) mono[i] += d[i] / audio.numberOfChannels; }
      slots.push({ name: file.name, data: mono });
    } catch { slots.push(null); }
  }
  const kept = rmxUnit.loadBank(bank, slots, rate);
  return `BANK${bank}: ${kept} SLOT${kept === 1 ? '' : 'S'} · session only`;
}
/**
 * The rig's blink phases (src/ui/styles.css, "Blinking"): every element the panels mark
 * .blink carries .blink-fast-dim through the dim half of a 600 ms blink and
 * .blink-slow-dim through the dim half of a 900 ms one, and the stylesheet picks the one
 * its lamp blinks at. The collection is live and short — the keys and lamps blinking
 * right now — and a toggle to the state an element already has changes nothing. A lamp
 * that stops blinking keeps its last phase class, which no rule reads without .blink.
 */
const blinking = document.getElementsByClassName('blink');
const blinkClock = (now) => {
  const fast = Math.floor(now / 300) % 2 === 1;
  const slow = Math.floor(now / 450) % 2 === 1;
  for (const node of blinking) {
    node.classList.toggle('blink-fast-dim', fast);
    node.classList.toggle('blink-slow-dim', slow);
  }
};
/** Each deck's phase name, made once rather than every frame. */
const deckPhase = new Map(rig.decks.map((deck) => [deck.id, `deck ${deckNumber(deck.id)}`]));
/**
 * Whether the rig is drawing, for the quality governor: a canvas was drawn in one of
 * the last three frames. Counted in frames rather than milliseconds, because the
 * machine that most needs judging is the one whose frames are a tenth of a second apart.
 */
let frameIndex = 0;
let lastDrawFrame = -Infinity;
let drawsSeen = 0;

function frame(now) {
  // The next frame is asked for first, so nothing below can stop the clock.
  requestAnimationFrame(frame);
  const interval = diagnostics.beginFrame(now);
  frameIndex += 1;
  // The quality governor judges the frame rate while the rig is drawing, and not
  // during a pinch or with the tab hidden (src/ui/quality.js).
  quality.observe(now, interval, {
    loaded: frameIndex - lastDrawFrame <= 3,
    gesturing: isGesturing(),
    visible: document.visibilityState === 'visible',
  });
  const dt = frameSeconds(now);
  performanceView?.updateHeld();
  timed('model', advanceRig, dt);
  if (powered) timed('audio', updateAudio, dt);
  // The players' MIDI output (manual p.76): each deck's chart rows are sent on its
  // own channel as the deck moves, and only when it moves.
  timed('midi', pollMidi);
  timed('layout', measurePanels);
  // The frame's dt drives the panel's hold behaviours: SEARCH winding and the
  // ten-second loop-adjust timeout (manual p.47, p.55). Each panel draws its canvases
  // only when what they show has changed (src/ui/redraw.js).
  for (const [id, panel] of deckPanels) timed(deckPhase.get(id), renderDeck, panel, dt);
  timed('mixer', renderMixer);
  timed('efx', runEfx);
  timed('rmx', runRmx);
  blinkClock(now);
  performanceView?.render(now);
  rigPlayback?.render();
  if (drawCount() !== drawsSeen) {
    drawsSeen = drawCount();
    lastDrawFrame = frameIndex;
  }
  diagnostics.endFrame();
}

// ------------------------------------------------------------------ keyboard

const DOCUMENTED_KEYS = [
  ['SPACE', 'play / pause'],
  ['C', 'cue (hold for the cue sampler)'],
  ['V', 'slip'],
  ['R', 'reverse (hold)'],
  ['S', 'slip reverse (hold)'],
  ['- / =', 'search (hold to wind, frame search while paused)'],
  ['PAGE UP / DOWN', 'track search (turn the platter while holding it for super fast track search)'],
  ['1–8', 'hot cues A–H'],
  ['D', 'call / delete (hold it with a hot cue pad to delete that pad)'],
  ['B / N', 'loop in / loop out'],
  ['⇧ + 4 / 8', '4 beat / 8 beat loop'],
  ['M', 'reloop / exit'],
  ['Q', 'start auto loop'],
  ['E', 'cycle auto loop length'],
  ['← / →', 'beat jump'],
  ['⇧ + ← / →', 'beat jump size'],
  ['L', 'time mode (remaining / elapsed)'],
  ['⇧ + L', 'auto cue'],
  ['O', 'cycle the auto cue level'],
  ['P', 'play mode (single / continue)'],
  ['⇧ + T', 'tap the grid tempo'],
  ['⇧ + ↑ / ↓', 'vinyl speed adjust'],
  ['↑ / ↓', 'tempo fader'],
  ['A / G', 'crossfader left / right'],
  ['H', 'headphone cue on the focused channel'],
  ['9', 'hear the BOOTH output on this output (the booth terminals are on the rear)'],
  ['0', 'hear the DIGITAL MASTER OUT feed on this output'],
  ['K', 'master tempo'],
  ['T', 'jog mode (vinyl / CDJ)'],
  ['Y / U', 'beat sync / master'],
  ['⇧ + Y', 'instant doubles from the master'],
  ['Z', 'tempo reset'],
  [', / .', 'turn the rotary selector'],
  ['ENTER', 'press the rotary selector (hold it to switch zoom / grid adjust, to jump by letter on a list, or to page the [SOURCE] list)'],
  ['⇧ + ENTER', 'hold the rotary selector (zoom / grid adjust, alphabet jump, page jump)'],
  ['ESC', 'back'],
  ['⇧ + ESC', 'top level of the hierarchy'],
  ['I', 'browse'],
  ['⇧ + I', 'source'],
  ['W', 'playlist'],
  ['⇧ + W', 'tag list'],
  ['X', 'history'],
  ['⇧ + X', 'track filter'],
  ['⇧ + S', 'shortcut'],
  ['F', 'tag track / remove the highlighted track'],
  ['⇧ + F', 'create a playlist (converts the tag list on that screen)'],
  ['⇧ + K', 'load lock'],
  ['⇧ + H', 'hot cue auto load'],
  ['⇧ + O', 'slip flashing'],
  ['⇧ + G', 'jog ring brightness'],
  ['[ / ]', 'lcd brightness'],
  ['⇧ + PAGE UP / DOWN', 'page jump'],
  ['⇧ + U', 'utility'],
  ['J', 'shift grid (apply the grid adjustment)'],
  ['⇧ + J', 'snap grid to the cue point'],
  ['⇧ + , / .', 'move the grid by half a beat'],
  ['⇧ + Z', 'reset the grid'],
  ['TAB', 'focus the other deck'],
  ['`', 'diagnostics: frame timing, memory, audio and the log, with a report to send'],
];

/**
 * SHIFT changes which character a key reports — `⇧ + 4` arrives as `$` and
 * `⇧ + ,` as `<` on most layouts — so the shifted variants are mapped back onto
 * their unshifted names before the SHIFT prefix is added. Without this, the
 * documented shift bindings would never fire in a browser.
 */
const SHIFTED_CHARACTERS = {
  '!': '1', '@': '2', '#': '3', '$': '4', '%': '5', '^': '6', '&': '7', '*': '8', '(': '9', ')': '0',
  '<': ',', '>': '.', '_': '-', '+': '=', '?': '/', ':': ';', '"': "'",
};

function keyName(event) {
  const raw = event.key.toLowerCase();
  return SHIFTED_CHARACTERS[raw] || raw;
}

/** Typing in the browse search field is not a deck control; a range input is. */
function isTextEntry(target) {
  if (!target || target.isContentEditable) return Boolean(target && target.isContentEditable);
  if (target.tagName === 'TEXTAREA') return true;
  return target.tagName === 'INPUT' && target.type !== 'range';
}

/** AUTO CUE LEVEL walks the manual's list (p.74). */
function cycleAutoCueLevel(deck) {
  const index = AUTO_CUE_LEVELS.indexOf(deck.autoCueLevel);
  return deck.setAutoCueLevel(AUTO_CUE_LEVELS[(index + 1) % AUTO_CUE_LEVELS.length]);
}

function handleKeyDown(event) {
  if (isTextEntry(event.target)) return;
  if (event.key === '`') {
    if (hud && !event.repeat) hud.toggle();
    return;
  }
  const deck = rig.deck(focused);
  if (!deck) return;
  const panel = deckPanels.get(focused);
  if (panel) panel.noteInteraction();
  const key = keyName(event);
  if (key === 'tab') {
    event.preventDefault();
    const index = rig.decks.findIndex((candidate) => candidate.id === focused);
    setFocus(rig.decks[(index + 1) % rig.decks.length].id);
    return;
  }
  if (event.repeat && !['arrowup', 'arrowdown'].includes(key)) return;
  // SHIFT plus a number takes the loop shortcuts so that all eight number keys
  // reach hot cues A-H (see DOCUMENTED_KEYS).
  const binding = event.shiftKey ? `shift+${key}` : key;
  switch (binding) {
    case ' ':
      event.preventDefault();
      pressPlay(deck);
      return;
    case 'c':
      deck.cueDown();
      return;
    case 'v':
      deck.toggleSlip();
      return;
    case 'r':
      deck.setReverse(true);
      return;
    // SLIP REV is the direction lever's third position and is momentary, the way
    // the lever is (manual p.64).
    case 's':
      deck.setDirectionLever('SLIP_REV');
      return;
    // SEARCH is a hold-to-wind pair (manual p.47).
    case '-':
      if (panel) panel.searchDown(-1);
      return;
    case '=':
      if (panel) panel.searchDown(1);
      return;
    // TRACK SEARCH: a press jumps, and the platter turning while it is held is
    // Super Fast Track Search (manual p.47).
    case 'pageup':
      if (panel) panel.trackSearchDown(-1);
      return;
    case 'pagedown':
      if (panel) panel.trackSearchDown(1);
      return;
    // CALL/DELETE: alone it calls the pads up, held with a pad it deletes it (p.59-60).
    case 'd':
      if (panel) panel.callDeleteDown();
      return;
    case 'b':
      deck.loopIn();
      return;
    case 'n':
      deck.loopOut();
      return;
    case 'shift+4':
      deck.fourBeatLoop();
      return;
    case 'shift+8':
      deck.eightBeatLoop();
      return;
    case 'm':
      deck.reloop();
      return;
    case 'q':
      deck.startAutoLoop();
      return;
    case 'e':
      deck.cycleAutoLoop(1);
      return;
    case 'l':
      deck.toggleTimeMode();
      return;
    case 'shift+l':
      deck.toggleAutoCue();
      return;
    case 'o':
      cycleAutoCueLevel(deck);
      return;
    case 'p':
      deck.setPlayMode(deck.playMode === 'SINGLE' ? 'CONTINUE' : 'SINGLE');
      return;
    case 'z':
      deck.tempoReset();
      return;
    case 'k':
      deck.setMasterTempo(!deck.tempo.masterTempo);
      return;
    case 't':
      deck.toggleJogMode();
      return;
    case 'y':
      {
        const result = rig.pressSync(deck.id);
        const syncPanel = deckPanels.get(deck.id);
        if (result.message && syncPanel) syncPanel.note(result.message);
      }
      return;
    case 'u':
      rig.pressMaster(deck.id);
      return;
    // INSTANT DOUBLES is BEAT SYNC held on the hardware (manual p.67); the keyboard
    // takes it as its own binding so a held key never has to be timed.
    case 'shift+y': {
      const master = rig.masterDeck;
      if (master && master !== deck) deck.instantDoublesFrom(master);
      return;
    }
    case 'h':
      rig.mixer.channels[deck.mixerChannel].setCue(!rig.mixer.channels[deck.mixerChannel].cue);
      return;
    case 'a':
      rig.mixer.setCrossfader(rig.mixer.crossfader - 0.08);
      return;
    // A page has one output, so the booth and DIGITAL MASTER OUT feeds are heard by
    // switching them onto it. The unit has no such switch on its face — its booth and
    // digital outputs are terminals on the rear — so the rig keeps it on the keyboard.
    case '9':
      engine.setBoothMonitor(!engine.boothMonitorOn);
      setStatus(`booth monitor ${engine.boothMonitorOn ? 'on' : 'off'}`);
      return;
    case '0':
      engine.setDigitalMasterMonitor(!engine.digitalMonitorOn);
      setStatus(`digital master monitor ${engine.digitalMonitorOn ? 'on' : 'off'}`);
      return;
    case 'g':
      rig.mixer.setCrossfader(rig.mixer.crossfader + 0.08);
      return;
    // The display: the selector walks a screen, ENTER presses it, ESC is BACK.
    case ',':
      if (panel) panel.selector.step(-1);
      return;
    case '.':
      if (panel) panel.selector.step(1);
      return;
    case 'enter':
      if (panel) panel.selectorDown();
      return;
    case 'escape':
      if (panel) panel.back();
      return;
    case 'shift+escape':
      if (panel) panel.topLevel();
      return;
    case 'i':
      if (panel) panel.openScreen('BROWSE');
      return;
    case 'shift+i':
      if (panel) panel.openScreen('SOURCE');
      return;
    case 'shift+u':
      if (panel) panel.utilityButtonPress();
      return;
    // The library levels the model holds: PLAYLIST (manual p.19, p.45), the Tag List
    // (p.43), the History (p.41) and the Track Filter (p.38, p.39), plus the
    // shortcut screen (p.79) and the page jump on the lists with no names to jump by
    // (p.37).
    case 'w':
      if (panel) panel.openScreen('PLAYLIST');
      return;
    case 'shift+w':
      if (panel) panel.openScreen('TAG_LIST');
      return;
    case 'x':
      if (panel) panel.openScreen('HISTORY');
      return;
    case 'shift+x':
      // The editing screen is what a press and hold of TRACK FILTER/EDIT opens
      // (manual p.39), and a held key is not a thing to ask of a keyboard.
      // The editing screen is opened the way a held [TRACK FILTER/EDIT] opens it, so a
      // screen the manual refuses refuses the keyboard too (p.38, p.39).
      if (panel) panel.openFilterEditor();
      return;
    case 'shift+s':
      if (panel) panel.openScreen('SHORTCUT');
      return;
    // TAG TRACK/REMOVE (manual p.43–44) and [CREATE PLAYLIST] (p.44–45).
    case 'f':
      if (panel) panel.tagButtonUp();
      return;
    case 'shift+f':
      if (panel) panel.createPlaylistHere();
      return;
    // The settings that get a control of their own in the rig: LOAD LOCK and HOT CUE
    // AUTO LOAD (p.74), SLIP FLASHING (p.76), JOG RING BRIGHTNESS (p.76) and LCD
    // BRIGHTNESS (p.75).
    case 'shift+k':
      if (panel) panel.cycleLoadLock();
      return;
    case 'shift+h':
      if (panel) panel.cycleHotCueAutoLoad();
      return;
    case 'shift+o':
      if (panel) panel.stepPanelSetting('slipFlashing');
      return;
    case 'shift+g':
      if (panel) panel.stepPanelSetting('jogRingBrightness');
      return;
    case '[':
      if (panel) panel.stepPanelSetting('lcdBrightness', -1, { wrap: false });
      return;
    case ']':
      if (panel) panel.stepPanelSetting('lcdBrightness', 1, { wrap: false });
      return;
    case 'shift+pageup':
      if (panel) panel.pageJump(-1);
      return;
    case 'shift+pagedown':
      if (panel) panel.pageJump(1);
      return;
    // The selector's press and hold, without having to time a key (manual p.37).
    case 'shift+enter':
      if (panel) panel.selectorHold();
      return;
    // Grid Adjust (manual p.68).
    case 'j':
      if (panel) panel.activateGrid('shift');
      return;
    case 'shift+j':
      if (panel) panel.activateGrid('snap');
      return;
    case 'shift+,':
      if (panel) panel.activateGrid('half-back');
      return;
    case 'shift+.':
      if (panel) panel.activateGrid('half-forward');
      return;
    case 'shift+z':
      if (panel) panel.activateGrid('reset');
      return;
    case 'shift+t':
      if (panel) panel.activateGrid('tap');
      return;
    case 'shift+arrowup':
      event.preventDefault();
      deck.setVinylSpeedAdjust(deck.playhead.vinylSpeedAdjust + 0.05);
      return;
    case 'shift+arrowdown':
      event.preventDefault();
      deck.setVinylSpeedAdjust(deck.playhead.vinylSpeedAdjust - 0.05);
      return;
    case 'shift+arrowleft':
      event.preventDefault();
      deck.stepBeatJumpSize(-1);
      return;
    case 'shift+arrowright':
      event.preventDefault();
      deck.stepBeatJumpSize(1);
      return;
    case 'arrowleft':
      event.preventDefault();
      deck.beatJump(-1);
      return;
    case 'arrowright':
      event.preventDefault();
      deck.beatJump(1);
      return;
    case 'arrowup':
      event.preventDefault();
      deck.setTempoSlider(deck.tempo.slider + 0.01);
      return;
    case 'arrowdown':
      event.preventDefault();
      deck.setTempoSlider(deck.tempo.slider - 0.01);
      return;
    default:
      break;
  }
  // Hot cue pads go through the panel so that CALL/DELETE held turns the press
  // into DELETE (manual p.59).
  if (key >= '1' && key <= '8') {
    if (panel) panel.hotCuePadDown(Number(key) - 1);
    else deck.hotCueDown(Number(key) - 1);
  }
}

function handleKeyUp(event) {
  if (isTextEntry(event.target)) return;
  const deck = rig.deck(focused);
  if (!deck) return;
  const panel = deckPanels.get(focused);
  const key = keyName(event);
  if (key === 'c') deck.cueUp();
  if (key === 'r') deck.setReverse(false);
  if (key === 's') deck.setDirectionLever('FWD');
  if (key === '-' || key === '=') { if (panel) panel.searchUp(); }
  // SHIFT + PAGE UP/DOWN is PAGE JUMP (manual p.37), which is not a held control.
  if ((key === 'pageup' || key === 'pagedown') && !event.shiftKey) { if (panel) panel.trackSearchUp(); }
  if (key === 'd') { if (panel) panel.callDeleteUp(); }
  if (key === 'enter') { if (panel) panel.selectorUp(); }
}

// Help copy (EN / Bahasa Indonesia) lives in /help.json, shaped { en, id }. The chosen
// language is remembered in localStorage and defaults to the browser's language.
const HELP_LANG_KEY = 'm3ds.help.lang';
let helpCopy = null;
function helpLang() {
  try { const saved = localStorage.getItem(HELP_LANG_KEY); if (saved === 'en' || saved === 'id') return saved; } catch {}
  const langs = navigator.languages && navigator.languages.length ? navigator.languages : [navigator.language || 'en'];
  return langs.some((l) => /^(id|in)\b/i.test(l)) && /^(id|in)\b/i.test(langs[0]) ? 'id' : 'en';
}
function renderHelp(lang) {
  const copy = helpCopy && helpCopy[lang];
  if (!copy) return;
  document.getElementById('help-title').textContent = copy.title;
  const body = document.getElementById('help-body');
  body.replaceChildren();
  body.setAttribute('lang', lang);
  body.append(el('p', 'help-intro', copy.intro));
  const steps = el('ul', 'help-steps');
  for (const section of copy.sections) {
    const li = el('li', 'help-section');
    li.dataset.section = section.id;
    li.append(el('b', '', section.heading));
    for (const line of section.body) li.append(el('div', 'help-line', line));
    if (section.tip) li.append(el('div', 'help-tip', section.tip));
    steps.append(li);
  }
  body.append(steps);
  const kb = copy.keyboard;
  body.append(el('div', 'help-title', kb.heading), el('p', 'help-note', kb.note));
  for (const group of kb.groups) {
    body.append(el('div', 'help-group', group.heading));
    const list = el('div', 'help-grid');
    for (const item of group.items) {
      const row = el('div', 'help-row');
      row.append(el('kbd', 'help-key', item.key), el('span', 'help-text', item.action));
      list.append(row);
    }
    body.append(list);
  }
  for (const b of document.querySelectorAll('#help .help-lang [data-lang]')) b.setAttribute('aria-pressed', String(b.dataset.lang === lang));
}
function buildHelp() {
  for (const b of document.querySelectorAll('#help .help-lang [data-lang]')) {
    b.addEventListener('click', (event) => {
      event.stopPropagation();
      try { localStorage.setItem(HELP_LANG_KEY, b.dataset.lang); } catch {}
      renderHelp(b.dataset.lang);
    });
  }
  fetch(new URL('../../help.json', import.meta.url), { credentials: 'same-origin' })
    .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
    .then((copy) => { helpCopy = copy; renderHelp(helpLang()); })
    .catch(() => {
      // Fall back to the rig's own key list if the copy can't load.
      const list = el('div', 'help-grid');
      for (const [keys, description] of DOCUMENTED_KEYS) {
        const row = el('div', 'help-row');
        row.append(el('kbd', 'help-key', keys), el('span', 'help-text', description));
        list.append(row);
      }
      document.getElementById('help-body').append(list);
    });
}

/**
 * The header's view switch: ALL frames the whole rig, DECK 1, MIXER and DECK 2 frame one
 * unit (src/ui/fit.js `showView`). Choosing a deck also gives it the keyboard, because a
 * player framed on its own is the player being played. The part each button frames is
 * the panel's root element.
 */
function viewPart(name) {
  const extra = window.__cdj?.samplerRack?.views[name]; if (extra) return extra;
  if (name === 'mixer') return mixerPanel ? mixerPanel.root : null;
  if (name === 'efx') return efxPanel ? efxPanel.root : null;
  if (name === 'rmx') return rmxPanel ? rmxPanel.root : null;
  const panel = deckPanels.get(name);
  return panel ? panel.root : null;
}

function attachViewSwitch(fit) {
  for (const button of document.querySelectorAll('.view-switch [data-view]')) {
    button.addEventListener('click', (event) => {
      // A clicked button gives the focus back: the keyboard is the instrument, and a
      // focused button would take SPACE and ENTER as presses of itself.
      if (event.detail > 0) button.blur();
      const name = button.dataset.view;
      if (button.dataset.deck) setFocus(button.dataset.deck);
      fit.showView(name === 'all' ? null : viewPart(name));
    });
  }
}

/** Light the button for what the screen shows and slide the thumb under it; a framing
 *  of the player's own (a pinch or a drag, `undefined`) lights none and hides the thumb. */
function markView(part) {
  let chosen = null;
  for (const button of document.querySelectorAll('.view-switch [data-view]')) {
    const name = button.dataset.view;
    const on = part === null ? name === 'all' : part !== undefined && viewPart(name) === part;
    button.setAttribute('aria-pressed', String(on));
    if (on) chosen = button;
  }
  placeThumb(chosen);
}

/** Put the switch's thumb under `button` (or fade it out for none). */
function placeThumb(button) {
  const thumb = document.querySelector('.view-thumb');
  if (!thumb) return;
  if (!button) {
    thumb.style.opacity = '0';
    return;
  }
  thumb.style.width = `${button.offsetWidth}px`;
  thumb.style.transform = `translateX(${button.offsetLeft}px)`;
  thumb.style.opacity = '1';
}

/** The thumb's first placement, and again whenever the buttons change size (the web
 *  font arriving, a window crossing a breakpoint), without a glide. */
function settleThumb() {
  const thumb = document.querySelector('.view-thumb');
  if (!thumb) return;
  thumb.classList.add('still');
  placeThumb(document.querySelector('.view-switch [aria-pressed="true"]'));
  void thumb.offsetWidth; // commit the placement before the glide comes back
  thumb.classList.remove('still');
}

// Diagnostics first, so a fault while the rig is built is in the log too.
hud = attachDiagnostics({
  rig,
  engine,
  quality,
  version: document.querySelector('meta[name="app-version"]')?.content ?? null,
});
build();
buildHelp();
setFocus(focused);
// Any input anywhere may change what a canvas shows (src/ui/redraw.js).
attachInvalidation(window);
// Keep viewport dimensions available to panels; Full Rig scrolls at screen width,
// while the hardware tabs frame an individual unit.
attachOrientation(document.body);
const fit = attachFit(document.getElementById('stage'), { onView: markView });
attachViewSwitch(fit);
const mobile = attachMobile({ rig, deckPanels, fit, viewPart, setFocus });
settleThumb();
window.addEventListener('resize', settleThumb);
if (document.fonts && document.fonts.ready) document.fonts.ready.then(settleThumb);
// The help sheet is meta: the header's HELP button lays it over the rig, and CLOSE,
// ESC or a tap outside the panel puts it away, so the instrument keeps the whole
// window to itself.
const help = document.getElementById('help');
const keysToggle = document.getElementById('keys-toggle');
const setHelpOpen = (open) => {
  help.classList.toggle('open', open);
  keysToggle.setAttribute('aria-expanded', String(open));
};
keysToggle.addEventListener('click', () => setHelpOpen(!help.classList.contains('open')));
document.getElementById('keys-close').addEventListener('click', () => setHelpOpen(false));
help.addEventListener('click', (event) => { if (event.target === help) setHelpOpen(false); });
// Capture phase: the rig's own key handling must not swallow Escape while the sheet is up.
document.addEventListener('keydown', (event) => { if (event.key === 'Escape' && help.classList.contains('open')) setHelpOpen(false); }, true);
// A browser will only start an audio context inside a gesture, and the page has
// no power button: the first click or key press anywhere is that gesture. Each
// listener removes both as soon as one fires, so the rig wakes exactly once.
function wake() {
  window.removeEventListener('pointerdown', wake);
  window.removeEventListener('keydown', wake);
  powerOn();
}

// Every gesture offers the browser a chance to start the sound (AudioEngine.unlock):
// desktop browsers accept the first press, mobile Safari only a finger lifting, and a
// context the system suspended (a call, the screen locking) is resumed the same way.
for (const type of ['pointerup', 'touchend', 'click', 'keydown']) {
  window.addEventListener(type, () => engine.unlock(), { capture: true, passive: true });
}
window.addEventListener('pointerdown', wake);
window.addEventListener('keydown', wake);
window.addEventListener('keydown', handleKeyDown);
window.addEventListener('keyup', handleKeyUp);
// A file dropped anywhere but a deck would otherwise navigate the tab to it.
window.addEventListener('dragover', (event) => event.preventDefault());
window.addEventListener('drop', (event) => event.preventDefault());
requestAnimationFrame(frame);

// HEADPHONES OUTPUT DEVICE (extra): a small picker over the page; the choice is kept in
// localStorage and put back at power-on when the browser still lists that device.
const PHONES_OUT_KEY = 'cdj:phonesOutput';
const phonesOutputNote = (message) => {
  if (mixerPanel) { mixerPanel.phonesOutputMessage = message; mixerPanel.refreshUtility(); }
  return message;
};
const phonesOutput = {
  async choose(deviceId, label = '') {
    const result = await engine.setPhonesOutput(deviceId || null);
    if (result.ok) {
      try { localStorage.setItem(PHONES_OUT_KEY, result.deviceId || ''); } catch {}
      phonesOutputNote(result.deviceId ? `HEADPHONES → ${label || 'selected device'} · master stays on the default output` : 'HEADPHONES → same output as master');
    } else phonesOutputNote(`HEADPHONES OUTPUT: ${result.error}`);
    return result;
  },
  async restore() {
    let saved = '';
    try { saved = localStorage.getItem(PHONES_OUT_KEY) || ''; } catch {}
    if (!saved || !engine.phonesOutputSupported()) return null;
    const devices = await engine.listOutputDevices().catch(() => []);
    const hit = devices.find((d) => d.deviceId === saved);
    return hit ? phonesOutput.choose(hit.deviceId, hit.label) : null;
  },
  async open() {
    document.querySelector('.phones-out-dialog')?.remove();
    const box = document.createElement('div');
    box.className = 'phones-out-dialog';
    box.style.cssText = 'position:fixed;inset:auto 0 0 0;margin:auto;top:0;width:min(420px,92vw);height:fit-content;background:#16181c;color:#e6e6e6;border:1px solid #444;border-radius:8px;padding:14px;z-index:9999;font:13px system-ui';
    const title = document.createElement('div'); title.textContent = 'HEADPHONES OUTPUT DEVICE (browser extra)'; title.style.fontWeight = '600';
    const note = document.createElement('div'); note.style.cssText = 'margin:6px 0;color:#9aa';
    const select = document.createElement('select'); select.style.cssText = 'width:100%;margin:8px 0';
    const row = document.createElement('div'); row.style.cssText = 'display:flex;gap:8px;justify-content:flex-end';
    const mk = (text) => { const b = document.createElement('button'); b.textContent = text; return b; };
    const ok = mk('USE'); const cancel = mk('CANCEL'); const allow = mk('SHOW DEVICE NAMES'); const refresh = mk('REFRESH DEVICES');
    row.append(refresh, allow, cancel, ok); box.append(title, note, select, row); document.body.append(box);
    const fill = async () => {
      select.replaceChildren(new Option('Same output as master (default)', ''));
      const devices = await engine.listOutputDevices().catch(() => []);
      for (const d of devices) if (d.deviceId !== 'default') select.append(new Option(d.label, d.deviceId));
      select.value = engine.phonesDevice || '';
    };
    if (!engine.phonesOutputSupported()) {
      note.textContent = 'This browser cannot send audio to a chosen device (no setSinkId — Safari/iOS). The headphones mix stays on the default output with the master.';
      select.disabled = true; ok.disabled = true; allow.disabled = true;
    } else note.textContent = 'Pick the sound card or headset for CUE. The master stays on the default output. Names show after the browser grants device access.';
    await fill();
    refresh.onclick = () => fill();
    phonesOutput.refill = () => (box.isConnected ? fill() : null);
    select.onchange = () => { const bt = bluetoothNote(select.selectedOptions[0] ? select.selectedOptions[0].textContent : ''); if (bt) note.textContent = bt; };
    allow.onclick = async () => { try { const st = await navigator.mediaDevices.getUserMedia({ audio: true }); st.getTracks().forEach((t) => t.stop()); } catch {} await fill(); };
    cancel.onclick = () => box.remove();
    ok.onclick = async () => { const opt = select.selectedOptions[0]; await phonesOutput.choose(select.value, opt ? opt.textContent : ''); box.remove(); };
    return box;
  },
};

/**
 * EFX-1000 MIDI OUT/THRU and fader effect (browser extras, UTILITY > MIXER SETTINGS).
 * THRU: every message from every MIDI input goes out unchanged (EFX-1000 p23) on the
 * chosen Web MIDI output while it is on. Web MIDI is Chrome/Edge only: Safari says so.
 */
const efxLinkNote = (message) => { if (mixerPanel) { mixerPanel.efxLinkMessage = message; mixerPanel.refreshUtility(); } return message; };
const efxLink = {
  access: null,
  get supported() { return typeof navigator !== 'undefined' && typeof navigator.requestMIDIAccess === 'function'; },
  sent: 0,
  port() { if (!this.access || !efxUnit.thruActive) return null; for (const o of this.access.outputs.values()) if (o.name === efxUnit.midiThruPort) return o; return null; },
  thru(data) { const out = this.port(); if (!out || !data || !data.length || data[0] === 0xf0) return false; try { out.send(data); this.sent += 1; return true; } catch { return false; } },
  async open() {
    document.querySelector('.efx-link-dialog')?.remove();
    const opener = document.activeElement;
    const box = document.createElement('dialog'); box.className = 'efx-link-dialog'; box.setAttribute('aria-label', 'EFX-1000 MIDI THRU and fader effects');
    box.addEventListener('close', () => { box.remove(); opener?.focus(); });
    box.style.cssText = 'position:fixed;inset:auto 0 0 0;margin:auto;top:0;width:min(440px,92vw);height:fit-content;max-height:calc(100dvh - 24px);overflow-y:auto;background:#16181c;color:#e6e6e6;border:1px solid #444;border-radius:8px;padding:14px;z-index:9999;font:13px system-ui';
    const h = (t) => { const d = document.createElement('div'); d.textContent = t; d.style.cssText = 'font-weight:600;margin:6px 0 4px'; return d; };
    const line = (t) => { const d = document.createElement('div'); d.textContent = t; d.style.cssText = 'color:#9aa;margin:2px 0 6px'; return d; };
    const check = (label, value, on) => { const l = document.createElement('label'); l.style.cssText = 'display:flex;gap:8px;align-items:center;margin:4px 0'; const c = document.createElement('input'); c.type = 'checkbox'; c.checked = value; c.onchange = () => on(c.checked); l.append(c, document.createTextNode(label)); return { l, c }; };
    const pick = (opts, value, on) => { const s = document.createElement('select'); s.style.cssText = 'width:100%;margin:4px 0'; for (const [v, t] of opts) s.append(new Option(t, v)); s.value = value; s.onchange = () => on(s.value); return s; };
    box.append(h('EFX-1000 MIDI OUT/THRU (browser extra)'));
    const thruNote = line(''); const thruOn = check('THRU on: echo incoming MIDI to this output', efxUnit.midiThru, (v) => { efxUnit.setMidiThru(v); status(); });
    const ports = pick([['', 'Choose a MIDI output…']], efxUnit.midiThruPort, (v) => { efxUnit.setMidiThruPort(v); status(); });
    ports.setAttribute('aria-label', 'MIDI THRU output'); box.append(thruNote, thruOn.l, ports);
    box.append(h('EFX-1000 FADER EFFECT (digital link, p19)'));
    const fx = check('Fader effect on (default off)', efxUnit.faderFx, (v) => { efxUnit.setFaderFx(v); status(); });
    const src = pick(FADER_SOURCES.map((v) => [v, v === 'SEND CH' ? 'Fader: the channel on SEND CH (MULTI I/O)' : 'Fader: the crossfader (left = closed)']), efxUnit.faderSource, (v) => { efxUnit.setFaderSource(v); status(); });
    const tgt = pick(FADER_TARGETS.map((v) => [v, v === 'JOG BREAK' ? 'Drives: the digital jog break (fader down = more)' : `Drives: beat effect ${v}`]), efxUnit.faderTarget, (v) => { efxUnit.setFaderTarget(v); status(); });
    src.setAttribute('aria-label', 'Fader source'); tgt.setAttribute('aria-label', 'Fader target'); box.append(fx.l, src, tgt);
    const row = document.createElement('div'); row.style.cssText = 'display:flex;gap:8px;justify-content:flex-end;margin-top:8px';
    const done = document.createElement('button'); done.textContent = 'DONE'; done.onclick = () => box.close(); row.append(done); box.append(row);
    document.body.append(box); box.showModal();
    const status = () => efxLinkNote(`THRU ${efxUnit.thruActive ? `→ ${efxUnit.midiThruPort}` : 'OFF'} · FADER FX ${efxUnit.faderFx ? `${efxUnit.faderSource} → ${efxUnit.faderTarget}` : 'OFF'}`);
    if (!this.supported) {
      thruNote.textContent = 'MIDI THRU: unsupported in this browser (no Web MIDI, e.g. Safari). Use Chrome or Edge.';
      thruOn.c.disabled = true; ports.disabled = true; box.dataset.thru = 'unsupported';
    } else {
      if (!this.access) { try { this.access = await navigator.requestMIDIAccess({ sysex: false }); } catch { /* denied */ } }
      const outs = this.access ? [...this.access.outputs.values()] : [];
      for (const o of outs) ports.append(new Option(o.name, o.name));
      if (efxUnit.midiThruPort && !outs.some((o) => o.name === efxUnit.midiThruPort)) ports.append(new Option(`${efxUnit.midiThruPort} (not connected)`, efxUnit.midiThruPort));
      ports.value = efxUnit.midiThruPort;
      thruNote.textContent = this.access ? (outs.length ? 'Incoming MIDI (controllers, clock) goes out unchanged, like the MIDI OUT/THRU jack. Pick an output that does not loop back into this page.' : 'No MIDI outputs connected.') : 'MIDI access was refused, so THRU cannot run.';
      box.dataset.thru = 'supported';
    }
    status();
    return box;
  },
};

// MIDI CONTROLLER MAPPING (extra): learn screen, saved in the browser and as a file.
// MIX RECORDING (extra): ● REC in the header records the master out to a file.
const mixRecorder = new StreamRecorder(engine);
const recButton = document.getElementById('rec-toggle');
const recLabel = () => {
  if (!recButton) return;
  const s = Math.floor(mixRecorder.elapsed());
  recButton.textContent = mixRecorder.recording ? `■ STOP ${String(Math.floor(s / 3600)).padStart(1, '0')}:${String(Math.floor(s / 60) % 60).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}` : '● REC';
  recButton.setAttribute('aria-pressed', mixRecorder.recording ? 'true' : 'false');
  recButton.style.color = mixRecorder.recording ? '#ff4d4d' : '';
};
const startRecording = async (setup, options = {}) => {
  if (!engine.ctx) await powerOn();
  let ok = false;
  try { ok = await mixRecorder.start(setup, options); } catch (error) { console.warn('recording', error); }
  if (!ok) { setStatus('recording is not supported in this browser'); return false; }
  setStatus(`recording the master output (${setup.format === 'mp3' ? `MP3 ${setup.bitrate} kbps` : `WAV ${setup.bits}-bit ${setup.rate / 1000} kHz`})${options.handle ? ' straight to disk' : ''}…`); recLabel();
  return true;
};
const stopRecording = async () => {
  recButton && (recButton.textContent = '■ SAVING…');
  const result = await mixRecorder.stop();
  recLabel();
  if (!result) return null;
  if (result.blob && result.blob.size) {
    const url = URL.createObjectURL(result.blob); const a = document.createElement('a'); a.href = url; a.download = result.name; document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  }
  setStatus(result.error ? `recording problem: ${result.error}` : `recording saved: ${result.name} (${Math.round(result.seconds)} s${result.blob ? ', downloaded' : ''})`);
  return result;
};
/** ● REC: opens the setup dialog; while recording, stops and saves. */
const recordToggle = async (setup = null, options = {}) => {
  if (mixRecorder.recording) return stopRecording();
  if (mixRecorder.state !== 'idle') return null;
  if (setup) return startRecording(setup, options);
  openRecDialog({ onStart: startRecording });
  return 'dialog';
};
if (recButton) recButton.addEventListener('click', () => { recordToggle(); });
// AUDIO (extra): master/headphones devices, test tones, headphones MIX/LEVEL/MONO SPLIT.
const audioPanel = createAudioPanel({ extras: () => [djmIo.section()], engine, rig, phonesOutput, mixerPanel: () => mixerPanel, button: document.getElementById('audio-toggle'), phonesKey: PHONES_OUT_KEY,
  onDevicesChanged: (message) => { if (phonesOutput.refill) phonesOutput.refill(); if (message) phonesOutputNote(message); } });
globalThis.__cdjAudioPanel = audioPanel;
setInterval(() => { if (mixRecorder.recording) recLabel(); }, 250);

// PRO DJ LINK between this page's tabs (extra): switched in MIXER SETTINGS -> EXTRA.
const proLink = new ProLink(rig);
const djmIo = createDjmIo({ engine, rig, proLink, mixerPanel: null });
// Multiplayer (B2B, browser extra): off until a room is created or joined.
const mpPanel = createMpPanel({ engine, rig, button: document.getElementById('mp-toggle'), invalidate: () => invalidate(),
  deckRoots: () => new Map([...deckPanels.entries()].map(([id, p]) => [id, p.root])),
  ensureAudio: async () => { if (!engine.chains || !engine.chains.size) await powerOn(); } });
rig.mixer.onProDjLink = (on) => { if (on) proLink.enable(); else proLink.disable(); invalidate(); };
// ON AIR DISPLAY (CDJ p.76): each deck's screen knows whether its DJM channel is on air
// (channel fader up and the crossfader open for its side).
setInterval(() => {
  const m = rig.mixer;
  for (const [id, panel] of deckPanels) {
    const deck = rig.deck(id); const ch = deck && m.channels[deck.mixerChannel];
    const xf = !ch ? false : ch.crossfaderAssign === 'A' ? m.crossfader < 0.98 : ch.crossfaderAssign === 'B' ? m.crossfader > -0.98 : true;
    const on = Boolean(ch && deck.loaded && ch.fader > 0.02 && xf);
    if (panel.onAir !== on) { panel.onAir = on; invalidate(); }
  }
}, 100);
setInterval(() => { if (proLink.enabled) { proLink.tick(); if (mixerPanel) mixerPanel.linkStatus = proLink.status(); } }, 50);
window.addEventListener('pagehide', () => { if (proLink.enabled) proLink.disable(); });
// UTILITY > PRO DJ LINK on each deck (CDJ-3000 p.76, pp.71-72): LINK and MIDI MAP rows.
for (const panel of deckPanels.values()) {
  panel.onLinkState = () => (!proLink.enabled ? 'OFF' : (proLink.relay && proLink.relay.room === 'me' ? 'MY DEVICES' : 'TABS'));
  panel.onLinkSet = (value) => {
    if (value === 'OFF') { if (proLink.relay) proLink.disconnectRelay(); rig.mixer.proDjLinkOn = false; proLink.disable(); }
    else if (value === 'TABS') { if (proLink.relay) proLink.disconnectRelay(); if (!proLink.enabled) { rig.mixer.proDjLinkOn = true; proLink.enable(); } }
    else joinLinkRelay('me');
    if (mixerPanel) mixerPanel.linkStatus = proLink.status(); invalidate();
    return proLink.status();
  };
  panel.onMidiMapState = () => midiMapMode.active;
  panel.onMidiMapSet = (on) => midiMapMode.setActive(on);
}
proLink.onDuplicated = (deck, from) => { const panel = deckPanels.get(deck.id); if (panel) panel.note(`DUPLICATION: SETTINGS RECEIVED FROM PLAYER ${from} (p.76)`); invalidate(); };
// PRO DJ LINK to other devices (extra): a link code typed on each device, through the Worker relay.
function joinLinkRelay(room) {
  if (!proLink.enabled) { rig.mixer.proDjLinkOn = true; proLink.enable(); }
  if (!proLink.enabled) return false;
  proLink.connectRelay(room);
  proLink.relay.onstatus = () => { if (mixerPanel) mixerPanel.linkStatus = proLink.status(); invalidate(); };
  invalidate();
  return true;
}
function promptLinkRelay() {
  const current = proLink.relay ? proLink.relay.room : '';
  const suggestion = current && current !== 'me' ? current : makeLinkCode();
  const text = window.prompt('PRO DJ LINK: OTHER DEVICES (extra)\nType the same 6-character link code on each device (signed in to this site).\nType ME to link only your own signed-in devices, or OFF to leave.', suggestion);
  if (text == null) return null;
  if (text.trim().toUpperCase() === 'OFF') { proLink.disconnectRelay(); if (mixerPanel) mixerPanel.linkStatus = proLink.status(); invalidate(); return null; }
  const room = normaliseLinkCode(text);
  if (!room) { window.alert('Link code must be 6 characters (letters A-Z without I/O, digits 2-9), or ME.'); return null; }
  joinLinkRelay(room);
  return null;
}
const midiMapper = new MidiMapper(rig, { store: browserStore('cdj:midimap') });
// Ableton-style MIDI MAP mode; its bindings win over the classic list mapping.
const midiMapMode = createMidiMapMode({ store: browserStore('cdj:midilearn'), button: document.getElementById('midimap-toggle'), onInvalidate: () => invalidate(), openClassic: () => openMidiMapDialog() });
let midiMapLast = '';
let midiInputNames = [];
let midiMapDialogRefresh = () => {};
function openMidiMapDialog() {
  document.querySelector('.midi-map-dialog')?.remove();
  const box = document.createElement('div');
  box.className = 'midi-map-dialog';
  box.style.cssText = 'position:fixed;left:0;right:0;top:4vh;margin:auto;width:min(560px,94vw);max-height:90vh;overflow:auto;background:#16181c;color:#e6e6e6;border:1px solid #444;border-radius:8px;padding:12px;z-index:9999;font:12px system-ui';
  const head = document.createElement('div');
  const status = document.createElement('div'); status.style.cssText = 'color:#9aa;margin:4px 0 8px';
  const tools = document.createElement('div'); tools.style.cssText = 'display:flex;gap:6px;flex-wrap:wrap;margin-bottom:8px';
  const mk = (text, fn) => { const b = document.createElement('button'); b.textContent = text; b.onclick = fn; return b; };
  head.innerHTML = '<b>MIDI CONTROLLER MAPPING (browser extra)</b>';
  const list = document.createElement('div');
  const rows = new Map();
  for (const action of MIDI_MAP_ACTIONS) {
    const row = document.createElement('div'); row.style.cssText = 'display:flex;align-items:center;gap:6px;padding:2px 0;border-bottom:1px solid #222';
    const label = document.createElement('span'); label.textContent = action.label; label.style.flex = '1';
    const bound = document.createElement('code'); bound.style.cssText = 'min-width:90px;color:#7fd';
    const learn = mk('LEARN', () => { midiMapper.learn(action.id); refresh(); });
    const clear = mk('CLEAR', () => { midiMapper.unbind(action.id); refresh(); });
    row.append(label, bound, learn, clear); list.append(row); rows.set(action.id, { bound, learn });
  }
  const fileInput = document.createElement('input'); fileInput.type = 'file'; fileInput.accept = '.json,application/json'; fileInput.style.display = 'none';
  fileInput.onchange = async () => { const f = fileInput.files && fileInput.files[0]; if (!f) return; const r = f.size > 65536 ? { ok: false, error: 'FILE IS TOO LARGE' } : midiMapper.importFile(await f.text()); midiMapLast = r.ok ? 'MAPPING FILE LOADED' : `FILE REFUSED: ${r.error}`; refresh(); };
  tools.append(
    mk('SAVE TO FILE', () => { const url = URL.createObjectURL(new Blob([JSON.stringify(midiMapper.exportFile(), null, 2)], { type: 'application/json' })); const a = document.createElement('a'); a.href = url; a.download = 'cdj3000-midi-mapping.json'; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 5000); midiMapLast = 'MAPPING SAVED TO FILE'; refresh(); }),
    mk('LOAD FROM FILE', () => fileInput.click()),
    mk('RESET TO DEFAULT', () => { midiMapper.reset(); midiMapLast = 'DEFAULT MAPPING (deck 1 = MIDI ch 1, deck 2 = ch 2)'; refresh(); }),
    mk('CLOSE', () => { midiMapper.learning = null; box.remove(); midiMapDialogRefresh = () => {}; }),
    fileInput,
  );
  box.append(head, status, tools, list); document.body.append(box);
  const refresh = () => {
    const inputs = midiInputNames.length ? `inputs: ${midiInputNames.join(', ')}` : (typeof navigator.requestMIDIAccess === 'function' ? 'no MIDI input connected (or permission not granted)' : 'this browser has no Web MIDI (Safari): mapping can be edited but no controller can be heard');
    status.textContent = `${inputs}${midiMapper.learning ? ` · LEARNING ${midiMapper.learning}: move a control` : ''}${midiMapLast ? ` · last: ${midiMapLast}` : ''}`;
    for (const [id, { bound, learn }] of rows) { bound.textContent = midiMapper.keyFor(id) || '—'; learn.textContent = midiMapper.learning === id ? 'WAITING…' : 'LEARN'; }
  };
  midiMapDialogRefresh = refresh; refresh();
  return box;
}

/**
 * EFX-1000 MY SETTINGS: kept in the browser (cdj:efx1000) and, when signed in on the
 * site, in the cloud MY SETTINGS blob under `efx1000` (merged, never replacing the
 * rest). Checked every frame, written only when the snapshot changed, debounced.
 */
const efxStore = browserStore('cdj:efx1000');
{ const saved = efxStore.read('settings'); if (saved) efxUnit.applySettings(saved); }
let efxSaved = JSON.stringify(efxUnit.settingsSnapshot());
let samplerSaved = '';
let efxCloudTimer = 0;
const efxCloud = { enabled: false, blob: null };
function efxPersist() {
  const snap = efxUnit.settingsSnapshot(); const text = JSON.stringify(snap);
  const sampler = window.__cdj?.samplerRack?.preferences(); const samplerText = JSON.stringify(sampler || null);
  if (text === efxSaved && samplerText === samplerSaved) return;
  samplerSaved = samplerText;
  efxSaved = text; efxStore.write('settings', snap);
  if (!efxCloud.enabled) return;
  clearTimeout(efxCloudTimer);
  efxCloudTimer = setTimeout(() => {
    cloudPushUnits();
  }, 2000);
}
/** One cloud MY SETTINGS write carries both units' sections, merged into the blob. */
function cloudPushUnits() {
  const payload = { ...(efxCloud.blob && typeof efxCloud.blob === 'object' ? efxCloud.blob : {}), efx1000: efxUnit.settingsSnapshot(), rmx1000: rmxUnit.settingsSnapshot(), samplers: window.__cdj?.samplerRack?.preferences() };
  efxCloud.blob = payload;
  saveCloudSettings(payload).catch(() => {});
}
/** RMX-1000 MY SETTINGS: browser store cdj:rmx1000 and the cloud blob's `rmx1000`. */
const rmxStore = browserStore('cdj:rmx1000');
{ const saved = rmxStore.read('settings'); if (saved) rmxUnit.applySettings(saved); }
let rmxSaved = JSON.stringify(rmxUnit.settingsSnapshot());
let rmxCloudTimer = 0;
function rmxPersist() {
  const snap = rmxUnit.settingsSnapshot(); const text = JSON.stringify(snap);
  if (text === rmxSaved) return;
  rmxSaved = text; rmxStore.write('settings', snap);
  if (!efxCloud.enabled) return;
  clearTimeout(rmxCloudTimer);
  rmxCloudTimer = setTimeout(cloudPushUnits, 2000);
}
async function efxCloudInit() {
  if (globalThis.__DJ_SKIP_BOOT === 1 || /^(localhost|127\.0\.0\.1)$/.test(location.hostname || '')) return;
  try {
    const row = await loadCloudSettings();
    const blob = row && row.payload ? (typeof row.payload === 'string' ? JSON.parse(row.payload) : row.payload) : {};
    efxCloud.blob = blob && typeof blob === 'object' && !Array.isArray(blob) ? blob : {};
    if (efxCloud.blob.efx1000 && efxUnit.applySettings(efxCloud.blob.efx1000)) { efxSaved = JSON.stringify(efxUnit.settingsSnapshot()); efxStore.write('settings', efxUnit.settingsSnapshot()); }
    if (efxCloud.blob.samplers) { const rack = window.__cdj?.samplerRack; if (rack) rack.applyPreferences(efxCloud.blob.samplers); else window.__samplerSettingsPending = efxCloud.blob.samplers; }
    if (efxCloud.blob.rmx1000 && rmxUnit.applySettings(efxCloud.blob.rmx1000)) { rmxSaved = JSON.stringify(rmxUnit.settingsSnapshot()); rmxStore.write('settings', rmxUnit.settingsSnapshot()); }
    efxCloud.enabled = true;
  } catch { /* signed out or offline: browser storage only */ }
}
efxCloudInit();

const settingsFileTargets = () => [...deckPanels.entries()].map(([id, panel]) => ({ id, deck: rig.deck(id), panel }));
const settingsFileNote = (message) => {
  if (mixerPanel) { mixerPanel.settingsFileMessage = message; mixerPanel.refreshUtility(); }
  return message;
};
const settingsFile = {
  build: () => ({ ...buildSettingsFile({ settings: mixerPanel.settings, beatFx: rig.mixer.beatFx, decks: settingsFileTargets() }), midiMap: midiMapMode.exportData(), efx1000: efxUnit.settingsSnapshot(), rmx1000: rmxUnit.settingsSnapshot(), samplers: window.__cdj?.samplerRack?.preferences() }),
  save() {
    const text = JSON.stringify(settingsFile.build(), null, 2);
    const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
    const link = document.createElement('a');
    link.href = url; link.download = settingsFileName();
    document.body.append(link); link.click(); link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
    settingsFileNote(`MY SETTINGS SAVED TO FILE ${link.download}`);
    return text;
  },
  loadText(text) {
    const parsed = parseSettingsFile(text);
    if (!parsed.ok) return { ok: false, message: settingsFileNote(`FILE REFUSED: ${parsed.error}`) };
    const report = applySettingsFile(parsed.data, { settings: mixerPanel.settings, beatFx: rig.mixer.beatFx, decks: settingsFileTargets() });
    if (mixerPanel.refreshFractions) mixerPanel.refreshFractions();
    // The MIDI MAP rides in the same file (browser extra); a bad one is skipped, not fatal.
    try { const raw = JSON.parse(text).midiMap; if (raw) report.midiMap = midiMapMode.importData(raw).ok; } catch {}
    // The EFX-1000's settings ride along too; a damaged section is skipped as a whole.
    try { const fx = JSON.parse(text).efx1000; if (fx) report.efx1000 = efxUnit.applySettings(fx); } catch {}
    try { const sampler = JSON.parse(text).samplers; if (sampler) { const rack=window.__cdj?.samplerRack; if(rack) report.samplers=rack.applyPreferences(sampler); else window.__samplerSettingsPending=sampler; } } catch {}
    try { const rx = JSON.parse(text).rmx1000; if (rx) report.rmx1000 = rmxUnit.applySettings(rx); } catch {}
    return { ok: true, report, message: settingsFileNote(describeLoad(report)) };
  },
  async loadFile(file) {
    if (!file) return { ok: false, message: settingsFileNote('NO FILE CHOSEN') };
    if (file.size > 256 * 1024) return { ok: false, message: settingsFileNote('FILE REFUSED: FILE IS TOO LARGE FOR A MY SETTINGS FILE') };
    return settingsFile.loadText(await file.text());
  },
  pick() {
    const input = document.createElement('input');
    input.type = 'file'; input.accept = '.json,application/json';
    input.addEventListener('change', () => { settingsFile.loadFile(input.files && input.files[0]); });
    input.click();
    return null;
  },
};

// Everything the deck panels talk to, exposed for scripted checks.

/** Soft cloud sync: pull MY SETTINGS + MIDI map from the Worker when signed in; push on local write. Never uploads audio. */
async function cloudSyncInit() {
  if (globalThis.__DJ_SKIP_BOOT === 1 || /^(localhost|127\.0\.0\.1)$/.test(location.hostname || '')) return;
  try {
    const flags = await cloudFlags();
    globalThis.__DJ_USER_HASH = flags.userHash || globalThis.__DJ_USER_HASH;
  } catch { /* offline / not signed in */ return; }
  const wrap = (load, save, apply) => {
    let t = 0;
    return {
      async pull() {
        try {
          const row = await load();
          if (row && row.payload) apply(typeof row.payload === 'string' ? row.payload : JSON.stringify(row.payload));
        } catch { /* keep local */ }
      },
      push(payload) {
        clearTimeout(t);
        t = setTimeout(() => { save(payload).catch(() => {}); }, 800);
      },
    };
  };
  try {
    const settingsCloud = wrap(loadCloudSettings, saveCloudSettings, (text) => {
      try {
        const data = JSON.parse(text);
        if (data && typeof data === 'object' && rig?.mixer?.settings) {
          // Best-effort: merge known keys into mixer settings store if present.
          const st = browserStore('cdj:mixer:settings');
          for (const [k, v] of Object.entries(data)) { try { st.write(k, v); } catch {} }
        }
      } catch {}
    });
    await settingsCloud.pull();
    const midiCloud = wrap(loadCloudMidiMap, saveCloudMidiMap, (text) => {
      try { if (typeof midiMapper?.importMap === 'function') midiMapper.importMap(text); else if (typeof midiMapper?.loadJson === 'function') midiMapper.loadJson(text); } catch {}
    });
    await midiCloud.pull();
    globalThis.__cdjCloud = { settings: settingsCloud, midi: midiCloud };
  } catch { /* local-only */ }
}


window.__cdj = {
  cloud: { flags: cloudFlags, loadSettings: loadCloudSettings, saveSettings: saveCloudSettings, loadMidiMap: loadCloudMidiMap, saveMidiMap: saveCloudMidiMap },
  mobile,
  rig,
  engine,
  efx: efxUnit,
  get efxPanel() { return efxPanel; },
  efxLink,
  rmx: rmxUnit,
  get rmxPanel() { return rmxPanel; },
  deckPanels,
  powerOn,
  loadFile: (deckId, file) => loadFile(rig.deck(deckId), deckPanels.get(deckId), file),
  // One file loads and plays; a set is read onto the media list without playing anything
  // (manual p.18, p.33), which is what makes it checkable without a picker.
  loadFiles: (deckId, files) => loadFiles(rig.deck(deckId), deckPanels.get(deckId), [...files]),
  // Which media rows are backed by a file on this machine, keyed `<deck>:<entry>`, so a
  // scripted check can see that a set was read and that nothing was decoded while it was.
  fileSources,
  // The mixer panel owns the settings model (manual p75-p88) and the MIDI section is
  // the unit's (p80), so both are exposed the way the deck panels are.
  get mixerPanel() { return mixerPanel; },
  settingsFile,
  midiMapper,
  midiMapMode,
  get djmIo() { return djmIo; },
  get mpPanel() { return mpPanel; },
  proLink,
  joinLinkRelay,
  mixRecorder,
  recordToggle,
  startRecording,
  stopRecording,
  audioPanel,
  openMidiMapDialog,
  phonesOutput,
  midi: midiOut,
  midiSettings,
  // The players' own senders, keyed by deck id (manual p.76), so a scripted check can
  // attach a port to one deck and read the bytes that deck's controls put on it.
  playerMidi,
  // The diagnostics record (src/core/diagnostics.js) and the overlay's report, so a
  // scripted check can read frame timing, memory and the log the way a user's report
  // carries them.
  diagnostics,
  report: () => hud.report(),
  // The render quality governor, so a check can read or pin the level.
  quality,
  state: () => rig.state(),
};

// Manual viewer (legacy): the HELP menu now links to the official AlphaTheta downloads instead of serving PDFs; CLOSE, ESC or a
// tap outside puts it away. The PDFs are behind the same login as the app.
const manual = document.getElementById('manual');
const manualFrame = document.getElementById('manual-frame');
const setManual = (url, title) => {
  if (!url) { manual.classList.remove('open'); manualFrame.src = 'about:blank'; return; }
  document.getElementById('manual-title').textContent = title.toUpperCase();
  document.getElementById('manual-newtab').href = url;
  manualFrame.title = title;
  manualFrame.src = url;
  manual.classList.add('open');
};
for (const btn of document.querySelectorAll('.manual-btn')) {
  btn.addEventListener('click', () => setManual(btn.dataset.manual, btn.dataset.title));
}
const helpMenu = attachHelpMenu({ button: document.getElementById('help-menu-btn'), list: document.getElementById('help-menu-list') });
document.getElementById('changelog-btn').addEventListener('click', () => { openChangelog(); });
const wallpaper = createWallpaper(); wallpaper.apply();
import('./ds-logo.js').then(({ attachDeckSocietyLogo }) => { window.__dsLogo = attachDeckSocietyLogo(); });
document.getElementById('wallpaper-btn').addEventListener('click', () => { wallpaper.openPicker(); });
window.__cdj.wallpaper = wallpaper;
window.__cdj.helpMenu = helpMenu;
document.getElementById('manual-close').addEventListener('click', () => setManual(null));
manual.addEventListener('click', (event) => { if (event.target === manual) setManual(null); });
window.addEventListener('keydown', (event) => { if (event.key === 'Escape' && manual.classList.contains('open')) setManual(null); });

// rekordbox XML import: header button, the XML and music-folder pickers, and the
// library restored from IndexedDB on the next visit. Audio stays on this machine.
rekordbox = new RekordboxImport({ rig, fileSources, fileKey, setStatus });
window.__cdj.rekordbox = rekordbox;
{
  const sheet = document.getElementById('rbx');
  const toggle = document.getElementById('rbx-toggle');
  const info = document.getElementById('rbx-status');
  const folderInput = document.getElementById('rbx-folder-input');
  const show = () => {
    const n = rekordbox.trackCount;
    info.textContent = n === 0
      ? 'No rekordbox library yet. In rekordbox: File > Export Collection in xml format, then choose that file here.'
      : `${n} tracks in the library, ${rekordbox.matchedCount} found in your music folder. Open BROWSE on a deck to load them.`;
    document.getElementById('rbx-reconnect').hidden = !(rekordbox.dirHandle && rekordbox.matchedCount === 0);
  };
  const setOpen = (open) => { sheet.classList.toggle('open', open); if (open) show(); };
  toggle.addEventListener('click', () => setOpen(!sheet.classList.contains('open')));
  document.getElementById('rbx-close').addEventListener('click', () => setOpen(false));
  sheet.addEventListener('click', (event) => { if (event.target === sheet) setOpen(false); });
  window.addEventListener('keydown', (event) => { if (event.key === 'Escape') setOpen(false); });
  document.getElementById('rbx-xml-input').addEventListener('change', async (event) => {
    const file = event.target.files && event.target.files[0];
    if (!file) return;
    try {
      const lib = await rekordbox.importXml(file);
      setStatus(`rekordbox: ${lib.tracks.length} tracks imported`);
    } catch (error) {
      info.textContent = `Could not read that file: ${error.message}`;
      return;
    }
    show();
  });
  document.getElementById('rbx-folder').addEventListener('click', async () => {
    if (typeof window.showDirectoryPicker === 'function') {
      try { await rekordbox.pickFolder(); } catch { /* picker cancelled */ }
      show();
    } else {
      folderInput.click();
    }
  });
  folderInput.addEventListener('change', () => { rekordbox.useFileList(folderInput.files || []); show(); });
  const usbInput = document.getElementById('rbx-usb-input');
  const usbDone = (lib) => { info.textContent = `USB export: ${lib.tracks.length} tracks, ${rekordbox.matchedCount} audio files found. Open BROWSE on a deck to load them.`; };
  const usbFail = (error) => { info.textContent = `USB export: ${error && error.message ? error.message : error}`; };
  document.getElementById('rbx-usb').addEventListener('click', async () => {
    if (typeof window.showDirectoryPicker === 'function') {
      try { const lib = await rekordbox.pickExport(); if (lib) usbDone(lib); } catch (error) { if (!error || error.name !== 'AbortError') usbFail(error); }
    } else usbInput.click();
  });
  usbInput.addEventListener('change', async () => {
    try { usbDone(await rekordbox.importExportFileList(usbInput.files || [])); } catch (error) { usbFail(error); }
  });
  document.getElementById('rbx-export').addEventListener('click', async () => {
    const xml = await rekordbox.exportXml(rig.decks);
    if (!xml) { info.textContent = 'Import a rekordbox XML first.'; return; }
    const url = URL.createObjectURL(new Blob([xml], { type: 'application/xml' }));
    const a = document.createElement('a');
    a.href = url; a.download = 'rekordbox-m3dsai.xml';
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
    info.textContent = `Exported ${rekordbox.trackCount} tracks with their cues as rekordbox-m3dsai.xml.`;
  });
  document.getElementById('rbx-reconnect').addEventListener('click', async () => {
    try { await rekordbox.reconnectFolder(); } catch { /* permission refused */ }
    show();
  });
  rekordbox.restore().then((restored) => { if (restored) setStatus(`rekordbox: ${rekordbox.trackCount} tracks restored — choose your music folder to play them`); }).catch(() => {});
}

/**
 * Touch Preview (CDJ-3000 manual p.40): monitor a track before loading it. The track is
 * decoded once (kept for the session, newest few only) and played from the touched point
 * on the headphone bus, the path LINK CUE's Touch Cue uses; the deck's own transport is
 * untouched, so it works while that deck is playing. Demo tracks are synthesised by the
 * deck and have no file to preview.
 */
const touchPreview = {
  cache: new Map(),
  source: null,
  key: (deck, entry) => `${deck.id}:${entry.id}`,
  peaksFor(deck, entry) {
    const hit = entry && this.cache.get(this.key(deck, entry));
    return hit ? hit.peaks : null;
  },
  async fileFor(deck, entry) {
    const listed = fileSources.get(fileKey(deck.id, entry.id));
    if (listed) return listed;
    if (entry.rb && rekordbox) return rekordbox.fileFor(entry);
    return null;
  },
  async start(deck, panel, entry, fraction) {
    this.stop();
    if (!entry) return false;
    if (!rig.mixer.linkCue.armedFor(deck.id)) {
      panel.note('TOUCH PREVIEW: PRESS LINK CUE ON THE MIXER FOR THIS DECK (p.40)');
      return false;
    }
    let hit = this.cache.get(this.key(deck, entry));
    if (!hit) {
      const file = await this.fileFor(deck, entry);
      if (!file) { panel.note('TOUCH PREVIEW: NO FILE FOR THIS TRACK'); return false; }
      if (file.size > 200 * 1048576) { panel.note('TOUCH PREVIEW: FILE TOO LARGE'); return false; }
      await engine.init();
      panel.note('TOUCH PREVIEW: READING…');
      const buffer = await engine.ctx.decodeAudioData(await file.arrayBuffer());
      const data = buffer.getChannelData(0);
      const bins = 160;
      const step = Math.max(1, Math.floor(data.length / bins));
      const peaks = new Float32Array(bins);
      for (let b = 0; b < bins; b += 1) {
        let max = 0;
        for (let i = b * step; i < Math.min(data.length, (b + 1) * step); i += 16) max = Math.max(max, Math.abs(data[i]));
        peaks[b] = max;
      }
      hit = { buffer, peaks };
      this.cache.set(this.key(deck, entry), hit);
      while (this.cache.size > 6) this.cache.delete(this.cache.keys().next().value);
      if (!panel.previewTouching) return false; // released while reading
    }
    engine.resume().catch(() => {});
    const src = engine.ctx.createBufferSource();
    src.buffer = hit.buffer;
    src.connect(engine.cueSumA);
    src.start(0, fraction * hit.buffer.duration);
    this.source = src;
    this.monitoring = { deck: deck.id, entry: entry.id, seconds: fraction * hit.buffer.duration };
    return true;
  },
  stop() {
    if (this.source) {
      try { this.source.stop(); } catch { /* already stopped */ }
      this.source.disconnect();
    }
    this.source = null;
    this.monitoring = null;
  },
};
window.__cdj.touchPreview = touchPreview;
performanceView = createPerformanceView(window.__cdj, { setFocus, fit, markView });
window.__cdj.performanceView = performanceView;
rigPlayback = createRigPlayback(window.__cdj, { setFocus, fit });
window.__cdj.rigPlayback = rigPlayback;
setTimeout(() => maybePromptPhone(), 1500);

// HELP › About: disclaimer, ownership and third-party notices.
import('./about.js').then(({ attachAbout }) => attachAbout(document.getElementById('about-btn')));
