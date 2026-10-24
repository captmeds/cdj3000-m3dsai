// Copyright (c) 2026 M3DS AI. All rights reserved. See LICENSE.
// Original performance interface. Uses the existing rig's public APIs; no second
// transport, audio graph, analysis implementation, or copied hardware panel.
import { BEAT_FX_TYPES, BEAT_FX_SELECTS, BEAT_FX_BEATS } from '../core/fx.js';
import { LibraryPreview } from '../audio/library-preview.js';
import { PreparationLibrary } from '../audio/track-preparation.js';
import { applyPerformance, performanceData } from '../core/prepared-performance.js';
import { keyLabel } from '../core/track-analysis.js';
import { SetSession, filterSet } from './set-session.js';
import { createMixMoments } from './mix-moments.js';
import { PerformanceFxBank, cleanFxPads } from './performance-fx.js';
import { createSetPlanner } from './set-planner.js';
import { NudgeHold, phaseReading, cuePadState } from './performance-tools.js';
const make = (tag, className = '', text = '') => Object.assign(document.createElement(tag), { className, textContent: text });
const clock = seconds => { const n = Math.max(0, Math.floor(seconds || 0)); return `${Math.floor(n / 60)}:${String(n % 60).padStart(2, '0')}`; };
const text = (node, value) => { if (node.textContent !== String(value)) node.textContent = value; };
// Map actual RMS to a readable -60..0 dBFS display without changing audio gain.
const meterLevel = value => Number.isFinite(value) && value > 0 ? Math.max(0, Math.min(1, (20 * Math.log10(value) + 60) / 60)) : 0;

