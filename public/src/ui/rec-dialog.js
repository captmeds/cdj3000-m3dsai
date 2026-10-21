// Copyright (c) 2026 M3DS AI. All rights reserved. See LICENSE.
/**
 * ● REC setup dialog (extra, owner request): format (MP3 320/256/192 kbps or WAV
 * 16/24-bit, 44.1/48 kHz), file name (default cdj3000-mix-YYYYMMDD-HHMM, WIB), and a save
 * location where the browser can stream to disk (showSaveFilePicker, Chrome/Edge);
 * elsewhere the file downloads to the Downloads folder at stop. Choices are remembered.
 */
import { readSetup, writeSetup, defaultName, cleanName, canPickLocation, StreamRecorder, MP3_BITRATES, WAV_BITS, WAV_RATES } from '../audio/stream-recorder.js';

export function openRecDialog({ onStart, storage = globalThis.localStorage } = {}) {
  document.querySelector('.rec-dialog')?.remove();
  const setup = readSetup(storage);
  let handle = null;
  const box = document.createElement('div'); box.className = 'rec-dialog'; box.setAttribute('role', 'dialog'); box.setAttribute('aria-label', 'Recording setup');
  const opt = (values, sel, fmt) => values.map((v) => `<option value="${v}"${v === sel ? ' selected' : ''}>${fmt(v)}</option>`).join('');
  box.innerHTML = `<div class="rd-head"><b>● RECORD MIX</b><button type="button" class="rd-close" aria-label="Close">✕</button></div>
    <fieldset class="rd-format"><legend>FORMAT</legend>
      <label><input type="radio" name="rd-format" value="mp3"${setup.format === 'mp3' ? ' checked' : ''}> MP3</label>
      <select class="rd-bitrate" aria-label="MP3 bitrate">${opt(MP3_BITRATES, setup.bitrate, (v) => `${v} kbps`)}</select>
      <label><input type="radio" name="rd-format" value="wav"${setup.format === 'wav' ? ' checked' : ''}> WAV</label>
      <select class="rd-bits" aria-label="WAV bit depth">${opt(WAV_BITS, setup.bits, (v) => `${v}-bit`)}</select>
      <select class="rd-rate" aria-label="WAV sample rate">${opt(WAV_RATES, setup.rate, (v) => `${v / 1000} kHz`)}</select>
    </fieldset>
    <label class="rd-l">FILE NAME <input class="rd-name" type="text" spellcheck="false" value="${defaultName()}"></label>
    <div class="rd-where"></div>
    <button type="button" class="rd-start">START RECORDING</button>`;
  document.body.append(box);
  const $ = (s) => box.querySelector(s);
  const current = () => ({ format: box.querySelector('input[name=rd-format]:checked').value, bitrate: Number($('.rd-bitrate').value), bits: Number($('.rd-bits').value), rate: Number($('.rd-rate').value) });
  const where = () => {
    const ext = current().format; const name = cleanName($('.rd-name').value, ext);
    $('.rd-bitrate').disabled = ext !== 'mp3'; $('.rd-bits').disabled = ext !== 'wav'; $('.rd-rate').disabled = ext !== 'wav';
    $('.rd-where').innerHTML = canPickLocation()
      ? `<button type="button" class="rd-pick">Choose save location…</button> <span class="rd-small">${handle ? `Saving to <b>${handle.name}</b> while recording.` : `Not chosen: ${name} downloads to your Downloads folder when you stop.`}</span>`
      : `<span class="rd-small">This browser cannot save while recording: <b>${name}</b> downloads to your Downloads folder when you stop (the recording is kept in memory until then).</span>`;
    const pick = $('.rd-pick');
    if (pick) pick.onclick = async () => { const h = await StreamRecorder.pickLocation(name, ext); if (h) { handle = h; $('.rd-name').value = h.name.replace(/\.(mp3|wav)$/i, ''); } where(); };
  };
  box.addEventListener('change', (e) => { if (e.target.matches('input[name=rd-format]')) handle = null; writeSetup(current(), storage); where(); });
  $('.rd-name').addEventListener('input', () => { handle = null; where(); });
  const close = () => { box.remove(); window.removeEventListener('keydown', onKey, true); };
  const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
  window.addEventListener('keydown', onKey, true);
  $('.rd-close').onclick = close;
  $('.rd-start').onclick = async () => { const s = current(); writeSetup(s, storage); const name = $('.rd-name').value; close(); await onStart(s, { handle, name }); };
  where();
  return box;
}
