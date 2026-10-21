// Portions (c) Dinkum, MIT, see THIRD-PARTY-NOTICES.md. Other parts Copyright (c) 2026 M3DS AI. All rights reserved. See LICENSE.
/**
 * Deck audio processor — the sound of one CDJ.
 *
 * The transport is driven entirely by the `rate` parameter, which the host sets
 * from the deck model every animation frame: audio-seconds of track consumed per
 * second of wall clock, already including the tempo fader, the jog bend, the
 * start/stop envelope, the play direction and the scratch rate. Zero means the
 * platter is not moving, so the processor simply outputs silence.
 *
 * PITCH
 * `pitchShift` is the pitch the deck should sound at relative to a vinyl read at
 * the current speed. At 1 the deck is behaving like vinyl: one interpolated read,
 * pitch and speed locked together — which is what a jog bend, a scratch and the
 * start/stop ramp always are. Anything else (MASTER TEMPO away from 0%, or KEY
 * SHIFT in use) switches to overlap-add granular resynthesis: grains are read at
 * `|rate| x pitchShift` while the transport still advances at `rate`, which
 * decouples pitch from speed. Being relative, the parameter needs no comparison
 * against `rate` to know which of the two it is.
 *
 * LOOPS
 * Loop points arrive in seconds and are held as source frames on the transport, so
 * a loop is sample accurate and survives tempo changes.
 *
 * JUMPS
 * Every discontinuity of the read head — a position correction, a cue, hot cue or
 * beat jump, a loop entry and every loop wrap — is crossfaded over DECLICK_SECONDS:
 * the old head keeps reading on from where it was, fading out, while the new one
 * fades in. Two unrelated points of a waveform butted together is a step, and a
 * step is heard as a click.
 *
 * TRACKS
 * Samples live in `library`, one map for the whole AudioWorkletGlobalScope — every
 * deck node of a context runs in the same scope — keyed by the id the engine gave
 * the track. A track is held as blocks of BLOCK_FRAMES frames, 16-bit and
 * interleaved, at the rate the file was recorded at rather than resampled to the
 * device's: half the memory of 32-bit floats, and no sample can ever be a NaN,
 * which would silence a filter downstream for good.
 *
 * Blocks arrive as `blocks` messages and leave as `drop` (some) or `forget` (all of a
 * track's). The track worker sends them straight here over a port of its own (`feed`),
 * so decoded audio never crosses the page's thread; a short track is sent whole, a
 * long one a window at a time around what the deck plays and where it can jump. A
 * read of a block that is not here is silence, counted as an underrun and reported,
 * never an exception. Two decks on one track (INSTANT DOUBLES) read one copy.
 *
 * RESAMPLING
 * `step` is the file's rate over the device's, so the transport moves `rate x step`
 * source frames per output sample, and every read is a band-limited interpolation
 * between source frames: a Kaiser-windowed sinc (PLAY_KERNEL, 32 taps; the grains of
 * a stretch use GRAIN_KERNEL, 16), tabulated at SINC_PHASES fractional positions and
 * blended between the two nearest. Its cutoff is the file's
 * own Nyquist frequency, so its zeros fall on whole frames: a read on a frame is that
 * frame, and a file at the device's rate played at 0% is played bit for bit. A 44.1 kHz
 * file on a 48 kHz device keeps its images 60 dB and more down through 15 kHz, where a
 * four-point curve leaves them at -15 to -47 dB — audible on a hi-hat — and a linear
 * read, what every pitch other than 0% used to get, does worse still.
 */
const GRAIN = 1024; // samples of overlap-add grain
const HOP = GRAIN / 2;
const ALIGN_SAMPLES = 320; // waveform-similarity search either side of the nominal anchor
const DECLICK_SECONDS = 0.004;
/** Frames per block. src/audio/blocks.js has the same number; a test holds them equal. */
const BLOCK_SHIFT = 15;
const BLOCK_FRAMES = 1 << BLOCK_SHIFT;
const BLOCK_MASK = BLOCK_FRAMES - 1;
const INT16_SCALE = 1 / 32768;
/** Render quanta between position reports: about 90 ms. */
const REPORT_QUANTA = 32;

/** Track blocks by the engine's id, shared by every deck processor in this scope. */
const library = new Map();
/** Bytes of samples the library holds, reported with every position. */
let libraryBytes = 0;
const NO_BLOCKS = [];

