// Copyright (c) 2026 M3DS AI. All rights reserved. See LICENSE.
import { trimFrames } from './moment-ring.js';
import { exportJpegMov } from './moment-mov.js';
export const MOMENT_COLORS = { Mint: '#70e6c5', Blue: '#69c8ff', Amber: '#ffb86b' };
export function momentBrand(value = {}) {
  const clean = (v, length, fallback) => typeof v === 'string' ? v.trim().slice(0, length) || fallback : fallback;
  return { dj: clean(value.dj, 32, 'Your DJ name'), title: clean(value.title, 48, 'A moment in the mix'), color: Object.hasOwn(MOMENT_COLORS, value.color) ? value.color : 'Mint' };
}
export function momentAudio(clip, trim) {
  const buffer = new AudioBuffer({ numberOfChannels: 2, length: trim.to - trim.from, sampleRate: clip.rate });
  for (let ch = 0; ch < 2; ch++) buffer.copyToChannel(clip.planes[ch].subarray(trim.from, trim.to), ch); return buffer;
}
export function momentEnvelope(clip) {
  const out = new Float32Array(720), left = clip.planes[0], right = clip.planes[1];
  const step = Math.max(1, Math.floor(left.length / 60000));
  for (let i = 0; i < left.length; i += step) { const bin = Math.min(719, Math.floor(i / left.length * 720)); out[bin] = Math.max(out[bin], Math.abs(left[i]), Math.abs(right[i])); }
  return out;
}
export function videoMime(Recorder = globalThis.MediaRecorder) {
  return ['video/mp4', 'video/webm;codecs=vp8,opus', 'video/webm'].find(type => Recorder?.isTypeSupported(type)) || null;
}
export const videoExportSupported = () => !!videoMime() || typeof globalThis.HTMLCanvasElement?.prototype.toBlob === 'function';
const time = v => `${Math.floor(v / 60)}:${String(Math.floor(v % 60)).padStart(2, '0')}`;
export function drawMoment(canvas, clip, brand, offset, trim, envelope) {
  const c = canvas.getContext('2d'), w = canvas.width, h = canvas.height, accent = MOMENT_COLORS[brand.color];
  c.save(); c.scale(w / 720, h / 1280);
  const bg = c.createLinearGradient(0, 0, 720, 1280); bg.addColorStop(0, '#142c40'); bg.addColorStop(1, '#070c17'); c.fillStyle = bg; c.fillRect(0, 0, 720, 1280);
  c.fillStyle = accent; c.fillRect(48, 70, 48, 5); c.font = 'bold 21px system-ui'; c.fillText('PRODJ3000', 112, 84);
  c.fillStyle = '#b9cadd'; c.font = '18px system-ui'; c.fillText('MIX MOMENTS', 48, 132);
  c.fillStyle = '#ffffff'; c.font = 'bold 46px system-ui';
  const words = brand.title.split(/\s+/); let line = '', y = 250;
  for (const word of words) { const next = `${line} ${word}`.trim(); if (c.measureText(next).width > 620 && line) { c.fillText(line, 48, y, 620); y += 57; line = word; } else line = next; }
  c.fillText(line, 48, y, 620); c.font = '25px system-ui'; c.fillStyle = accent; c.fillText(brand.dj, 48, y + 55, 620);
  const at = Math.min(trim.end, Math.max(trim.start, offset));
  const state = [...(clip.history || [])].reverse().find(row => row.at <= at) || clip.history?.[0];
  for (let i = 0; i < 2; i++) {
    const d = state?.decks?.[i], x = 207 + i * 306, playing = !!d?.playing;
    c.strokeStyle = playing ? (i ? '#ffb86b' : '#69c8ff') : '#52657b'; c.lineWidth = 6; c.beginPath(); c.arc(x, 555, 109, 0, Math.PI * 2); c.stroke();
    c.fillStyle = '#0c1725'; c.beginPath(); c.arc(x, 555, 95, 0, Math.PI * 2); c.fill();
    c.save(); c.translate(x, 555); c.rotate(playing ? ((d.position || 0) + at - (state?.at || 0)) * 1.8 : 0); c.fillStyle = accent; c.fillRect(-4, -85, 8, 26); c.restore();
    c.textAlign = 'center'; c.fillStyle = '#eaf3ff'; c.font = 'bold 20px system-ui'; c.fillText(`DECK ${i + 1}`, x, 548);
    c.font = '17px system-ui'; c.fillStyle = '#b9cadd'; c.fillText(playing ? `${Number(d.bpm || 0).toFixed(1)} BPM` : 'READY', x, 582); c.textAlign = 'left';
  }
  c.fillStyle = '#b9cadd'; c.font = '18px system-ui'; c.fillText(state?.fx || 'MASTER MIX', 48, 724, 624);
  c.fillStyle = '#0a1523'; c.fillRect(48, 770, 624, 208);
  const first = trim.start / clip.duration, span = trim.duration / clip.duration;
  for (let x = 0; x < 624; x += 4) {
    const bin = Math.max(0, Math.min(719, Math.floor((first + x / 624 * span) * 720))), amplitude = envelope?.[bin] || 0;
    c.fillStyle = x / 624 <= (at - trim.start) / trim.duration ? accent : '#3a526d';
    const height = Math.max(3, Math.min(170, amplitude * 170)); c.fillRect(48 + x, 874 - height / 2, 2, height);
  }
  const progress = Math.max(0, Math.min(1, (at - trim.start) / trim.duration));
  c.fillStyle = '#3a526d'; c.fillRect(48, 1020, 624, 4); c.fillStyle = accent; c.fillRect(48, 1020, 624 * progress, 4);
  c.font = '20px system-ui'; c.fillStyle = '#eaf3ff'; c.fillText(`${time(at - trim.start)} / ${time(trim.duration)}`, 48, 1067);
  c.fillStyle = '#b9cadd'; c.font = '18px system-ui'; c.fillText('MAKE YOUR OWN MIX', 48, 1165);
  c.fillStyle = accent; c.font = 'bold 23px system-ui'; c.fillText('prodj3000.m3dsai.com', 48, 1205); c.restore();
}
// Independent silent encoding graph: recorded PCM goes only to the recorder's
// MediaStreamDestination. Never enters the rig master, headphone or device graph.
export async function exportMoment({ clip, start, end, brand, signal, onProgress = () => {} }) {
  const trim = trimFrames(clip, start, end), mime = videoMime();
  if (mime ? !HTMLCanvasElement.prototype.captureStream : !videoExportSupported()) throw Error('Vertical video export is unavailable in this browser. Try a current Chrome or Safari.');
  if (signal?.aborted) throw new DOMException('Export canceled', 'AbortError');
  const canvas = document.createElement('canvas'); canvas.width = 720; canvas.height = 1280;
  const envelope = momentEnvelope(clip); drawMoment(canvas, clip, brand, trim.start, trim, envelope);
  if (!mime) {
    try { return await exportJpegMov({ clip, trim, canvas, draw: offset => drawMoment(canvas, clip, brand, offset, trim, envelope), signal, onProgress }); }
    finally { canvas.width = canvas.height = 1; }
  }
  const AC = globalThis.AudioContext || globalThis.webkitAudioContext;
  const ctx = new AC({ sampleRate: clip.rate }); let video, stream, source, recorder, timer, watchdog;
  let abortListener, hiddenListener;
  try {
    await ctx.resume();
    if (signal?.aborted) throw new DOMException('Export canceled', 'AbortError');
    video = canvas.captureStream(24); const destination = ctx.createMediaStreamDestination();
    source = ctx.createBufferSource(); source.buffer = momentAudio(clip, trim); source.connect(destination);
    stream = new MediaStream([...video.getVideoTracks(), ...destination.stream.getAudioTracks()]);
    recorder = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 2500000, audioBitsPerSecond: 192000 });
    return await new Promise((resolve, reject) => {
      const parts = []; let bytes = 0, settled = false, stopped = false, started;
      const finish = error => { if (settled) return; settled = true; error ? reject(error) : resolve(new Blob(parts, { type: recorder.mimeType || mime })); };
      const stop = () => { if (stopped) return; stopped = true; clearInterval(timer); try { recorder.stop(); } catch (error) { finish(error); } };
      recorder.ondataavailable = event => {
        if (!event.data.size || settled) return; bytes += event.data.size;
        if (bytes > 64 * 1048576) { finish(Error('Export exceeded the 64 MB limit. Try a shorter trim.')); stop(); } else parts.push(event.data);
      };
      recorder.onerror = event => { finish(Error(`Video encoding failed${event.error?.message ? `: ${event.error.message}` : ''}. Your saved moment is still available.`)); stop(); };
      recorder.onstop = () => { if (!parts.length) finish(Error('The browser produced an empty video. Try again.')); else finish(); };
      abortListener = () => { finish(new DOMException('Export canceled', 'AbortError')); stop(); };
      hiddenListener = () => { if (document.hidden) { finish(Error('Export paused by leaving this tab. Keep it visible and try again.')); stop(); } };
      signal?.addEventListener('abort', abortListener, { once: true }); document.addEventListener('visibilitychange', hiddenListener);
      // Keep this bounded clip in one native recording. WebKit can emit an empty
      // final chunk with timeslices, dropping the tail despite a full source run.
      recorder.start(); started = ctx.currentTime + .025; source.start(started);
      source.onended = () => { drawMoment(canvas, clip, brand, trim.end, trim, envelope); onProgress(1); stop(); };
      timer = setInterval(() => {
        if (ctx.state !== 'running') { finish(Error('Export audio was interrupted. Try again.')); stop(); return; }
        const elapsed = Math.max(0, Math.min(trim.duration, ctx.currentTime - started));
        drawMoment(canvas, clip, brand, trim.start + elapsed, trim, envelope); onProgress(elapsed / trim.duration);
        if (elapsed >= trim.duration + .1) stop();
      }, 1000 / 24);
      watchdog = setTimeout(() => { finish(Error('Export timed out. Your saved moment is still available.')); stop(); }, (trim.duration + 12) * 1000);
    });
  } finally {
    clearInterval(timer); clearTimeout(watchdog); signal?.removeEventListener('abort', abortListener); document.removeEventListener('visibilitychange', hiddenListener);
    if (source) { source.onended = null; try { source.stop(); } catch { /* ended */ } source.disconnect(); }
    if (recorder?.state !== 'inactive') try { recorder?.stop(); } catch { /* failed start */ }
    for (const track of stream?.getTracks() || video?.getTracks() || []) track.stop();
    await ctx.close().catch(() => {}); canvas.width = canvas.height = 1;
  }
}
