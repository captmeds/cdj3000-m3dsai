// Copyright (c) 2026 M3DS AI. All rights reserved. See LICENSE.
import {restoreDialogFocus} from './dialog-focus.js';

/**
 * Phones. Upright, the screen shows one unit at a time (Deck 1 | Mixer | FX | RMX | Deck 2),
 * picked from a segmented bar at the bottom or with a horizontal swipe over the
 * metal; on its side the whole rig is scaled to fit (src/ui/fit.js). A TRACKS sheet
 * lists the browse list (files, demos and the rekordbox collection) with a
 * "Load to Deck 1 / Deck 2" pair on every row, so loading never depends on reaching
 * the small browse screen.
 */
export const MOBILE_ORDER = ['booth', 'A', 'mixer', 'efx', 'rmx', 'B', 'djs', 'ignite'];
const ORDER = MOBILE_ORDER;
const CONTROL = 'button, input, select, textarea, canvas, .knob-dial, .rotary-dial, .slider, .x-pad, .hw, [data-control]';

export function isPhonePortrait() {
  return window.innerHeight > window.innerWidth && window.innerWidth <= 760;
}

export function attachMobile({ rig, deckPanels, fit, viewPart, setFocus, order = MOBILE_ORDER }) {
  let current = 'all';
  const show = (name) => {
    current = name;
    if(name !== 'all' && !order.includes(name))return;
    if (name === 'A' || name === 'B') setFocus(name);
    fit.showView(viewPart(name));
  };
  function apply() {
    const portrait = isPhonePortrait();
    // The support footer is fixed to the bottom edge; the phone's unit bar sits above it.
    const foot = document.querySelector('.m3-credit');
    document.documentElement.style.setProperty('--foot-h', `${portrait && foot ? foot.offsetHeight : 0}px`);
    document.body.classList.toggle('phone-portrait', portrait);
    if (portrait) requestAnimationFrame(() => show(current));
  }
  for (const type of ['resize', 'orientationchange']) window.addEventListener(type, apply);
  for (const button of document.querySelectorAll('.view-switch [data-view]')) {
    button.addEventListener('click', () => { if (button.dataset.view === 'all' || order.includes(button.dataset.view)) current = button.dataset.view; });
  }

  // Swipe between units: one finger, mostly horizontal, quick, not on a control.
  const stage = document.getElementById('stage');
  let start = null;
  stage.addEventListener('touchstart', (e) => {
    start = e.touches.length === 1 && !e.target.closest(CONTROL)
      ? { x: e.touches[0].clientX, y: e.touches[0].clientY, t: performance.now() } : null;
  }, { passive: true });
  stage.addEventListener('touchend', (e) => {
    if (!start || !isPhonePortrait()) return;
    const t = e.changedTouches[0];
    const dx = t.clientX - start.x; const dy = t.clientY - start.y;
    const quick = performance.now() - start.t < 600;
    start = null;
    if (!quick || Math.abs(dx) < 60 || Math.abs(dx) < Math.abs(dy) * 1.5) return;
    const i = order.indexOf(current);
    const next = order[Math.max(0, Math.min(order.length - 1, i + (dx < 0 ? 1 : -1)))];
    if (next !== current) show(next);
  }, { passive: true });

  // The TRACKS sheet.
  const toggle = document.getElementById('tracks-toggle');
  const sheet = document.getElementById('tracks-sheet');
  const closeButton = sheet.querySelector('.tracks-close');
  const list = sheet.querySelector('.tracks-list');
  const label = (e) => `${e.name || e.title || 'Untitled'}${e.artist ? ' — ' + e.artist : ''}`;
  const twin = (deck, entry) => deck.media.entries.find((e) => (entry.rb && e.rb === entry.rb) || (label(e) === label(entry))) || null;
  async function loadTo(id, entry) {
    const deck = rig.deck(id);
    const panel = deckPanels.get(id);
    const target = twin(deck, entry);
    if (!target || !panel) {
      status('This track is unavailable on the selected deck.');
      return false;
    }
    try {
      if (!await panel.loadEntry(target)) {
        status(panel.message || 'Could not load this track.');
        return false;
      }
    } catch (error) {
      status(error.message || 'Could not load this track.');
      return false;
    }
    status(`Loaded to Deck ${id === 'A' ? 1 : 2}: ${label(target)}`);
    close();
    if (isPhonePortrait()) show(id);
    return true;
  }
  const statusEl = sheet.querySelector('.tracks-status');
  const status = (text) => { statusEl.textContent = text; };
  function render() {
    list.textContent = '';
    const entries = rig.deck('A').media.entries;
    if (!entries.length) { list.textContent = 'No tracks yet: add files on a deck or import rekordbox XML.'; return; }
    for (const entry of entries) {
      const row = document.createElement('li');
      const name = document.createElement('span');
      name.className = 'tracks-name';
      name.textContent = label(entry) + (entry.bpm ? `  ·  ${Number(entry.bpm).toFixed(1)} BPM` : '') + (entry.rb ? '  ·  rekordbox' : '');
      row.append(name);
      for (const id of ['A', 'B']) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'tracks-load';
        b.dataset.load = id;
        b.textContent = `Load to Deck ${id === 'A' ? 1 : 2}`;
        b.addEventListener('click', () => loadTo(id, entry));
        row.append(b);
      }
      list.append(row);
    }
  }
  function open() {
    render();
    status('');
    sheet.hidden = false;
    toggle.setAttribute('aria-expanded', 'true');
    closeButton.focus();
  }
  function close() {
    sheet.hidden = true;
    toggle.setAttribute('aria-expanded', 'false');
    restoreDialogFocus(toggle);
  }
  toggle.addEventListener('click', () => (sheet.hidden ? open() : close()));
  closeButton.addEventListener('click', close);
  sheet.addEventListener('keydown', event => {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    event.stopPropagation();
    close();
  });

  apply();
  return { show, open, close, loadTo, get current() { return current; } };
}
