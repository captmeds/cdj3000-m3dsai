// Copyright (c) 2026 M3DS AI. All rights reserved. See LICENSE.
// Container header parsing without a decoder:
//  - WAV (RIFF/WAVE, incl. WAVE_FORMAT_EXTENSIBLE) and AIFF/AIFC sample layouts, so
//    uncompressed PCM can be streamed by byte range from any position;
//  - ID3v2 tag length and the MP3 Xing/Info + LAME gapless fields (encoder delay and
//    padding), so MP3s start sample-accurately.
// Works on Uint8Arrays / async readers, identical under Node and in the track worker.

/** Output delay of the MP3 synthesis filterbank, in samples. */
export const MP3_DECODER_DELAY = 529;

const fourcc = (b, i) => String.fromCharCode(b[i], b[i + 1], b[i + 2], b[i + 3]);
const dv = (b) => new DataView(b.buffer, b.byteOffset, b.byteLength);

const INT_BITS = [8, 16, 24, 32];
const FLOAT_BITS = [32, 64];

function parseWavFmt(body, info) {
  if (body.length < 16) return false;
  const v = dv(body);
  let tag = v.getUint16(0, true);
  info.channels = v.getUint16(2, true);
  info.sampleRate = v.getUint32(4, true);
  info.bytesPerFrame = v.getUint16(12, true);
  info.bits = v.getUint16(14, true);
  if (tag === 0xfffe && body.length >= 26) tag = v.getUint16(24, true); // sub-format GUID
  const enc = { 1: 'int', 3: 'float' }[tag];
  if (!enc) return false;
  info.encoding = enc;
  return true;
}

function parseAiffComm(body, info) {
  if (body.length < 18) return false;
  const v = dv(body);
  info.channels = v.getUint16(0);
  info.declaredFrames = v.getUint32(2);
  info.bits = v.getUint16(6);
  info.sampleRate = extendedFloat(body, 8);
  info.encoding = 'int';
  info.bytesPerFrame = info.channels * Math.ceil(info.bits / 8);
  if (!info.compressed || body.length < 22) return true;
  const kind = fourcc(body, 18);
  if (kind === 'NONE') return true;
  if (kind === 'sowt') { info.littleEndian = true; return true; }
  if (kind.toLowerCase() === 'fl32') {
    Object.assign(info, { encoding: 'float', bits: 32, bytesPerFrame: info.channels * 4 });
    return true;
  }
  return false;
}

/**
 * Sample layout of a WAV/AIFF file, or null if it is not uncompressed PCM.
 * `read(offset, length)` → Promise<Uint8Array>; `size` = file length.
 */
export async function readPcmLayout(read, size) {
  const head = await read(0, 12);
  if (head.length < 12) return null;
  const outer = fourcc(head, 0), form = fourcc(head, 8);
  let info;
  if (outer === 'RIFF' && form === 'WAVE') info = { container: 'wav', littleEndian: true };
  else if (outer === 'FORM' && (form === 'AIFF' || form === 'AIFC')) info = { container: 'aiff', littleEndian: false, compressed: form === 'AIFC' };
  else return null;
  const wav = info.container === 'wav';
  for (let pos = 12; pos + 8 <= size;) {
    const ch = await read(pos, 8);
    if (ch.length < 8) break;
    const id = fourcc(ch, 0);
    const len = dv(ch).getUint32(4, wav);
    const isData = id === (wav ? 'data' : 'SSND');
    const body = await read(pos + 8, isData ? Math.min(8, len) : Math.min(256, len));
    const start = pos + 8;
    if (wav && id === 'fmt ' && !parseWavFmt(body, info)) return null;
    if (!wav && id === 'COMM' && !parseAiffComm(body, info)) return null;
    if (isData) {
      if (wav) { info.dataOffset = start; info.dataBytes = len; }
      else {
        if (body.length < 8) return null;
        const skip = dv(body).getUint32(0);
        info.dataOffset = start + 8 + skip;
        info.dataBytes = len - 8 - skip;
      }
    }
    if (info.dataOffset !== undefined && info.channels !== undefined) break;
    pos = start + len + (len % 2);
  }
  return finalize(info, size);
}

function finalize(info, size) {
  const { container, encoding, bits, channels, sampleRate, dataOffset, bytesPerFrame, littleEndian } = info;
  if (!channels || !sampleRate || !bits || !bytesPerFrame || !encoding || dataOffset === undefined) return null;
  if (!(encoding === 'int' ? INT_BITS : FLOAT_BITS).includes(bits)) return null;
  // Streaming recorders leave 0 or 0xFFFFFFFF as length: then data runs to end of file.
  const rest = Math.max(0, size - dataOffset);
  const len = info.dataBytes > 0 && Number.isFinite(info.dataBytes) ? Math.min(rest, info.dataBytes) : rest;
  let frames = Math.floor(len / bytesPerFrame);
  if (info.declaredFrames !== undefined && info.declaredFrames < frames) frames = info.declaredFrames;
  return { container, encoding, bits, channels, sampleRate, dataOffset, frames, bytesPerFrame, littleEndian };
}

