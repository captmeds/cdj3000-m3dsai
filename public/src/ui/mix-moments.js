// Copyright (c) 2026 M3DS AI. All rights reserved. See LICENSE.
import {setProp} from './controls.js';
import { MomentCapture } from '../audio/moment-capture.js';
import { trimFrames } from '../audio/moment-ring.js';
import { drawMoment, exportMoment, momentAudio, momentBrand, momentEnvelope, MOMENT_COLORS, videoExportSupported } from '../audio/moment-video.js';
import { LibraryPreview } from '../audio/library-preview.js';
const el = (tag, cls = '', text = '') => Object.assign(document.createElement(tag), { className: cls, textContent: text });
const put = (node, value) => { if (node.textContent !== value) node.textContent = value; };
export function createMixMoments(app, { session, libraryPreview }) {
  const capture = new MomentCapture(app), root = el('section', 'mix-moments'); root.setAttribute('aria-label', 'Mix Moments');
  let clip = null, envelope, start = 0, end = 0, previewing = false, previewAt = 0, exportController, exportBlob, exportUrl, saving = false, progress = 0, lastDraw = 0;
  let brand = momentBrand(session.settings.momentBrand);
  const cold = () => !!app.samplerRack?.patch.poweredOff;
  const status = el('p', 'mm-status', 'The local rolling buffer fills while master audio runs.'); status.setAttribute('role', 'status');
  const say = message => { put(status, message); };
  const audioPreview = new LibraryPreview(app);
  const button = (name, fn, cls = '') => { const node = el('button', cls, name); node.type = 'button'; node.addEventListener('click', fn); return node; };
  const head = el('div', 'mm-head'); head.append(el('h3', 'mm-title', 'MIX MOMENTS'));
  const save = button('SAVE LAST 30 SECONDS', saveMoment, 'mm-save'); const buffered = el('span', 'mm-buffered'); head.append(buffered, save); root.append(head);
  root.append(el('p', 'mm-help', 'Your last 30 seconds of master audio stay in this tab only. Save a moment, trim it, then export a vertical video. Headphone cue audio is excluded.'), status);
  const editor = el('div', 'mm-editor'); editor.hidden = true; root.append(editor);
  const picture = el('div', 'mm-picture'), canvas = el('canvas', 'mm-canvas'); canvas.width = 720; canvas.height = 1280; canvas.setAttribute('role', 'img'); canvas.setAttribute('aria-label', 'Vertical Mix Moment visualizer'); picture.append(canvas);
  const controls = el('div', 'mm-controls'); editor.append(picture, controls);
  const field = (label, value, limit, change) => {
    const wrap = el('label', '', label), input = el('input'); input.value = value; input.maxLength = limit; input.setAttribute('aria-label', label);
    input.addEventListener('input', () => { change(input.value); brand = momentBrand(brand); session.update({ momentBrand: brand }); invalidate(); }); wrap.append(input); controls.append(wrap); return input;
  };
  const dj = field('DJ name', brand.dj, 32, v => { brand.dj = v; }), title = field('Moment title', brand.title, 48, v => { brand.title = v; });
  const colorWrap = el('label', '', 'Brand color'), color = el('select'); color.setAttribute('aria-label', 'Moment brand color');
  for (const name of Object.keys(MOMENT_COLORS)) color.append(new Option(name, name)); color.value = brand.color;
  color.addEventListener('change', () => { brand.color = color.value; session.update({ momentBrand: brand }); invalidate(); }); colorWrap.append(color); controls.append(colorWrap);
  const trim = el('div', 'mm-trim'); controls.append(trim);
  const edge = (label, change) => {
    const wrap = el('label', '', label), out = el('output'), input = el('input'); input.type = 'range'; input.min = 0; input.max = 30; input.step = .05; input.setAttribute('aria-label', label);
    input.addEventListener('input', () => { change(Number(input.value)); invalidate(); updateTrim(); }); wrap.append(out, input); trim.append(wrap); return { input, out };
  };
  const from = edge('Moment trim start', v => { start = Math.min(v, end - .25); });
  const to = edge('Moment trim end', v => { end = Math.max(start + .25, v); });
  const duration = el('p', 'mm-duration'); controls.append(duration);
  const soundWrap = el('label', 'mm-sound'), sound = el('input'); sound.type = 'checkbox'; sound.setAttribute('aria-label', 'Moment preview headphone audio');
  soundWrap.append(sound, el('span', '', 'Headphone audio (requires applied HEADPHONE SETUP)')); controls.append(soundWrap);
  sound.addEventListener('change', () => { stopPreview(); say(sound.checked ? 'Preview audio uses your configured CUE output only.' : 'Preview is muted. The export still includes master audio.'); });
  const actions = el('div', 'mm-actions');
  const play = button('PREVIEW CLIP', playPreview), exportButton = button('EXPORT VERTICAL VIDEO', encode), cancel = button('CANCEL EXPORT', () => exportController?.abort()); cancel.hidden = true;
  const downloadButton = button('DOWNLOAD VIDEO', download), share = button('SHARE VIDEO', shareVideo), discard = button('DISCARD MOMENT', discardMoment);
  downloadButton.disabled = share.disabled = true; actions.append(play, exportButton, cancel, downloadButton, share, discard); controls.append(actions);
  const exportProgress = el('progress'); exportProgress.max = 1; exportProgress.value = 0; exportProgress.hidden = true; exportProgress.setAttribute('aria-label', 'Moment video export progress'); controls.append(exportProgress);
  controls.append(el('p', 'mm-help', '720 × 1280 · 9:16 · local export takes about the clip length. Keep this tab visible. Sharing opens your device’s share sheet when supported; download is always available after export.'));
  const makeVideo = () => { const node = el('video', 'mm-video'); node.controls = true; node.playsInline = true; node.muted = true; node.preload = 'metadata'; node.hidden = true; node.setAttribute('aria-label', 'Exported Mix Moment video preview (starts muted)'); return node; };
  let video = makeVideo(); picture.append(video);
  const dockButton = button('SAVE 30s', saveMoment, 'mm-dock-save'); dockButton.setAttribute('aria-label', 'Save last 30 seconds as a Mix Moment');
  let reveal = () => {};
  function clearExport() {
    canvas.hidden = false;
    exportController?.abort(); video.pause(); video.removeAttribute('src'); video.load(); video.hidden = true;
    if (exportUrl) URL.revokeObjectURL(exportUrl); exportUrl = null; exportBlob = null; share.disabled = downloadButton.disabled = true;
  }
  function stopPreview() { previewing = false; audioPreview.stop('', true); put(play, 'PREVIEW CLIP'); if (exportUrl) { canvas.hidden = true; video.hidden = false; } }
  function invalidate() { stopPreview(); clearExport(); draw(); }
  function updateTrim() {
    from.input.max = Math.max(0, end - .25); to.input.min = start + .25; to.input.max = clip?.duration || 30;
    from.input.value = start; to.input.value = end; from.out.value = `${start.toFixed(2)} s`; to.out.value = `${end.toFixed(2)} s`;
    put(duration, `${(end - start).toFixed(2)} seconds selected · ${(clip?.duration || 0).toFixed(2)} seconds captured`);
  }
  function draw(at = start) { if (clip) drawMoment(canvas, clip, brand, at, trimFrames(clip, start, end), envelope); }
  async function saveMoment() {
    reveal(); if (saving || exportController) { say('Finish or cancel the current export before replacing this moment.'); return; }
    saving = true;
    try {
      const next = await capture.snapshot();
      if (next.duration < .25) throw Error('The buffer is still filling. Try saving again.');
      invalidate(); clip = next; envelope = momentEnvelope(clip); start = 0; end = clip.duration;
      editor.hidden = false; updateTrim(); draw(); say(`Saved the latest ${end.toFixed(1)} seconds. The rolling buffer keeps capturing your mix.`);
    } catch (error) { say(error.message || 'Could not save this moment.'); }
    finally { saving = false; }
  }
  function playPreview() {
    if (!clip) return; if (previewing) { stopPreview(); draw(); return; }
    libraryPreview.stop(); video.pause(); video.hidden = true; canvas.hidden = false;
    if (sound.checked) {
      const error = audioPreview.routeError(); if (error) { stopPreview(); say(error); return; }
      const buffer = momentAudio(clip, trimFrames(clip, start, end));
      app.touchPreview?.stop(); if (!audioPreview.startBuffer(buffer, 0, 'mix-moment', brand.title)) return;
    }
    previewAt = performance.now(); previewing = true; put(play, 'STOP PREVIEW'); say(sound.checked ? 'Previewing through headphone CUE. Deck playback continues.' : 'Previewing muted. Export includes the recorded master audio.');
  }
  async function encode() {
    if (!clip || exportController) return;
    if (cold()) { say('Turn MASTER ON before encoding. Your saved moment is still here.'); return; }
    stopPreview(); clearExport(); const controller = new AbortController(); exportController = controller; progress = 0;
    say('Exporting locally. Keep this tab visible; your decks keep playing.');
    try {
      const blob = await exportMoment({ clip, start, end, brand: { ...brand }, signal: controller.signal, onProgress: value => { progress = value; } });
      if (controller.signal.aborted) return;
      exportBlob = blob; exportUrl = URL.createObjectURL(blob);
      // WebKit can retain an unsupported-source state after repeated empty resets.
      // A completed take gets a fresh decoder while preserving the native controls.
      const nextVideo = makeVideo(); video.replaceWith(nextVideo); video = nextVideo; video.muted = true; video.hidden = false; canvas.hidden = true; video.src = exportUrl; video.load();
      downloadButton.disabled = share.disabled = false;
      say(`Vertical ${blob.type.includes('quicktime') ? 'MOV' : blob.type.includes('mp4') ? 'MP4' : 'WebM'} ready. Preview starts muted; download or share when ready.`);
    } catch (error) { say(error.name === 'AbortError' ? 'Export canceled. Your saved moment is still here.' : error.message || 'Export failed. Try again.'); }
    finally { if (exportController === controller) exportController = null; }
  }
  function filename() { return `${brand.dj.replace(/[^a-z0-9_-]/gi, '-').slice(0, 32) || 'DJ'}-mix-moment.${exportBlob?.type.includes('quicktime') ? 'mov' : exportBlob?.type.includes('mp4') ? 'mp4' : 'webm'}`; }
  function download() {
    if (!exportUrl) return; const a = el('a'); a.href = exportUrl; a.download = filename(); document.body.append(a); a.click(); a.remove();
    say('Video download started. You can upload it to your preferred social app.');
  }
  async function shareVideo() {
    if (!exportBlob) return;
    const file = new File([exportBlob], filename(), { type: exportBlob.type.split(';')[0] });
    try {
      if (!navigator.share || !navigator.canShare?.({ files: [file] })) { download(); say('File sharing is unavailable here. Video downloaded for sharing in your social app.'); return; }
      await navigator.share({ files: [file], title: brand.title, text: `${brand.dj} · Made with PRODJ3000 · https://prodj3000.m3dsai.com` }); say('Video handed to your share sheet.');
    } catch (error) { say(error.name === 'AbortError' ? 'Sharing canceled. Your video is still ready.' : 'Could not open the share sheet. Use DOWNLOAD VIDEO instead.'); }
  }
  function discardMoment() { invalidate(); clip = null; envelope = null; editor.hidden = true; say('Moment discarded from this tab. The rolling buffer is still available.'); }
  function leave() { stopPreview(); video.pause(); exportController?.abort(); }
  const onHidden = () => { if (document.hidden) leave(); };
  document.addEventListener('visibilitychange', onHidden); addEventListener('blur', () => { stopPreview(); video.pause(); });
  navigator.mediaDevices?.addEventListener('devicechange', () => stopPreview());
  addEventListener('pagehide', () => { leave(); clearExport(); capture.disconnect(); capture.attempted = false; clip = null; });
  function tick(now = performance.now()) {
    capture.tick(); audioPreview.tick();
    if (cold()) leave();
    if (previewing && sound.checked && audioPreview.state.status !== 'playing') stopPreview();
    if (previewing && (now - previewAt) / 1000 >= end - start) { stopPreview(); draw(end); }
    else if (previewing && now - lastDraw >= 40) { lastDraw = now; draw(start + (now - previewAt) / 1000); }
    const busy = !!exportController;
    const unavailable = saving || busy || !capture.ready || capture.seconds < .5; setProp(save,'disabled',unavailable); setProp(dockButton,'disabled',unavailable);
    put(buffered, capture.error || (capture.ready ? `ROLLING · ${capture.seconds.toFixed(1)} / 30 s` : cold() ? 'MASTER OFF · buffer cleared' : 'Waiting for running master audio'));
    put(dockButton, busy ? 'EXPORTING…' : 'SAVE 30s');
    for (const input of [dj, title, color, from.input, to.input, sound]) setProp(input,'disabled',busy);
    setProp(exportButton,'disabled',busy || cold() || !videoExportSupported()); setProp(play,'disabled',busy || cold()); setProp(discard,'disabled',busy);
    setProp(cancel,'hidden',!busy); setProp(exportProgress,'hidden',!busy); setProp(exportProgress,'value',progress);
    if (!videoExportSupported() && clip && !busy) exportButton.title = 'This browser does not support vertical video encoding.';
  }
  return { root, dockButton, capture, tick, leave, save: saveMoment, get clip() { return clip; }, get exporting() { return !!exportController; }, get blob() { return exportBlob; }, setReveal(fn) { reveal = fn; } };
}
