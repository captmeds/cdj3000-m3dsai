// Copyright (c) 2026 M3DS AI. All rights reserved. See LICENSE.
// Set Breakdown panel. Files stay in this tab. Hand tracking is skin colour plus
// motion, mapped onto a fixed frontal booth. AUDIO AGREES is a spectrogram match.

import {
  AUDIO_LIMIT_SECONDS, VISION_LIMIT_SECONDS, CONTROL_ZONES, agreementText, analyseDemo,
  analyseSet, demoHandAt, handBlobs, monoFromAudioBuffer, monoFromSource,
} from '../analysis/set-breakdown.js';

const el = (tag, className = '', text = '') => Object.assign(document.createElement(tag), { className, textContent: text });
const KIND_COLOR = { filter: '#ffe14a', eq: '#4ad2ff', transition: '#ff8a3d', loop: '#3dff9a', effect: '#c46bff', level: '#ff5ad2', gesture: '#9bffd8' };

const clock = (t) => {
  const s = Math.max(0, t);
  const m = Math.floor(s / 60);
  return `${m}:${(s - m * 60).toFixed(1).padStart(4, '0')}`;
};

export function attachSetBreakdown(app) {
  const root = el('section', 'set-breakdown');
  root.id = 'set-breakdown';
  root.hidden = true;
  root.setAttribute('aria-label', 'Set breakdown');
  const bar = el('header', 'sb-bar');
  const title = el('h2', 'sb-title', 'SET BREAKDOWN');
  const status = el('p', 'sb-status', 'Upload a set, or play the demo clip. Audio never leaves this browser.');
  status.setAttribute('role', 'status');
  const actions = el('div', 'sb-actions');
  const demoButton = el('button', '', 'DEMO CLIP');
  demoButton.type = 'button';
  demoButton.id = 'set-breakdown-demo';
  const fileLabel = el('label', 'sb-upload', 'UPLOAD');
  const fileInput = el('input');
  fileInput.type = 'file';
  fileInput.id = 'set-breakdown-file';
  fileInput.accept = 'video/*,audio/*,.wav,.mp3,.flac,.aiff,.aif,.m4a,.ogg,.mp4,.webm,.mov';
  fileInput.hidden = true;
  fileLabel.append(fileInput);
  const play = el('button', '', 'PLAY');
  play.type = 'button';
  play.id = 'set-breakdown-play';
  play.disabled = true;
  const closeButton = el('button', '', 'CLOSE');
  closeButton.type = 'button';
  closeButton.id = 'set-breakdown-close';
  actions.append(demoButton, fileLabel, play, closeButton);
  bar.append(title, status, actions);

  const main = el('div', 'sb-main');
  const picture = el('div', 'sb-picture');
  const video = el('video', 'sb-video');
  video.playsInline = true;
  video.hidden = true;
  video.setAttribute('aria-label', 'Set video');
  const canvas = el('canvas', 'sb-canvas');
  canvas.width = 640;
  canvas.height = 360;
  canvas.setAttribute('aria-label', 'Set picture');
  const labels = el('div', 'sb-labels');
  picture.append(video, canvas, labels);
  const side = el('div', 'sb-side');
  const bpm = el('p', 'sb-bpm');
  const bpmValue = el('span', 'sb-bpm-value', '—');
  bpm.append(bpmValue, el('span', 'sb-bpm-unit', 'BPM'));
  const spec = el('canvas', 'sb-spec');
  spec.width = 360;
  spec.height = 64;
  spec.setAttribute('aria-label', 'Colour spectrogram');
  const note = el('p', 'sb-note', 'BPM and the spectrogram are measured. Filter, EQ, loop, echo and transition marks are rules on that spectrum. Hands are skin colour and motion on a fixed frontal booth map. AUDIO AGREES means both describe the same control. ? means they do not.');
  side.append(bpm, spec, note);
  main.append(picture, side);

  const timeline = el('div', 'sb-timeline');
  timeline.tabIndex = 0;
  timeline.setAttribute('role', 'slider');
  timeline.setAttribute('aria-label', 'Set timeline');
  timeline.setAttribute('aria-valuemin', '0');
  const markers = el('canvas', 'sb-markers');
  markers.height = 28;
  const playhead = el('div', 'sb-playhead');
  timeline.append(markers, playhead);
  const list = el('ol', 'sb-events');
  root.append(bar, main, timeline, list);
  document.body.append(root);

  const toggle = el('button', 'meta-btn', 'SET BREAKDOWN');
  toggle.type = 'button';
  toggle.id = 'breakdown-toggle';
  toggle.setAttribute('aria-expanded', 'false');
  toggle.setAttribute('aria-controls', 'set-breakdown');
  (document.querySelector('#nav-setup-panel') || document.querySelector('.header-meta') || document.body).append(toggle);

  let report = null, shown = 0, playing = false, raf = 0, audioCtx = null, sourceNode = null, playFrom = 0, playOrigin = 0, objectUrl = '', busy = false, media = null;

  const say = (text) => { status.textContent = text; };
  const duration = () => report?.duration || 0;

  function stop(resetLabel = true) {
    playing = false;
    cancelAnimationFrame(raf);
    sourceNode?.stop?.();
    sourceNode = null;
    video.pause();
    if (media && media !== video) media.pause();
    if (resetLabel) play.textContent = 'PLAY';
  }

  function paintDemo(t) {
    const ctx = canvas.getContext('2d');
    const w = canvas.width, h = canvas.height;
    ctx.fillStyle = '#07090e';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#1d4a3c';
    ctx.lineWidth = 2;
    for (const zone of CONTROL_ZONES) ctx.strokeRect(zone.x * w + 1, zone.y * h + 1, zone.w * w - 2, zone.h * h - 2);
    ctx.fillStyle = '#245e4c';
    ctx.font = '12px ui-monospace, monospace';
    ctx.fillText('DECK A', 18, 28);
    ctx.fillText('MIXER', w * 0.42, 28);
    ctx.fillText('DECK B', w * 0.78, 28);
    const hand = demoHandAt(t);
    if (!hand) return;
    ctx.beginPath();
    ctx.fillStyle = '#d69c78';
    ctx.arc(hand.x * w, hand.y * h, 16, 0, Math.PI * 2);
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#ffe14a';
    ctx.stroke();
  }

  function paintLabels(t) {
    labels.replaceChildren();
    if (!report) return;
    for (const event of report.events) {
      const end = event.t + Math.max(0.4, event.duration || 0);
      if (t < event.t - 0.08 || t > end) continue;
      const zone = CONTROL_ZONES.find((item) => item.id === event.controlId);
      const hand = report.demo ? demoHandAt(t) : null;
      const useHand = hand && event.source !== 'audio';
      const tag = el('div', 'sb-tag' + (event.agreement === 'confirmed' ? ' agrees' : event.agreement === 'audio' ? ' audio' : ' unsure'));
      tag.style.left = `${((useHand ? hand.x : zone ? zone.x + zone.w / 2 : 0.5) * 100).toFixed(2)}%`;
      tag.style.top = `${((useHand ? hand.y : zone ? zone.y + zone.h / 2 : 0.3) * 100).toFixed(2)}%`;
      tag.append(el('b', '', event.label), el('span', '', agreementText(event.agreement)));
      labels.append(tag);
    }
  }

  function paintMarkers() {
    const width = Math.max(320, timeline.clientWidth || 640);
    const ratio = window.devicePixelRatio || 1;
    markers.width = Math.round(width * ratio);
    markers.height = Math.round(28 * ratio);
    const ctx = markers.getContext('2d');
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.fillStyle = '#0c1016';
    ctx.fillRect(0, 0, width, 28);
    const total = duration() || 1;
    for (const event of report?.events || []) {
      const x = (event.t / total) * width;
      const w = Math.max(3, ((event.duration || 0.15) / total) * width);
      ctx.globalAlpha = event.agreement === 'unconfirmed' ? 0.55 : 1;
      ctx.fillStyle = KIND_COLOR[event.kind] || '#d6ff4a';
      ctx.fillRect(x, 6, w, 16);
    }
    ctx.globalAlpha = 1;
  }

  function paintSpec() {
    const image = report?.spectrogram;
    if (!image) return;
    spec.width = image.columns;
    spec.height = image.rows;
    spec.getContext('2d').putImageData(new ImageData(image.rgba, image.columns, image.rows), 0, 0);
  }

  function render(t = shown) {
    const total = duration();
    shown = total ? Math.max(0, Math.min(total, t)) : 0;
    if (report?.demo) { canvas.hidden = false; video.hidden = true; paintDemo(shown); }
    else if (video.src && !video.hidden) canvas.hidden = true;
    paintLabels(shown);
    const totalSafe = total || 1;
    playhead.style.left = `${(shown / totalSafe) * 100}%`;
    timeline.setAttribute('aria-valuemax', String(total || 0));
    timeline.setAttribute('aria-valuenow', shown.toFixed(2));
    timeline.setAttribute('aria-valuetext', clock(shown));
  }

  function highlight(controlId) {
    for (const node of document.querySelectorAll('.breakdown-hot')) node.classList.remove('breakdown-hot');
    if (!controlId) return null;
    const node = document.querySelector(`[data-breakdown="${CSS.escape(controlId)}"]`);
    if (!node) return null;
    node.classList.add('breakdown-hot');
    if (!node.getClientRects().length && app.mobile?.show) {
      const view = controlId.startsWith('deckA') ? 'A' : controlId.startsWith('deckB') ? 'B' : 'mixer';
      app.mobile.show(view);
      for (const button of document.querySelectorAll('[data-view]')) button.setAttribute('aria-pressed', String(button.dataset.view === view));
    }
    const scroller = document.querySelector('.rig-scroll');
    const rect = node.getBoundingClientRect();
    const limit = root.hidden ? innerHeight - 24 : root.getBoundingClientRect().top - 12;
    if (scroller && rect.height && (rect.top < 80 || rect.bottom > limit)) scroller.scrollTop += rect.top - 110;
    return node;
  }

  function showEvents() {
    list.replaceChildren();
    for (const event of report?.events || []) {
      const item = el('li');
      const button = el('button', 'sb-event', `${clock(event.t)}   ${event.label}`);
      button.type = 'button';
      button.dataset.agreement = event.agreement;
      button.dataset.control = event.controlId || '';
      button.dataset.kind = event.kind;
      button.title = event.detail || '';
      const badge = el('span', 'sb-badge ' + event.agreement, agreementText(event.agreement));
      button.append(badge);
      button.addEventListener('click', () => {
        stop();
        if (video.src && !video.hidden) video.currentTime = event.t;
        if (media && media !== video) media.currentTime = event.t;
        render(event.t);
        highlight(event.controlId);
        for (const other of list.querySelectorAll('.sb-event')) other.classList.toggle('on', other === button);
      });
      item.append(button);
      list.append(item);
    }
  }

  function publish(next, { demo = false, truncated = false, vision = false } = {}) {
    stop();
    report = { ...next, demo };
    const confident = report.bpmConfidence >= 0.35;
    bpmValue.textContent = confident ? report.bpm.toFixed(1) : '~' + report.bpm.toFixed(0);
    bpmValue.title = confident ? 'Onset autocorrelation' : 'Low confidence tempo';
    paintSpec();
    paintMarkers();
    showEvents();
    play.disabled = false;
    const first = report.events.find((event) => event.agreement === 'confirmed') || report.events[0];
    render(first?.t || 0);
    if (first?.controlId && first.agreement === 'confirmed') highlight(first.controlId);
    const agrees = report.events.filter((event) => event.agreement === 'confirmed').length;
    const marks = report.events.length;
    const extra = [
      truncated ? `First ${Math.round(report.duration)}s only.` : '',
      vision ? '' : demo ? 'Demo hands are tracked from the picture, not typed in.' : 'No picture, so hand tracking was skipped.',
    ].filter(Boolean).join(' ');
    say(`${marks} mark${marks === 1 ? '' : 's'} · ${agrees} confirmed by audio. ${extra}`.trim());
  }

  async function runDemo() {
    if (busy) return;
    busy = true;
    stop();
    releaseMedia();
    say('Measuring the demo clip…');
    try {
      await new Promise((resolve) => setTimeout(resolve, 16));
      publish(analyseDemo(), { demo: true, vision: true });
    } catch (error) {
      say(error.message || 'Could not analyse the demo clip.');
    } finally { busy = false; }
  }

  function releaseMedia() {
    video.pause();
    video.removeAttribute('src');
    video.hidden = true;
    video.load();
    media?.pause?.();
    media = null;
    if (objectUrl) URL.revokeObjectURL(objectUrl);
    objectUrl = '';
    canvas.hidden = false;
  }

  async function decodeFile(file) {
    const videoFile = /^video\/|video|\.(mp4|webm|mov|mkv|m4v)$/i.test(`${file.type} ${file.name}`);
    if (!videoFile) {
      try {
        const ctx = new AudioContext();
        const audio = await ctx.decodeAudioData((await file.arrayBuffer()).slice(0));
        await ctx.close();
        return { pcm: monoFromAudioBuffer(audio), videoFile };
      } catch { /* container needs the demuxer */ }
    }
    const { openSource } = await import('../audio/sources.js');
    const source = await openSource(file);
    return { pcm: await monoFromSource(source), videoFile };
  }

  async function trackHands(file) {
    objectUrl = URL.createObjectURL(file);
    video.src = objectUrl;
    video.hidden = false;
    canvas.hidden = true;
    video.muted = true;
    await new Promise((resolve, reject) => {
      video.onloadedmetadata = () => resolve();
      video.onerror = () => reject(new Error('This browser could not read that video.'));
    });
    const limit = Math.min(video.duration || VISION_LIMIT_SECONDS, VISION_LIMIT_SECONDS);
    const w = 160, h = 90;
    const scratch = el('canvas');
    scratch.width = w;
    scratch.height = h;
    const ctx = scratch.getContext('2d', { willReadFrequently: true });
    const frames = [];
    let prev = null, hands = [];
    video.playbackRate = Math.min(8, Math.max(1, limit / 8));
    await video.play();
    await new Promise((resolve) => {
      let settled = false;
      const finish = () => {
        if (settled) return;
        settled = true;
        clearInterval(poll);
        video.pause();
        video.playbackRate = 1;
        resolve();
      };
      const grab = () => {
        if (settled) return;
        const t = video.currentTime || 0;
        if (video.ended || t >= limit - 0.04) return finish();
        if (!frames.length || t - frames.at(-1).t >= 1 / 6) {
          ctx.drawImage(video, 0, 0, w, h);
          const data = ctx.getImageData(0, 0, w, h).data;
          hands = handBlobs(data, prev, w, h, hands);
          prev = new Uint8ClampedArray(data);
          frames.push({ t, hands: hands.map((hand) => ({ x: hand.x, y: hand.y })) });
          say(`Tracking hands ${t.toFixed(1)} / ${limit.toFixed(0)}s`);
        }
        if (video.requestVideoFrameCallback) video.requestVideoFrameCallback(() => grab());
        else requestAnimationFrame(grab);
      };
      const poll = setInterval(() => { if (video.ended || (video.currentTime || 0) >= limit - 0.04) finish(); }, 200);
      if (video.requestVideoFrameCallback) video.requestVideoFrameCallback(() => grab());
      else requestAnimationFrame(grab);
    });
    video.currentTime = 0;
    video.muted = false;
    return { frames, truncatedVision: (video.duration || 0) > VISION_LIMIT_SECONDS + 0.2 };
  }

  async function runFile(file) {
    if (!file || busy) return;
    busy = true;
    stop();
    releaseMedia();
    say(`Reading ${file.name}…`);
    try {
      const videoFile = /^video\/|video|\.(mp4|webm|mov|mkv|m4v)$/i.test(`${file.type} ${file.name}`);
      const decoded = decodeFile(file);
      const hands = videoFile ? trackHands(file) : Promise.resolve(null);
      const [{ pcm }, vision] = await Promise.all([decoded, hands]);
      if (!pcm.mono?.length) throw new Error('No audio in that file.');
      say('Building the spectrogram…');
      await new Promise((resolve) => setTimeout(resolve, 16));
      const analysis = analyseSet(pcm.mono, pcm.sampleRate, { frames: vision?.frames || null });
      if (!videoFile) {
        objectUrl = URL.createObjectURL(file);
        media = el('audio');
        media.src = objectUrl;
        media.preload = 'auto';
      }
      publish(analysis, { demo: false, truncated: pcm.truncated || !!vision?.truncatedVision, vision: !!vision });
    } catch (error) {
      say(error.message || 'Could not read that file.');
    } finally { busy = false; }
  }

  function tick() {
    if (!playing) return;
    const t = !canvas.hidden && report?.demo
      ? playFrom + ((audioCtx?.currentTime || 0) - playOrigin)
      : (video.src && !video.hidden ? video.currentTime : media?.currentTime || shown);
    if (t >= duration() - 0.02) { render(0); stop(); return; }
    render(t);
    raf = requestAnimationFrame(tick);
  }

  async function togglePlay() {
    if (!report) return;
    if (playing) { stop(); return; }
    if (video.src && !video.hidden) {
      video.currentTime = shown;
      video.muted = false;
      await video.play();
    } else if (media) {
      media.currentTime = shown;
      await media.play();
    } else if (report.demo && report.clip) {
      audioCtx = audioCtx || new AudioContext();
      if (audioCtx.state === 'suspended') await audioCtx.resume();
      const clip = report.clip;
      const buffer = audioCtx.createBuffer(1, clip.mono.length, clip.sampleRate);
      buffer.getChannelData(0).set(clip.mono);
      sourceNode = audioCtx.createBufferSource();
      sourceNode.buffer = buffer;
      sourceNode.connect(audioCtx.destination);
      sourceNode.onended = () => { if (playing) stop(); };
      playFrom = shown;
      playOrigin = audioCtx.currentTime;
      sourceNode.start(0, Math.min(shown, clip.duration - 0.05));
    }
    playing = true;
    play.textContent = 'PAUSE';
    tick();
  }

  function open() {
    root.hidden = false;
    toggle.setAttribute('aria-expanded', 'true');
    document.body.classList.add('set-breakdown-open');
  }
  function close() {
    stop();
    root.hidden = true;
    toggle.setAttribute('aria-expanded', 'false');
    document.body.classList.remove('set-breakdown-open');
    for (const node of document.querySelectorAll('.breakdown-hot')) node.classList.remove('breakdown-hot');
  }

  toggle.addEventListener('click', () => (root.hidden ? open() : close()));
  closeButton.addEventListener('click', close);
  demoButton.addEventListener('click', () => { open(); runDemo(); });
  fileInput.addEventListener('change', () => { const file = fileInput.files?.[0]; fileInput.value = ''; open(); runFile(file); });
  play.addEventListener('click', () => togglePlay().catch((error) => say(error.message || 'Playback failed.')));
  timeline.addEventListener('click', (event) => {
    const rect = timeline.getBoundingClientRect();
    const t = ((event.clientX - rect.left) / rect.width) * (duration() || 0);
    stop();
    if (video.src && !video.hidden) video.currentTime = t;
    if (media) media.currentTime = t;
    render(t);
  });
  timeline.addEventListener('keydown', (event) => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    stop();
    render(shown + (event.key === 'ArrowRight' ? 0.5 : -0.5));
  });
  window.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && !root.hidden && !event.target.closest('input, textarea')) close();
  });
  window.addEventListener('pagehide', () => { stop(); releaseMedia(); audioCtx?.close?.(); });

  const api = {
    open, close, highlight,
    get report() { return report; },
    get time() { return shown; },
    limits: { audio: AUDIO_LIMIT_SECONDS, vision: VISION_LIMIT_SECONDS },
  };
  return api;
}
