// Copyright (c) 2026 M3DS AI. All rights reserved. See LICENSE.
/**
 * DJM-A9 I/O (browser extra): MIDI clock + START/STOP out and clock in (p57-58),
 * MULTI I/O SEND/RETURN on real audio devices (p42-45), the BLUETOOTH input (p59),
 * and the Wi-Fi/LAN link status (p60-73) from the PRO DJ LINK browser link.
 * Rendered as a section of the AUDIO panel. Microphone permission is asked only
 * when RETURN or BLUETOOTH IN is first turned on.
 */
import { MidiClock, ClockFollower } from '../core/midi-clock.js';

const BT_RE = /airpods|bluetooth|beats|buds|\bbt\b|wh-1000|bose|jbl|sony|iphone|android/i;

export function createDjmIo({ engine, rig, proLink, mixerPanel }) {
  const state = { access: null, outName: '', inName: 'ANY', follow: false, sendDev: '', returnOn: false, returnDev: '', btOn: false, btDev: '', note: '' };
  try { Object.assign(state, JSON.parse(localStorage.getItem('cdj:djmIo') || '{}'), { returnOn: false, btOn: false }); } catch {}
  const save = () => { try { const { access, note, returnOn, btOn, ...keep } = state; localStorage.setItem('cdj:djmIo', JSON.stringify(keep)); } catch {} };
  const clock = new MidiClock({ getBpm: () => { const d = rig.masterDeck; return d && d.bpm ? d.bpm : 120; } });
  const follower = new ClockFollower();
  setInterval(() => clock.tick(), 10);

  const outputs = () => (state.access ? [...state.access.outputs.values()] : []);
  const choosePort = () => {
    const out = outputs().find((o) => o.name === state.outName) || null;
    clock.setPort(out ? { send: (d, ts) => out.send(d, ts), name: out.name } : null);
  };
  const api = {
    clock, follower,
    setMidiAccess(access) { state.access = access; choosePort(); if (access) access.addEventListener?.('statechange', () => { choosePort(); refresh(); }); refresh(); },
    /** MIDI START/STOP button (p58). false when there is no port. */
    startStop(start) { if (!clock.port) return false; return start ? clock.start() : clock.stop(); },
    /** Feed an incoming message; true when it was a clock/system realtime byte. */
    handleIn(data, name, at) {
      if (!data || data[0] < 0xf8) return false;
      if (state.inName !== 'ANY' && name !== state.inName) return true;
      const bpm = follower.handle(data, at ?? performance.now());
      if (bpm && state.follow && rig.mixer.beatFx && typeof rig.mixer.beatFx.setTappedBpm === 'function') rig.mixer.beatFx.setTappedBpm(bpm);
      return true;
    },
    linkStatus() {
      if (!proLink || !proLink.enabled) return 'PRO DJ LINK is off: turn it on with the mixer\'s LINK settings or a deck\'s UTILITY › PRO DJ LINK › LINK (BROWSER).';
      const peers = [...proLink.peers.values()];
      const relay = proLink.relay ? `relay ${proLink.relay.room === 'me' ? 'MY DEVICES' : proLink.relay.room} ${proLink.relay.state}${proLink.relay.rttMs != null ? ` ${Math.round(proLink.relay.rttMs)} ms` : ''}` : 'tabs on this computer only (no relay)';
      return `${proLink.status()} · ${peers.length} other device${peers.length === 1 ? '' : 's'}/tab${peers.length === 1 ? '' : 's'} (${peers.map((p) => `${p.via}: players ${p.decks.map((d) => d.player).join('/')}`).join('; ') || 'none'}) · ${relay}`;
    },
    section,
  };
  let box = null;
  function refresh() { if (box && box.isConnected) fill(); }

  async function fill() {
    const q = (k) => box.querySelector(`[data-io="${k}"]`);
    const midi = Boolean(state.access);
    const mo = q('mout'); mo.replaceChildren(new Option(midi ? 'OFF' : 'no Web MIDI (Safari) / no permission', ''));
    for (const o of outputs()) mo.append(new Option(o.name, o.name));
    mo.value = state.outName && outputs().some((o) => o.name === state.outName) ? state.outName : ''; mo.disabled = !midi;
    const mi = q('min'); mi.replaceChildren(new Option('ANY input', 'ANY'));
    for (const i of state.access ? state.access.inputs.values() : []) mi.append(new Option(i.name, i.name));
    mi.value = state.inName; mi.disabled = !midi; q('follow').checked = state.follow; q('follow').disabled = !midi;
    q('clockOn').checked = clock.enabled; q('clockOn').disabled = !midi;
    q('ext').textContent = follower.bpm ? `external clock ${follower.bpm} BPM${follower.running ? ' (running)' : ''}` : 'no external clock';
    const outs = await Promise.race([engine.listOutputDevices().catch(() => []), new Promise((r) => setTimeout(() => r([]), 1500))]);
    const ins = await Promise.race([engine.listInputDevices ? engine.listInputDevices().catch(() => []) : [], new Promise((r) => setTimeout(() => r([]), 1500))]);
    const so = q('send'); so.replaceChildren(new Option('OFF (send stays inside)', ''));
    for (const d of outs) if (d.deviceId !== 'default') so.append(new Option(d.label, d.deviceId));
    so.value = engine.sendDevice || ''; so.disabled = !engine.phonesOutputSupported();
    for (const [k, cur] of [['ret', state.returnDev], ['bt', state.btDev]]) {
      const sel = q(k); sel.replaceChildren(new Option('System default input', ''));
      const list = k === 'bt' ? [...ins].sort((a, b) => Number(BT_RE.test(b.label)) - Number(BT_RE.test(a.label))) : ins;
      for (const d of list) if (d.deviceId !== 'default') sel.append(new Option(d.label, d.deviceId));
      sel.value = cur && [...sel.options].some((o) => o.value === cur) ? cur : '';
    }
    q('retOn').checked = state.returnOn; q('btOn').checked = state.btOn;
    const btOuts = outs.filter((d) => BT_RE.test(d.label)).map((d) => d.label);
    q('btOuts').textContent = btOuts.length ? `Bluetooth outputs seen: ${btOuts.join(', ')} — pick one under MASTER OUTPUT or HEADPHONES above.` : 'No Bluetooth output listed (connect it in the OS Bluetooth settings first; labels appear after a microphone permission).';
    q('link').textContent = api.linkStatus();
    q('note').textContent = state.note; q('note').hidden = !state.note;
  }

  function section() {
    box = document.createElement('details'); box.className = 'ap-djmio'; box.open = false;
    box.innerHTML = `<summary>DJM-A9 I/O: MIDI CLOCK, MULTI I/O, BLUETOOTH, LINK</summary>
      <div class="ap-note" data-io="note" hidden></div>
      <fieldset><legend>MIDI CLOCK (p57-58)</legend>
        <label>OUT <select data-io="mout" aria-label="MIDI clock output"></select></label>
        <label class="ap-check"><input type="checkbox" data-io="clockOn"> Send timing clock (24 per beat at the master BPM)</label>
        <p class="ap-small">The mixer's MIDI START/STOP button sends Start/Stop on this port.</p>
        <label>IN <select data-io="min" aria-label="MIDI clock input"></select></label>
        <label class="ap-check"><input type="checkbox" data-io="follow"> Beat FX BPM follows the external clock</label> <span class="ap-small" data-io="ext"></span></fieldset>
      <fieldset><legend>MULTI I/O (p42-45)</legend>
        <label>SEND → <select data-io="send" aria-label="Multi I/O send output"></select></label>
        <label>RETURN ← <select data-io="ret" aria-label="Multi I/O return input"></select></label>
        <label class="ap-check"><input type="checkbox" data-io="retOn"> RETURN on (asks for the audio input the first time)</label>
        <p class="ap-small">Use INSERT, SEND CH and SEND LEVEL on the mixer face; the auto-off rules are the mixer's. Needs a second sound card or interface; Safari cannot pick outputs.</p></fieldset>
      <fieldset><legend>BLUETOOTH IN (p59)</legend>
        <label>DEVICE <select data-io="bt" aria-label="Bluetooth audio input"></select></label>
        <label class="ap-check"><input type="checkbox" data-io="btOn"> Bluetooth input on — then set a channel's INPUT SELECTOR to BLUETOOTH</label>
        <p class="ap-small">Pairing happens in the OS Bluetooth settings (a page cannot pair). A phone or Bluetooth device that the computer offers as an audio input works here.</p>
        <p class="ap-small" data-io="btOuts"></p></fieldset>
      <fieldset><legend>Wi-Fi / LAN (p60-73)</legend><p class="ap-small" data-io="link"></p>
        <p class="ap-small">There is no real Wi-Fi or LAN port in a browser: this is the M3DS AI relay link between your devices and tabs.</p></fieldset>`;
    const q = (k) => box.querySelector(`[data-io="${k}"]`);
    const note = (t) => { state.note = t; fill(); };
    q('mout').onchange = (e) => { state.outName = e.target.value; choosePort(); save(); fill(); };
    q('clockOn').onchange = (e) => { clock.setEnabled(e.target.checked); fill(); };
    q('min').onchange = (e) => { state.inName = e.target.value; save(); };
    q('follow').onchange = (e) => { state.follow = e.target.checked; save(); };
    q('send').onchange = async (e) => { const r = await engine.setSendOutput(e.target.value); state.sendDev = r.ok ? e.target.value : ''; save(); note(r.ok ? '' : r.error); };
    const ret = async () => { state.returnOn = q('retOn').checked; state.returnDev = q('ret').value; save(); const r = await engine.setReturnInput(state.returnDev, state.returnOn); if (r.superseded) return; if (!r.ok) { state.returnOn = false; } note(r.ok ? (state.returnOn ? `RETURN live${r.label ? `: ${r.label}` : ''}` : '') : r.error); };
    q('retOn').onchange = ret; q('ret').onchange = () => { if (state.returnOn) ret(); else { state.returnDev = q('ret').value; save(); } };
    const bt = async () => { state.btOn = q('btOn').checked; state.btDev = q('bt').value; save(); const r = await engine.setBluetoothInput(state.btDev, state.btOn); if (r.superseded) return; if (!r.ok) state.btOn = false; note(r.ok ? (state.btOn ? `BLUETOOTH input live${r.label ? `: ${r.label}` : ''}` : '') : r.error); };
    q('btOn').onchange = bt; q('bt').onchange = () => { if (state.btOn) bt(); else { state.btDev = q('bt').value; save(); } };
    clearInterval(state.timer); state.timer = setInterval(() => { if (!box.isConnected) { clearInterval(state.timer); return; } q('link').textContent = api.linkStatus(); q('ext').textContent = follower.bpm ? `external clock ${follower.bpm} BPM${follower.running ? ' (running)' : ''}` : 'no external clock'; }, 1000);
    fill();
    return box;
  }
  if (mixerPanel) mixerPanel.onMidiStartStop = (start) => api.startStop(start);
  return api;
}