/** A message that changes the library, from a deck's port or from the feed. */
function libraryMessage(message) {
  switch (message.type) {
    case 'blocks': {
      let blocks = library.get(message.id);
      if (!blocks) {
        blocks = [];
        library.set(message.id, blocks);
      }
      message.list.forEach((data, k) => {
        const index = message.first + k;
        if (blocks[index]) libraryBytes -= blocks[index].byteLength;
        blocks[index] = data;
        libraryBytes += data.byteLength;
      });
      return true;
    }
    case 'drop': {
      const blocks = library.get(message.id);
      if (!blocks) return true;
      for (const index of message.blocks) {
        if (blocks[index]) libraryBytes -= blocks[index].byteLength;
        blocks[index] = undefined;
      }
      return true;
    }
    case 'forget': {
      const blocks = library.get(message.id);
      if (blocks) for (const data of blocks) if (data) libraryBytes -= data.byteLength;
      library.delete(message.id);
      return true;
    }
    case 'feed': {
      // The track worker's end of a channel. It outlives any one deck: the handler is
      // this function, not a processor, so a deck that failed leaves it working. The
      // worker's first message is a `ping`, answered on the same port, which is how it
      // knows this browser delivered the port here at all.
      const port = message.port;
      port.onmessage = (event) => {
        if (event.data.type === 'ping') port.postMessage({ type: 'pong' });
        else libraryMessage(event.data);
      };
      return true;
    }
    default:
      return false;
  }
}

/** Fractional positions the interpolation kernels are tabulated at. */
const SINC_PHASES = 256;
const SINC_BETA = 7.5;

/** I0, the modified Bessel function the Kaiser window is made of. */
function besselI0(x) {
  let sum = 1;
  let term = 1;
  for (let k = 1; k < 40; k += 1) {
    term *= (x / (2 * k)) * (x / (2 * k));
    sum += term;
  }
  return sum;
}

/**
 * A Kaiser-windowed sinc spanning `half` frames either side of a read, one row per
 * fractional position p / SINC_PHASES (and one more for p = 1, so a read can blend
 * any row with the next): the weight of frame `index - (half - 1) + k` for a read at
 * `index + p / SINC_PHASES`. Each row sums to one, so a constant reads back as itself,
 * and is scaled by INT16_SCALE, so a read of 16-bit frames is a float.
 */
function sincKernel(half) {
  const taps = 2 * half;
  const table = new Float32Array((SINC_PHASES + 1) * taps);
  for (let p = 0; p <= SINC_PHASES; p += 1) {
    const fraction = p / SINC_PHASES;
    const row = new Float64Array(taps);
    let sum = 0;
    for (let k = 0; k < taps; k += 1) {
      const x = k - (half - 1) - fraction;
      // Exact zeros on the other whole frames, where sin(pi x) would leave a rounding error.
      const ideal = x === 0 ? 1 : Number.isInteger(x) ? 0 : Math.sin(Math.PI * x) / (Math.PI * x);
      const r = x / half;
      const window = Math.abs(r) >= 1 ? 0 : besselI0(SINC_BETA * Math.sqrt(1 - r * r)) / besselI0(SINC_BETA);
      row[k] = ideal * window;
      sum += row[k];
    }
    for (let k = 0; k < taps; k += 1) table[p * taps + k] = (row[k] / sum) * INT16_SCALE;
  }
  return { half, taps, table };
}

/** The read a deck plays through: 32 taps. */
const PLAY_KERNEL = sincKernel(16);
/**
 * The read MASTER TEMPO and KEY SHIFT's grains use: 16 taps. They read two grains a
 * sample, and a grain's own window and overlap colour the sound more than the
 * difference, so the half-length kernel keeps the stretch at the cost it had.
 */
const GRAIN_KERNEL = sincKernel(8);

const hann = new Float32Array(GRAIN);
for (let i = 0; i < GRAIN; i += 1) hann[i] = 0.5 * (1 - Math.cos((2 * Math.PI * i) / GRAIN));

