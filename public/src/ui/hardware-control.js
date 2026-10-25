// Copyright (c) 2026 M3DS AI. All rights reserved. See LICENSE.
import {midiActionById, messageKey} from '../core/midi-map.js';
import {parseMidi} from '../core/midi-learn.js';

// One input gate for the shared MIDI connection; never creates another MIDI listener.
export function attachHardwareControl(app) {
  let mode = 'monitor', selected = '', generic = false, box = null, timer = null;
  let total = 0, last = 'No messages received.', connected = false;
  const held = new Map();
  const release = () => {
    for (const handle of held.values()) handle.release?.();
    held.clear();
    app.midiMapMode.learn.runtime.clear();
  };
  const node = (tag, text) => { const n = document.createElement(tag); if (text) n.textContent = text; return n; };
  const button = node('button', 'HARDWARE'); button.type = 'button'; button.className = 'meta-btn';
  button.dataset.control = 'hardware';
  document.querySelector('.header-meta').prepend(button);
  const ports = () => [...(app.efxLink?.access?.inputs?.values() || [])].filter(p => p.state !== 'disconnected');
  function open() {
    if (box) { box.focus(); return; }
    box = node('dialog'); box.className = 'sampler-dialog hardware-dialog'; box.setAttribute('aria-label', 'USB hardware control');
    box.append(node('h2', 'USB hardware control'), node('p', 'Connect your equipment to this computer with a USB data cable (USB-A, USB-B or USB-C as required). Enable MIDI/controller mode on the equipment. Audio routing is configured separately in AUDIO.'));
    const status = node('p'); status.setAttribute('role', 'status'); box.append(status);
    const action = (label, fn) => { const b = node('button', label); b.type = 'button'; b.onclick = fn; box.append(b); return b; };
    const connect = action('CONNECT / REFRESH DEVICES', async () => {
      connect.disabled = true;
      try { await app.efxLink.connect(); connected = true; status.textContent = 'MIDI permission granted. Select an input.'; refresh(); }
      catch (e) { status.textContent = 'Cannot connect: ' + e.message; }
      finally { connect.disabled = !navigator.requestMIDIAccess; }
    });
    connect.disabled = !navigator.requestMIDIAccess;
    if (connect.disabled) status.textContent = 'Web MIDI is unavailable here. Use a browser with Web MIDI support, such as desktop Chrome or Edge.';
    const field = (label, options, value, change) => {
      const l = node('label', label + ' '), s = node('select'); s.setAttribute('aria-label', label);
      for (const [v,t] of options) s.append(new Option(t,v)); s.value = value; s.onchange = () => change(s.value); l.append(s); box.append(l); return s;
    };
    const input = field('Hardware input', [['','Choose a device']], selected, v => { release(); selected = v; });
    field('Hardware mode', [['monitor','Monitor only'],['control','Control onscreen rig'],['off','Hardware input off']], mode, v => { release(); mode = v; app.midiMapMode.setActive(false); app.controllerLearning = null; });
    field('Control profile', [['learned','My learned mappings'],['generic','Generic starter MIDI map']], generic ? 'generic':'learned', v => { release(); generic = v === 'generic'; });
    box.append(node('p', 'Monitor only shows messages without changing playback. Control mode moves mapped onscreen controls; absolute learned faders use pickup to avoid jumps. The generic map is not a CDJ-3000 or DJM-A9 hardware preset.'));
    action('MAP HARDWARE CONTROLS', () => { mode = 'control'; box.close(); app.midiMapMode.setActive(true); });
    action('GUIDED CONTROLLER SETUP', () => { mode = 'control'; box.close(); app.studio?.open('controllers'); });
    action('AUDIO ROUTING', () => { box.close(); app.audioPanel.open(); });
    const activity = node('pre'); activity.setAttribute('aria-label', 'Live MIDI activity'); activity.style.whiteSpace = 'pre-wrap'; box.append(activity);
    box.append(node('p', 'This mirrors MIDI controls sent by the selected device, not its entire internal state. USB audio, HID-only equipment, track titles, waveforms and Pro DJ Link playback data need separate integration. No hardware display or LED feedback is enabled by this panel.'));
    action('DONE', () => box.close());
    function refresh() {
      const list = ports(); const signature = list.map(p => `${p.id}:${p.name}`).join('|');
      if (input.dataset.ports !== signature) {
        input.dataset.ports = signature; input.replaceChildren(new Option('Choose a device',''));
        for (const p of list) input.append(new Option(p.name || 'MIDI input', p.id || p.name));
        input.value = selected;
      }
      activity.textContent = `${connected ? list.length + ' input(s) available' : 'Not connected'} · ${total} messages\n${last}`;
    }
    refresh(); timer = setInterval(refresh, 150);
    box.addEventListener('close', () => { clearInterval(timer); box.remove(); box = null; button.focus(); }, {once:true});
    document.body.append(box); box.showModal();
  }
  button.onclick = open;
  window.addEventListener('blur', release);
  return {
    open, release,
    update() { if (held.size && app.samplerRack?.patch.poweredOff) release(); },
    selectInput(name) { const p = ports().find(p => p.name === name); release(); selected = p ? (p.id || p.name) : ''; mode = 'control'; },
    portsChanged() { connected = !!app.efxLink.access; if (selected && !ports().some(p => (p.id || p.name) === selected)) { release(); selected = ''; last = 'Selected device disconnected. Select an input to resume.'; } },
    receive(data, port) {
      if ((port.id || port.name) !== selected || mode === 'off') return false;
      total++; const msg = parseMidi(data);
      last = `${port.name || 'MIDI input'} · ${msg?.label || 'System MIDI'} · ${Array.from(data).map(v => v.toString(16).padStart(2,'0')).join(' ')}`;
      return mode === 'control' && !app.samplerRack?.patch.poweredOff;
    },
    track(data, device) {
      if (app.midiMapMode.active) return;
      const msg = parseMidi(data); if (!msg) return;
      const key = device + ':' + msg.key;
      const bindings = app.midiMapMode.learn.devices;
      const binding = bindings[device]?.[msg.key] || bindings.ANY?.[msg.key];
      const action = !binding && generic ? midiActionById(app.midiMapper.map[messageKey(data)]) : null;
      const handle = binding ? app.midiMapMode.learn.resolve(binding.target) : action?.release ? {release:()=>action.release(app.rig)} : null;
      if (!handle?.release) return;
      const on = msg.type === 'note' ? msg.on : action ? msg.value > 0 : msg.value >= 64;
      if (on) held.set(key,handle); else held.delete(key);
    },
    get generic() { return generic; },
  };
}
