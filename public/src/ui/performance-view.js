// Copyright (c) 2026 M3DS AI. All rights reserved. See LICENSE.
// Original performance interface. Uses the existing rig's public APIs; no second
// transport, audio graph, analysis implementation, or copied hardware panel.
import { BEAT_FX_TYPES, BEAT_FX_SELECTS } from '../core/fx.js';
import { LibraryPreview } from '../audio/library-preview.js';
const make = (tag, className = '', text = '') => Object.assign(document.createElement(tag), { className, textContent: text });
const clock = seconds => { const n = Math.max(0, Math.floor(seconds || 0)); return `${Math.floor(n / 60)}:${String(n % 60).padStart(2, '0')}`; };
const text = (node, value) => { if (node.textContent !== String(value)) node.textContent = value; };
const clamp = value => Math.max(0, Math.min(1, value));

export function createPerformanceView(app, { setFocus, fit, markView }) {
  const stage = document.getElementById('stage');
  const root = make('section', 'performance-view');
  root.id = 'performance-view'; root.hidden = true; root.setAttribute('aria-label', 'Performance workspace');
  const toggle = make('button', '', 'PERFORMANCE'); toggle.id = 'performance-toggle'; toggle.type = 'button';
  toggle.dataset.control = 'performance-view'; toggle.setAttribute('aria-pressed', 'false'); toggle.setAttribute('aria-controls', root.id);
  document.querySelector('.view-switch').prepend(toggle);
  const all = document.querySelector('[data-view="all"]'); all.textContent = 'FULL RIG';
  document.body.append(root);
  let opened = false, lastFrame = 0, lastLibraryFrame = 0, librarySignature = '', files = [], loading = false;
  const releases = new Set(), decks = new Map(), bindings = [], fileIds = new WeakMap();
  let nextFileId = 0;
  const fileIdentity = file => {
    if (!fileIds.has(file)) fileIds.set(file, `file:${++nextFileId}`);
    return fileIds.get(file);
  };
  const cold = () => !!app.samplerRack?.patch.poweredOff;
  const action = (label, fn, className = '') => {
    const button = make('button', className, label); button.type = 'button';
    button.addEventListener('click', fn); return button;
  };
  const heading = make('div', 'perf-heading');
  const title = make('div'); title.append(make('span', 'perf-eyebrow', 'DJPRO3000 / LIVE WORKSPACE'), make('h2', '', 'Performance'));
  const audioState = make('span', 'perf-audio-state'); audioState.setAttribute('role', 'status');
  heading.append(title, audioState); root.append(heading);
  const waves = make('section', 'perf-waves'); waves.setAttribute('aria-label', 'Stacked beat waveforms'); root.append(waves);
  const desk = make('div', 'perf-desk'); root.append(desk);
  const note = make('p', 'perf-note', 'Load your music to begin. Audio stays on this device.'); note.setAttribute('role', 'status');
  const say = message => { text(note, message); library.classList.remove('has-preview-status'); };
  const preview = new LibraryPreview(app, () => renderPreview());
  let previewContext = null;
  const stopOnSuspend = () => {
    if (previewContext?.state !== 'running' && ['loading', 'playing'].includes(preview.state.status)) preview.stop('Preview stopped: audio suspended.', true);
  };

  // Native buttons retain their keyboard behavior. Tab navigates this interface
  // rather than the hardware view's deck-switching shortcut; sliders never trigger
  // the global arrow-key tempo shortcuts.
  for (const type of ['keydown', 'keyup']) root.addEventListener(type, event => {
    if (event.key === 'Tab' || event.target.closest('button,input,select,textarea,summary')) event.stopPropagation();
  });
  const range = (parent, label, min, max, step, read, write, suffix = '') => {
    const wrapper = make('label', 'perf-range'), caption = make('span', 'perf-range-label', label), output = make('output');
    caption.append(output); const input = make('input'); input.type = 'range'; input.min = min; input.max = max; input.step = step;
    input.setAttribute('aria-label', label); input.value = read();
    input.addEventListener('input', () => { if (!cold()) write(Number(input.value)); });
    wrapper.append(caption, input); parent.append(wrapper); bindings.push({ input, output, read, suffix }); return input;
  };
  const held = (label, down, up, className = '') => {
    const button = make('button', className, label); button.type = 'button'; let pointer = null, key = null;
    const end = () => { if (pointer === null && key === null) return; pointer = null; key = null; up(); releases.delete(end); };
    button.addEventListener('pointerdown', event => {
      if (event.button !== 0 || cold() || pointer !== null) return;
      event.preventDefault(); button.focus({ preventScroll: true }); pointer = event.pointerId;
      button.setPointerCapture(event.pointerId); releases.add(end); down();
    });
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) button.addEventListener(type, end);
    button.addEventListener('keydown', event => {
      if (![' ', 'Enter'].includes(event.key)) return; event.preventDefault();
      if (!key && !event.repeat && !cold()) { key = event.key; releases.add(end); down(); }
    });
    button.addEventListener('keyup', event => { if (event.key === key) { event.preventDefault(); end(); } });
    button.addEventListener('blur', end); return button;
  };
  const releaseAll = () => { for (const release of [...releases]) release(); };
  addEventListener('blur', () => { releaseAll(); preview.stop('', true); });
  document.addEventListener('visibilitychange', () => { if (document.hidden) { releaseAll(); preview.stop('', true); } });
  navigator.mediaDevices?.addEventListener('devicechange', () => preview.stop('Audio devices changed. Check HEADPHONE SETUP.', true));
  for (const type of ['pointerdown', 'click']) document.addEventListener(type, event => {
    if (event.target.closest?.('[data-control=power-off-rig],[data-control=cue-setup],#audio-toggle,#cue-setup-menu')) preview.stop('', true);
  }, true);

  for (const deck of app.rig.decks) {
    const id = deck.id, number = id === 'A' ? 1 : 2;
    const waveRow = make('div', 'perf-wave-row'); waveRow.dataset.deck = id;
    const waveLabel = make('div', 'perf-wave-label', `DECK ${number}`), waveName = make('span'); waveLabel.append(waveName);
    const canvas = make('canvas'); canvas.setAttribute('role', 'img'); canvas.setAttribute('aria-label', `Deck ${number} beat waveform`);
    waveRow.append(waveLabel, canvas); waves.append(waveRow);
    const card = make('section', 'perf-deck'); card.dataset.deck = id; card.setAttribute('aria-label', `Performance deck ${number}`);
    card.addEventListener('pointerdown', () => setFocus(id), true);
    card.addEventListener('focusin', () => setFocus(id));
    const top = make('div', 'perf-deck-top'); const focus = action(`DECK ${number}`, () => setFocus(id), 'perf-deck-focus');
    const badge = make('span', 'perf-deck-badge'); top.append(focus, badge); card.append(top);
    const name = make('h3', 'perf-track-name', 'No track loaded'), artist = make('p', 'perf-artist', 'Choose a local track below'); card.append(name, artist);
    const readouts = make('div', 'perf-readouts');
    const bpm = make('strong', 'perf-bpm', '—'), key = make('strong', '', '—'), remaining = make('strong', '', '—');
    for (const [label, value] of [['BPM', bpm], ['KEY', key], ['REMAINING', remaining]]) { const box = make('div'); box.append(make('span', '', label), value); readouts.append(box); }
    card.append(readouts);
    const overview = make('canvas', 'perf-overview'); overview.setAttribute('role', 'img'); overview.setAttribute('aria-label', `Deck ${number} track overview`); card.append(overview);
    const controls = make('div', 'perf-deck-controls'); card.append(controls);
    const transport = make('div', 'perf-transport');
    const cue = held('CUE', () => deck.cueDown(), () => deck.cueUp(), 'perf-cue'); cue.setAttribute('aria-label', `Deck ${number} cue`);
    const play = action('PLAY', () => { if (!cold()) app.deckPanels.get(id).pressPlay(); }, 'perf-play'); play.setAttribute('aria-label', `Deck ${number} play or pause`); play.setAttribute('aria-pressed', 'false');
    const sync = action('SYNC', () => { if (!cold()) { const result = app.rig.pressSync(id); if (result.message) say(result.message); } }); sync.setAttribute('aria-label', `Deck ${number} sync`);
    const master = action('MASTER', () => { if (!cold()) app.rig.pressMaster(id); }); master.setAttribute('aria-label', `Deck ${number} tempo master`);
    transport.append(cue, play, sync, master); controls.append(transport);
    const tempo = range(controls, `Deck ${number} tempo`, -1, 1, .001, () => deck.tempo.slider, v => deck.tempo.moveFader(v));
    bindings.at(-1).format = () => `${deck.tempo.tempoPercent.toFixed(2)}%`;
    const pads = make('div', 'perf-hotcues'); pads.setAttribute('role', 'group'); pads.setAttribute('aria-label', `Deck ${number} hot cues`);
    const hotcues = Array.from({ length: 8 }, (_, i) => {
      const button = held(String.fromCharCode(65 + i), () => deck.hotCueDown(i), () => deck.hotCueUp());
      button.setAttribute('aria-label', `Deck ${number} hot cue ${String.fromCharCode(65 + i)}`); pads.append(button); return button;
    }); controls.append(pads);
    const loops = make('div', 'perf-loops');
    for (const beats of [4, 8]) { const button = action(`${beats} BEAT LOOP`, () => { if (!cold()) deck.startAutoLoop(beats); }); button.dataset.beats = beats; loops.append(button); }
    const exit = action('EXIT LOOP', () => { if (!cold()) deck.reloop(); }); loops.append(exit); controls.append(loops);
    desk.append(card); decks.set(id, { deck, card, canvas, overview, waveName, name, artist, bpm, key, remaining, badge, play, sync, master, focus, tempo, hotcues, controls, exit, loops });
  }

  const mixer = make('section', 'perf-mixer'); mixer.setAttribute('aria-label', 'Performance mixer');
  mixer.append(make('h3', '', 'MIXER')); const masterReadout = make('div', 'perf-master-readout');
  const meters = make('div', 'perf-stereo-meter'); const meterBars = ['L', 'R'].map(side => {
    const meter = make('meter'); meter.min = 0; meter.max = 1; meter.low = .65; meter.high = .9; meter.optimum = .5; meter.value = 0; meter.setAttribute('aria-label', `Master ${side} level`); meters.append(meter); return meter;
  }); const peak = make('span', 'perf-peak', 'MASTER'); masterReadout.append(peak, meters); mixer.append(masterReadout);
  const mixerControls = make('div', 'perf-mixer-controls'); mixer.append(mixerControls);
  const strips = make('div', 'perf-strips'); const cueButtons = [];
  for (const deck of app.rig.decks) {
    const channel = () => app.rig.mixer.channels[deck.mixerChannel], number = deck.id === 'A' ? 1 : 2, strip = make('div', 'perf-strip');
    strip.append(make('h4', '', `DECK ${number}`));
    for (const [band, label] of [['high', 'HI'], ['mid', 'MID'], ['low', 'LOW']]) range(strip, `Deck ${number} ${label}`, -26, 6, .5, () => channel().eq[band], v => channel().setEq(band, v), ' dB');
    const cue = action('HEADPHONE CUE', () => { if (!cold()) channel().setCue(!channel().cueA); }); cue.setAttribute('aria-label', `Deck ${number} headphone cue`); strip.append(cue); cueButtons.push({ cue, channel });
    range(strip, `Deck ${number} level`, 0, 1, .01, () => channel().fader, v => channel().setFader(v)); strips.append(strip);
  }
  mixerControls.append(strips);
  range(mixerControls, 'Crossfader', 0, 1, .01, () => app.rig.mixer.crossfader, v => app.rig.mixer.setCrossfader(v));
  range(mixerControls, 'Master level', 0, 1, .01, () => app.rig.mixer.masterLevel, v => app.rig.mixer.setMasterLevel(v));
  const phones = make('details', 'perf-phones'); phones.append(make('summary', '', 'Headphone mix & level'));
  range(phones, 'Headphone cue to master mix', 0, 1, .01, () => app.rig.mixer.headphones.A.mix, v => app.rig.mixer.setHeadphoneMix('A', v));
  range(phones, 'Headphone level', 0, 1, .01, () => app.rig.mixer.headphones.A.level, v => app.rig.mixer.setHeadphoneLevel('A', v));
  mixerControls.append(phones); desk.insertBefore(mixer, decks.get('B').card);
  const fx = app.rig.mixer.beatFx, effects = make('details', 'perf-effects');
  effects.append(make('summary', '', 'BEAT FX'));
  const fxControls = make('div', 'perf-effects-controls'); effects.append(fxControls);
  const select = (label, values, read, write) => {
    const wrap = make('label', 'perf-fx-select', label), input = make('select'); input.setAttribute('aria-label', label);
    for (const value of values) input.append(new Option(value, value)); input.value = read();
    input.addEventListener('change', () => { if (!cold()) write(input.value); }); wrap.append(input); fxControls.append(wrap);
    return { input, read };
  };
  const fxType = select('Effect', BEAT_FX_TYPES, () => fx.type, value => {
    for (let i = 0; i < BEAT_FX_TYPES.length && fx.type !== value; i++) fx.cycleType(1);
  });
  const fxChannel = select('FX channel', BEAT_FX_SELECTS, () => fx.channel, value => fx.setChannel(value));
  const fxBeat = select('FX beat', fx.fractions.map(String), () => String(fx.fraction), value => fx.setFraction(Number(value)));
  range(fxControls, 'FX level / depth', 0, 1, .01, () => fx.level, value => fx.setLevel(value));
  const fxToggle = action('FX ON / OFF', () => { if (!cold()) fx.toggle(); }); fxControls.append(fxToggle);
  root.append(effects);

  const library = make('section', 'perf-library'); library.setAttribute('aria-label', 'Performance track browser');
  const libraryHeader = make('div', 'perf-library-header'); libraryHeader.append(make('h3', '', 'YOUR TRACKS'));
  const search = make('input', 'perf-search'); search.type = 'search'; search.placeholder = 'Search title or artist'; search.setAttribute('aria-label', 'Search performance tracks');
  const pick = make('input'); pick.type = 'file'; pick.multiple = true; pick.accept = 'audio/*,.mp3,.wav,.flac,.m4a,.aac,.ogg,.opus,.aif,.aiff'; pick.hidden = true; pick.setAttribute('aria-label', 'Add performance tracks');
  const add = action('＋ ADD MUSIC', () => pick.click());
  const shortcuts = make('div', 'perf-library-shortcuts');
  for (const [label, selector] of [['PREP LIBRARY', '[data-control="prep-library"]'], ['MY MUSIC', '[data-control="cloud-music"]'], ['HEADPHONE SETUP', '[data-control="cue-setup"]']]) shortcuts.append(action(label, () => {
    if (label === 'HEADPHONE SETUP') preview.stop();
    sources.open = false; document.querySelector(selector)?.click();
  }));
  libraryHeader.append(search, add); const list = make('div', 'perf-track-list');
  library.append(libraryHeader, shortcuts, pick, note, list); root.append(library);
  const jumps = make('nav', 'perf-jumps'); jumps.setAttribute('aria-label', 'Performance sections');
  for (const [label, target] of [['DECK 1', decks.get('A').card], ['MIXER', mixer], ['DECK 2', decks.get('B').card], ['TRACKS', library]]) {
    const button = action(label, () => {
      setLibraryOpen(label === 'TRACKS');
      if (label === 'TRACKS') search.focus({ preventScroll: true });
      else target.scrollIntoView({ block: 'start' });
    });
    button.setAttribute('aria-label', `Jump to ${label}`); jumps.append(button);
  }
  root.insertBefore(jumps, waves);
  // Independent scroll regions keep browsing from pushing playback controls out
  // of reach. The drawer is a region, not a modal, so transport stays interactive.
  const workspace = make('div', 'perf-workspace-scroll');
  workspace.append(heading, jumps, waves, desk, effects); root.prepend(workspace);
  const quick = make('section', 'perf-quick-controls'); quick.setAttribute('aria-label', 'Persistent playback controls');
  const quickDecks = [];
  for (const deck of app.rig.decks) {
    const number = deck.id === 'A' ? 1 : 2, group = make('div', 'perf-quick-deck'); group.dataset.deck = deck.id;
    group.addEventListener('pointerdown', () => setFocus(deck.id), true); group.addEventListener('focusin', () => setFocus(deck.id));
    const title = make('span', 'perf-quick-title', `DECK ${number}`), name = make('span', 'perf-quick-track'); title.append(name);
    const buttons = make('div', 'perf-quick-buttons');
    const cue = held('CUE', () => deck.cueDown(), () => deck.cueUp(), 'perf-cue'); cue.setAttribute('aria-label', `Quick Deck ${number} cue`);
    const play = action('PLAY', () => { if (!cold()) app.deckPanels.get(deck.id).pressPlay(); }, 'perf-play'); play.setAttribute('aria-label', `Quick Deck ${number} play or pause`);
    const hp = action('🎧', () => { if (!cold()) { const ch = app.rig.mixer.channels[deck.mixerChannel]; ch.setCue(!ch.cueA); } }); hp.setAttribute('aria-label', `Quick Deck ${number} headphone cue`); hp.title = `Deck ${number} headphone CUE`;
    buttons.append(cue, play, hp); group.append(title, buttons); quick.append(group); quickDecks.push({ deck, name, cue, play, hp });
  }
  const quickFader = range(quick, 'Quick crossfader', 0, 1, .01, () => app.rig.mixer.crossfader, value => app.rig.mixer.setCrossfader(value));
  quickFader.previousElementSibling.firstChild.nodeValue = 'CROSSFADER';
  root.insertBefore(quick, library);
  const dockHead = make('div', 'perf-library-dock-head'), count = make('span', 'perf-library-count');
  dockHead.append(libraryHeader.querySelector('h3'), count);
  const sources = make('details', 'perf-library-sources'); sources.append(make('summary', '', 'SOURCES'), shortcuts); dockHead.append(sources);
  const dockToggle = action('COLLAPSE', () => setLibraryOpen(!libraryOpen)); dockToggle.setAttribute('aria-label', 'Toggle performance library'); dockToggle.setAttribute('aria-controls', 'perf-library-content'); dockHead.append(dockToggle);
  const previewMessage = make('p', 'perf-preview-message'); previewMessage.setAttribute('role', 'status'); previewMessage.hidden = true;
  const stopPreview = action('STOP PREVIEW', () => preview.stop('Preview stopped.')); stopPreview.setAttribute('aria-label', 'Stop headphone preview'); stopPreview.hidden = true; libraryHeader.append(stopPreview);
  const libraryContent = make('div', 'perf-library-content'); libraryContent.id = 'perf-library-content';
  libraryContent.append(libraryHeader, previewMessage, pick, note, list); library.append(dockHead, libraryContent);
  let compact = matchMedia('(max-width:1000px), (max-height:600px)').matches, libraryOpen = !compact;
  function setLibraryOpen(open) {
    libraryOpen = !!open; libraryContent.hidden = !libraryOpen;
    workspace.hidden = compact && libraryOpen;
    root.classList.toggle('perf-library-open', libraryOpen); root.classList.toggle('perf-compact', compact);
    document.body.classList.toggle('performance-browsing', opened && compact && libraryOpen);
    dockToggle.setAttribute('aria-expanded', String(libraryOpen)); text(dockToggle, libraryOpen ? 'COLLAPSE' : 'OPEN LIBRARY');
    if (!libraryOpen) { sources.open = false; preview.stop(); }
  }
  function renderPreview() {
    const state = preview.state, active = ['loading', 'playing'].includes(state.status);
    library.classList.toggle('has-preview-status', !!state.message);
    stopPreview.hidden = !active; previewMessage.hidden = !state.message;
    text(previewMessage, state.message); previewMessage.dataset.status = state.status;
    for (const button of list.querySelectorAll('[data-preview]')) {
      const selected = active && button.dataset.preview === state.id;
      text(button, selected ? state.status === 'loading' ? 'CANCEL' : 'STOP' : 'PREVIEW');
      button.setAttribute('aria-pressed', String(selected));
    }
  }
  async function audition(item) {
    if (preview.state.id === item.rowId && ['loading', 'playing'].includes(preview.state.status)) { preview.stop('Preview stopped.'); return; }
    await preview.play({ id: item.rowId, name: meta(item), fileFor: () => item.file || app.touchPreview.fileFor(app.rig.deck(item.sourceDeck), item) });
  }
  const meta = item => `${item.name || item.title || 'Untitled'}${item.artist ? ' · ' + item.artist : ''}`;
  const entries = () => {
    const out = files.map(file => ({ rowId: fileIdentity(file), name: file.name, file })), seen = new Set(out.map(row => row.rowId));
    for (const deck of app.rig.decks) for (const entry of deck.media.entries) {
      const file = app.fileSources.get(`${deck.id}:${entry.id}`);
      const rowId = file ? fileIdentity(file) : `${deck.id}:${entry.id}`;
      if (seen.has(rowId)) continue;
      seen.add(rowId); out.push({ ...entry, rowId, sourceDeck: deck.id });
    } return out;
  };
  async function load(item, id) {
    if (loading) return;
    const deck = app.rig.deck(id), panel = app.deckPanels.get(id);
    if (cold()) { say('Press MASTER ON before loading music.'); return; }
    if (deck.loadLockRefuses()) { say(`Deck ${id === 'A' ? 1 : 2}: LOAD LOCK while playing. Pause the deck first.`); return; }
    preview.stop();
    loading = true; renderLibrary(); say(`Loading ${meta(item)}…`);
    try {
      // Owned File handles may be used on either deck. Media rows go through the
      // existing loader so rekordbox metadata, lock checks and cues are retained.
      const sourceFile = item.file || app.fileSources.get(`${item.sourceDeck}:${item.id}`);
      let result;
      if (sourceFile) result = await app.loadFile(id, sourceFile);
      else {
        const target = deck.media.entries.find(entry => entry.id === item.id && item.sourceDeck === id) || deck.media.entries.find(entry => item.rb && entry.rb === item.rb) || deck.media.entries.find(entry => meta(entry) === meta(item));
        if (!target) throw Error('This track is only available on its source deck. Add its audio file to load it on either deck.');
        if (panel.loadRefused(target)) throw Error('LOAD LOCK while playing.');
        result = deck.loadFromMedia(deck.media.indexOf(target.id)) || await panel.loadEntry(target);
      }
      if (result === false || !deck.loaded) throw Error(panel.loadLabel.textContent || 'Could not load this track.');
      setFocus(id); say(`${meta(item)} loaded on Deck ${id === 'A' ? 1 : 2}.`);
    } catch (error) { say(error.message); }
    finally { loading = false; librarySignature = ''; renderLibrary(); }
  }
  function renderLibrary() {
    const rows = entries(), query = search.value.trim().toLocaleLowerCase();
    text(count, `${rows.length} track${rows.length === 1 ? '' : 's'}`);
    const signature = JSON.stringify([query, loading, cold(), rows.map(row => [row.rowId, meta(row), row.bpm])]);
    if (signature === librarySignature) return; librarySignature = signature;
    // Keep the focused load button when a clock/render refresh has no list change.
    list.replaceChildren();
    const filtered = rows.filter(row => meta(row).toLocaleLowerCase().includes(query));
    if (!filtered.length) list.append(make('p', 'perf-empty', rows.length ? 'No tracks match your search.' : 'Add audio files, or open PREP LIBRARY / MY MUSIC to load saved tracks.'));
    for (const item of filtered) {
      const row = make('article', 'perf-track-row'), label = make('div', 'perf-track-info');
      label.append(make('strong', '', item.name || item.title || 'Untitled'), make('span', '', [item.artist || (item.file ? 'LOCAL FILE' : 'LIBRARY'), item.bpm ? `${Number(item.bpm).toFixed(1)} BPM` : '', item.key || ''].filter(Boolean).join(' · ')));
      row.append(label);
      const auditionButton = action('PREVIEW', () => audition(item)); auditionButton.dataset.preview = item.rowId;
      auditionButton.setAttribute('aria-label', `Headphone preview ${meta(item)}`); auditionButton.title = 'Audition up to 30 seconds on headphone CUE only'; auditionButton.disabled = cold(); row.append(auditionButton);
      for (const id of ['A', 'B']) { const b = action(`LOAD ${id === 'A' ? 1 : 2}`, () => load(item, id)); b.disabled = loading || cold(); b.dataset.load = id; row.append(b); }
      list.append(row);
    }
    renderPreview();
  }
  search.addEventListener('input', renderLibrary);
  pick.addEventListener('change', () => {
    for (const file of pick.files) if (!files.includes(file)) files.push(file);
    pick.value = ''; renderLibrary(); say(`${files.length} local file${files.length === 1 ? '' : 's'} available this session. Choose LOAD 1 or LOAD 2.`);
  });
  root.addEventListener('dragover', event => { event.preventDefault(); });
  root.addEventListener('drop', event => {
    event.preventDefault(); for (const file of event.dataTransfer?.files || []) if (!files.includes(file)) files.push(file);
    renderLibrary(); say('Music added. Choose LOAD 1 or LOAD 2.');
  });

  function resize() {
    if (!opened) return;
    const nextCompact = matchMedia('(max-width:1000px), (max-height:600px)').matches;
    if (compact !== nextCompact) { compact = nextCompact; setLibraryOpen(!compact); }
    root.style.top = `${Math.ceil(document.querySelector('.app-header').getBoundingClientRect().bottom)}px`;
    const footer = document.querySelector('footer').getBoundingClientRect().height;
    const visibleBottom = globalThis.visualViewport ? visualViewport.offsetTop + visualViewport.height : innerHeight;
    root.style.bottom = `${Math.ceil(Math.max(footer, innerHeight - visibleBottom))}px`;
  }
  const observer = new ResizeObserver(resize); observer.observe(document.querySelector('.app-header')); observer.observe(document.querySelector('footer'));
  addEventListener('resize', resize);
  globalThis.visualViewport?.addEventListener('resize', resize);
  setLibraryOpen(libraryOpen);
  function show() {
    if (opened) return; opened = true; root.hidden = false; stage.inert = true; stage.setAttribute('aria-hidden', 'true');
    document.body.classList.add('performance-active'); markView(undefined); toggle.setAttribute('aria-pressed', 'true');
    setLibraryOpen(libraryOpen);
    resize(); renderLibrary(); render(performance.now(), true);
  }
  function hide() {
    if (!opened) return; releaseAll(); preview.stop('', true); opened = false; root.hidden = true; stage.inert = false; stage.removeAttribute('aria-hidden');
    sources.open = false;
    document.body.classList.remove('performance-browsing');
    document.body.classList.remove('performance-active'); toggle.setAttribute('aria-pressed', 'false'); fit.showView(null); markView(null);
  }
  toggle.addEventListener('click', () => opened ? hide() : show());
  // Capture before the original view listeners; their normal framing then wins.
  document.querySelector('.view-switch').addEventListener('click', event => {
    if (opened && event.target.closest('[data-view],[data-control="arrange-gear"]')) hide();
  }, true);

  function paintWave(canvas, deck, overview = false) {
    const width = Math.round(canvas.clientWidth), height = Math.round(canvas.clientHeight); if (!width || !height) return;
    const dpr = Math.min(devicePixelRatio || 1, 2);
    if (canvas.width !== width * dpr || canvas.height !== height * dpr) { canvas.width = width * dpr; canvas.height = height * dpr; }
    const ctx = canvas.getContext('2d'); ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, width, height);
    const track = deck.track, color = deck.id === 'A' ? '#54c7ff' : '#ffb568';
    ctx.fillStyle = '#0a111b'; ctx.fillRect(0, 0, width, height);
    if (!track) { ctx.fillStyle = '#8394ad'; ctx.font = '12px system-ui'; ctx.fillText('Load a track to see its waveform', 14, height / 2 + 4); return; }
    const duration = track.duration || deck.trackSeconds, values = (overview ? track.waveform?.overview : track.waveform?.detail)?.all;
    const span = overview ? duration : 8 * (60 / Math.max(1, deck.grid.bpm)), start = overview ? 0 : deck.position - span * .28;
    const xAt = at => (at - start) / span * width;
    if (!overview && deck.grid.bpm > 0) {
      const beatSeconds = 60 / deck.grid.bpm, offset = deck.grid.offset || 0;
      const from = Math.floor((start - offset) / beatSeconds);
      for (let beat = from; beat <= from + 10; beat++) { const x = xAt(offset + beat * beatSeconds); ctx.strokeStyle = ((beat % 4) + 4) % 4 === 0 ? '#52627c' : '#263347'; ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, height); ctx.stroke(); }
    }
    if (deck.loops.active) { ctx.fillStyle = '#3edaab22'; ctx.fillRect(xAt(deck.loops.in), 0, xAt(deck.loops.out) - xAt(deck.loops.in), height); }
    if (values?.length) {
      ctx.fillStyle = color;
      for (let x = 0; x < width; x += 2) {
        const from = Math.floor((start + x / width * span) / duration * values.length), to = Math.ceil((start + (x + 2) / width * span) / duration * values.length);
        let amplitude = 0; for (let i = Math.max(0, from); i < Math.min(values.length, Math.max(from + 1, to)); i++) amplitude = Math.max(amplitude, values[i]);
        const bar = Math.max(1, amplitude * height * .72); ctx.fillRect(x, (height - bar) / 2, 1.5, bar);
      }
    }
    for (const [i, cue] of deck.cues.values.entries()) if (cue !== null) {
      const at = deck.cues.at(i), x = xAt(at); if (x < 0 || x > width) continue;
      ctx.fillStyle = '#eaf1ff'; ctx.fillRect(x, 0, 1, height / 3); ctx.font = '10px system-ui'; ctx.fillText(String.fromCharCode(65 + i), x + 3, 12);
    }
    const head = xAt(deck.position); ctx.fillStyle = '#ffffff'; ctx.fillRect(head, 0, 2, height);
  }
  function render(now, force = false) {
    if (!opened || (!force && now - lastFrame < 32) || document.hidden) return; lastFrame = now;
    if (app.engine.ctx !== previewContext) {
      previewContext?.removeEventListener('statechange', stopOnSuspend);
      previewContext = app.engine.ctx; previewContext?.addEventListener('statechange', stopOnSuspend);
    }
    preview.tick();
    const isCold = cold(), mixer = app.rig.mixer;
    text(audioState, isCold ? '● MASTER OFF' : app.engine.ctx?.state === 'running' ? '● AUDIO RUNNING' : '● AUDIO SUSPENDED — press MASTER ON');
    audioState.dataset.state = isCold ? 'off' : app.engine.ctx?.state === 'running' ? 'running' : 'suspended';
    mixerControls.inert = isCold; toggle.setAttribute('aria-pressed', 'true');
    quick.inert = isCold;
    for (const item of quickDecks) {
      const channel = app.rig.mixer.channels[item.deck.mixerChannel];
      text(item.name, item.deck.track?.name || 'EMPTY'); text(item.play, item.deck.playing ? 'PAUSE' : 'PLAY');
      item.play.disabled = item.cue.disabled = !item.deck.loaded;
      item.play.setAttribute('aria-pressed', String(item.deck.playing)); item.hp.setAttribute('aria-pressed', String(channel.cueA));
    }
    fxControls.inert = isCold;
    for (const binding of [fxType, fxChannel]) if (document.activeElement !== binding.input) binding.input.value = binding.read();
    const fractions = fx.fractions.map(String);
    if (JSON.stringify([...fxBeat.input.options].map(option => option.value)) !== JSON.stringify(fractions)) fxBeat.input.replaceChildren(...fractions.map(value => new Option(value, value)));
    if (document.activeElement !== fxBeat.input) fxBeat.input.value = fxBeat.read();
    fxToggle.setAttribute('aria-pressed', String(fx.active));
    for (const button of document.querySelectorAll('.view-switch [data-view][aria-pressed="true"]')) button.setAttribute('aria-pressed', 'false');
    for (const entry of decks.values()) {
      const { deck } = entry; entry.controls.inert = isCold;
      text(entry.name, deck.track?.name || 'No track loaded'); text(entry.artist, deck.track?.artist || 'Choose a local track below'); text(entry.waveName, deck.track?.name || 'EMPTY');
      text(entry.bpm, deck.loaded ? deck.bpm.toFixed(2) : '—'); text(entry.key, deck.track?.key || '—'); text(entry.remaining, deck.loaded ? `−${clock(deck.remaining)}` : '—');
      text(entry.badge, isCold ? 'OFF' : deck.playing ? 'PLAYING' : deck.loaded ? 'READY' : 'EMPTY');
      text(entry.play, deck.playing ? 'PAUSE' : 'PLAY'); entry.play.setAttribute('aria-pressed', String(deck.playing)); entry.play.disabled = !deck.loaded;
      for (const [button, on] of [[entry.sync, deck.sync], [entry.master, deck.master], [entry.exit, deck.loops.active]]) button.setAttribute('aria-pressed', String(!!on));
      const focused = app.deckPanels.get(deck.id).root.classList.contains('focused'); entry.card.classList.toggle('is-focused', focused); entry.focus.setAttribute('aria-pressed', String(focused));
      for (const [i, button] of entry.hotcues.entries()) { button.classList.toggle('is-set', deck.cues.values[i] !== null); button.disabled = !deck.loaded; }
      for (const button of entry.loops.querySelectorAll('[data-beats]')) button.setAttribute('aria-pressed', String(deck.loops.active && Number(button.dataset.beats) === deck.autoLoopBeats));
      paintWave(entry.canvas, deck); paintWave(entry.overview, deck, true);
    }
    for (const b of bindings) {
      const value = b.read(); if (document.activeElement !== b.input && Number(b.input.value) !== value) b.input.value = value;
      text(b.output, b.format ? b.format() : `${Number(value).toFixed(b.suffix ? 1 : 2)}${b.suffix}`);
    }
    for (const { cue, channel } of cueButtons) cue.setAttribute('aria-pressed', String(channel().cueA));
    for (const [i, side] of ['left', 'right'].entries()) meterBars[i].value = isCold ? 0 : clamp(mixer.masterMeter?.[side] || 0);
    text(peak, mixer.peakHold && !isCold ? 'LIMITER ACTIVE' : 'MASTER'); peak.classList.toggle('is-peak', !!mixer.peakHold && !isCold);
    if (isCold) releaseAll();
    if (force || now - lastLibraryFrame > 500) { lastLibraryFrame = now; renderLibrary(); }
  }
  return { show, hide, render, preview, setLibraryOpen, get libraryOpen() { return libraryOpen; }, get opened() { return opened; } };
}
