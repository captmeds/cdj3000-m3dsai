// Copyright (c) 2026 M3DS AI. All rights reserved. See LICENSE.
/**
 * MIDI MAP mode UI (browser extra), Ableton-style. The MIDI MAP button in the
 * header turns it on: every mappable control on the deck and mixer faces gets a
 * coloured overlay with its binding. Click one (it turns yellow), move a control
 * on the MIDI controller, and it is mapped. Delete/Backspace or right-click clears
 * the selected control's mapping; Esc or the button leaves map mode. The side
 * panel edits the selected mapping (min/max, invert, absolute/relative) and saves
 * or loads the whole map as a JSON file.
 */
import { MidiLearn } from '../core/midi-learn.js';

const SCOPES = '[data-midi-scope]';

function controlLabel(node) {
  const h = node.__midi || {};
  let label = '';
  try { label = h.label || ''; } catch { label = ''; }
  label = String(label || node.title || node.getAttribute('aria-label') || '').trim().replace(/\s+/g, ' ');
  if (!label) {
    const cls = [...node.classList].filter((c) => !['btn', 'btn-face', 'btn-normal', 'btn-small', 'hw', 'on', 'midi-mappable', 'midi-sel', 'midi-bound'].includes(c));
    label = cls[0] || node.tagName.toLowerCase();
  }
  return label.slice(0, 24);
}

/** Stable ids for every mappable control: scope|kind|label|occurrence. */
export function indexControls(root = document) {
  const byId = new Map();
  for (const scope of root.querySelectorAll(SCOPES)) {
    const seen = new Map();
    for (const node of scope.querySelectorAll('.midi-mappable')) {
      const kind = node.__midi ? node.__midi.kind : 'button';
      const base = `${scope.dataset.midiScope}|${kind}|${controlLabel(node)}`;
      const n = (seen.get(base) || 0) + 1; seen.set(base, n);
      const id = `${base}|${n}`;
      node.dataset.midiId = id;
      byId.set(id, node);
    }
  }
  return byId;
}

