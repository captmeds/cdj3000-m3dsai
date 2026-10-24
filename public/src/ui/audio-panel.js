// Copyright (c) 2026 M3DS AI. All rights reserved. See LICENSE.
import { restoreDialogFocus, trapDialogFocus } from './dialog-focus.js';
/**
 * AUDIO (browser extra, owner request): one panel for where the sound goes.
 * MASTER OUTPUT device (AudioContext.setSinkId), HEADPHONES (CUE) device (the X1
 * phonesOutput path, HTMLMediaElement.setSinkId), a test tone for each, the
 * headphones MIX (CUE <-> MASTER) and LEVEL and MONO SPLIT of HEADPHONES A
 * (DJM-A9 manual p.31), and a short how-to-cue. Choices are kept in localStorage.
 */
export const AUDIO_CONFIG_KEY = 'cdj:audioConfig';

export function readAudioConfig(storage = globalThis.localStorage) {
  try { const v = JSON.parse(storage.getItem(AUDIO_CONFIG_KEY) || '{}'); return v && typeof v === 'object' ? v : {}; } catch { return {}; }
}
export function writeAudioConfig(patch, storage = globalThis.localStorage) {
  const next = { ...readAudioConfig(storage), ...patch };
  try { storage.setItem(AUDIO_CONFIG_KEY, JSON.stringify(next)); } catch { /* private mode */ }
  return next;
}

/** What to tell the user about picking devices, from what the browser offers. */
export function audioDeviceNote({ masterSupported, phonesSupported, outputs }) {
  if (!masterSupported && !phonesSupported) return 'This browser cannot choose output devices (Safari/iOS): everything plays on the system output. For cueing with one output, turn on MONO SPLIT (cue left ear, master right ear), or use Chrome/Edge.';
  const real = outputs.filter((d) => d.deviceId !== 'default' && d.deviceId !== 'communications');
  if (real.length <= 1) return 'Only one output device found. Plug in USB or Bluetooth headphones (or a USB sound card) for a separate CUE, or turn on MONO SPLIT to cue on one headphone jack.';
  return '';
}

/** Bluetooth headphones add latency the browser cannot remove. */
export function bluetoothNote(label) {
  return /airpods|bluetooth|beats|buds|\bbt\b|wh-1000|bose/i.test(String(label || ''))
    ? 'Bluetooth headphones add about 150–300 ms delay: fine for listening, but cueing and beatmatching will lag. Wired or USB headphones are better for cueing.'
    : '';
}

/**
 * Decide what to do after the device list changed: `saved` is the chosen id, `active`
 * the id in use now (null = default). Returns 'drop' (chosen device gone -> default),
 * 'restore' (it came back -> reselect) or null.
 */
export function deviceChangeAction({ saved, active, outputs }) {
  const present = (id) => outputs.some((d) => d.deviceId === id);
  if (active && !present(active)) return 'drop';
  if (saved && !active && present(saved)) return 'restore';
  return null;
}

/**
 * Cued decks whose channel still reaches the master: CUE only ADDS a channel to the
 * headphones (DJM p.31); the channel fader (and crossfader) decide the speakers.
 */
export function cueLeaks(rig) {
  const m = rig.mixer; const out = [];
  rig.decks.forEach((deck, i) => {
    const ch = m.channels[deck.mixerChannel];
    if (!ch || !(ch.cueA || ch.cueB) || !deck.playing) return;
    const xf = ch.crossfaderAssign === 'A' ? m.crossfader < 0.98 : ch.crossfaderAssign === 'B' ? m.crossfader > -0.98 : true;
    if (ch.fader > 0.02 && xf) out.push(`DECK ${i + 1}`);
  });
  return out;
}

/**
 * HEADPHONE LATENCY estimate, in ms: how much later the headphones sound than the
 * speakers. The browser reports the master device's latency (AudioContext.outputLatency,
 * which includes Bluetooth on Chrome/macOS); a separate headphone device is played
 * through a media element, whose latency no browser reports, so a Bluetooth headphone is
 * taken at a typical 180 ms (AirPods measure 150-250 ms) plus ~20 ms for the element.
 */
export const BT_TYPICAL_MS = 180;
export function estimateHeadphoneLatency({ phonesLabel = '', phonesSeparate = false, masterLabel = '', outputMs = null, baseMs = null }) {
  if (!phonesSeparate) return 0;
  const bt = (label) => Boolean(bluetoothNote(label));
  const master = Number.isFinite(outputMs) && outputMs > 0 ? outputMs : (bt(masterLabel) ? BT_TYPICAL_MS : (Number.isFinite(baseMs) ? baseMs : 10));
  const phones = (bt(phonesLabel) ? BT_TYPICAL_MS : (Number.isFinite(baseMs) ? baseMs : 10)) + 20;
  return Math.max(0, Math.min(300, Math.round(phones - master)));
}

