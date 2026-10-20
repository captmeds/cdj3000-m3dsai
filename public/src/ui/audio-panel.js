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

export function createAudioPanel({ engine, rig, phonesOutput, mixerPanel, button }) {
  const mixer = rig.mixer;
  const saved = readAudioConfig();
  const state = { open: false, box: null };

  async function restore() {
    const cfg = readAudioConfig();
    if (typeof cfg.mix === 'number') mixer.setHeadphoneMix('A', cfg.mix);
    if (typeof cfg.level === 'number') mixer.setHeadphoneLevel('A', cfg.level);
    if (typeof cfg.monoSplit === 'boolean') mixer.setMonoSplit('A', cfg.monoSplit);
    syncKnobs();
    if (cfg.master && engine.masterOutputSupported()) {
      const outs = await engine.listOutputDevices().catch(() => []);
      if (outs.some((d) => d.deviceId === cfg.master)) await engine.setMasterOutput(cfg.master);
    }
  }
  function syncKnobs() {
    const mp = mixerPanel(); const ph = mp && mp.phones && mp.phones.A;
    if (ph) { ph.mix.set(mixer.headphones.A.mix); ph.level.set(mixer.headphones.A.level); }
  }

  async function open() {
    close();
    const box = document.createElement('div');
    box.className = 'audio-panel'; box.setAttribute('role', 'dialog'); box.setAttribute('aria-label', 'Audio settings');
    box.innerHTML = `
      <div class="ap-head"><b>AUDIO</b><span>browser extra · where the sound goes</span><button type="button" class="ap-x" aria-label="Close">✕</button></div>
      <div class="ap-note" data-k="note"></div>
      <label>MASTER OUTPUT (speakers)</label>
      <div class="ap-row"><select data-k="master"></select><button type="button" data-k="testMaster">Test</button></div>
      <label>HEADPHONES (CUE)</label>
      <div class="ap-row"><select data-k="phones"></select><button type="button" data-k="testPhones">Test</button></div>
      <div class="ap-row"><button type="button" data-k="names">Show device names</button><span class="ap-small">Browsers hide device names until you allow microphone access once. Nothing is recorded.</span></div>
      <label>HEADPHONES MIX <span class="ap-small">CUE ⟷ MASTER (DJM p.31)</span></label>
      <input type="range" min="0" max="1" step="0.01" data-k="mix">
      <label>HEADPHONES LEVEL</label>
      <input type="range" min="0" max="1" step="0.01" data-k="level">
      <label class="ap-check"><input type="checkbox" data-k="split"> MONO SPLIT — cue in the left ear, master in the right (one headphone jack)</label>
      <details open><summary>How to cue</summary><ol>
        <li>Deck 1 plays on the speakers: its channel fader up.</li>
        <li>On deck 2's mixer channel press <b>CUE</b> (headphone button) and keep its channel fader <b>down</b>.</li>
        <li>Play deck 2: you hear it only in the headphones. Match it, then bring its fader up.</li>
        <li>MIX at CUE hears only the cued deck; turn towards MASTER to hear both.</li></ol></details>`;
    document.body.append(box);
    state.box = box; state.open = true;
    if (button) button.setAttribute('aria-expanded', 'true');
    const q = (k) => box.querySelector(`[data-k="${k}"]`);
    const note = q('note');
    const fill = async () => {
      const masterSel = q('master'); const phonesSel = q('phones');
      masterSel.replaceChildren(new Option('System default (laptop speakers)', ''));
      phonesSel.replaceChildren(new Option('Same output as master', ''));
      // Some browsers leave enumerateDevices pending (no devices / no permission): give up after 1.5 s.
      const outs = await Promise.race([engine.listOutputDevices().catch(() => []), new Promise((r) => setTimeout(() => r([]), 1500))]);
      for (const d of outs) if (d.deviceId !== 'default') { masterSel.append(new Option(d.label, d.deviceId)); phonesSel.append(new Option(d.label, d.deviceId)); }
      masterSel.value = engine.masterDevice || ''; phonesSel.value = engine.phonesDevice || '';
      masterSel.disabled = !engine.masterOutputSupported(); phonesSel.disabled = !engine.phonesOutputSupported();
      const msg = audioDeviceNote({ masterSupported: engine.masterOutputSupported(), phonesSupported: engine.phonesOutputSupported(), outputs: outs });
      note.textContent = msg; note.hidden = !msg;
      q('names').hidden = !navigator.mediaDevices?.getUserMedia || outs.every((d) => !/^Output \d+$/.test(d.label));
    };
    q('mix').value = mixer.headphones.A.mix; q('level').value = mixer.headphones.A.level; q('split').checked = mixer.headphones.A.monoSplit;
    await fill();
    q('master').onchange = async (e) => { const r = await engine.setMasterOutput(e.target.value); if (r.ok) writeAudioConfig({ master: r.deviceId || '' }); else { note.textContent = r.error; note.hidden = false; } };
    q('phones').onchange = async (e) => { const opt = e.target.selectedOptions[0]; const r = await phonesOutput.choose(e.target.value, opt ? opt.textContent : ''); if (!r.ok) { note.textContent = r.error; note.hidden = false; } };
    q('testMaster').onclick = () => engine.playTestTone('master');
    q('testPhones').onclick = () => engine.playTestTone('phones');
    q('names').onclick = async () => { try { const st = await navigator.mediaDevices.getUserMedia({ audio: true }); st.getTracks().forEach((t) => t.stop()); } catch { /* declined */ } await fill(); };
    q('mix').oninput = (e) => { mixer.setHeadphoneMix('A', Number(e.target.value)); syncKnobs(); writeAudioConfig({ mix: mixer.headphones.A.mix }); };
    q('level').oninput = (e) => { mixer.setHeadphoneLevel('A', Number(e.target.value)); syncKnobs(); writeAudioConfig({ level: mixer.headphones.A.level }); };
    q('split').onchange = (e) => { mixer.setMonoSplit('A', e.target.checked); writeAudioConfig({ monoSplit: mixer.headphones.A.monoSplit }); };
    box.querySelector('.ap-x').onclick = close;
    return box;
  }
  function close() { if (state.box) state.box.remove(); state.box = null; state.open = false; if (button) button.setAttribute('aria-expanded', 'false'); }
  function toggle() { return state.open ? (close(), null) : open(); }
  if (button) button.addEventListener('click', toggle);
  void saved;
  return { open, close, toggle, restore, get isOpen() { return state.open; } };
}