export function createMidiMapMode({ store, button, onInvalidate = () => {}, openClassic = null } = {}) {
  let index = new Map();
  const reindex = () => { index = indexControls(); return index; };
  const nodeFor = (id) => { let n = index.get(id); if (!n || !n.isConnected) { reindex(); n = index.get(id); } return n || null; };
  const learn = new MidiLearn({ store, resolve: (id) => { const n = nodeFor(id); return n ? n.__midi : null; } });
  let inputs = [];
  let lastMsg = '';
  let panel = null;

  const status = () => {
    if (typeof navigator === 'undefined' || typeof navigator.requestMIDIAccess !== 'function') return 'This browser has no Web MIDI (Safari). Use Chrome or Edge to map a controller; the map can still be edited and saved here.';
    return inputs.length ? `MIDI in: ${inputs.join(', ')}` : 'Open HARDWARE to connect and select an input, then choose Control onscreen rig.';
  };

  function paint() {
    const on = learn.active;
    document.body.classList.toggle('midi-map-mode', on);
    if (button) { button.setAttribute('aria-pressed', String(on)); button.classList.toggle('on', on); }
    if (!on) { for (const n of document.querySelectorAll('.midi-ovl')) n.remove(); for (const n of document.querySelectorAll('.midi-sel,.midi-bound')) n.classList.remove('midi-sel', 'midi-bound'); if (panel) { panel.remove(); panel = null; } return; }
    reindex();
    for (const [id, node] of index) {
      let ovl = node.querySelector(':scope > .midi-ovl');
      if (!ovl) {
        ovl = document.createElement('span'); ovl.className = 'midi-ovl'; ovl.setAttribute('aria-hidden', 'true');
        if (getComputedStyle(node).position === 'static') node.style.position = 'relative';
        node.append(ovl);
      }
      const label = learn.labelFor(id);
      if (ovl.textContent !== label) ovl.textContent = label;
      node.classList.toggle('midi-bound', Boolean(label));
      node.classList.toggle('midi-sel', learn.selected === id);
    }
    paintPanel();
  }

  function paintPanel() {
    if (!panel) {
      panel = document.createElement('div'); panel.className = 'midi-map-panel'; panel.setAttribute('role', 'dialog'); panel.setAttribute('aria-label', 'MIDI map');
      panel.innerHTML = `<div class="mmp-head"><b>MIDI MAP</b><button type="button" class="meta-btn mmp-exit">EXIT (Esc)</button></div>
        <div class="mmp-status"></div><div class="mmp-sel"></div>
        <div class="mmp-opts" hidden>
          <label>MIN <input class="mmp-min" type="number" min="0" max="100" step="1">%</label>
          <label>MAX <input class="mmp-max" type="number" min="0" max="100" step="1">%</label>
          <label><input class="mmp-inv" type="checkbox"> INVERT</label>
          <label>MODE <select class="mmp-mode"><option value="auto">auto</option><option value="absolute">absolute</option><option value="relative">relative</option></select></label>
          <button type="button" class="meta-btn mmp-clear">CLEAR</button>
        </div>
        <div class="mmp-tools"><button type="button" class="meta-btn mmp-save">SAVE TO FILE</button><button type="button" class="meta-btn mmp-load">LOAD FILE</button><button type="button" class="meta-btn mmp-wipe">CLEAR ALL</button>${openClassic ? '<button type="button" class="meta-btn mmp-classic">LIST VIEW</button>' : ''}<input class="mmp-file" type="file" accept=".json,application/json" hidden></div>
        <div class="mmp-help">Click a control, then move a knob/fader or press a button on your controller. Delete/Backspace or right-click clears. Esc leaves.</div>`;
      document.body.append(panel);
      const q = (s) => panel.querySelector(s);
      q('.mmp-exit').onclick = () => setActive(false);
      q('.mmp-clear').onclick = () => { if (learn.selected) learn.clear(learn.selected); };
      const opt = () => { if (!learn.selected) return; learn.setOptions(learn.selected, { min: Number(q('.mmp-min').value) / 100, max: Number(q('.mmp-max').value) / 100, invert: q('.mmp-inv').checked, mode: q('.mmp-mode').value }); };
      for (const s of ['.mmp-min', '.mmp-max', '.mmp-inv', '.mmp-mode']) q(s).addEventListener('change', opt);
      q('.mmp-save').onclick = () => download();
      q('.mmp-load').onclick = () => q('.mmp-file').click();
      q('.mmp-file').onchange = async () => { const f = q('.mmp-file').files[0]; if (!f) return; const r = f.size > 262144 ? { ok: false, error: 'FILE IS TOO LARGE' } : learn.importFile(await f.text()); lastMsg = r.ok ? 'MIDI MAP LOADED' : `FILE REFUSED: ${r.error}`; paint(); };
      q('.mmp-wipe').onclick = () => { if (window.confirm('Clear every MIDI MAP binding for every device?')) { learn.devices = {}; learn.save(); lastMsg = 'ALL MIDI MAP BINDINGS CLEARED'; } };
      if (openClassic) q('.mmp-classic').onclick = () => openClassic();
    }
    const q = (s) => panel.querySelector(s);
    q('.mmp-status').textContent = `${status()}${lastMsg ? ` · ${lastMsg}` : ''}`;
    const sel = learn.selected;
    const node = sel ? nodeFor(sel) : null;
    const name = node ? `${node.closest(SCOPES).dataset.midiScope.toUpperCase()} · ${controlLabel(node)}` : '';
    const bound = sel ? learn.bindingsFor(sel) : [];
    q('.mmp-sel').textContent = sel ? `${name}: ${bound.length ? `${learn.labelFor(sel)} (${bound[0].binding.mode})` : 'move a control on your MIDI controller…'}` : 'Click a control to map it.';
    const opts = q('.mmp-opts'); opts.hidden = !bound.length;
    if (bound.length) {
      const b = bound[0].binding;
      const focus = document.activeElement;
      if (focus !== q('.mmp-min')) q('.mmp-min').value = Math.round(b.min * 100);
      if (focus !== q('.mmp-max')) q('.mmp-max').value = Math.round(b.max * 100);
      q('.mmp-inv').checked = b.invert; q('.mmp-mode').value = b.mode === 'button' ? 'auto' : b.mode; q('.mmp-mode').disabled = b.mode === 'button';
    }
  }

  function download() {
    const url = URL.createObjectURL(new Blob([JSON.stringify(learn.exportFile(), null, 2)], { type: 'application/json' }));
    const a = document.createElement('a'); a.href = url; a.download = 'cdj3000-midi-map.json'; document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000); lastMsg = 'MIDI MAP SAVED TO FILE'; paint();
  }

  const mappableFrom = (target) => (target && target.closest ? target.closest('[data-midi-scope] .midi-mappable') : null);
  // Capture phase: in map mode a click selects, it never plays.
  const swallow = (event) => {
    if (!learn.active) return;
    const node = mappableFrom(event.target);
    if (!node) return;
    event.preventDefault(); event.stopPropagation(); event.stopImmediatePropagation();
    if (event.type === 'pointerdown') {
      if (!node.dataset.midiId) reindex();
      if (event.button === 2) { learn.select(node.dataset.midiId); learn.clear(node.dataset.midiId); lastMsg = 'MAPPING CLEARED'; paint(); return; }
      learn.select(node.dataset.midiId);
    }
  };
  for (const type of ['pointerdown', 'pointermove', 'pointerup', 'mousedown', 'mouseup', 'click', 'dblclick', 'touchstart', 'input', 'change']) window.addEventListener(type, swallow, true);
  window.addEventListener('wheel', swallow, { capture: true, passive: false });
  window.addEventListener('contextmenu', (event) => { if (learn.active && mappableFrom(event.target)) event.preventDefault(); }, true);
  window.addEventListener('keydown', (event) => {
    if (!learn.active) return;
    const inPanel = panel && panel.contains(event.target) && /INPUT|SELECT/.test(event.target.tagName);
    if (event.key === 'Escape') { event.preventDefault(); event.stopImmediatePropagation(); if (learn.selected && !inPanel) learn.select(null); else setActive(false); return; }
    if (inPanel) return;
    if ((event.key === 'Delete' || event.key === 'Backspace') && learn.selected) { event.preventDefault(); event.stopImmediatePropagation(); learn.clear(learn.selected); lastMsg = 'MAPPING CLEARED'; return; }
    // The rig's keyboard shortcuts are off while mapping.
    if (!/^(Tab|Shift|Meta|Control|Alt)$/.test(event.key)) event.stopImmediatePropagation();
  }, true);

  learn.onChange = () => { paint(); onInvalidate(); };

  function setActive(on) { learn.setActive(on); if (on) lastMsg = ''; }
  if (button) button.addEventListener('click', () => setActive(!learn.active));

  return {
    learn,
    setActive,
    get active() { return learn.active; },
    select: (id) => learn.select(id),
    reindex,
    setInputs(names) { inputs = names; if (learn.active) paint(); },
    /** Feed one incoming message; true when map mode / a learned binding used it. */
    handle(data, device) {
      const r = learn.handle(data, device);
      if (r && r.learned) { lastMsg = `MAPPED ${r.label} → ${r.learned.split('|')[2]}`; paint(); }
      return Boolean(r);
    },
    exportData: () => learn.exportFile(),
    importData: (data) => learn.importFile(data),
    download,
  };
}
