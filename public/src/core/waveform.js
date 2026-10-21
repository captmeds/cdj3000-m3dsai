// Portions (c) Dinkum, MIT, see THIRD-PARTY-NOTICES.md. Other parts Copyright (c) 2026 M3DS AI. All rights reserved. See LICENSE.
/**
 * Waveform analysis for the two waveform views of the deck:
 *  - the zoomed scrolling wave under the playhead,
 *  - the whole-track overview at the top of the display.
 *
 * The display is coloured by frequency band the way the deck's colour waveform is:
 * LOW in blue, MID in amber and HIGH in white, so kick, bassline and hats read as
 * different material at a glance.
 */

export const BAND_COLORS = {
  low: '#2b7fff',
  mid: '#ff9b21',
  high: '#f4f6ff',
};

/** One-pole coefficient for a given cutoff at a sample rate. */
function poleCoefficient(cutoffHz, sampleRate) {
  const dt = 1 / sampleRate;
  const rc = 1 / (2 * Math.PI * cutoffHz);
  return dt / (rc + dt);
}

/** Split a mono signal into low / mid / high bands with cascaded one-poles. */
export function splitBands(mono, sampleRate, { lowHz = 250, highHz = 2500 } = {}) {
  const lowAlpha = poleCoefficient(lowHz, sampleRate);
  const highAlpha = poleCoefficient(highHz, sampleRate);
  const low = new Float32Array(mono.length);
  const mid = new Float32Array(mono.length);
  const high = new Float32Array(mono.length);
  let lowState = 0;
  let highState = 0;
  for (let i = 0; i < mono.length; i += 1) {
    const sample = mono[i];
    lowState += lowAlpha * (sample - lowState);
    const above = sample - lowState;
    highState += highAlpha * (above - highState);
    low[i] = lowState;
    mid[i] = highState;
    high[i] = above - highState;
  }
  return { low, mid, high };
}

export function monoMix(channels) {
  if (channels.length === 1) return channels[0];
  const length = channels[0].length;
  const mono = new Float32Array(length);
  for (const channel of channels) {
    for (let i = 0; i < length; i += 1) mono[i] += channel[i] / channels.length;
  }
  return mono;
}

/**
 * Per-column peak envelope for one band: `columns` maxima spread evenly across
 * the track. Returns normalised 0..1 values ready for canvas drawing.
 */
export function peaks(samples, columns) {
  const out = new Float32Array(columns);
  if (samples.length === 0) return out;
  const perColumn = samples.length / columns;
  let max = 0;
  for (let c = 0; c < columns; c += 1) {
    const start = Math.floor(c * perColumn);
    const end = Math.min(samples.length, Math.max(start + 1, Math.floor((c + 1) * perColumn)));
    let peak = 0;
    for (let i = start; i < end; i += 1) {
      const value = Math.abs(samples[i]);
      if (value > peak) peak = value;
    }
    out[c] = peak;
    if (peak > max) max = peak;
  }
  if (max > 0) {
    for (let c = 0; c < columns; c += 1) out[c] = Math.min(1, out[c] / max);
  }
  return out;
}

/**
 * Full analysis used by the deck: band-split peaks at overview and detail
 * resolution, plus a loudness envelope for the overview.
 *
 * One pass over the samples, holding nothing but the columns: the mono mix and
 * the three bands are worked out sample by sample and folded straight into the
 * two resolutions' peaks. Building them as whole arrays first (`monoMix`,
 * `splitBands`, then `peaks` per band) is the same arithmetic — the values are
 * rounded to 32 bits exactly where those arrays would store them, so the result
 * is identical to the bit — but it holds four track-length arrays at once, about
 * 250 MB of garbage for a six-minute track. A track shorter than twice the column
 * count (a fraction of a second) takes that path, because its columns overlap.
 * The pass itself is `WaveformStream`, which a streamed file feeds chunk by chunk.
 */
export function analyseWaveform(channels, sampleRate, { overview = 2048, detail = 4096 } = {}) {
  const length = channels.length > 0 ? channels[0].length : 0;
  if (length < 2 * Math.max(overview, detail)) return analyseWaveformArrays(channels, sampleRate, { overview, detail });
  const stream = new WaveformStream(length, sampleRate, { overview, detail });
  stream.push(channels, length);
  return stream.finish();
}

/**
 * Samples a segment's band filters run on before the segment starts. The slower of the
 * two one-poles (250 Hz) forgets its starting state by a factor of about e^-66 over
 * this many samples even at 192 kHz, far below a double's precision, so the segment's
 * columns come out as a stream from the start would have made them.
 */
export const WAVEFORM_WARM_FRAMES = 8192;

/**
 * The waveform analysis fed a track a chunk at a time, the way a long file is
 * decoded: it holds the columns and the filter states, never the samples. It has
 * to be told the track's length up front, because that is what places the column
 * boundaries; samples past that length are ignored, and a track that turns out
 * shorter leaves its last columns empty.
 *
 * `from` and `to` make it one segment of the track, analysed on its own — how the
 * track worker splits a long decode across threads. It starts WAVEFORM_WARM_FRAMES
 * early (`start`) and runs its filters on those samples without counting them, and
 * counts only the samples in [from, to). Every column is a maximum, so a column two
 * segments share is the larger of their two halves: `part` is the segment's raw
 * columns, and `mergeWaveform` puts every segment's together into what `finish`
 * returns for a single stream.
 */