export function createAudioPanel({ engine, rig, phonesOutput, mixerPanel, button, phonesKey = 'cdj:phonesOutput', onDevicesChanged = null, extras = () => [] }) {
  const mixer = rig.mixer;
  const saved = readAudioConfig();
  const state = { open: false, box: null, refill: null, lastNote: '' };

  async function restore() {
    const cfg = readAudioConfig();
    if (typeof cfg.mix === 'number') mixer.setHeadphoneMix('A', cfg.mix);
    if (typeof cfg.level === 'number') mixer.setHeadphoneLevel('A', cfg.level);
    if (typeof cfg.monoSplit === 'boolean') mixer.setMonoSplit('A', cfg.monoSplit);
    if (cfg.delayMaster && engine.setMasterDelay) engine.setMasterDelay(cfg.latencyMs || 0);
    syncKnobs();
    // MASTER pinned to a device (setSinkId with its id, not 'default'), so it no longer
    // follows the OS output; missing at start -> default with a note, re-pinned on return.
    if (cfg.master && engine.masterOutputSupported()) {
      const outs = await engine.listOutputDevices().catch(() => []);
      if (outs.some((d) => d.deviceId === cfg.master)) await engine.setMasterOutput(cfg.master);
      else state.lastNote = 'Pinned MASTER device not found: playing on the system default; it switches back when the device returns.';
    }
  }
  function syncKnobs() {
    const mp = mixerPanel(); const ph = mp && mp.phones && mp.phones.A;
    if (ph) { ph.mix.set(mixer.headphones.A.mix); ph.level.set(mixer.headphones.A.level); }
  }

  async function open() {
    close();
    const returnFocus = document.activeElement;
    const box = document.createElement('dialog');
    box.className = 'audio-panel'; box.setAttribute('role', 'dialog'); box.setAttribute('aria-label', 'Audio settings');
    box.style.margin = '0';
    box.innerHTML = `
      <div class="ap-head"><b>AUDIO</b><span>Outputs, cue monitoring and latency</span><button type="button" class="ap-x" aria-label="Close audio settings">✕</button></div>
      <div class="ap-note" data-k="note"></div>
      <label>MASTER OUTPUT (speakers)</label>
      <div class="ap-row"><select data-k="master" aria-label="Master output device"></select><button type="button" data-k="testMaster" aria-label="Test master output">Test</button></div>
      <label>HEADPHONES (CUE)</label>
      <div class="ap-row"><select data-k="phones" aria-label="Headphone output device"></select><button type="button" data-k="testPhones" aria-label="Test headphone output">Test</button></div>
      <div class="ap-note ap-bt" data-k="bt" hidden></div>
      <div class="ap-row"><button type="button" data-k="refresh">Refresh devices</button><button type="button" data-k="names">Show device names</button><span class="ap-small">Browsers hide device names until you allow microphone access once. Nothing is recorded.</span></div>
      <label>HEADPHONES MIX <span class="ap-small">CUE ⟷ MASTER (DJM p.31)</span></label>
      <input type="range" min="0" max="1" step="0.01" data-k="mix" aria-label="Headphone cue to master mix">
      <label>HEADPHONES LEVEL</label>
      <input type="range" min="0" max="1" step="0.01" data-k="level" aria-label="Headphone output level">
      <label class="ap-check"><input type="checkbox" data-k="split"> MONO SPLIT — cue in the left ear, master in the right (one headphone jack)</label>
      <div class="ap-note" data-k="leak" hidden></div>
      <details class="ap-lat"><summary>HEADPHONE LATENCY</summary>
        <p class="ap-small" style="margin:4px 0" data-k="latInfo"></p>
        <label>HEADPHONES ARE LATE BY <b data-k="latVal">0 ms</b></label>
        <div class="ap-row"><input type="range" min="0" max="300" step="5" data-k="lat" aria-label="Headphone latency in ms"><button type="button" data-k="latAuto">Auto estimate</button></div>
        <label class="ap-check"><input type="checkbox" data-k="delayMaster"> Delay the speakers to match (off by default)</label>
        <p class="ap-small" style="margin:4px 0">Headphones cannot be made to play earlier. The only way to line late (Bluetooth) headphones up with the speakers is to delay the speakers by the same amount — then everything on the speakers, including your jog, cue and play presses, sounds that much late. Use it for practice with Bluetooth headphones; for real cueing use wired or USB headphones and leave this off. Recordings are never delayed.</p>
      </details>
      <details open><summary>How to cue</summary><p class="ap-small" style="margin:4px 0">CUE adds a channel to the headphones only; keep its channel fader down to keep it off the speakers.</p><ol>
        <li>Deck 1 plays on the speakers: its channel fader up.</li>
        <li>On deck 2's mixer channel press <b>CUE</b> (headphone button) and keep its channel fader <b>down</b>.</li>
        <li>Play deck 2: you hear it only in the headphones. Match it, then bring its fader up.</li>
        <li>MIX at CUE hears only the cued deck; turn towards MASTER to hear both.</li></ol></details>`;
    document.body.append(box);
    state.box = box; state.open = true;
    state.returnFocus = returnFocus;
    box.addEventListener('cancel', event => { event.preventDefault(); close(); });
    box.querySelector('.ap-x').onclick = close;
    trapDialogFocus(box); box.showModal();
    box.querySelector('.ap-x').focus();
    if (button) button.setAttribute('aria-expanded', 'true');
    const q = (k) => box.querySelector(`[data-k="${k}"]`);
    const note = q('note');
    const fill = async () => {
      const masterSel = q('master'); const phonesSel = q('phones');
      masterSel.replaceChildren(new Option('System default (follows the OS output, e.g. AirPods when macOS switches)', ''));
      phonesSel.replaceChildren(new Option('Same output as master', ''));
      // Some browsers leave enumerateDevices pending (no devices / no permission): give up after 1.5 s.
      const outs = await Promise.race([engine.listOutputDevices().catch(() => []), new Promise((r) => setTimeout(() => r([]), 1500))]);
      if (state.box !== box) return;
      for (const d of outs) if (d.deviceId !== 'default') { masterSel.append(new Option(d.label, d.deviceId)); phonesSel.append(new Option(d.label, d.deviceId)); }
      masterSel.value = engine.masterDevice || ''; phonesSel.value = engine.phonesDevice || '';
      masterSel.disabled = !engine.masterOutputSupported(); phonesSel.disabled = !engine.phonesOutputSupported();
      const btLabel = [masterSel, phonesSel].map((sel) => sel.selectedOptions[0] && sel.value ? sel.selectedOptions[0].textContent : '').find((l) => bluetoothNote(l));
      q('bt').textContent = bluetoothNote(btLabel); q('bt').hidden = !btLabel;
      const same = masterSel.value && masterSel.value === phonesSel.value
        ? 'MASTER and HEADPHONES are the same device: the cue and the master mix together there. Pick different devices, or use MONO SPLIT. ' : '';
      const pin = masterSel.value ? '' : (engine.masterOutputSupported() ? 'Tip: pick a device under MASTER OUTPUT (e.g. MacBook Pro Speakers) to pin the master so it stops following the system output. ' : '');
      const msg = same + (state.lastNote ? `${state.lastNote} ` : '') + pin + audioDeviceNote({ masterSupported: engine.masterOutputSupported(), phonesSupported: engine.phonesOutputSupported(), outputs: outs });
      note.textContent = msg; note.hidden = !msg;
      q('names').hidden = !navigator.mediaDevices?.getUserMedia || outs.every((d) => !/^Output \d+$/.test(d.label));
    };
    q('mix').value = mixer.headphones.A.mix; q('level').value = mixer.headphones.A.level; q('split').checked = mixer.headphones.A.monoSplit;
    await fill();
    if (state.box !== box) return null;
    q('master').onchange = async (e) => { const r = await engine.setMasterOutput(e.target.value); if (r.ok) { writeAudioConfig({ master: r.deviceId || '' }); state.lastNote = ''; await fill(); } else { note.textContent = r.error; note.hidden = false; } };
    q('phones').onchange = async (e) => { const opt = e.target.selectedOptions[0]; const r = await phonesOutput.choose(e.target.value, opt ? opt.textContent : ''); if (!r.ok) { note.textContent = r.error; note.hidden = false; } else { state.lastNote = ''; await fill(); } };
    q('refresh').onclick = () => fill();
    const leakTick = () => {
      if (!box.isConnected) { clearInterval(state.leakTimer); return; }
      const l = cueLeaks(rig); q('leak').hidden = !l.length;
      q('leak').textContent = l.length ? `${l.join(' and ')} ${l.length > 1 ? 'are' : 'is'} cued but the channel fader is up, so it is also on the speakers. Pull that fader down to hear it in the headphones only.` : '';
    };
    clearInterval(state.leakTimer); state.leakTimer = setInterval(leakTick, 300); leakTick();
    state.refill = fill;
    q('testMaster').onclick = () => engine.playTestTone('master');
    q('testPhones').onclick = () => engine.playTestTone('phones');
    q('names').onclick = async () => { try { const st = await navigator.mediaDevices.getUserMedia({ audio: true }); st.getTracks().forEach((t) => t.stop()); } catch { /* declined */ } await fill(); };
    q('mix').oninput = (e) => { mixer.setHeadphoneMix('A', Number(e.target.value)); syncKnobs(); writeAudioConfig({ mix: mixer.headphones.A.mix }); };
    q('level').oninput = (e) => { mixer.setHeadphoneLevel('A', Number(e.target.value)); syncKnobs(); writeAudioConfig({ level: mixer.headphones.A.level }); };
    q('split').onchange = (e) => { mixer.setMonoSplit('A', e.target.checked); writeAudioConfig({ monoSplit: mixer.headphones.A.monoSplit }); };
    const lat = () => {
      const cfg = readAudioConfig(); const ms = Math.max(0, Math.min(300, Number(cfg.latencyMs) || 0));
      q('lat').value = ms; q('latVal').textContent = `${ms} ms`; q('delayMaster').checked = Boolean(cfg.delayMaster);
      const info = engine.latencyInfo ? engine.latencyInfo() : { output: null, base: null };
      q('latInfo').textContent = `Browser reports: master output latency ${info.output ?? 'not reported'}${info.output != null ? ' ms' : ''}, base ${info.base ?? 'not reported'}${info.base != null ? ' ms' : ''}.${engine.phonesDevice ? '' : ' Headphones are on the master device, so they are not late relative to it.'}`;
    };
    const applyLat = () => { const cfg = readAudioConfig(); engine.setMasterDelay(cfg.delayMaster ? cfg.latencyMs || 0 : 0); lat(); };
    q('lat').oninput = (e) => { writeAudioConfig({ latencyMs: Number(e.target.value) }); applyLat(); };
    q('delayMaster').onchange = (e) => { writeAudioConfig({ delayMaster: e.target.checked }); applyLat(); };
    q('latAuto').onclick = () => {
      const label = (sel) => (sel.selectedOptions[0] && sel.value ? sel.selectedOptions[0].textContent : '');
      const info = engine.latencyInfo();
      const ms = estimateHeadphoneLatency({ phonesLabel: label(q('phones')), phonesSeparate: Boolean(engine.phonesDevice), masterLabel: label(q('master')), outputMs: info.output, baseMs: info.base });
      writeAudioConfig({ latencyMs: ms }); applyLat();
    };
    lat();
    for (const section of extras()) if (section) box.append(section);
    box.querySelector('.ap-x').onclick = close;
    return box;
  }
  /**
   * Devices plugged in or out after the page loaded (AirPods connected later): re-list,
   * drop a vanished choice to the default output with a note, and reselect it when it returns.
   */
  async function devicesChanged() {
    const outs = await engine.listOutputDevices().catch(() => []);
    const cfg = readAudioConfig();
    let savedPhones = ''; try { savedPhones = localStorage.getItem(phonesKey) || ''; } catch { /* none */ }
    const m = deviceChangeAction({ saved: cfg.master, active: engine.masterDevice, outputs: outs });
    if (m === 'drop') { await engine.setMasterOutput(''); state.lastNote = 'MASTER device disconnected: back on the system default; it switches back when the device returns.'; }
    if (m === 'restore' && engine.masterOutputSupported()) { const r = await engine.setMasterOutput(cfg.master); if (r.ok) state.lastNote = 'MASTER device is back.'; }
    const p = deviceChangeAction({ saved: savedPhones, active: engine.phonesDevice, outputs: outs });
    if (p === 'drop') { await engine.setPhonesOutput(null); state.lastNote = 'HEADPHONES device disconnected: headphones are on the master output; they switch back when the device returns.'; }
    if (p === 'restore' && engine.phonesOutputSupported()) { const hit = outs.find((d) => d.deviceId === savedPhones); const r = await engine.setPhonesOutput(savedPhones); if (r.ok) state.lastNote = `HEADPHONES back on ${hit ? hit.label : 'the chosen device'}.`; }
    if (state.refill) await state.refill();
    if (onDevicesChanged) onDevicesChanged(state.lastNote);
    return { master: m, phones: p };
  }
  if (typeof navigator !== 'undefined' && navigator.mediaDevices && navigator.mediaDevices.addEventListener) navigator.mediaDevices.addEventListener('devicechange', () => { devicesChanged(); });

  function close() {
    const box = state.box, returnFocus = state.returnFocus;
    state.refill = null; clearInterval(state.leakTimer); state.leakTimer = null;
    state.box = null; state.open = false; state.returnFocus = null;
    if (box) { box.close(); box.remove(); restoreDialogFocus(returnFocus); }
    if (button) button.setAttribute('aria-expanded', 'false');
  }
  function toggle() { return state.open ? (close(), null) : open(); }
  if (button) button.addEventListener('click', toggle);
  void saved;
  return { open, close, toggle, restore, devicesChanged, get isOpen() { return state.open; } };
}