export function createPerformanceView(app, { setFocus, fit, markView }) {
  const stage = document.getElementById('stage');
  const root = make('section', 'performance-view');
  root.id = 'performance-view'; root.hidden = true; root.setAttribute('aria-label', 'Performance workspace');
  const toggle = make('button', '', 'PERFORMANCE'); toggle.id = 'performance-toggle'; toggle.type = 'button';
  toggle.dataset.control = 'performance-view'; toggle.setAttribute('aria-pressed', 'false'); toggle.setAttribute('aria-controls', root.id);
  document.querySelector('.view-switch').prepend(toggle);
  const all = document.querySelector('[data-view="all"]'); all.textContent = 'ALL';
  document.body.append(root);
  let opened = false, lastFrame = 0, lastLibraryFrame = 0, librarySignature = '', files = [], loading = false;
  const releases = new Set(), decks = new Map(), bindings = [], nudges = new Map();let fileIds=new WeakMap();
  let storage;
  try { storage = localStorage; } catch { /* private browsing can refuse storage */ }
  const session = new SetSession(storage), connectedIds = new Set();
  let analysisEpoch=0;const plannerAnalyser=new PreparationLibrary();
  const preparations = new PreparationLibrary(); let preparedReady = false, preparedRefreshing = false;
  const fileIdentity = (file,label='') => {
    if (!fileIds.has(file)) {
      const recalled = session.catalog.find(row => !row.preparedId && !connectedIds.has(row.rowId) && (row.fileName===file.name||row.name===file.name||!row.fileName&&(row.name===file.name.replace(/\.[^.]+$/,'')||label&&row.name===label)) && row.bytes === file.size && row.modified === file.lastModified);
      const id = recalled?.rowId || `file:${crypto.randomUUID()}`; fileIds.set(file, id); connectedIds.add(id);
    }
    return fileIds.get(file);
  };
  const cold = () => !!app.samplerRack?.patch.poweredOff;
  const action = (label, fn, className = '') => {
    const button = make('button', className, label); button.type = 'button';
    button.addEventListener('click', fn); return button;
  };
  const heading = make('div', 'perf-heading');
  const title = make('div', 'perf-heading-title'); title.append(make('h2', '', 'Performance'));
  const audioState = make('span', 'perf-audio-state'); audioState.setAttribute('role', 'status');
  const boothFocus=action('LARGE READOUTS',()=>{const on=!root.classList.contains('booth-focus');root.classList.toggle('booth-focus',on);boothFocus.setAttribute('aria-pressed',String(on));session.update({boothFocus:on});if(on)setLibraryOpen(false);});boothFocus.dataset.control='booth-focus';boothFocus.setAttribute('aria-pressed','false');const workspaceActions = make('div', 'perf-workspace-actions');
  const openTracks = action('MUSIC LIBRARY', () => { changeTab('tracks'); setLibraryOpen(true); search.focus(); }); openTracks.setAttribute('aria-label', 'Open performance library');
  const openPlanner = action('PLAN SET', () => { changeTab('plan'); setLibraryOpen(true); planTab.focus(); }); openPlanner.setAttribute('aria-label', 'Open performance set planner');
  workspaceActions.append(openTracks, openPlanner, boothFocus); heading.append(title, workspaceActions, audioState); root.append(heading);
  const waves = make('section', 'perf-waves'); waves.setAttribute('aria-label', 'Stacked beat waveforms'); root.append(waves);
  const desk = make('div', 'perf-desk'); root.append(desk);
  const note = make('p', 'perf-note', session.warning || (session.catalog.length ? 'Set recalled. Reconnect loose files with ADD MUSIC. Prepared audio stays in this browser.' : 'BPM/key and saved cues come from PREP LIBRARY. Add music to begin.')); note.setAttribute('role', 'status');
  const workspaceNotice = make('div', 'perf-workspace-notice'); workspaceNotice.hidden = true;
  const workspaceMessage = make('span'); workspaceMessage.setAttribute('role', 'status');
  const dismissNotice = action('DISMISS', () => { workspaceNotice.hidden = true; }); dismissNotice.setAttribute('aria-label', 'Dismiss performance message');
  workspaceNotice.append(workspaceMessage, dismissNotice);
  const say = message => {
    text(note, message); library.classList.remove('has-preview-status');
    if (!root.classList.contains('perf-library-open')) { text(workspaceMessage, message); workspaceNotice.hidden = false; }
  };
  const preview = new LibraryPreview(app, () => renderPreview());
  const moments = createMixMoments(app, { session, libraryPreview: preview });
  let previewContext = null;
  const stopOnSuspend = () => {
    if (previewContext?.state !== 'running') fxBank?.stopOwned();
    if (previewContext?.state !== 'running' && ['loading', 'playing'].includes(preview.state.status)) preview.stop('Preview stopped: audio suspended.', true);
  };

  // Native buttons retain their keyboard behavior. Tab navigates this interface
  // rather than the hardware view's deck-switching shortcut; sliders never trigger
  // the global arrow-key tempo shortcuts.
  for (const type of ['keydown', 'keyup']) root.addEventListener(type, event => {
    if (event.key === 'Tab' || event.target.closest('button,input,select,textarea,summary,video')) event.stopPropagation();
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
  let fxBank;
  const releaseAll = () => { fxBank?.stopOwned(); for (const release of [...releases]) release(); for (const nudge of nudges.values()) nudge.stop(); };
  addEventListener('blur', () => { releaseAll(); preview.stop('', true); });
  document.addEventListener('visibilitychange', () => { if (document.hidden) { releaseAll(); preview.stop('', true); } });
  navigator.mediaDevices?.addEventListener('devicechange', () => preview.stop('Audio devices changed. Check HEADPHONE SETUP.', true));
  for (const type of ['pointerdown', 'click']) document.addEventListener(type, event => {
    if (event.target.closest?.('[data-control=power-off-rig]')) releaseAll();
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
    const name = make('h3', 'perf-track-name', 'No track loaded'), artist = make('p', 'perf-artist', 'Open Music Library to load a track'); card.append(name, artist);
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
    const match = make('section', 'perf-match'); match.setAttribute('aria-label', `Deck ${number} beat matching`);
    const phaseTitle = make('span', 'perf-phase-title', 'GRID PHASE'), phaseValue = make('span', 'perf-phase-value');
    const phase = make('div', 'perf-phase'); phase.setAttribute('role', 'meter'); phase.setAttribute('aria-label', `Deck ${number} phase against tempo master`);
    phase.setAttribute('aria-valuemin', '-0.5'); phase.setAttribute('aria-valuemax', '0.5');
    const phaseMarker = make('span', 'perf-phase-marker'); phaseMarker.setAttribute('aria-hidden', 'true'); phase.append(phaseMarker);
    const phaseHint = make('span', 'perf-phase-hint'); match.append(phaseTitle, phaseValue, phase, phaseHint);
    const nudge = new NudgeHold(deck, () => opened && !workspace.hidden && !cold() && !document.hidden && app.engine.ctx?.state === 'running'); nudges.set(id, nudge);
    const nudgeButtons = make('div', 'perf-nudges');
    for (const [direction, label] of [[-1, 'NUDGE −'], [1, 'NUDGE +']]) {
      const b = held(label, () => nudge.begin(direction), () => nudge.end(direction), 'perf-nudge');
      b.setAttribute('aria-label', `Deck ${number} nudge ${direction < 0 ? 'slower' : 'faster'}`); b.title = 'Hold for a temporary jog bend; releases Beat Sync. Release to return to the tempo fader rate.'; b.dataset.nudge = direction; nudgeButtons.append(b);
    }
    const jump = make('div', 'perf-beat-jump'), jumpLabel = make('label', '', 'BEAT JUMP'), jumpSize = make('select');
    jumpSize.setAttribute('aria-label', `Deck ${number} beat jump size`);
    for (const size of [.5, 1, 2, 4, 8, 16, 32, 64]) jumpSize.append(new Option(`${size} beats`, size));
    jumpSize.addEventListener('change', () => { if (!cold()) deck.setBeatJumpSize(Number(jumpSize.value)); }); jumpLabel.append(jumpSize); jump.append(jumpLabel);
    for (const [direction, label] of [[-1, '◀ JUMP'], [1, 'JUMP ▶']]) {
      const b = action(label, () => { if (!cold()) { nudge.stop(); deck.beatJump(direction); } });
      b.setAttribute('aria-label', `Deck ${number} beat jump ${direction < 0 ? 'backward' : 'forward'}`); b.dataset.jump = direction; jump.append(b);
    }
    match.append(nudgeButtons, jump);
    const matching = make('details', 'perf-deck-tools'); matching.dataset.tool = 'match';
    const matchSummary = make('summary', '', 'BEAT MATCH & JUMP'); matchSummary.setAttribute('aria-label', `Deck ${number} beat matching`); matching.append(matchSummary, match); controls.append(matching);
    const cueTools = make('details', 'perf-deck-tools'); cueTools.dataset.tool = 'cues';
    const cueSummary = make('summary'), cueTitle = make('span', '', 'HOT CUES & LOOPS'), cueStatus = make('span', 'perf-tool-status');
    cueSummary.setAttribute('aria-label', `Deck ${number} hot cues and loops`); cueSummary.append(cueTitle, cueStatus); cueTools.append(cueSummary); controls.append(cueTools);
    for (const panel of [matching, cueTools]) panel.addEventListener('toggle', () => { if (!panel.open) { for (const release of [...releases]) release(); nudge.stop(); } });
    const pads = make('div', 'perf-hotcues'); pads.setAttribute('role', 'group'); pads.setAttribute('aria-label', `Deck ${number} hot cues`);
    const hotcues = Array.from({ length: 8 }, (_, i) => {
      const button = held(String.fromCharCode(65 + i), () => deck.hotCueDown(i), () => deck.hotCueUp());
      button.replaceChildren(make('span', 'perf-pad-letter', String.fromCharCode(65 + i)), make('span', 'perf-pad-name', 'Set cue'), make('span', 'perf-pad-type', 'EMPTY'));
      button.children[1].id = `perf-${id}-cue-${i}-name`; button.children[2].id = `perf-${id}-cue-${i}-type`;
      button.setAttribute('aria-describedby', `${button.children[1].id} ${button.children[2].id}`);
      button.setAttribute('aria-label', `Deck ${number} hot cue ${String.fromCharCode(65 + i)}`); pads.append(button); return button;
    }); cueTools.append(pads);
    const loops = make('div', 'perf-loops');
    for (const beats of [4, 8]) { const button = action(`${beats} BEAT LOOP`, () => { if (!cold()) deck.startAutoLoop(beats); }); button.dataset.beats = beats; loops.append(button); }
    const exit = action('EXIT LOOP', () => { if (!cold()) deck.reloop(); }); loops.append(exit); cueTools.append(loops);
    desk.append(card); decks.set(id, { deck, card, canvas, overview, waveName, name, artist, bpm, key, remaining, badge, play, sync, master, focus, tempo, hotcues, controls, exit, loops, phase, phaseValue, phaseMarker, phaseHint, nudgeButtons, jump, jumpSize, transport, matching, cueTools, cueStatus });
  }

  const mixer = make('section', 'perf-mixer'); mixer.setAttribute('aria-label', 'Performance mixer');
  mixer.append(make('h3', '', 'MIXER')); const masterReadout = make('div', 'perf-master-readout');
  const meters = make('div', 'perf-stereo-meter'); const meterBars = ['L', 'R'].map(side => {
    const meter = make('meter'); meter.min = 0; meter.max = 1; meter.low = .8; meter.high = .95; meter.optimum = .65; meter.value = 0; meter.setAttribute('aria-label', `Master ${side} level`); meters.append(meter); return meter;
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
  range(mixerControls, 'Crossfader', -1, 1, .01, () => app.rig.mixer.crossfader, v => app.rig.mixer.setCrossfader(v));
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
  fxBank = new PerformanceFxBank(fx, app.rig.decks, session.settings.fxPads);
  const bank = make('section', 'perf-fx-bank'); bank.setAttribute('aria-label', 'Performance FX bank');
  const bankHead = make('div', 'perf-fx-bank-head');
  bankHead.append(make('h3', '', 'PERFORMANCE FX'), action('RESET FX', () => fxBank.reset()));
  const bankStatus = make('p', 'perf-fx-status'); bankStatus.setAttribute('role', 'status');
  bank.append(bankHead, make('p', 'perf-fx-hint', 'One shared Beat FX slot. Pads replace its effect. Release stops HOLD; tap LATCH again to stop. RESET turns Beat FX off; existing tails may decay.'), bankStatus);
  const padGrid = make('div', 'perf-fx-pads'); bank.append(padGrid);
  const bankPads = [];
  fxBank.pads.forEach((pad, index) => {
    const card = make('div', 'perf-fx-card');
    const button = held(pad.name, () => fxBank.start(index), () => fxBank.release(index), 'perf-fx-pad');
    button.dataset.fxPad = index;
    const caption = make('span', 'perf-fx-caption');
    const editor = make('details'); editor.append(make('summary', '', `Edit pad ${index + 1}`));
    const save = () => { fxBank.stopOwned(); session.update({ fxPads: fxBank.pads.map(p => ({ ...p })) }); };
    const nameWrap = make('label', '', 'Pad name'), name = make('input'); name.value = pad.name; name.maxLength = 32;
    name.setAttribute('aria-label', `FX pad ${index + 1} name`);
    name.addEventListener('change', () => { save(); pad.name = name.value.trim() || `Pad ${index + 1}`; name.value = pad.name; save(); });
    nameWrap.append(name); editor.append(nameWrap);
    const choice = (label, values, value, change) => {
      const wrap = make('label', '', label), input = make('select'); input.setAttribute('aria-label', `FX pad ${index + 1} ${label}`);
      for (const [id, title] of values) input.append(new Option(title, id)); input.value = value;
      input.addEventListener('change', () => { fxBank.stopOwned(); change(input.value); save(); }); wrap.append(input); editor.append(wrap); return input;
    };
    const beatChoice = () => BEAT_FX_BEATS[pad.type].map(v => [String(v), String(v)]);
    let beatInput;
    choice('effect', BEAT_FX_TYPES.map(v => [v,v]), pad.type, v => {
      pad.type = v; pad.beat = BEAT_FX_BEATS[v][0];
      beatInput.replaceChildren(...beatChoice().map(([id, title]) => new Option(title, id))); beatInput.value = String(pad.beat);
    });
    if (!BEAT_FX_BEATS[pad.type].includes(pad.beat)) pad.beat = BEAT_FX_BEATS[pad.type][0];
    beatInput = choice('beat / size', beatChoice(), String(pad.beat), v => { pad.beat = Number(v); });
    choice('target', [['A','Deck 1'],['B','Deck 2'],['MASTER','Master']], pad.target, v => { pad.target = v; });
    choice('mode', [['hold','Hold'],['latch','Latch']], pad.mode, v => { pad.mode = v; });
    const amountWrap = make('label', '', 'Amount'), amount = make('input'); amount.type = 'range'; amount.min = 0; amount.max = 1; amount.step = .01; amount.value = pad.amount;
    amount.setAttribute('aria-label', `FX pad ${index + 1} amount`);
    amount.addEventListener('input', () => { fxBank.stopOwned(); pad.amount = Number(amount.value); save(); }); amountWrap.append(amount); editor.append(amountWrap);
    card.append(button, caption, editor); padGrid.append(card); bankPads.push({ button, caption, pad, editor });
  });


  const library = make('section', 'perf-library'); library.setAttribute('aria-label', 'Performance track browser');
  const libraryHeader = make('div', 'perf-library-header'); libraryHeader.append(make('h3', '', 'YOUR TRACKS'));
  const search = make('input', 'perf-search'); search.type = 'search'; search.placeholder = 'Search title or artist'; search.setAttribute('aria-label', 'Search performance tracks');
  const pick = make('input'); pick.type = 'file'; pick.multiple = true; pick.accept = 'audio/*,.mp3,.wav,.flac,.m4a,.aac,.ogg,.opus,.aif,.aiff'; pick.hidden = true; pick.setAttribute('aria-label', 'Add performance tracks');
  const add = action('＋ ADD MUSIC', () => pick.click());
  const shortcuts = make('div', 'perf-library-shortcuts');
  for (const [label, selector] of [['PREP LIBRARY', '[data-control="prep-library"]'], ['MY MUSIC', '[data-control="cloud-music"]'], ['HEADPHONE SETUP', '[data-control="cue-setup"]']]) shortcuts.append(action(label, () => {
    if (label === 'HEADPHONE SETUP') preview.stop();
    sources.open = false;
    // The shortcut itself is folded before the native dialog opens. Remember
    // the visible disclosure so closing the dialog preserves keyboard context.
    sources.querySelector('summary').focus({ preventScroll: true });
    document.querySelector(selector)?.click();
  }));
  libraryHeader.append(search, add); const list = make('div', 'perf-track-list');
  library.append(libraryHeader, shortcuts, pick, note, list); root.append(library);
  const fxPanel = make('details', 'perf-tool-panel'); fxPanel.dataset.tool = 'fx';
  const fxSummary = make('summary'); fxSummary.setAttribute('aria-label', 'Performance effects'); fxSummary.append(make('span', '', 'EFFECTS'), make('span', 'perf-panel-description', 'Four performance pads · Beat FX')); fxPanel.append(fxSummary, bank, effects);
  const momentsPanel = make('details', 'perf-tool-panel'); momentsPanel.dataset.tool = 'moments';
  const momentsSummary = make('summary'); momentsSummary.setAttribute('aria-label', 'Mix Moments'); momentsSummary.append(make('span', '', 'MIX MOMENTS'), make('span', 'perf-panel-description', 'Save and export the last 30 seconds')); momentsPanel.append(momentsSummary, moments.root);
  fxPanel.addEventListener('toggle', () => { if (!fxPanel.open) releaseAll(); });
  momentsPanel.addEventListener('toggle', () => { if (!momentsPanel.open) moments.leave(); });
  const jumps = make('nav', 'perf-jumps'); jumps.setAttribute('aria-label', 'Performance sections');
  for (const [label, target] of [['DECK 1', decks.get('A').card], ['MIXER', mixer], ['DECK 2', decks.get('B').card], ['FX', fxPanel], ['MOMENTS', momentsPanel], ['TRACKS', library]]) {
    const button = action(label, () => {
      setLibraryOpen(label === 'TRACKS');
      if (label === 'TRACKS') search.focus({ preventScroll: true });
      else { if (target.matches('details')) target.open = true; target.scrollIntoView({ block: 'start' }); }
    });
    button.setAttribute('aria-label', `Jump to ${label}`); jumps.append(button);
  }
  const workspaceHeader = make('div', 'perf-workspace-header'); workspaceHeader.append(heading, jumps);
  // Independent scroll regions keep browsing from pushing playback controls out
  // of reach. The drawer is a region, not a modal, so transport stays interactive.
  const workspace = make('div', 'perf-workspace-scroll');
  workspace.append(workspaceHeader, workspaceNotice, waves, desk, fxPanel, momentsPanel); root.prepend(workspace);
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
  const quickFader = range(quick, 'Quick crossfader', -1, 1, .01, () => app.rig.mixer.crossfader, value => app.rig.mixer.setCrossfader(value));
  quickFader.previousElementSibling.firstChild.nodeValue = 'CROSSFADER';
  root.insertBefore(quick, library);
  const dockHead = make('div', 'perf-library-dock-head'), count = make('span', 'perf-library-count');
  dockHead.append(libraryHeader.querySelector('h3'), count);
  const sources = make('details', 'perf-library-sources'); sources.append(make('summary', '', 'SOURCES'), shortcuts); dockHead.append(moments.dockButton, sources);
  moments.setReveal(() => { setLibraryOpen(false); momentsPanel.open = true; momentsPanel.scrollIntoView({ block: 'start' }); });
  const dockToggle = action('COLLAPSE', () => setLibraryOpen(!libraryOpen)); dockToggle.setAttribute('aria-label', 'Toggle performance library'); dockToggle.setAttribute('aria-controls', 'perf-library-content'); dockHead.append(dockToggle);
  const previewMessage = make('p', 'perf-preview-message'); previewMessage.setAttribute('role', 'status'); previewMessage.hidden = true;
  const stopPreview = action('STOP PREVIEW', () => preview.stop('Preview stopped.')); stopPreview.setAttribute('aria-label', 'Stop headphone preview'); stopPreview.hidden = true; libraryHeader.append(stopPreview);
  const libraryContent = make('div', 'perf-library-content'); libraryContent.id = 'perf-library-content';
  const tools = make('div', 'perf-set-tools');
  const tracksTab = action('TRACKS', () => changeTab('tracks'));
  const planTab=action('PLAN SET',()=>changeTab('plan'));planTab.setAttribute('aria-label','Open smart set planner');
  const queueTab = action('UP NEXT · 0', () => changeTab('queue')); queueTab.setAttribute('aria-label', 'Show Up Next queue');
  const filters = make('details', 'perf-set-filters'); filters.append(make('summary', '', 'FILTERS'));
  const filterFields = make('div', 'perf-filter-fields');
  const filterInput = (label, type = 'number') => {
    const wrap = make('label', '', label), input = make('input'); input.type = type; input.setAttribute('aria-label', label); wrap.append(input); filterFields.append(wrap); return input;
  };
  const minBpm = filterInput('Minimum set BPM'), maxBpm = filterInput('Maximum set BPM');
  for (const input of [minBpm, maxBpm]) { input.min = 20; input.max = 300; input.step = .1; input.placeholder = 'Any'; }
  const selectFilter = (label, options) => {
    const wrap = make('label', '', label), input = make('select'); input.setAttribute('aria-label', label);
    for (const [name, value] of options) input.append(new Option(name, value)); wrap.append(input); filterFields.append(wrap); return input;
  };
  const keys = [['All keys', '']];
  for (let pc = 0; pc < 12; pc++) for (const minor of [false, true]) { const k = keyLabel(pc, minor); keys.push([`${k.key} · ${k.keyName}`, k.key]); }
  const keyFilter = selectFilter('Set key', keys), sortFilter = selectFilter('Sort set tracks', ['Added', 'Title', 'BPM', 'Key'].map(value => [value, value]));
  filterFields.append(action('RESET FILTERS', () => { search.value = minBpm.value = maxBpm.value = keyFilter.value = ''; sortFilter.value = 'Added'; updateFilters(); }));
  filterFields.append(action('DONE', () => { filters.open = false; filters.querySelector('summary').focus(); }));
  filters.append(filterFields); tools.append(tracksTab, queueTab, planTab, filters);
  const previewScrub = make('label', 'perf-preview-scrub'); previewScrub.hidden = true;
  const previewTime = make('span', '', 'CUE PREVIEW'), previewCanvas = make('canvas'); previewCanvas.setAttribute('aria-hidden', 'true');
  const scrub = make('input'); scrub.type = 'range'; scrub.min = 0; scrub.step = .1; scrub.setAttribute('aria-label', 'Headphone preview position');
  scrub.addEventListener('input', () => preview.seek(Number(scrub.value)));
  previewScrub.append(previewTime, previewCanvas, scrub);
  libraryContent.append(libraryHeader, tools, previewMessage, previewScrub, pick, note, list); library.append(dockHead, libraryContent);
  search.value = session.settings.query; minBpm.value = session.settings.min; maxBpm.value = session.settings.max;
  keyFilter.value = session.settings.key; sortFilter.value = session.settings.sort;
  let compact = matchMedia('(max-width:1000px), (max-height:600px)').matches;
  const dockSetting = () => compact ? 'dockCompact' : 'dockWide';
  let libraryOpen = session.settings[dockSetting()] ?? false;
  function changeTab(tab) { if(tab!=='plan')planner.stop();session.update({ tab }); filters.open = false; librarySignature = ''; renderLibrary(); }
  function updateFilters() {
    session.update({ query: search.value, min: minBpm.value, max: maxBpm.value, key: keyFilter.value, sort: sortFilter.value });
    librarySignature = ''; renderLibrary();
  }
  for (const input of [search, minBpm, maxBpm, keyFilter, sortFilter]) input.addEventListener('input', updateFilters);
  function setLibraryOpen(open) {
    libraryOpen = !!open;if(!libraryOpen)planner.stop(); libraryContent.hidden = !libraryOpen;
    workspaceNotice.hidden = true;
    workspace.hidden = compact && libraryOpen;
    if (workspace.hidden) { releaseAll(); moments.leave(); }
    root.classList.toggle('perf-library-open', libraryOpen); root.classList.toggle('perf-compact', compact);
    document.body.classList.toggle('performance-browsing', opened && compact && libraryOpen);
    dockToggle.setAttribute('aria-expanded', String(libraryOpen)); text(dockToggle, libraryOpen ? 'COLLAPSE' : 'OPEN LIBRARY');
    session.update({ [dockSetting()]: libraryOpen });
    if (!libraryOpen) { sources.open = false; filters.open = false; preview.stop(); }
    updateQuickControls();
  }
  // Keep a transport while browsing or scrolling, but avoid duplicating the
  // two main transports when the full desktop mixing desk is already visible.
  function updateQuickControls() {
    const bounds = workspace.getBoundingClientRect();
    const transportsVisible = [...decks.values()].every(({ transport }) => {
      const box = transport.getBoundingClientRect();
      return box.height > 0 && box.top >= bounds.top && box.bottom <= bounds.bottom;
    });
    // Do not remove a focused control during a keyboard interaction.
    quick.hidden = !compact && !libraryOpen && transportsVisible && !quick.contains(document.activeElement);
  }
  workspace.addEventListener('scroll', updateQuickControls, { passive: true });
  quick.addEventListener('focusout', () => requestAnimationFrame(updateQuickControls));
  const transportObserver = new IntersectionObserver(updateQuickControls, { root: workspace, threshold: [0, 1] });
  for (const { transport } of decks.values()) transportObserver.observe(transport);
  async function refreshPrepared() {
    if (preparedRefreshing || document.querySelector('.prep-library')) return;
    preparedRefreshing = true;
    try { await preparations.open(); preparedReady = true; if (opened) renderLibrary(); }
    catch { say('Prepared tracks could not be read. Your session tracks are still available.'); }
    finally { preparedRefreshing = false; }
  }
  // Wait for the dialog's own close handler to remove it before reading edits.
  document.addEventListener('close', event => { if (event.target.matches?.('.prep-library')) setTimeout(refreshPrepared, 0); }, true);
  function renderPreview() {
    const state = preview.state, active = ['loading', 'playing'].includes(state.status);
    library.classList.toggle('has-preview-status', !!state.message);
    stopPreview.hidden = !active; previewMessage.hidden = !state.message;
    text(previewMessage, state.message); previewMessage.dataset.status = state.status;
    previewScrub.hidden = state.status !== 'playing';
    renderScrub();
    for (const button of list.querySelectorAll('[data-preview]')) {
      const selected = active && button.dataset.preview === state.id;
      text(button, selected ? state.status === 'loading' ? 'CANCEL' : 'STOP' : 'PREVIEW');
      button.setAttribute('aria-pressed', String(selected));
    }
  }
  function renderScrub() {
    if (preview.state.status !== 'playing') return;
    const position = preview.position, duration = preview.duration;
    scrub.max = duration; if (document.activeElement !== scrub) scrub.value = position;
    scrub.setAttribute('aria-valuetext', `${clock(position)} of ${clock(duration)}`);
    text(previewTime, `CUE · ${clock(position)} / ${clock(duration)}`);
    const width = previewCanvas.width = Math.max(1, Math.round(previewCanvas.clientWidth)), height = previewCanvas.height = 24;
    const ctx = previewCanvas.getContext('2d'), wave = preview.cache?.wave;
    ctx.fillStyle = '#091522'; ctx.fillRect(0, 0, width, height); ctx.fillStyle = '#69d7bd';
    for (let i = 0; i < (wave?.length || 0); i++) { const h = Math.max(1, wave[i] * 22); ctx.fillRect(i / wave.length * width, (height - h) / 2, Math.max(1, width / wave.length), h); }
    ctx.fillStyle = '#fff'; ctx.fillRect(position / duration * width, 0, 2, height);
  }
  async function audition(item) {
    if (preview.state.id === item.rowId && ['loading', 'playing'].includes(preview.state.status)) { preview.stop('Preview stopped.'); return; }
    await preview.play({ id: item.rowId, name: meta(item), fileFor: () => fileFor(item) });
  }
  const meta = item => `${item.title || item.name || 'Untitled'}${item.artist ? ' · ' + item.artist : ''}`;
  const fileFor = item => item.file || (item.record ? preparations.file(item.record) : item.sourceDeck ? app.touchPreview.fileFor(app.rig.deck(item.sourceDeck), item) : null);
  const available = item => !!(item.file || item.record || item.sourceDeck);
  const planner=createSetPlanner({session,getDeck:plannerDeck,available,analyse:async item=>{const epoch=++analysisEpoch;const file=await fileFor(item);if(epoch!==analysisEpoch)throw Error('Planning analysis cancelled.');if(!file)throw Error('Reconnect the original audio first.');return plannerAnalyser.analyse(file);},cancelAnalysis:()=>{analysisEpoch++;plannerAnalyser.cancel();},onChange:()=>{librarySignature='';renderLibrary();},onPreview:audition,previewAllowed:()=>!cold()});
  libraryContent.insertBefore(planner.root,list);
  function plannerDeck(id){const deck=app.rig.deck(id);if(!deck?.loaded)return null;const file=app.deckFiles.get(id),rowId=deck.track.performanceEntryId||deck.track.preparedTrackId||(file?fileIdentity(file,deck.track.name):null);const row=entries().find(r=>r.rowId===rowId);if(!row)return null;return {...row,bpm:deck.grid.bpm,key:deck.track.key||row.key,duration:deck.track.duration,offset:deck.grid.offset,position:deck.position,effectiveBpm:deck.bpm,pitchWarning:Math.abs(deck.tempo.keyShift)>.01||!deck.tempo.masterTempo&&Math.abs(deck.rate-1)>.001};}
  const entries = () => {
    const out = [...new Map(files.map(file => {
      const rowId = fileIdentity(file);
      return [rowId,{ ...session.catalog.find(row => row.rowId === rowId), rowId, name: file.name,fileName:file.name, file, bytes: file.size, modified: file.lastModified }];
    })).values()];
    const seen = new Set(out.map(row => row.rowId));
    for (const deck of app.rig.decks) for (const entry of deck.media.entries) {
      const file = app.fileSources.get(`${deck.id}:${entry.id}`);
      const loaded = deck.loadedEntry?.id === entry.id ? deck.track : null;
      if (file && loaded?.preparedTrackId) fileIds.set(file, loaded.preparedTrackId);
      const rowId = file ? fileIdentity(file,entry.name) : loaded?.preparedTrackId || `${deck.id}:${entry.id}`;
      const tags = loaded ? { bpm: loaded.gridDetected ? loaded.bpm : null, key: loaded.key, keyName: loaded.keyName,duration:loaded.duration,offset:loaded.gridOffset||0,tempoConfidence:loaded.gridConfidence,keyConfidence:loaded.keyConfidence } : {};
      if (seen.has(rowId)) { Object.assign(out.find(row => row.rowId === rowId), tags); continue; }
      seen.add(rowId); out.push({ ...entry, ...tags, rowId,fileName:file?.name||'', sourceDeck: deck.id, bytes: file?.size, modified: file?.lastModified });
    }
    const saved = preparedReady ? preparations.records : [];
    for (const record of saved) {
      const rowId = record.id;
      // Prefer the prepared metadata when its audio is already listed by a deck.
      const existing = out.find(row => row.rowId === rowId);
      const row = { ...record, rowId, preparedId: record.id, record };
      if (existing) Object.assign(existing, row); else { out.push(row); seen.add(rowId); }
    }
    for (const recalled of session.catalog) if (!seen.has(recalled.rowId)) out.push({ ...recalled });
    const remembered=new Map(session.catalog.map(r=>[r.rowId,r]));for(const row of out){const saved=remembered.get(row.rowId);if(saved){row.plan=saved.plan;row.planningAnalysis=saved.planningAnalysis;}}
    return out;
  };
  async function load(item, id) {
    if (loading) return;
    const deck = app.rig.deck(id), panel = app.deckPanels.get(id);
    if (cold()) { say('Press MASTER ON before loading music.'); return; }
    if (deck.loadLockRefuses()) { say(`Deck ${id === 'A' ? 1 : 2}: LOAD LOCK while playing. Pause the deck first.`); return; }
    if (!available(item)) { say('Reconnect audio with ADD MUSIC using the original file. Prepared tracks can be reimported through PREP LIBRARY.'); return; }
    if (item.record?.performance) { try { performanceData(item.record.performance, item.record.duration); } catch (error) { say(error.message); return; } }
    preview.stop();
    loading = true; renderLibrary(); say(`Loading ${meta(item)}…`);
    try {
      // Owned File handles may be used on either deck. Media rows go through the
      // existing loader so rekordbox metadata, lock checks and cues are retained.
      const previousTrack = deck.track;
      const sourceFile = item.record ? await fileFor(item) : item.file || app.fileSources.get(`${item.sourceDeck}:${item.id}`);
      // A file read may yield. Recheck power/load lock before invoking the loader.
      if (cold() || deck.loadLockRefuses()) throw Error('Load canceled: power or deck load lock changed.');
      let result;
      if (sourceFile) result = await app.loadFile(id, sourceFile);
      else {
        const target = deck.media.entries.find(entry => entry.id === item.id && item.sourceDeck === id) || deck.media.entries.find(entry => item.rb && entry.rb === item.rb) || deck.media.entries.find(entry => meta(entry) === meta(item));
        if (!target) throw Error('This track is only available on its source deck. Add its audio file to load it on either deck.');
        if (panel.loadRefused(target)) throw Error('LOAD LOCK while playing.');
        result = deck.loadFromMedia(deck.media.indexOf(target.id)) || await panel.loadEntry(target);
      }
      if (result === false || !deck.loaded || (!result && deck.track === previousTrack)) throw Error(panel.loadLabel.textContent || 'Could not load this track.');
      if (sourceFile) { fileIds.set(sourceFile, item.rowId); connectedIds.add(item.rowId); }
      deck.track.performanceEntryId = item.rowId;
      if (item.record) {
        const r = item.record;
        if (r.bpm) { deck.setGridBpm(r.bpm); deck.grid.offset = r.offset; Object.assign(deck.track, { bpm: r.bpm, gridOffset: r.offset, gridConfidence: r.tempoConfidence, gridDetected: true }); }
        Object.assign(deck.track, { key: r.key, keyName: r.keyName, keySemitone: r.keySemitone, keyDetected: !!r.key, name: r.title, artist: r.artist, preparedTrackId: r.id });
        applyPerformance(deck, r);
      }
      session.remove(item.rowId);
      setFocus(id); say(`${meta(item)} loaded on Deck ${id === 'A' ? 1 : 2}.`);
    } catch (error) { say(error.message); }
    finally { loading = false; librarySignature = ''; renderLibrary(); }
  }
  function renderLibrary() {
    const rows = entries(), queued = session.settings.tab === 'queue',planned=session.settings.tab==='plan';
    const signature = JSON.stringify([session.settings, session.queue, loading, cold(), rows.map(row => [row.rowId, meta(row), row.bpm, row.key, available(row), row.record?.performance,row.plan,row.planningAnalysis,row.energy,row.duration,row.offset]), app.rig.decks.map(deck => deck.track?.performanceEntryId)]);
    text(count, `${rows.length} track${rows.length === 1 ? '' : 's'}`);
    text(queueTab, `UP NEXT · ${session.queue.length}`); tracksTab.setAttribute('aria-pressed', String(!queued&&!planned));planTab.setAttribute('aria-pressed',String(planned));planner.root.hidden=!planned;list.hidden=planned; queueTab.setAttribute('aria-pressed', String(queued));
    filters.hidden = queued||planned;
    if(planned){if(signature!==librarySignature){session.remember(rows);librarySignature=signature;}planner.render(rows);return;}
    if (signature === librarySignature) return; librarySignature = signature;
    session.remember(rows);
    if (session.warning) say(session.warning);
    list.replaceChildren();
    const filtered = queued ? session.queue.map(id => rows.find(row => row.rowId === id)).filter(Boolean) : filterSet(rows, session.settings);
    const activeFilter = session.settings.min || session.settings.max || session.settings.key;
    text(filters.querySelector('summary'), activeFilter ? 'FILTERS ●' : 'FILTERS');
    if (!filtered.length) list.append(make('p', 'perf-empty', queued ? 'Your queue is empty. Add tracks with ＋ NEXT.' : rows.length ? 'No tracks match these filters. Unknown BPM/key tracks appear when the corresponding filter is cleared.' : 'Add audio files, or open PREP LIBRARY / MY MUSIC to load saved tracks.'));
    for (const [index, item] of filtered.entries()) {
      const row = make('article', 'perf-track-row'), label = make('div', 'perf-track-info'); row.dataset.rowId = item.rowId;
      const loaded = app.rig.decks.filter(deck => deck.track?.performanceEntryId === item.rowId).map(deck => `DECK ${deck.id === 'A' ? 1 : 2}`);
      const cues = item.record?.performance?.slots?.filter(Boolean) || [];
      label.append(make('strong', '', `${queued ? index + 1 + '. ' : ''}${item.title || item.name || 'Untitled'}`), make('span', '', [item.artist || (item.record ? 'PREPARED' : 'LOCAL FILE'), item.bpm ? `${Number(item.bpm).toFixed(1)} BPM` : 'BPM —', item.key || 'KEY —', loaded.length ? 'LOADED ' + loaded.join(' / ') : '', !available(item) ? 'RECONNECT AUDIO' : '', cues.length ? `${cues.length} saved cues/loops` : ''].filter(Boolean).join(' · ')));
      if (cues.length) label.title = cues.map(cue => `${cue.name || 'Cue'} · ${clock(cue.at)}`).join(' / ');
      row.append(label);
      const auditionButton = action('PREVIEW', () => audition(item)); auditionButton.dataset.preview = item.rowId;
      auditionButton.setAttribute('aria-label', `Headphone preview ${meta(item)}`); auditionButton.title = 'Audition on headphone CUE; scrub through the waveform'; auditionButton.disabled = cold() || !available(item); row.append(auditionButton);
      for (const id of ['A', 'B']) { const b = action(`LOAD ${id === 'A' ? 1 : 2}`, () => load(item, id)); b.disabled = loading || cold() || !available(item); b.dataset.load = id; row.append(b); }
      if (!queued) {
        const isQueued = session.queue.includes(item.rowId);
        const b = action(isQueued ? '✓ NEXT' : '＋ NEXT', () => { session.enqueue(item.rowId); renderLibrary(); list.querySelector(`[data-row-id="${CSS.escape(item.rowId)}"] [data-preview]`)?.focus({ preventScroll: true }); }); b.dataset.enqueue = item.rowId; b.disabled = isQueued; b.setAttribute('aria-label', `Add ${meta(item)} to Up Next`); row.append(b);
      } else {
        const moves = make('div', 'perf-queue-actions');
        for (const [title, delta, glyph] of [['Move earlier', -1, '↑'], ['Move later', 1, '↓']]) {
          const b = action(glyph, () => { session.move(item.rowId, delta); renderLibrary(); const target = list.querySelector(`[data-row-id="${CSS.escape(item.rowId)}"]`); (target?.querySelector(`button[data-move="${delta}"]:not(:disabled)`) || target?.querySelector('[data-preview]'))?.focus({ preventScroll: true }); });
          b.setAttribute('aria-label', `${title}: ${meta(item)}`); b.dataset.move = delta; b.disabled = delta < 0 ? index === 0 : index === filtered.length - 1; moves.append(b);
        }
        const remove = action('REMOVE', () => { session.remove(item.rowId); renderLibrary(); queueTab.focus(); }); remove.setAttribute('aria-label', `Remove ${meta(item)} from Up Next`); moves.append(remove); row.append(moves);
      }
      list.append(row);
    }
    renderPreview();
  }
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
    if (compact !== nextCompact) { compact = nextCompact; setLibraryOpen(session.settings[dockSetting()] ?? false); }
    root.style.top = `${Math.ceil(document.querySelector('.app-header').getBoundingClientRect().bottom)}px`;
    const footer = document.querySelector('footer').getBoundingClientRect().height;
    const visibleBottom = globalThis.visualViewport ? visualViewport.offsetTop + visualViewport.height : innerHeight;
    root.style.bottom = `${Math.ceil(Math.max(footer, innerHeight - visibleBottom))}px`;
    updateQuickControls();
  }
  const observer = new ResizeObserver(resize); observer.observe(document.querySelector('.app-header')); observer.observe(document.querySelector('footer'));
  addEventListener('resize', resize);
  globalThis.visualViewport?.addEventListener('resize', resize);
  setLibraryOpen(libraryOpen);
  function show() {
    if (opened) return; opened = true; root.hidden = false; stage.inert = true; stage.setAttribute('aria-hidden', 'true');
    document.body.classList.add('performance-active'); markView(undefined); toggle.setAttribute('aria-pressed', 'true');
    fit.setActive(false);
    setLibraryOpen(libraryOpen);
    session.update({ view: 'performance' }); refreshPrepared();
    if(session.settings.boothFocus){root.classList.add('booth-focus');boothFocus.setAttribute('aria-pressed','true');setLibraryOpen(false);}
    resize(); renderLibrary(); render(performance.now(), true);
  }
  function hide() {
    if (!opened) return;planner.stop(); moments.leave(); releaseAll(); preview.stop('', true); opened = false; root.hidden = true; stage.inert = false; stage.removeAttribute('aria-hidden');
    sources.open = false; filters.open = false; session.update({ view: 'rig' });
    document.body.classList.remove('performance-browsing');
    document.body.classList.remove('performance-active'); toggle.setAttribute('aria-pressed', 'false'); app.mobile.show('all'); markView(null);
    fit.setActive(true);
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
      const pad = cuePadState(deck, i);
      ctx.fillStyle = pad.color; ctx.fillRect(x, 0, 2, height / 3); ctx.font = '10px system-ui';
      if (x < width - 12) ctx.fillText(`${String.fromCharCode(65 + i)} ${deck.cues.nameFor(i) || (pad.loop ? 'LOOP' : '')}`, x + 3, 12, Math.min(140, width - x - 6));
    }
    const head = xAt(deck.position); ctx.fillStyle = '#ffffff'; ctx.fillRect(head, 0, 2, height);
  }
  function render(now, force = false) {
    moments.tick(now);
    if (!opened || (!force && now - lastFrame < 32) || document.hidden) return; lastFrame = now;
    if (app.engine.ctx !== previewContext) {
      previewContext?.removeEventListener('statechange', stopOnSuspend);
      previewContext = app.engine.ctx; previewContext?.addEventListener('statechange', stopOnSuspend);
    }
    preview.tick(); renderScrub();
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
    if (isCold) fxBank.stopOwned();
    fxBank.tick();
    for (const { button, caption, pad } of bankPads) {
      text(button, pad.name); button.disabled = isCold;
      button.setAttribute('aria-pressed', String(fxBank.owner?.index === Number(button.dataset.fxPad)));
      text(caption, `${pad.type} · ${pad.target === 'MASTER' ? 'MASTER' : `DECK ${pad.target === 'A' ? 1 : 2} / ${fxBank.channel(pad.target)}`} · ${pad.mode.toUpperCase()} · ${Math.round(pad.amount * 100)}%`);
    }
    text(bankStatus, `${fx.active || fx.xpadTouched ? 'ON' : 'OFF'} · ${fx.type} → ${fx.channel === 'MASTER' ? 'MASTER' : fx.channel}${fxBank.owner ? ` · ${fxBank.pads[fxBank.owner.index].name}` : ' · shared mixer FX'}`);
    for (const binding of [fxType, fxChannel]) if (document.activeElement !== binding.input) binding.input.value = binding.read();
    const fractions = fx.fractions.map(String);
    if (JSON.stringify([...fxBeat.input.options].map(option => option.value)) !== JSON.stringify(fractions)) fxBeat.input.replaceChildren(...fractions.map(value => new Option(value, value)));
    if (document.activeElement !== fxBeat.input) fxBeat.input.value = fxBeat.read();
    fxToggle.setAttribute('aria-pressed', String(fx.active));
    for (const button of document.querySelectorAll('.view-switch [data-view][aria-pressed="true"]')) button.setAttribute('aria-pressed', 'false');
    for (const entry of decks.values()) {
      const { deck } = entry; entry.controls.inert = isCold;
      text(entry.name, deck.track?.name || 'No track loaded'); text(entry.artist, deck.track?.artist || 'Open Music Library to load a track'); text(entry.waveName, deck.track?.name || 'EMPTY');
      text(entry.bpm, deck.loaded ? deck.bpm.toFixed(2) : '—'); text(entry.key, deck.track?.key || '—'); text(entry.remaining, deck.loaded ? `−${clock(deck.remaining)}` : '—');
      text(entry.badge, isCold ? 'OFF' : deck.playing ? 'PLAYING' : deck.loaded ? 'READY' : 'EMPTY');
      text(entry.play, deck.playing ? 'PAUSE' : 'PLAY'); entry.play.setAttribute('aria-pressed', String(deck.playing)); entry.play.disabled = !deck.loaded;
      for (const [button, on] of [[entry.sync, deck.sync], [entry.master, deck.master], [entry.exit, deck.loops.active]]) button.setAttribute('aria-pressed', String(!!on));
      const focused = app.deckPanels.get(deck.id).root.classList.contains('focused'); entry.card.classList.toggle('is-focused', focused); entry.focus.setAttribute('aria-pressed', String(focused));
      renderPhase(entry, isCold);
      entry.nudgeButtons.querySelectorAll('button').forEach(button => {
        button.disabled = !deck.loaded || !deck.playing || deck.locked;
        button.setAttribute('aria-pressed', String(nudges.get(deck.id).direction === Number(button.dataset.nudge)));
      });
      entry.jump.inert = !deck.loaded || deck.locked;
      if (document.activeElement !== entry.jumpSize) entry.jumpSize.value = deck.beatJumpState.beats;
      for (const [i, button] of entry.hotcues.entries()) {
        const pad = cuePadState(deck, i); button.classList.toggle('is-set', pad.set); button.classList.toggle('is-loop-active', pad.active); button.disabled = !deck.loaded;
        button.style.setProperty('--cue-color', pad.color);
        text(button.children[1], pad.name); text(button.children[2], pad.set ? `${pad.active ? 'LOOP ON' : pad.loop ? 'LOOP' : 'CUE'} · ${clock(pad.at)}` : 'EMPTY');
        button.title = `${String.fromCharCode(65 + i)} · ${pad.name}${pad.set ? ' · ' + clock(pad.at) : ''}`;
      }
      const cueCount = deck.cues.values.filter(cue => cue !== null).length;
      text(entry.cueStatus, deck.loops.active ? 'LOOP ON' : cueCount ? `${cueCount} SAVED` : '');
      entry.cueTools.classList.toggle('has-active-loop', deck.loops.active);
      const loopBeats = deck.loops.lengthSeconds / deck.grid.beatSeconds;
      for (const button of entry.loops.querySelectorAll('[data-beats]')) button.setAttribute('aria-pressed', String(deck.loops.active && Math.abs(Number(button.dataset.beats) - loopBeats) < .001));
      paintWave(entry.canvas, deck); paintWave(entry.overview, deck, true);
    }
    for (const b of bindings) {
      const value = b.read(); if (document.activeElement !== b.input && Number(b.input.value) !== value) b.input.value = value;
      text(b.output, b.format ? b.format() : `${Number(value).toFixed(b.suffix ? 1 : 2)}${b.suffix}`);
    }
    for (const { cue, channel } of cueButtons) cue.setAttribute('aria-pressed', String(channel().cueA));
    for (const [i, side] of ['left', 'right'].entries()) {
      const rms = isCold || app.engine.ctx?.state !== 'running' ? 0 : mixer.masterMeter?.[side] || 0;
      meterBars[i].value = meterLevel(rms);
      meterBars[i].setAttribute('aria-valuetext', rms > 0 ? `${(20 * Math.log10(rms)).toFixed(1)} dBFS` : 'Silence');
    }
    text(peak, mixer.peakHold && !isCold ? 'LIMITER ACTIVE' : 'MASTER'); peak.classList.toggle('is-peak', !!mixer.peakHold && !isCold);
    if (isCold) releaseAll();
    if (force || now - lastLibraryFrame > 500) { lastLibraryFrame = now; renderLibrary(); }
  }
  function renderPhase(entry, isCold) {
    const reading = phaseReading(app.rig, entry.deck, app.samplerRack?.master), { state, beats, estimated, ms } = reading;
    const ref = reading.reference === 'DJS' ? 'SAMPLER' : `DECK ${reading.reference === 'B' ? 2 : 1}`;
    let label = isCold ? 'MASTER OFF' : state === 'unavailable' ? 'LOAD BOTH DECKS' : state === 'reference' ? `REFERENCE · ${ref}` : state === 'paused' ? `PAUSED · vs ${ref}` : state === 'aligned' ? `GRID ALIGNED · ${ref}` : `${Math.abs(beats).toFixed(2)} BEAT ${state.toUpperCase()} · ${ref}`;
    if (!isCold && estimated && state !== 'unavailable') label = `${label} · ESTIMATED`;
    text(entry.phaseValue, label); entry.phase.dataset.state = isCold ? 'unavailable' : state; entry.phase.dataset.estimated = String(estimated);
    const unavailable = isCold || beats === null;
    entry.phase.setAttribute('aria-disabled', String(unavailable)); entry.phase.setAttribute('aria-valuenow', String(unavailable ? 0 : beats)); entry.phase.setAttribute('aria-valuetext', label);
    entry.phaseMarker.hidden = unavailable; entry.phaseMarker.style.left = `${(beats ?? 0) * 100 + 50}%`;
    text(entry.phaseHint, unavailable ? 'Load a beatgrid and a tempo reference.' : `${state === 'reference' ? 'Tempo reference' : `${Math.abs(ms).toFixed(0)} ms grid offset`} · ${estimated ? 'Check beatgrids by ear' : 'Compare the beats, then nudge'} · Nudge releases SYNC`);
  }
  function updateHeld() {
    for (const nudge of nudges.values()) nudge.tick();
  }
  function prepareRestore(){planner.stop();preview.stop('',true);moments.leave();releaseAll();}
  function restoreSet(value,reconnected=[],bindings=[]){
    planner.reset();preview.stop('',true);moments.leave();session.restore(value);fileIds=new WeakMap();connectedIds.clear();files=[...new Set([...files,...reconnected])];
    for(const {file,rowId} of bindings)if(file&&rowId){fileIds.set(file,rowId);connectedIds.add(rowId);}
    cleanFxPads(session.settings.fxPads).forEach((next,i)=>{const {pad,editor}=bankPads[i];Object.assign(pad,next);for(const [label,value] of Object.entries({name:pad.name,effect:pad.type,target:pad.target,mode:pad.mode,amount:pad.amount})){editor.querySelector(`[aria-label="FX pad ${i+1} ${label}"]`).value=value;}const beat=editor.querySelector('select[aria-label$="beat / size"]');beat.replaceChildren(...BEAT_FX_BEATS[pad.type].map(v=>new Option(String(v),String(v))));beat.value=String(pad.beat);});
    moments.setBrand(session.settings.momentBrand);
    search.value=session.settings.query;minBpm.value=session.settings.min;maxBpm.value=session.settings.max;keyFilter.value=session.settings.key;sortFilter.value=session.settings.sort;
    const focused=!!session.settings.boothFocus;root.classList.toggle('booth-focus',focused);boothFocus.setAttribute('aria-pressed',String(focused));librarySignature='';setLibraryOpen(focused?false:(session.settings[dockSetting()]??false));renderLibrary();
  }
  if (session.settings.view === 'performance') queueMicrotask(show);
  return { show, hide, render, updateHeld, preview, moments, session,prepareRestore,restoreSet,knownFiles(){return [...new Set([...files,...app.deckFiles.values(),...app.fileSources.values()])];},identityFor:fileIdentity,captureSet(){session.remember(entries());return session.snapshot();}, setLibraryOpen, get libraryOpen() { return libraryOpen; }, get opened() { return opened; } };
}