export class WaveformStream {
  constructor(length, sampleRate, { overview = 2048, detail = 4096, from = 0, to = length } = {}) {
    this.length = length;
    this.sampleRate = sampleRate;
    this.overview = overview;
    this.detail = detail;
    this.views = [peakView(overview, length), peakView(detail, length)];
    this.lowAlpha = poleCoefficient(250, sampleRate);
    this.highAlpha = poleCoefficient(2500, sampleRate);
    this.lowState = 0;
    this.highState = 0;
    this.from = from;
    this.to = Math.min(to, length);
    this.start = Math.max(0, from - WAVEFORM_WARM_FRAMES);
    this.index = this.start;
  }

  /** Feed the next `count` frames, one array per channel; `at` is the track frame
   *  `channels[c][0]` is, and what comes before this stream's position is skipped. */
  push(channels, count, at = this.index) {
    const fround = Math.fround;
    const channelCount = channels.length;
    const views = this.views;
    const from = this.from;
    const skip = Math.min(count, Math.max(0, this.index - at));
    const end = Math.min(count, skip + this.to - this.index);
    let { lowState, highState, index } = this;
    for (let i = skip; i < end; i += 1, index += 1) {
      let sample;
      if (channelCount === 1) {
        sample = channels[0][i];
      } else {
        sample = 0;
        for (let c = 0; c < channelCount; c += 1) sample = fround(sample + channels[c][i] / channelCount);
      }
      lowState += this.lowAlpha * (sample - lowState);
      const above = sample - lowState;
      highState += this.highAlpha * (above - highState);
      if (index < from) continue; // warming up
      const low = Math.abs(fround(lowState));
      const mid = Math.abs(fround(highState));
      const high = Math.abs(fround(above - highState));
      const all = Math.abs(sample);
      for (let v = 0; v < 2; v += 1) {
        const view = views[v];
        if (index >= view.end) advanceColumn(view, index);
        if (view.column >= view.columns) continue;
        if (low > view.low) view.low = low;
        if (mid > view.mid) view.mid = mid;
        if (high > view.high) view.high = high;
        if (all > view.all) view.all = all;
      }
    }
    this.lowState = lowState;
    this.highState = highState;
    this.index = index;
  }

  /** The segment's raw columns, the last one closed: `{ overview, detail }`. */
  part() {
    const [overview, detail] = this.views.map((view) => {
      if (view.column < view.columns) storeColumn(view);
      return view.out;
    });
    return { overview, detail };
  }

  finish() {
    return mergeWaveform([this.part()], this.length, this.sampleRate);
  }
}

/** Every segment's columns (`WaveformStream.part`) as one track's analysis. */
export function mergeWaveform(parts, length, sampleRate) {
  const merged = {};
  for (const key of ['overview', 'detail']) {
    const out = parts[0][key];
    for (const part of parts.slice(1)) {
      for (const band of Object.keys(out)) {
        const into = out[band];
        const from = part[key][band];
        for (let c = 0; c < into.length; c += 1) if (from[c] > into[c]) into[c] = from[c];
      }
    }
    merged[key] = normalise(out);
  }
  return {
    sampleRate,
    duration: length / sampleRate,
    overviewColumns: merged.overview.low.length,
    detailColumns: merged.detail.low.length,
    overview: merged.overview,
    detail: merged.detail,
  };
}

/** The column bounds `peaks` uses: column c reads [floor(c·per), floor((c+1)·per)). */
function columnEnd(column, per, length) {
  return Math.min(length, Math.max(Math.floor(column * per) + 1, Math.floor((column + 1) * per)));
}

function peakView(columns, length) {
  const per = length / columns;
  return {
    columns,
    per,
    length,
    column: 0,
    end: columnEnd(0, per, length),
    low: 0, mid: 0, high: 0, all: 0,
    out: { low: new Float32Array(columns), mid: new Float32Array(columns), high: new Float32Array(columns), all: new Float32Array(columns) },
  };
}

/** Close the column the sample has run past and open the one it is in. */
function advanceColumn(view, index) {
  while (view.column < view.columns && index >= view.end) {
    storeColumn(view);
    view.column += 1;
    view.low = 0; view.mid = 0; view.high = 0; view.all = 0;
    if (view.column < view.columns) view.end = columnEnd(view.column, view.per, view.length);
  }
}

function storeColumn(view) {
  const { out, column } = view;
  out.low[column] = view.low;
  out.mid[column] = view.mid;
  out.high[column] = view.high;
  out.all[column] = view.all;
}

/** Normalise each band of a view to its own loudest column. */
function normalise(out) {
  for (const band of Object.values(out)) {
    let max = 0;
    for (let c = 0; c < band.length; c += 1) if (band[c] > max) max = band[c];
    if (max > 0) for (let c = 0; c < band.length; c += 1) band[c] = Math.min(1, band[c] / max);
  }
  return out;
}

/** The array form of the analysis, for tracks too short to stream (see above). */
function analyseWaveformArrays(channels, sampleRate, { overview, detail }) {
  const mono = monoMix(channels);
  const bands = splitBands(mono, sampleRate);
  return {
    sampleRate,
    duration: mono.length / sampleRate,
    overviewColumns: overview,
    detailColumns: detail,
    overview: {
      low: peaks(bands.low, overview),
      mid: peaks(bands.mid, overview),
      high: peaks(bands.high, overview),
      all: peaks(mono, overview),
    },
    detail: {
      low: peaks(bands.low, detail),
      mid: peaks(bands.mid, detail),
      high: peaks(bands.high, detail),
      all: peaks(mono, detail),
    },
  };
}
