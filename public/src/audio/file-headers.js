// Portions (c) Dinkum, MIT, see THIRD-PARTY-NOTICES.md. Other parts Copyright (c) 2026 M3DS AI. All rights reserved. See LICENSE.
/**
 * What a file's own header says, read without a decoder: the sample layout of an
 * uncompressed WAV or AIFF file, and the gapless trim an MP3 encoder wrote into its
 * first frame.
 *
 * Uncompressed PCM needs no decoder at all. Its samples sit at a fixed place in the
 * file, so any stretch of the track is a byte range away (`pcmRange`), which is what
 * lets a WAV or AIFF stream from any position without reading what comes before it.
 * AIFF matters on its own: it is what a Mac library is full of, the demuxer the
 * rig uses does not read it, and Chromium's own decoder refuses it.
 *
 * An MP3 has no exact length or start in its frames. An encoder pads the start with
 * silence it knows the length of, and the decoder's filterbank adds 529 samples more;
 * LAME, and ffmpeg after it, write both numbers into the file's first frame (the
 * Xing/Info frame). A decoder that skips them is sample-for-sample on the source,
 * which the beat grid, the cue points saved against a track and INSTANT DOUBLES all
 * rely on; one that does not starts every MP3 late by about 25 ms.
 *
 * Every reader here takes bytes (or an async `read(offset, length)` over them), so it
 * runs the same under Node as in the track worker.
 */

/** Samples the MP3 synthesis filterbank delays its output by, on every decoder. */
export const MP3_DECODER_DELAY = 529;

const text = (bytes, at, length) => String.fromCharCode(...bytes.subarray(at, at + length));

/**
 * The layout of a WAV or AIFF file's samples, read chunk by chunk from the front:
 * `{ container, encoding, bits, channels, sampleRate, dataOffset, frames, bytesPerFrame,
 * littleEndian }`. `encoding` is `int` or `float`. Null when the file is neither, or is
 * compressed inside the container (an AIFC other than plain or byte-swapped PCM, a WAV
 * holding ADPCM), in which case it goes to a decoder like any other file.
 *
 * `read(offset, length)` resolves to a Uint8Array of at most `length` bytes; `size` is
 * the file's length. Chunks are walked by their sizes, so a large chunk before the
 * samples — cover art, a broadcast extension — is stepped over, not read.
 */
export async function readPcmLayout(read, size) {
  const head = await read(0, 12);
  if (head.length < 12) return null;
  const riff = text(head, 0, 4);
  const kind = text(head, 8, 4);
  if (riff === 'RIFF' && kind === 'WAVE') return walkChunks(read, size, { container: 'wav', littleEndian: true }, wavChunk);
  if (riff === 'FORM' && (kind === 'AIFF' || kind === 'AIFC')) {
    return walkChunks(read, size, { container: 'aiff', littleEndian: false, compressed: kind === 'AIFC' }, aiffChunk);
  }
  return null;
}

async function walkChunks(read, size, layout, visit) {
  // Chunk sizes are in the container's own byte order, whatever the samples' is.
  const littleEndian = layout.container === 'wav';
  let at = 12;
  while (at + 8 <= size) {
    const header = await read(at, 8);
    if (header.length < 8) break;
    const id = text(header, 0, 4);
    const view = new DataView(header.buffer, header.byteOffset, 8);
    const length = view.getUint32(4, littleEndian);
    // The format chunks are small and read whole; the sample chunk is only located.
    const wanted = id === 'data' || id === 'SSND' ? Math.min(8, length) : Math.min(length, 256);
    const body = await read(at + 8, wanted);
    if (visit(id, body, at + 8, layout, length) === false) return null;
    if (layout.dataOffset !== undefined && layout.channels !== undefined) break;
    at += 8 + length + (length & 1);
  }
  return finish(layout, size);
}

function wavChunk(id, body, at, layout, length) {
  const view = new DataView(body.buffer, body.byteOffset, body.byteLength);
  if (id === 'fmt ') {
    if (body.length < 16) return false;
    let format = view.getUint16(0, true);
    layout.channels = view.getUint16(2, true);
    layout.sampleRate = view.getUint32(4, true);
    layout.bytesPerFrame = view.getUint16(12, true);
    layout.bits = view.getUint16(14, true);
    // WAVE_FORMAT_EXTENSIBLE carries the real format in the first two bytes of its
    // sub-format GUID.
    if (format === 0xfffe && body.length >= 26) format = view.getUint16(24, true);
    if (format === 1) layout.encoding = 'int';
    else if (format === 3) layout.encoding = 'float';
    else return false;
  } else if (id === 'data') {
    layout.dataOffset = at;
    layout.dataBytes = length;
  }
  return true;
}

