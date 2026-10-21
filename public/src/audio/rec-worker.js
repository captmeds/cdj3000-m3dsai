// Copyright (c) 2026 M3DS AI. All rights reserved. See LICENSE.
/**
 * MIX RECORDING encoder (extra), off the main thread. Takes the master out as planar
 * Float32 at the AudioContext's rate, resamples (linear, stateful) to the chosen rate
 * when they differ, and encodes as it goes: WAV 16/24-bit PCM, or MP3 CBR with the
 * vendored MIT audiobox encoder (public/vendor/audiobox). Encoded bytes are posted back
 * as they are made, so the page can stream them to disk.
 */
import { Mp3StreamEncoder } from '../../vendor/audiobox/mp3/encoder.js';

let cfg = null; let mp3 = null; let frames = 0; let resampler = null;

export function wavHeader({ rate, bits, channels = 2, frames: n }) {
  const block = channels * (bits / 8); const data = n * block;
  const h = new DataView(new ArrayBuffer(44));
  const str = (o, t) => { for (let i = 0; i < 4; i += 1) h.setUint8(o + i, t.charCodeAt(i)); };
  str(0, 'RIFF'); h.setUint32(4, Math.min(0xffffffff, 36 + data), true); str(8, 'WAVE'); str(12, 'fmt ');
  h.setUint32(16, 16, true); h.setUint16(20, 1, true); h.setUint16(22, channels, true); h.setUint32(24, rate, true);
  h.setUint32(28, rate * block, true); h.setUint16(32, block, true); h.setUint16(34, bits, true); str(36, 'data'); h.setUint32(40, Math.min(0xffffffff, data), true);
  return new Uint8Array(h.buffer);
}

export function pcmBytes(l, r, bits) {
  const n = l.length; const out = new Uint8Array(n * 2 * (bits / 8)); const v = new DataView(out.buffer); let o = 0;
  for (let i = 0; i < n; i += 1) {
    for (const s of [l[i], r[i]]) {
      const x = Math.max(-1, Math.min(1, s));
      if (bits === 16) { v.setInt16(o, Math.round(x * 32767), true); o += 2; } else {
        const q = Math.round(x * 8388607); v.setUint8(o, q & 255); v.setUint8(o + 1, (q >> 8) & 255); v.setUint8(o + 2, (q >> 16) & 255); o += 3;
      }
    }
  }
  return out;
}

/** Linear resampler that keeps its phase and last sample across blocks. */
export function makeResampler(from, to) {
  if (from === to) return (l, r) => [l, r];
  const step = from / to; let pos = 0; let lastL = 0; let lastR = 0;
  return (l, r) => {
    const n = l.length; const count = Math.max(0, Math.floor((n - pos) / step) + 1);
    const ol = new Float32Array(count); const or = new Float32Array(count); let k = 0;
    for (; k < count; k += 1) {
      const p = pos + k * step; const i = Math.floor(p); const f = p - i;
      if (i >= n) break;
      const l0 = i < 0 ? lastL : l[i]; const r0 = i < 0 ? lastR : r[i];
      const l1 = i + 1 < n ? l[i + 1] : l[n - 1]; const r1 = i + 1 < n ? r[i + 1] : r[n - 1];
      if (i === n - 1) { ol[k] = l0; or[k] = r0; } else { ol[k] = l0 + (l1 - l0) * f; or[k] = r0 + (r1 - r0) * f; }
    }
    pos = pos + k * step - n; lastL = l[n - 1]; lastR = r[n - 1];
    return [ol.subarray(0, k), or.subarray(0, k)];
  };
}

function post(bytes, extra = {}) { self.postMessage({ type: 'bytes', bytes, frames, ...extra }, [bytes.buffer]); }

if (typeof self !== "undefined") self.onmessage = (e) => {
  const m = e.data;
  try {
    if (m.type === 'start') {
      cfg = m.config; frames = 0; resampler = makeResampler(m.inputRate, cfg.rate);
      mp3 = cfg.format === 'mp3' ? new Mp3StreamEncoder({ sampleRate: cfg.rate, channels: 2, bitrate: cfg.bitrate }) : null;
      if (!mp3) post(wavHeader({ rate: cfg.rate, bits: cfg.bits, frames: 0 }));
    } else if (m.type === 'pcm' && cfg) {
      const [l, r] = resampler(m.l, m.r); frames += l.length;
      const bytes = mp3 ? mp3.push([l, r]) : pcmBytes(l, r, cfg.bits);
      if (bytes.length) post(bytes);
    } else if (m.type === 'stop' && cfg) {
      const tail = mp3 ? mp3.flush() : new Uint8Array(0);
      self.postMessage({ type: 'done', bytes: tail, frames, header: mp3 ? null : wavHeader({ rate: cfg.rate, bits: cfg.bits, frames }) }, [tail.buffer]);
      cfg = null; mp3 = null;
    }
  } catch (error) { self.postMessage({ type: 'error', message: String(error && error.message || error) }); }
};