/** IEEE 754 80-bit extended float (AIFF sample rate). */
export function extendedFloat(b, at) {
  const exp = ((b[at] & 0x7f) << 8) + b[at + 1];
  let mant = 0;
  for (let k = 2; k < 10; k++) mant = mant * 256 + b[at + k];
  if (!exp && !mant) return 0;
  return (b[at] & 0x80 ? -mant : mant) * Math.pow(2, exp - 16446);
}

/** Byte range for frames [from, from+count), clamped to the file. */
export function pcmRange(layout, from, count) {
  const a = Math.min(Math.max(from, 0), layout.frames);
  const z = Math.max(a, Math.min(layout.frames, from + count));
  return { offset: layout.dataOffset + a * layout.bytesPerFrame, length: (z - a) * layout.bytesPerFrame, frames: z - a };
}

function decoderFor(layout, v) {
  const le = layout.littleEndian;
  if (layout.encoding === 'float') return layout.bits === 64 ? (i) => v.getFloat64(i, le) : (i) => v.getFloat32(i, le);
  switch (layout.bits) {
    case 8: return layout.container === 'wav' ? (i) => v.getUint8(i) / 128 - 1 : (i) => v.getInt8(i) / 128;
    case 16: return (i) => v.getInt16(i, le) / 0x8000;
    case 32: return (i) => v.getInt32(i, le) / 0x80000000;
    default: // 24-bit
      return le
        ? (i) => ((v.getInt8(i + 2) << 16) | (v.getUint8(i + 1) << 8) | v.getUint8(i)) / 0x800000
        : (i) => ((v.getInt8(i) << 16) | (v.getUint8(i + 1) << 8) | v.getUint8(i + 2)) / 0x800000;
  }
}

/** Interleaved PCM bytes → up to `keep` Float32Array planes. */
export function pcmToFloat(layout, bytes, frames, keep = 2) {
  const n = Math.min(keep, layout.channels);
  const get = decoderFor(layout, dv(bytes));
  const stride = layout.bytesPerFrame;
  const width = stride / layout.channels;
  const out = [];
  for (let c = 0; c < n; c++) {
    const p = new Float32Array(frames);
    for (let f = 0, i = c * width; f < frames; f++, i += stride) p[f] = get(i);
    out.push(p);
  }
  return out;
}

/** Size of a leading ID3v2 tag (header + body + optional footer), else 0. */
export function id3v2Length(b) {
  if (b.length < 10 || b[0] !== 0x49 || b[1] !== 0x44 || b[2] !== 0x33) return 0;
  const body = b[6] * 2097152 + b[7] * 16384 + b[8] * 128 + b[9];
  return 10 + body + ((b[5] & 0x10) ? 10 : 0);
}

function firstLayer3Header(b) {
  const end = Math.min(8192, b.length - 4);
  for (let i = 0; i < end; i++) {
    if (b[i] !== 0xff) continue;
    const x = b[i + 1], y = b[i + 2];
    if ((x & 0xe0) !== 0xe0) continue;
    if (((x >> 3) & 3) === 1 || ((x >> 1) & 3) !== 1) continue; // reserved version / not Layer III
    if ((y >> 4) === 15 || ((y >> 2) & 3) === 3) continue; // bad bitrate / reserved rate
    return i;
  }
  return -1;
}

/** Xing/Info gapless data: { delay, padding, frames, samplesPerFrame } or null. */
export function readMp3Gapless(b) {
  const at = firstLayer3Header(b);
  if (at < 0) return null;
  const v1 = ((b[at + 1] >> 3) & 3) === 3;
  const mono = (b[at + 3] >> 6) === 3;
  const sideInfo = v1 ? (mono ? 17 : 32) : (mono ? 9 : 17);
  const isTag = (i) => { const t = fourcc(b, i); return t === 'Xing' || t === 'Info'; };
  let tagAt = at + 4 + sideInfo;
  if (!isTag(tagAt)) { tagAt += 2; if (!isTag(tagAt)) return null; } // CRC-protected frame
  const v = dv(b);
  const flags = v.getUint32(tagAt + 4);
  let p = tagAt + 8;
  let frames = null;
  if (flags & 1) { frames = v.getUint32(p); p += 4; }
  p += (flags & 2 ? 4 : 0) + (flags & 4 ? 100 : 0) + (flags & 8 ? 4 : 0);
  let delay = null, padding = null;
  if (p + 24 <= b.length && /^(LAME|Lavc|Lavf|L3\.)/.test(fourcc(b, p))) {
    const q = p + 21; // past encoder id, revision, lowpass, replaygain, flags, bitrate
    delay = (b[q] << 4) | (b[q + 1] >> 4);
    padding = ((b[q + 1] & 15) << 8) | b[q + 2];
  }
  return { delay, padding, frames, samplesPerFrame: v1 ? 1152 : 576 };
}