function aiffChunk(id, body, at, layout, length) {
  const view = new DataView(body.buffer, body.byteOffset, body.byteLength);
  if (id === 'COMM') {
    if (body.length < 18) return false;
    layout.channels = view.getUint16(0, false);
    layout.declaredFrames = view.getUint32(2, false);
    layout.bits = view.getUint16(6, false);
    layout.sampleRate = extendedFloat(body, 8);
    layout.encoding = 'int';
    layout.bytesPerFrame = layout.channels * Math.ceil(layout.bits / 8);
    if (layout.compressed && body.length >= 22) {
      const type = text(body, 18, 4);
      if (type === 'sowt') layout.littleEndian = true;
      else if (type === 'fl32' || type === 'FL32') {
        layout.encoding = 'float';
        layout.bits = 32;
        layout.bytesPerFrame = layout.channels * 4;
      } else if (type !== 'NONE') return false;
    }
  } else if (id === 'SSND') {
    if (body.length < 8) return false;
    // SSND opens with an offset to the first sample frame and a block size; the
    // samples start that many bytes past the eight of them.
    const offset = view.getUint32(0, false);
    layout.dataOffset = at + 8 + offset;
    layout.dataBytes = length - 8 - offset;
  }
  return true;
}

function finish(layout, size) {
  const { channels, sampleRate, bits, bytesPerFrame, dataOffset, encoding } = layout;
  if (!channels || !sampleRate || !bits || !bytesPerFrame || dataOffset === undefined || !encoding) return null;
  if (encoding === 'int' && ![8, 16, 24, 32].includes(bits)) return null;
  if (encoding === 'float' && ![32, 64].includes(bits)) return null;
  // A header's data length can be zero or 0xFFFFFFFF on a file written while
  // recording; the samples then run to the end of the file.
  const available = Math.max(0, size - dataOffset);
  const dataBytes = Number.isFinite(layout.dataBytes) && layout.dataBytes > 0 ? Math.min(layout.dataBytes, available) : available;
  let frames = Math.floor(dataBytes / bytesPerFrame);
  if (layout.declaredFrames !== undefined) frames = Math.min(frames, layout.declaredFrames);
  return {
    container: layout.container,
    encoding, bits, channels, sampleRate, dataOffset, frames, bytesPerFrame,
    littleEndian: layout.littleEndian,
  };
}

/** The 80-bit IEEE extended float AIFF stores its sample rate in. */
export function extendedFloat(bytes, at) {
  const sign = bytes[at] & 0x80 ? -1 : 1;
  const exponent = ((bytes[at] & 0x7f) << 8) | bytes[at + 1];
  let mantissa = 0;
  for (let i = 0; i < 8; i += 1) mantissa = mantissa * 256 + bytes[at + 2 + i];
  if (exponent === 0 && mantissa === 0) return 0;
  return sign * mantissa * 2 ** (exponent - 16383 - 63);
}

/** The byte range holding frames [from, from + count) of a PCM layout. */
export function pcmRange(layout, from, count) {
  const first = Math.max(0, Math.min(from, layout.frames));
  const last = Math.max(first, Math.min(from + count, layout.frames));
  return { offset: layout.dataOffset + first * layout.bytesPerFrame, length: (last - first) * layout.bytesPerFrame, frames: last - first };
}

/**
 * Raw PCM bytes to one Float32Array per channel, at most `keep` channels (the rig plays
 * two). Integers are scaled by 2^(bits-1), so a 16-bit sample comes back as exactly
 * the float it will be turned back into.
 */
export function pcmToFloat(layout, bytes, frames, keep = 2) {
  const channels = Math.min(layout.channels, keep);
  const planes = Array.from({ length: channels }, () => new Float32Array(frames));
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const width = layout.bytesPerFrame / layout.channels;
  const little = layout.littleEndian;
  const read = sampleReader(layout, view, little);
  for (let c = 0; c < channels; c += 1) {
    const plane = planes[c];
    let at = c * width;
    for (let i = 0; i < frames; i += 1, at += layout.bytesPerFrame) plane[i] = read(at);
  }
  return planes;
}