class DeckProcessor extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return [
      { name: 'rate', defaultValue: 0, minValue: -8, maxValue: 8, automationRate: 'k-rate' },
      { name: 'pitchShift', defaultValue: 1, minValue: 0.25, maxValue: 4, automationRate: 'k-rate' },
      { name: 'level', defaultValue: 1, minValue: 0, maxValue: 2, automationRate: 'k-rate' },
    ];
  }

  constructor(options) {
    super();
    this.trackId = null;       // the library entry this deck plays
    this.blocks = NO_BLOCKS;   // that entry's blocks, looked up once a render quantum
    this.channelCount = 0;
    this.length = 0;           // in source frames
    this.trackRate = sampleRate; // the file's sample rate
    this.step = 1;             // source frames per output sample at normal speed
    this.position = 0;         // transport position, in source frames
    this.loop = null;          // { in, out } in source frames
    this.starved = false;      // a read this quantum found its block missing
    this.left = 0;             // the last frame read (`frameAt`)
    this.right = 0;
    this.underruns = 0;        // quanta that played through a missing block
    this.grainPhase = 0;       // output samples into the current hop
    this.grainCurrent = 0;     // source start of the newest grain
    this.grainPrevious = null; // source start of the grain before it
    this.rate = 0;
    this.fade = 0;
    this.xfade = 0;             // weight of the read head a jump left, 1 -> 0
    this.xfadePosition = 0;     // where that head is reading, unwrapped
    this.monitorActive = false; // Touch Cue preview is being held
    this.monitorPhase = 0;      // its own read head, in source frames
    this.monitorFade = 0;
    this.reportCountdown = 0;
    this.stretching = false;    // whether the last block was granular
    this.seq = 0;               // the host's correction counter this position follows
    this.port.onmessage = (event) => this.onMessage(event.data);
    // Messages a node was built with are applied before its first quantum. Port messages
    // arrive whenever the audio thread gets to them, which for an offline render
    // (`AudioEngine.renderProbe`) can be after the whole render is over.
    const initial = options && options.processorOptions && options.processorOptions.messages;
    if (initial) for (const message of initial) this.onMessage(message);
  }

  onMessage(message) {
    if (libraryMessage(message)) return;
    switch (message.type) {
      case 'select': {
        // A new track starts from silence and fades in over the declick ramp: there is
        // nothing of the old one to crossfade from that belongs with the new one. The
        // select carries the track's shape, so a deck can be pointed at a track whose
        // first blocks are still on their way: it plays silence until they land.
        this.trackId = message.id;
        this.blocks = library.get(message.id) || NO_BLOCKS;
        this.channelCount = message.channels;
        this.length = message.frames;
        this.trackRate = message.rate;
        this.step = message.rate / sampleRate;
        this.loop = null;
        this.xfade = 0;
        this.fade = 0;
        this.monitorActive = false;
        this.monitorFade = 0;
        this.position = this.wrap((message.seconds || 0) * this.trackRate + this.inFlight(message));
        this.resetGrains(this.position);
        this.seq = message.seq ?? this.seq;
        this.reportCountdown = 0;
        break;
      }
      case 'loop': {
        this.loop = message.loop
          ? { in: message.loop.in * this.trackRate, out: message.loop.out * this.trackRate }
          : null;
        if (this.loop) this.jumpTo(this.wrap(this.position));
        break;
      }
      case 'eject': {
        this.trackId = null;
        this.blocks = NO_BLOCKS;
        this.channelCount = 0;
        this.length = 0;
        this.position = 0;
        this.loop = null;
        this.xfade = 0;
        break;
      }
      case 'position': {
        this.jumpTo(this.wrap(message.seconds * this.trackRate + this.inFlight(message)));
        this.resetGrains(this.position);
        // Echoed on every report, so the host can tell a report taken after this
        // correction from one that was already in flight when it was sent.
        this.seq = message.seq ?? 0;
        // Report straight away: the host's drift check needs a fresh read after a
        // correction, not one up to a report interval old.
        this.reportCountdown = 0;
        break;
      }
      case 'monitor': {
        // Touch Cue: park the preview read head on the touched point and let the
        // declick ramp in fillMonitor() bring it up.
        this.monitorPhase = this.wrap(message.seconds * this.trackRate);
        this.monitorFade = 0;
        this.monitorActive = true;
        break;
      }
      case 'monitorRelease': {
        this.monitorActive = false;
        break;
      }
      default:
        break;
    }
  }

  /**
   * Source frames the transport covered while a message was on its way: the host
   * stamps it with the audio time it read (`at`) and the speed it was running at.
   * Capped at 0.25 s so a stale message cannot throw the head far.
   */
  inFlight(message) {
    if (!Number.isFinite(message.at) || !Number.isFinite(message.speed)) return 0;
    const late = Math.min(0.25, Math.max(0, currentTime - message.at));
    return late * sampleRate * message.speed * this.step;
  }

  /**
   * Move the transport, crossfading from where it was (see JUMPS). A jump to where
   * the head already is — a correction of a sample or two — needs no fade.
   */
  jumpTo(position) {
    if (Math.abs(position - this.position) < 1) return;
    this.beginCrossfade(this.position);
    this.position = position;
  }

  /** Keep a head reading on from `from`, fading out over DECLICK_SECONDS. */
  beginCrossfade(from) {
    if (this.fade <= 0) return; // nothing is sounding, so there is nothing to click
    this.xfadePosition = from;
    this.xfade = 1;
  }

  /** Restart the overlap-add grains from a source position. */
  resetGrains(position) {
    this.grainPhase = 0;
    this.grainCurrent = position;
    this.grainPrevious = null;
  }

  /**
   * The source position a new grain should start from: the transport position,
   * nudged within ±ALIGN_SAMPLES to wherever the incoming grain best continues
   * the grain it overlaps. The nudge is bounded and re-derived from the transport
   * every hop, so the long term rate stays exactly `rate`.
   */
  alignGrain(nominal, previousStart, readSpeed) {
    if (previousStart === null) return this.wrap(nominal);
    // Coarse to fine. The whole search runs inside one render quantum in four, so
    // its cost is that quantum's worst case: an exhaustive 4-sample search over
    // the window was ~43k interpolated reads in one block, enough to underrun a
    // phone. A coarse pass on a thinned correlation finds the region, and two
    // finer passes settle it, for about an eighth of the reads.
    let best = this.bestOffset(nominal, previousStart, readSpeed, -ALIGN_SAMPLES, ALIGN_SAMPLES, 16, 8);
    best = this.bestOffset(nominal, previousStart, readSpeed, best - 16, best + 16, 2, 4);
    best = this.bestOffset(nominal, previousStart, readSpeed, best - 2, best + 2, 1, 4);
    return this.wrap(nominal + best);
  }

  /** The offset in [from, to], every `step` samples, whose grain best continues the last. */
  bestOffset(nominal, previousStart, readSpeed, from, to, step, stride) {
    let bestOffset = 0;
    let bestScore = -Infinity;
    for (let offset = from; offset <= to; offset += step) {
      const score = this.similarity(this.wrap(nominal + offset), previousStart, readSpeed, stride);
      if (score > bestScore) {
        bestScore = score;
        bestOffset = offset;
      }
    }
    return bestOffset;
  }

  /** Normalised correlation between a candidate grain and the grain it overlaps. */
  similarity(candidate, previousStart, readSpeed, stride = 4) {
    let dot = 0;
    let energy = 0;
    for (let j = 0; j < HOP; j += stride) {
      const reference = this.peek(this.wrap(previousStart + readSpeed * (HOP + j)));
      const value = this.peek(this.wrap(candidate + readSpeed * j));
      dot += reference * value;
      energy += value * value;
    }
    return dot / Math.sqrt(energy + 1e-9);
  }

  /** Keep a sample position inside the active loop. */
  wrap(position) {
    const loop = this.loop;
    if (!loop) return Math.max(0, Math.min(this.length, position));
    const length = loop.out - loop.in;
    if (length <= 1) return loop.in;
    let value = position;
    while (value >= loop.out) value -= length;
    while (value < loop.in) value += length;
    return value;
  }

  /**
   * The track at a fractional source frame, both channels at once, into `left` and
   * `right` (see RESAMPLING). Anything outside the track is silence, and so is a block
   * that has not arrived, which marks the quantum as starved. A mono track reads the
   * same into both.
   */
  frameAt(position, kernel = PLAY_KERNEL) {
    this.left = 0;
    this.right = 0;
    if (position < 0 || position >= this.length - 1) return;
    const { half, taps, table } = kernel;
    const index = Math.floor(position);
    const phase = (position - index) * SINC_PHASES;
    const p = Math.floor(phase);
    const blend = phase - p;
    const row = p * taps;
    const n = this.channelCount;
    const first = (index & BLOCK_MASK) - (half - 1);
    let left = 0;
    let right = 0;
    if (first >= 0 && first + taps <= BLOCK_FRAMES) {
      // Every tap in one block: the common case, read straight out of it.
      const block = this.blocks[index >> BLOCK_SHIFT];
      if (block === undefined) {
        this.starved = true;
        return;
      }
      if (n === 2) {
        for (let k = 0, at = first * 2; k < taps; k += 1, at += 2) {
          const a = table[row + k];
          const weight = a + blend * (table[row + taps + k] - a);
          left += weight * block[at];
          right += weight * block[at + 1];
        }
      } else {
        for (let k = 0, at = first; k < taps; k += 1, at += 1) {
          const a = table[row + k];
          left += (a + blend * (table[row + taps + k] - a)) * block[at];
        }
        right = left;
      }
    } else {
      const base = index - (half - 1);
      for (let k = 0; k < taps; k += 1) {
        const a = table[row + k];
        const weight = a + blend * (table[row + taps + k] - a);
        left += weight * this.frame(base + k, 0);
        right += weight * this.frame(base + k, n > 1 ? 1 : 0);
      }
    }
    this.left = left;
    this.right = right;
  }

  /** One channel at a fractional source frame (`frameAt`). */
  read(channel, position) {
    this.frameAt(position);
    return channel % 2 === 0 ? this.left : this.right;
  }

  /**
   * The first channel at a fractional source frame, interpolated between two frames
   * only: what the grain alignment's similarity search reads. It scores a few thousand
   * candidates in one quantum, and a ranking needs no curve, so the search costs what
   * it did before the reads became four-point. It does not mark underruns: a search
   * is not heard.
   */
  peek(position) {
    if (position < 0 || position >= this.length - 1) return 0;
    const index = Math.floor(position);
    const first = this.blocks[index >> BLOCK_SHIFT];
    const second = this.blocks[(index + 1) >> BLOCK_SHIFT];
    if (first === undefined || second === undefined) return 0;
    const n = this.channelCount;
    const y0 = first[(index & BLOCK_MASK) * n];
    const y1 = second[((index + 1) & BLOCK_MASK) * n];
    return (y0 + (position - index) * (y1 - y0)) * INT16_SCALE;
  }

  /** One stored frame of one channel, across block boundaries. */
  frame(index, channel) {
    if (index < 0 || index >= this.length) return 0;
    const block = this.blocks[index >> BLOCK_SHIFT];
    if (block === undefined) {
      this.starved = true;
      return 0;
    }
    return block[(index & BLOCK_MASK) * this.channelCount + channel];
  }

  process(inputs, outputs, parameters) {
    const output = outputs[0];
    const frames = output[0].length;
    const rate = parameters.rate[0];
    const pitchShift = parameters.pitchShift[0];
    const level = parameters.level[0];
    const channels = output.length;
    this.rate = rate;

    // The library entry is looked up once a quantum rather than held from the select:
    // it may not exist yet when the deck is pointed at the track, and a `forget`
    // replaces it when the track is sent again.
    this.blocks = this.trackId === null ? NO_BLOCKS : (library.get(this.trackId) || NO_BLOCKS);
    this.starved = false;
    const moving = this.trackId !== null && Math.abs(rate) > 1e-6;
    // Granular resynthesis is only needed when the pitch has been deliberately
    // decoupled from the speed; otherwise this is a plain vinyl read.
    const stretching = moving && Math.abs(pitchShift - 1) > 1e-4;
    // Entering the granular path starts its grains where the transport is: the
    // grain state is otherwise whatever the last stretch left, which can be far
    // from here, and the first hop would play it.
    if (stretching && !this.stretching) this.resetGrains(this.position);
    this.stretching = stretching;

    if (this.trackId === null) {
      for (let c = 0; c < channels; c += 1) output[c].fill(0);
      return true;
    }

    // Source frames the transport moves per output sample.
    const advance = rate * this.step;
    const fadeStep = 1 / Math.max(1, DECLICK_SECONDS * sampleRate);
    const readDirection = rate < 0 ? -1 : 1;
    // A stopped deck that has finished fading out and has no jump crossfade ringing
    // out is silence: fill it and skip the per-sample loop, which would only multiply
    // every read by a zero envelope.
    const silent = !moving && this.fade <= 0 && this.xfade <= 0;
    if (silent) for (let c = 0; c < channels; c += 1) output[c].fill(0);

    for (let i = 0; !silent && i < frames; i += 1) {
      const target = moving ? 1 : 0;
      this.fade += Math.max(-fadeStep, Math.min(fadeStep, target - this.fade));
      const envelope = this.fade * level;

      if (!stretching) {
        this.frameAt(this.position);
        output[0][i] = this.left * envelope;
        if (channels > 1) output[1][i] = this.right * envelope;
      } else {
        // Waveform-similarity overlap-add. Each grain is read at `pitchRatio`
        // while the transport advances at `rate`, and every new grain is nudged by
        // up to ±ALIGN_SAMPLES to the offset that best matches the grain it
        // overlaps. Without that nudge the two live grains fight, which shows up
        // as a deep amplitude modulation at the hop rate.
        const readSpeed = Math.abs(rate) * pitchShift * readDirection * this.step;
        const currentWindow = hann[this.grainPhase];
        const previousWindow = hann[this.grainPhase + HOP];
        const currentRead = this.wrap(this.grainCurrent + readSpeed * this.grainPhase);
        const previousRead = this.grainPrevious === null
          ? 0
          : this.wrap(this.grainPrevious + readSpeed * (this.grainPhase + HOP));
        this.frameAt(currentRead, GRAIN_KERNEL);
        let left = this.left * currentWindow;
        let right = this.right * currentWindow;
        if (this.grainPrevious !== null) {
          this.frameAt(previousRead, GRAIN_KERNEL);
          left += this.left * previousWindow;
          right += this.right * previousWindow;
        }
        output[0][i] = left * envelope;
        if (channels > 1) output[1][i] = right * envelope;
        this.grainPhase += 1;
        if (this.grainPhase >= HOP) {
          this.grainPhase = 0;
          this.grainPrevious = this.grainCurrent;
          this.grainCurrent = this.alignGrain(this.position, this.grainPrevious, readSpeed);
        }
      }

      if (this.xfade > 0) {
        // The head a jump left behind, reading on at the same rate and fading out.
        const weight = this.xfade;
        this.frameAt(this.xfadePosition);
        output[0][i] = output[0][i] * (1 - weight) + this.left * envelope * weight;
        if (channels > 1) output[1][i] = output[1][i] * (1 - weight) + this.right * envelope * weight;
        this.xfadePosition += advance;
        this.xfade = Math.max(0, weight - fadeStep);
      }

      if (moving) {
        const next = this.position + advance;
        const wrapped = this.wrap(next);
        // A loop wrap is a jump too: the old head plays on past the out point while
        // the loop in fades up.
        if (this.loop && Math.abs(wrapped - next) >= 1) this.beginCrossfade(next);
        this.position = wrapped;
      }
    }

    if (this.starved && moving) this.underruns += 1;
    this.reportCountdown -= 1;
    if (this.reportCountdown <= 0) {
      this.reportCountdown = REPORT_QUANTA;
      // Stamped with the audio time the position belongs to (the end of this block):
      // a report can sit in the queue while the main thread is busy, and stamped on
      // arrival it would read as the DSP being behind by however long it waited.
      this.port.postMessage({
        type: 'position',
        seconds: this.position / this.trackRate,
        rate,
        seq: this.seq,
        at: currentTime + frames / sampleRate,
        underruns: this.underruns,
        residentBytes: libraryBytes,
      });
    }
    this.fillMonitor(outputs[1]);
    return true;
  }

  /**
   * LINK CUE's Touch Cue (CDJ-3000 manual p.48, DJM-A9 p.31): the point a finger is
   * on plays in the headphones while the transport stays where it is, so it needs a
   * read head of its own — output 1, which only exists when the engine asked for it.
   * The preview runs at its own rate, one sample per output sample, with the same
   * declick ramp the main path uses so the start and the release do not click.
   */
  fillMonitor(monitor) {
    if (!monitor) return;
    const frames = monitor[0].length;
    if (this.trackId === null) {
      for (const channel of monitor) channel.fill(0);
      return;
    }
    const fadeStep = 1 / Math.max(1, DECLICK_SECONDS * sampleRate);
    for (let i = 0; i < frames; i += 1) {
      const target = this.monitorActive ? 1 : 0;
      this.monitorFade += Math.max(-fadeStep, Math.min(fadeStep, target - this.monitorFade));
      const sounding = this.monitorActive || this.monitorFade > 0;
      if (sounding) this.frameAt(this.wrap(this.monitorPhase));
      monitor[0][i] = sounding ? this.left * this.monitorFade : 0;
      if (monitor.length > 1) monitor[1][i] = sounding ? this.right * this.monitorFade : 0;
      if (this.monitorActive) this.monitorPhase += this.step;
    }
  }
}

registerProcessor('deck-processor', DeckProcessor);