function sampleReader(layout, view, little) {
  const { encoding, bits } = layout;
  if (encoding === 'float') return bits === 64 ? (at) => view.getFloat64(at, little) : (at) => view.getFloat32(at, little);
  if (bits === 16) return (at) => view.getInt16(at, little) / 32768;
  if (bits === 32) return (at) => view.getInt32(at, little) / 2147483648;
  // WAV's 8-bit samples are unsigned around 128; AIFF's are signed.
  if (bits === 8) return layout.container === 'wav' ? (at) => (view.getUint8(at) - 128) / 128 : (at) => view.getInt8(at) / 128;
  return little
    ? (at) => ((view.getUint8(at) | (view.getUint8(at + 1) << 8) | (view.getInt8(at + 2) << 16))) / 8388608
    : (at) => (((view.getInt8(at) << 16) | (view.getUint8(at + 1) << 8) | view.getUint8(at + 2))) / 8388608;
}

/** Bytes an ID3v2 tag occupies at the front of a file, footer included; 0 if none. */
export function id3v2Length(bytes) {
  if (bytes.length < 10 || text(bytes, 0, 3) !== 'ID3') return 0;
  const size = (bytes[6] << 21) | (bytes[7] << 14) | (bytes[8] << 7) | bytes[9];
  return 10 + size + (bytes[5] & 0x10 ? 10 : 0);
}

/**
 * The gapless numbers in an MP3's Xing/Info frame, given the bytes from where the
 * frames start (past any ID3v2 tag): `{ delay, padding, frames, samplesPerFrame }`,
 * where `delay` and `padding` are the encoder's own and `frames` the count of audio
 * frames after the Info frame. `delay` and `padding` are null when the frame has no
 * LAME extension (the Xing count alone is still returned); the whole result is null
 * when there is no Xing/Info frame.
 */
export function readMp3Gapless(bytes) {
  const start = findFrame(bytes);
  if (start < 0) return null;
  const b1 = bytes[start + 1];
  const b3 = bytes[start + 3];
  const mpeg1 = ((b1 >> 3) & 3) === 3;
  const mono = ((b3 >> 6) & 3) === 3;
  const side = mpeg1 ? (mono ? 17 : 32) : (mono ? 9 : 17);
  const samplesPerFrame = mpeg1 ? 1152 : 576;
  let at = start + 4 + side;
  let tag = text(bytes, at, 4);
  if (tag !== 'Xing' && tag !== 'Info') {
    // A frame with CRC protection has two bytes of checksum before its side info.
    at += 2;
    tag = text(bytes, at, 4);
    if (tag !== 'Xing' && tag !== 'Info') return null;
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const flags = view.getUint32(at + 4, false);
  let cursor = at + 8;
  let frames = null;
  if (flags & 1) { frames = view.getUint32(cursor, false); cursor += 4; }
  if (flags & 2) cursor += 4;
  if (flags & 4) cursor += 100;
  if (flags & 8) cursor += 4;
  let delay = null;
  let padding = null;
  if (cursor + 24 <= bytes.length && /^(LAME|Lavc|Lavf|L3\.)/.test(text(bytes, cursor, 4))) {
    // Encoder string (9), tag revision (1), lowpass (1), replay gain (8), flags (1),
    // bitrate (1), then twelve bits of delay and twelve of padding.
    const o = cursor + 21;
    delay = (bytes[o] << 4) | (bytes[o + 1] >> 4);
    padding = ((bytes[o + 1] & 0x0f) << 8) | bytes[o + 2];
  }
  return { delay, padding, frames, samplesPerFrame };
}

/** The first MPEG audio Layer III frame header in the first few kilobytes, or -1. */
function findFrame(bytes) {
  const limit = Math.min(bytes.length - 4, 8192);
  for (let i = 0; i < limit; i += 1) {
    if (bytes[i] !== 0xff || (bytes[i + 1] & 0xe0) !== 0xe0) continue;
    const version = (bytes[i + 1] >> 3) & 3;
    const layer = (bytes[i + 1] >> 1) & 3;
    const bitrate = bytes[i + 2] >> 4;
    const rate = (bytes[i + 2] >> 2) & 3;
    if (version !== 1 && layer === 1 && bitrate !== 15 && rate !== 3) return i;
  }
  return -1;
}
