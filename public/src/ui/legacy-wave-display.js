// Portions (c) Dinkum, MIT, see THIRD-PARTY-NOTICES.md. Other parts Copyright (c) 2026 M3DS AI. See LICENSE.
// Exact historical WAVE presentation from live-v96-4c740d34, bound to the rewritten deck model.
import {formatBpm,formatClock} from '../core/units.js';
import {BAND_COLORS} from '../core/waveform.js';
const FONT='"Helvetica Neue", Arial, sans-serif',WAVE_COLUMNS=320,ZOOM_SECONDS=8;
const translateScreen=value=>String(value??'');
const formatTempoPercent=n=>(n>=0?'+':'')+n.toFixed(2)+'%';
const formatBeats=n=>n<1?({.125:'1/8',.25:'1/4',.5:'1/2'}[n]||String(n)):String(n);
const WAVEFORM_COLORS = {
  BLUE: { low: '#2f7dff', mid: '#2f7dff', high: '#2f7dff' },
  RGB: { low: '#ff3b5c', mid: '#00e07a', high: '#2f7dff' },
  '3 BAND': BAND_COLORS,
};

const C = {
  bg: '#05070c',
  panel: '#10151f',
  panel2: '#161c28',
  line: '#232c40',
  text: '#eaf2ff',
  muted: '#7f90ad',
  dim: '#3d4a63',
  accent: '#00e07a',
  amber: '#ff9b21',
  danger: '#ff3b5c',
  select: '#1d4f78',
};

const SCREEN = {
  blue: '#2f9bff',
  orange: '#ff9b21',
  red: '#ff3b3b',
  green: '#35e06a',
  cue: '#ff6a1a',
  grey: '#6d727b',
  frame: '#3a3d44',
  tick: '#5b5f66',
  bar: '#d0d3d8',
};

/** Canvas layout of the Waveform screen (manual p.21–23), in the SCREEN_W×SCREEN_H
 *  design space, measured off the photograph's screen. Drawing and hit testing
 *  share these boxes, so a control drawn in one is touchable in the same place. */
const LAYOUT = {
  device: { x: 4, y: 4, w: 58, h: 58 },
  art: { x: 70, y: 6, w: 54, h: 54 },
  title: { x: 134, y: 4, w: 520, h: 58 },
  keys: { x: 672, y: 0, w: 284, h: 64 },
  countdown: { x: 4, y: 74, w: 86, h: 70 },
  strip: { x: 96, y: 76, w: 858, h: 66 },
  detail: { x: 0, y: 160, w: 960, h: 158 },
  zoom: { x: 858, y: 324, w: 96, h: 16 },
  gridKeys: { x: 0, y: 284, w: 960, h: 30 },
  gridTempo: { x: 0, y: 248, w: 960, h: 30 },
  info: { x: 0, y: 352, w: 960, h: 76 },
  overview: { x: 100, y: 456, w: 740, h: 50 },
};

const wavePresentation={
  text(ctx, value, x, y, { size = 18, weight = 600, color = C.text, align = 'left', measure = false } = {}) {
    ctx.font = `${weight} ${size}px ${FONT}`;
    ctx.fillStyle = color;
    ctx.textAlign = align;
    value = translateScreen(value, this.language);
    ctx.fillText(value, x, y);
    ctx.textAlign = 'left';
    return measure ? ctx.measureText(value).width : 0;
  },
  measure(ctx, value, { size = 15, weight = 600 } = {}) {
    ctx.font = `${weight} ${size}px ${FONT}`;
    return ctx.measureText(value).width;
  },
  box(ctx, { x, y, w, h }, { fill = C.panel, line = C.line } = {}) {
    ctx.fillStyle = fill;
    ctx.fillRect(x, y, w, h);
    if (line) {
      ctx.strokeStyle = line;
      ctx.lineWidth = 1;
      ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
    }
  },
  clip(ctx, text, width, font = {}) {
    // Fitting a long name measures it once per character it loses, and the names on
    // screen are the same from one frame to the next, so the answer is kept.
    const key = `${font.size}|${font.weight}|${width}|${text}`;
    if (!this.clipCache) this.clipCache = new Map();
    const known = this.clipCache.get(key);
    if (known !== undefined) return known;
    let fitted = text;
    if (this.measure(ctx, text, font) > width) {
      let cut = text;
      while (cut.length > 1 && this.measure(ctx, `${cut}…`, font) > width) cut = cut.slice(0, -1);
      fitted = `${cut}…`;
    }
    if (this.clipCache.size > 512) this.clipCache.clear();
    this.clipCache.set(key, fitted);
    return fitted;
  },
  hotCueAutoLoadChip() {
    const setting = this.hotCueAutoLoad;
    if (setting === 'ON') return { lit: true, color: C.danger };
    if (setting === 'rekordbox SETTING') return { lit: true, color: C.text };
    if (setting === 'OFF') return { lit: false, color: C.danger };
    const light = this.deck.aHotCue;
    if (light === 'red') return { lit: true, color: C.danger };
    if (light === 'white') return { lit: true, color: C.text };
    return { lit: false, color: C.danger };
  },
  drawWaveScreen(ctx) {
    const deck = this.deck;
    this.drawTrackHeader(ctx);

    // 3: the beat countdown to the closest saved cue point (p.21).
    const countdown = deck.beatCountdown();
    const cd = LAYOUT.countdown;
    const bars = countdown ? `${String(countdown.bars).padStart(2, '0')}.${Math.floor(countdown.beats) + 1}` : '--.-';
    const barsWidth = this.text(ctx, bars, cd.x + 4, cd.y + 48, { size: 26, weight: 400, color: countdown ? SCREEN.blue : SCREEN.grey, measure: true });
    this.text(ctx, 'Bars', cd.x + 8 + barsWidth, cd.y + 48, { size: 11, weight: 500, color: SCREEN.grey });

    // 10: the waveform strip, or the phase meter on a touch (p.22, p.80).
    if (this.meterMode === 'PHASE') this.drawPhaseMeter(ctx, LAYOUT.strip);
    else this.drawWaveStrip(ctx, LAYOUT.strip);

    // 2: the enlarged waveform, and 1: the loop's beat count under it (p.21).
    this.drawDetailWave(ctx, LAYOUT.detail);

    // 11: the Zoom/Grid Adjust indicator (p.22).
    const zoom = LAYOUT.zoom;
    const zoomOn = this.selectorMode === 'ZOOM';
    const zoomWidth = this.measure(ctx, 'ZOOM', { size: 12, weight: 600 }) + 8;
    this.box(ctx, { x: zoom.x, y: zoom.y, w: zoomWidth, h: zoom.h }, { fill: 'transparent', line: zoomOn ? SCREEN.blue : SCREEN.frame });
    this.text(ctx, 'ZOOM', zoom.x + 4, zoom.y + 13, { size: 12, weight: 600, color: zoomOn ? SCREEN.blue : SCREEN.grey });
    this.text(ctx, '– GRID', zoom.x + zoomWidth + 4, zoom.y + 13, { size: 12, weight: 600, color: zoomOn ? SCREEN.grey : SCREEN.blue });

    // The Grid Adjust set lies over the foot of the enlarged waveform (p.68).
    if (this.selectorMode === 'GRID') this.drawGridRow(ctx, LAYOUT.gridKeys, LAYOUT.gridTempo);

    this.drawReadouts(ctx, LAYOUT.info);
    this.drawOverview(ctx, LAYOUT.overview);

    if (this.screen !== 'WAVE') this.drawOverlay(ctx);
  },
  drawTrackHeader(ctx) {
    const deck = this.deck;
    const track = deck.track;

    // 4: the device icon of the device chosen on the [SOURCE] screen (p.18, p.21).
    const icon = LAYOUT.device;
    this.box(ctx, icon, { fill: this.deviceColor, line: null });
    ctx.globalAlpha = 0.35;
    this.box(ctx, icon, { fill: '#000000', line: null });
    ctx.globalAlpha = 1;
    this.text(ctx, deck.playerLabel || deck.id, icon.x + 6, icon.y + 14, { size: 11, weight: 700, color: '#ffffff' });
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(icon.x + icon.w / 2 - 7, icon.y + 14, 14, 18);
    ctx.fillStyle = this.deviceColor;
    ctx.fillRect(icon.x + icon.w / 2 - 4, icon.y + 17, 3, 4);
    ctx.fillRect(icon.x + icon.w / 2 + 1, icon.y + 17, 3, 4);
    this.text(ctx, 'USB', icon.x + icon.w / 2, icon.y + icon.h - 8, { size: 13, weight: 600, color: '#ffffff', align: 'center' });

    // The artwork (p.21). The rig has no cover art, so the slot is drawn in the
    // device's colour with a note, the way the unit draws a track without one.
    const art = LAYOUT.art;
    this.box(ctx, art, { fill: track ? '#1b2230' : '#0d1118', line: track ? this.deviceColor : SCREEN.frame });
    this.text(ctx, '♪', art.x + art.w / 2, art.y + art.h / 2 + 10, { size: 28, weight: 400, color: track ? this.deviceColor : SCREEN.grey, align: 'center' });

    // 5, 6: the track information and the detailed information button (p.21).
    const title = LAYOUT.title;
    const name = track ? `♪ ${track.name}${track.artist ? ` — ${track.artist}` : ''}` : 'NO TRACK';
    this.text(ctx, this.clip(ctx, name, title.w, { size: 24, weight: 500 }), title.x, title.y + 24, { size: 24, weight: 500, color: '#ffffff' });
    if (track) {
      const line = `${formatClock(track.duration).slice(0, 5)}   ${deck.grid.bpm.toFixed(1)}   ${track.key || ''}`;
      const width = this.text(ctx, line, title.x + 22, title.y + 52, { size: 22, weight: 400, color: '#ffffff', measure: true });
      ctx.beginPath();
      ctx.arc(title.x + 38 + width, title.y + 45, 9, 0, Math.PI * 2);
      ctx.fillStyle = '#ffffff';
      ctx.fill();
      this.text(ctx, 'i', title.x + 38 + width, title.y + 50, { size: 13, weight: 800, color: '#000000', align: 'center' });
    }

    // 7, 8, 9: [BEAT LOOP], [KEY SHIFT], [BEAT JUMP] (p.55, p.62, p.70). Each opens
    // its screen; the underline lights while that screen is open.
    const keys = [
      { payload: 'BEAT_LOOP', lines: ['BEAT', 'LOOP'] },
      { payload: 'KEY_SHIFT', lines: ['KEY', 'SHIFT'] },
      { payload: 'BEAT_JUMP', lines: ['BEAT', 'JUMP'] },
    ];
    const slot = LAYOUT.keys;
    const width = (slot.w - 8) / 3;
    keys.forEach((key, index) => {
      const box = { x: slot.x + index * (width + 4), y: slot.y, w: width, h: slot.h };
      this.box(ctx, box, { fill: '#26282d', line: null });
      this.text(ctx, key.lines[0], box.x + box.w / 2, box.y + 26, { size: 16, weight: 600, color: '#ffffff', align: 'center' });
      this.text(ctx, key.lines[1], box.x + box.w / 2, box.y + 45, { size: 16, weight: 600, color: '#ffffff', align: 'center' });
      ctx.fillStyle = this.screen === key.payload ? SCREEN.blue : '#8a8d93';
      ctx.fillRect(box.x + box.w * 0.22, box.y + box.h - 5, box.w * 0.56, 2);
      this.region('screen', box, key.payload);
    });
  },
  drawBeatTicks(ctx, box, start, span, { numbers = false } = {}) {
    const deck = this.deck;
    const track = deck.track;
    if (!track || !(deck.grid.beatSeconds > 0)) return;
    const from = start * track.duration;
    const to = (start + span) * track.duration;
    const first = Math.ceil(deck.grid.positionToBeat(from));
    const last = Math.floor(deck.grid.positionToBeat(to));
    if (last - first > 400) return;
    for (let beat = first; beat <= last; beat += 1) {
      const at = deck.grid.beatToPosition(beat);
      const x = box.x + ((at / track.duration - start) / span) * box.w;
      const downbeat = ((beat % 4) + 4) % 4 === 0;
      ctx.fillStyle = downbeat ? SCREEN.bar : SCREEN.tick;
      const length = downbeat ? 12 : 7;
      ctx.fillRect(x - 1, box.y, 2, length);
      ctx.fillRect(x - 1, box.y + box.h - length, 2, length);
      if (numbers && downbeat) {
        const bar = Math.floor(beat / 4) + 1;
        if (bar % 4 === 0) this.text(ctx, String(bar), x, box.y + box.h + 13, { size: 12, weight: 600, color: '#ffffff', align: 'center' });
      }
    }
  },
  drawWaveStrip(ctx, box) {
    const track = this.deck.track;
    if (!track) return;
    const anchor = this.waveAnchor;
    const span = Math.min(1, (ZOOM_SECONDS * 6) / this.zoom / track.duration);
    const start = this.deck.position / track.duration - span * anchor;
    const wave = { x: box.x, y: box.y + 14, w: box.w, h: box.h - 28 };
    this.drawWave(ctx, track.waveform.detail, wave.x, wave.y, wave.w, wave.h, start, span);
    this.drawBeatTicks(ctx, box, start, span);
    this.drawPointMarkers(ctx, box, start, span, { flags: false });
    const x = box.x + box.w * anchor;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(x - 1, box.y, 2, box.h);
  },
  drawDetailWave(ctx, box) {
    const deck = this.deck;
    const track = deck.track;
    if (!track) {
      this.text(ctx, 'NO TRACK — DRAG AUDIO FILES HERE, OR LOAD FROM THE USB PORT / SD SLOT', box.x + box.w / 2, box.y + box.h / 2 + 6, { size: 16, weight: 500, color: SCREEN.grey, align: 'center' });
      return;
    }
    const anchor = this.waveAnchor;
    const span = Math.min(1, ZOOM_SECONDS / this.zoom / track.duration);
    const start = deck.position / track.duration - span * anchor;
    const wave = { x: box.x, y: box.y + 16, w: box.w, h: box.h - 32 };

    // The running loop is shaded behind the waveform (p.54).
    const loop = deck.loops;
    if (loop.in !== null && loop.out !== null) {
      const left = box.x + ((loop.in / track.duration - start) / span) * box.w;
      const right = box.x + ((loop.out / track.duration - start) / span) * box.w;
      ctx.fillStyle = loop.adjusting ? 'rgba(255,155,33,0.22)' : loop.active ? 'rgba(255,155,33,0.16)' : 'rgba(255,255,255,0.06)';
      ctx.fillRect(left, box.y, right - left, box.h);
    }
    this.drawWave(ctx, track.waveform.detail, wave.x, wave.y, wave.w, wave.h, start, span);
    this.drawBeatTicks(ctx, box, start, span, { numbers: true });
    this.drawPointMarkers(ctx, box, start, span, { flags: true });

    // The playback point. SLIP (p.65): "the current playback point in Slip mode is
    // indicated by a yellow line on the overall and enlarged waveforms"; the manual
    // prints no colour for it otherwise, so the unit's white is used.
    const slip = typeof deck.slipLines === 'function' ? deck.slipLines() : null;
    const x = box.x + box.w * anchor;
    ctx.fillStyle = slip ? '#ffe600' : '#ffffff';
    ctx.fillRect(x - 1, box.y, 3, box.h);
    ctx.fillStyle = SCREEN.cue;
    ctx.beginPath();
    ctx.moveTo(x - 7, box.y + box.h + 8);
    ctx.lineTo(x + 8, box.y + box.h + 8);
    ctx.lineTo(x + 0.5, box.y + box.h - 4);
    ctx.fill();

    // 1: the number of beats set for a loop, beside the loop glyph (p.21).
    const loopText = `⟲ ${formatBeats(deck.autoLoopBeats)}`;
    this.text(ctx, loopText, x + 14, box.y + box.h + 13, { size: 13, weight: 600, color: loop.active ? SCREEN.orange : '#ffffff' });
    if (loop.adjusting) this.text(ctx, `${loop.adjusting} ADJUST`, x + 60, box.y + box.h + 13, { size: 12, weight: 700, color: SCREEN.orange });
    if (deck.slipBeatLoop) this.text(ctx, 'SLIP BEAT LOOP', x + 150, box.y + box.h + 13, { size: 12, weight: 700, color: SCREEN.orange });
  },
  drawPointMarkers(ctx, box, start, span, { flags }) {
    const deck = this.deck;
    const total = deck.track.duration || 1;
    const xOf = (seconds) => box.x + ((seconds / total - start) / span) * box.w;
    const inside = (x) => x >= box.x - 8 && x <= box.x + box.w + 8;
    ctx.fillStyle = SCREEN.cue;
    for (const entry of deck.cues.memory) {
      const x = xOf(entry.at);
      if (!inside(x)) continue;
      ctx.beginPath();
      ctx.moveTo(x - 6, box.y);
      ctx.lineTo(x + 6, box.y);
      ctx.lineTo(x, box.y + 8);
      ctx.fill();
    }
    deck.cues.values.forEach((slot, index) => {
      if (slot === null) return;
      const at = typeof slot === 'object' ? slot.in : slot;
      const x = xOf(at);
      if (!inside(x)) return;
      const color = deck.cues.colorFor(index);
      ctx.fillStyle = color;
      ctx.fillRect(x - 1, box.y, 2, box.h);
      if (flags) {
        this.box(ctx, { x: x - 8, y: box.y - 2, w: 16, h: 16 }, { fill: color, line: null });
        this.text(ctx, String.fromCharCode(65 + index), x, box.y + 11, { size: 11, weight: 800, color: '#000000', align: 'center' });
        // A rekordbox Hot Cue name (its comment) reads beside the flag.
        const name = deck.cues.nameFor(index);
        if (name) this.text(ctx, this.clip(ctx, name, 120, { size: 11, weight: 600 }), x + 11, box.y + 11, { size: 11, weight: 600, color });
      }
    });
  },
  drawPhaseMeter(ctx, box) {
    const deck = this.deck;
    const master = this.getMasterDeck ? this.getMasterDeck() : null;
    const rows = [
      { label: 'MASTER', position: master ? master.position : 0, grid: master ? master.grid : deck.grid, color: SCREEN.orange },
      { label: `PLAYER ${deck.playerLabel || deck.id}`, position: deck.position, grid: deck.grid, color: SCREEN.blue },
    ];
    const cellsX = box.x + 90;
    const cellW = (box.w - 250) / 4;
    rows.forEach((row, index) => {
      const y = box.y + 8 + index * 30;
      this.text(ctx, row.label, box.x + 4, y + 16, { size: 12, weight: 700, color: row.color });
      const bar = row.grid.barPosition(row.position);
      for (let beat = 0; beat < 4; beat += 1) {
        const cell = { x: cellsX + beat * cellW + 2, y, w: cellW - 4, h: 22 };
        const lit = beat === bar.beat - 1;
        this.box(ctx, cell, { fill: lit ? row.color : '#15181e', line: SCREEN.frame });
        if (lit) {
          ctx.fillStyle = 'rgba(0,0,0,0.45)';
          ctx.fillRect(cell.x + cell.w * row.grid.phase(row.position), cell.y, cell.w * (1 - row.grid.phase(row.position)), cell.h);
        }
      }
    });
    const delta = master ? deck.phaseDeltaTo(master) : 0;
    const aligned = Math.abs(delta) < 0.02;
    const status = master ? `${delta >= 0 ? '+' : ''}${delta.toFixed(2)} BEAT` : 'NO MASTER';
    this.text(ctx, status, box.x + box.w - 8, box.y + 44, { size: 18, weight: 600, color: aligned ? SCREEN.green : SCREEN.orange, align: 'right' });
  },
  drawTag(ctx, label, x, y, { lit = true, color = '#ffffff', fill = false, w } = {}) {
    const width = w || this.measure(ctx, label, { size: 11, weight: 700 }) + 12;
    const box = { x, y, w: width, h: 20 };
    if (!lit) {
      this.box(ctx, box, { fill: 'transparent', line: '#2a2d33' });
      this.text(ctx, label, x + width / 2, y + 14, { size: 11, weight: 700, color: '#3a3d44', align: 'center' });
      return width;
    }
    this.box(ctx, box, { fill: fill ? color : 'transparent', line: color });
    this.text(ctx, label, x + width / 2, y + 14, { size: 11, weight: 700, color: fill ? '#000000' : color, align: 'center' });
    return width;
  },
  drawReadouts(ctx, box) {
    const deck = this.deck;
    const track = deck.track;
    const top = box.y;

    // 14: the player number, which PLAYER No. sets (p.22, p.76).
    const player = { x: 16, y: top + 4, w: 66, h: 64 };
    this.box(ctx, player, { fill: 'transparent', line: '#bfc3ca' });
    this.text(ctx, 'PLAYER', player.x + player.w / 2, player.y + 15, { size: 11, weight: 600, color: '#ffffff', align: 'center' });
    this.text(ctx, String(deck.playerLabel || deck.id), player.x + player.w / 2, player.y + 56, { size: 38, weight: 300, color: '#ffffff', align: 'center' });

    // 15: the track number.
    this.text(ctx, 'TRACK', 112, top + 19, { size: 11, weight: 600, color: '#ffffff' });
    this.text(ctx, deck.trackNumber > 0 ? String(deck.trackNumber).padStart(2, '0') : '--', 110, top + 60, { size: 40, weight: 300, color: '#ffffff' });

    // 16: A. HOT CUE follows HOT CUE AUTO LOAD (p.74); 17: AUTO CUE (p.53, p.74).
    const autoLoad = this.hotCueAutoLoadChip();
    this.drawTag(ctx, 'A.HOT CUE', 198, top + 10, { lit: autoLoad.lit, color: autoLoad.color || SCREEN.red, w: 84 });
    const autoCue = typeof deck.autoCueIndicator === 'function' ? deck.autoCueIndicator() : { lit: deck.autoCue, color: null };
    this.drawTag(ctx, 'AUTO CUE', 198, top + 36, { lit: autoCue.lit, color: autoCue.color === 'white' ? '#ffffff' : '#ffffff', w: 84 });

    // 18: the time display with the mode it is showing (p.15, p.23).
    const clock = deck.timeDisplay();
    this.text(ctx, deck.timeMode === 'REMAIN' ? 'REMAIN' : 'ELAPSED', 306, top + 14, { size: 11, weight: 600, color: '#ffffff' });
    const [main, fraction = ''] = formatClock(clock.seconds).split('.');
    const warn = deck.remaining < 30 && Boolean(track);
    const color = warn ? SCREEN.red : '#ffffff';
    const mainWidth = this.text(ctx, main, 300, top + 62, { size: 60, weight: 300, color, measure: true });
    if (fraction) this.text(ctx, `.${fraction}`, 302 + mainWidth, top + 62, { size: 28, weight: 300, color });

    // 19: SINGLE/CONTINUE (p.23, p.75).
    this.text(ctx, deck.playMode, 520, top + 14, { size: 11, weight: 600, color: '#ffffff' });

    // 20, 21: the playback speed and the range the slider works in (p.23).
    this.text(ctx, 'TEMPO', 618, top + 14, { size: 11, weight: 600, color: '#ffffff' });
    const range = deck.tempo.range === 'WIDE' ? 'WIDE' : `±${deck.tempo.range}`;
    this.drawTag(ctx, range, 690, top + 1, { lit: true, color: deck.tempo.tempoResetOn ? SCREEN.grey : '#ffffff', fill: !deck.tempo.tempoResetOn, w: 62 });
    const percent = formatTempoPercent(deck.tempo.tempoPercent).replace('%', '');
    const percentWidth = this.text(ctx, percent, 770, top + 60, { size: 44, weight: 300, color: '#ffffff', align: 'right', measure: true });
    this.text(ctx, '%', 774, top + 60, { size: 16, weight: 500, color: '#ffffff' });
    void percentWidth;

    // 22, 23: the BPM, with MASTER or SYNC in its corner (p.23).
    const bpmBox = { x: 800, y: top + 2, w: 144, h: 68 };
    this.box(ctx, bpmBox, { fill: 'transparent', line: '#bfc3ca' });
    this.text(ctx, 'BPM', bpmBox.x + 6, bpmBox.y + 15, { size: 11, weight: 600, color: '#ffffff' });
    if (deck.master) this.drawTag(ctx, 'MASTER', bpmBox.x + bpmBox.w - 64, bpmBox.y + 2, { color: SCREEN.orange, fill: true, w: 60 });
    else if (deck.sync) this.drawTag(ctx, 'SYNC', bpmBox.x + bpmBox.w - 50, bpmBox.y + 2, { color: SCREEN.blue, fill: true, w: 46 });
    const bpm = formatBpm(deck.bpm);
    const [whole, decimal = ''] = bpm.split('.');
    const bpmColor = deck.master ? SCREEN.orange : '#ffffff';
    const tenths = decimal.slice(0, 1);
    const tenthsWidth = this.measure(ctx, tenths, { size: 26, weight: 300 });
    this.text(ctx, whole, bpmBox.x + bpmBox.w - 10 - tenthsWidth - 6, bpmBox.y + 58, { size: 44, weight: 300, color: bpmColor, align: 'right' });
    this.text(ctx, `.${tenths}`, bpmBox.x + bpmBox.w - 10 - tenthsWidth - 6, bpmBox.y + 58, { size: 26, weight: 300, color: bpmColor });

    // A refusal or the Emergency Loop reads over the gap in the row (p.35, p.57).
    if (deck.locked) {
      this.text(ctx, 'EMERGENCY LOOP — LOAD A TRACK TO CANCEL', 300, top - 6, { size: 13, weight: 700, color: SCREEN.red });
    } else if (this.message && performance.now() < this.messageUntil) {
      const refusal = this.message.startsWith('LOAD LOCK');
      this.text(ctx, this.clip(ctx, this.message, 640, { size: 13, weight: 600 }), 300, top - 6, { size: 13, weight: 600, color: refusal ? SCREEN.red : SCREEN.orange });
    }
  },
  drawOverview(ctx, overview) {
    const deck = this.deck;
    const track = deck.track;

    // 13: QUANTIZE and its beat value, shown while Quantize is on (p.22).
    if (deck.quantize) {
      this.box(ctx, { x: 16, y: overview.y - 14, w: 66, h: 22 }, { fill: 'transparent', line: SCREEN.red });
      this.text(ctx, 'QUANTIZE', 49, overview.y - 5, { size: 9, weight: 700, color: SCREEN.red, align: 'center' });
      this.text(ctx, formatBeats(deck.quantizeBeats), 49, overview.y + 6, { size: 11, weight: 700, color: SCREEN.red, align: 'center' });
    }
    // 12: the beat jump value (p.22).
    const jump = { x: 16, y: overview.y + 14, w: 66, h: 40 };
    this.box(ctx, jump, { fill: 'transparent', line: '#bfc3ca' });
    this.text(ctx, 'BEAT JUMP', jump.x + jump.w / 2, jump.y + 12, { size: 9, weight: 700, color: '#ffffff', align: 'center' });
    this.text(ctx, formatBeats(deck.beatJumpState.beats), jump.x + jump.w / 2, jump.y + 34, { size: 22, weight: 400, color: '#ffffff', align: 'center' });

    // 24: MT (p.23), and 25: the key with any shift (p.23, p.70).
    this.drawTag(ctx, 'MT', 876, overview.y - 12, { lit: deck.tempo.masterTempo, color: SCREEN.red, w: 66 });
    this.text(ctx, 'KEY', 909, overview.y + 26, { size: 11, weight: 600, color: '#ffffff', align: 'center' });
    const shift = deck.tempo.keyShift;
    const key = `${track ? track.key || '--' : '--'}${shift ? (shift > 0 ? ` +${shift}` : ` ${shift}`) : ''}`;
    this.text(ctx, key, 909, overview.y + 56, { size: 26, weight: 400, color: this.keyMatches ? SCREEN.green : '#ffffff', align: 'center' });

    if (!track) return;
    const total = track.duration || 1;
    const xOf = (seconds) => overview.x + (seconds / total) * overview.w;

    // The played part of the overview is dimmed and the red bar under it grows with
    // the playback point, the way the unit draws progress (p.23).
    this.drawOverviewWave(ctx, track, overview);
    const now = xOf(deck.position);
    ctx.fillStyle = 'rgba(0,0,0,0.45)';
    ctx.fillRect(overview.x, overview.y, now - overview.x, overview.h);

    // The loop span (p.54).
    const loop = deck.loops;
    if (loop.in !== null && loop.out !== null) {
      ctx.fillStyle = loop.adjusting ? 'rgba(255,155,33,0.55)' : 'rgba(255,155,33,0.35)';
      ctx.fillRect(xOf(loop.in), overview.y, Math.max(2, xOf(loop.out) - xOf(loop.in)), overview.h);
    }

    // The time scale: a minute tick with its label under the progress bar.
    const bar = overview.y + overview.h;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(overview.x, bar, overview.w, 3);
    ctx.fillStyle = SCREEN.red;
    ctx.fillRect(overview.x, bar, now - overview.x, 3);
    for (let minute = 1; minute * 60 < total; minute += 1) {
      const x = xOf(minute * 60);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(x - 1, bar + 3, 2, 8);
      this.text(ctx, `${minute}:00`, x - 4, bar + 15, { size: 10, weight: 500, color: '#9da2aa', align: 'right' });
    }

    // Memory points under the bar, hot cue letters over the waveform (p.52, p.58).
    ctx.fillStyle = SCREEN.cue;
    for (const entry of deck.cues.memory) {
      const x = xOf(entry.at);
      ctx.beginPath();
      ctx.moveTo(x - 6, overview.y - 12);
      ctx.lineTo(x + 6, overview.y - 12);
      ctx.lineTo(x, overview.y - 3);
      ctx.fill();
    }
    deck.cues.values.forEach((slot, index) => {
      if (slot === null) return;
      const at = typeof slot === 'object' ? slot.in : slot;
      const x = xOf(at);
      const color = deck.cues.colorFor(index);
      this.box(ctx, { x: x - 7, y: overview.y - 18, w: 14, h: 14 }, { fill: color, line: null });
      this.text(ctx, String.fromCharCode(65 + index), x, overview.y - 7, { size: 10, weight: 800, color: '#000000', align: 'center' });
    });

    // The cue point and the playback point. SLIP (p.65) draws the current point
    // yellow and the background point white.
    ctx.fillStyle = SCREEN.cue;
    const cueX = xOf(deck.cuePoint);
    ctx.beginPath();
    ctx.moveTo(cueX - 6, bar + 12);
    ctx.lineTo(cueX + 6, bar + 12);
    ctx.lineTo(cueX, bar + 3);
    ctx.fill();
    const slip = typeof deck.slipLines === 'function' ? deck.slipLines() : null;
    if (slip && slip.background) {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(xOf(slip.background.seconds) - 1, overview.y - 2, 2, overview.h + 4);
    }
    ctx.fillStyle = slip ? '#ffe600' : '#ffffff';
    ctx.fillRect(now - 1, overview.y - 2, 2, overview.h + 4);
  },
  bandColors() {
    return WAVEFORM_COLORS[this.waveColor] || WAVEFORM_COLORS['3 BAND'];
  },
  drawOverviewWave(ctx, track, box) {
    // The bitmap needs a real canvas to paint into and the context's scale to paint
    // at; a context that has neither (a recording one) is drawn into directly.
    const transform = typeof ctx.getTransform === 'function' ? ctx.getTransform() : null;
    if (!transform || typeof document === 'undefined') {
      this.drawWave(ctx, track.waveform.overview, box.x, box.y, box.w, box.h, 0, 1, { mirror: false });
      return;
    }
    const scale = Math.hypot(transform.a, transform.b);
    const colors = this.bandColors();
    const key = `${box.w}x${box.h}@${scale}:${colors.low}:${colors.mid}:${colors.high}`;
    let cache = this.overviewCache;
    if (!cache || cache.track !== track || cache.key !== key) {
      const canvas = cache ? cache.canvas : document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(box.w * scale));
      canvas.height = Math.max(1, Math.round(box.h * scale));
      const paint = canvas.getContext('2d');
      paint.setTransform(scale, 0, 0, scale, 0, 0);
      this.drawWave(paint, track.waveform.overview, 0, 0, box.w, box.h, 0, 1, { mirror: false });
      cache = { canvas, track, key };
      this.overviewCache = cache;
    }
    ctx.drawImage(cache.canvas, box.x, box.y, box.w, box.h);
  },
  drawWave(ctx, band, x, y, width, height, start, span, { mirror = true } = {}) {
    const columns = Math.min(WAVE_COLUMNS * 2, Math.max(32, Math.floor(width / 2)));
    const half = mirror ? height / 2 : height;
    const baseline = mirror ? y + half : y + height;
    const colors = this.bandColors();
    if (this.waveColor === 'RGB') {
      this.drawWaveRgb(ctx, band, x, width, columns, half, baseline, start, span, mirror);
      return;
    }
    const bands = [
      { data: band.low, color: colors.low, scale: 1 },
      { data: band.mid, color: colors.mid, scale: 0.7 },
      { data: band.high, color: colors.high, scale: 0.45 },
    ];
    const last = band.all.length - 1;
    const barWidth = Math.max(1, width / columns - 0.5);
    // One path and one fill per band, drawn low to high so each band lies over the
    // one below it, as it would bar by bar: the columns never overlap, so the order
    // across columns does not matter. A fillRect and a fillStyle change per bar is
    // thousands of canvas calls a frame across the two decks' views.
    for (const { data, color, scale } of bands) {
      ctx.beginPath();
      for (let column = 0; column < columns; column += 1) {
        const ratio = start + (span * column) / columns;
        if (ratio < 0 || ratio > 1) continue;
        const index = Math.floor(ratio * last);
        const total = band.all[index] || 0;
        if (total <= 0.001) continue;
        const value = (data[index] || 0) * scale;
        if (value <= 0.002) continue;
        const barX = x + (width * column) / columns;
        const barHeight = value * half * total;
        ctx.rect(barX, baseline - barHeight, barWidth, mirror ? barHeight * 2 : barHeight);
      }
      ctx.fillStyle = color;
      ctx.fill();
    }
  },
  drawWaveRgb(ctx, band, x, width, columns, half, baseline, start, span, mirror) {
    const last = band.all.length - 1;
    const barWidth = Math.max(1, width / columns - 0.5);
    const buckets = new Map();
    const q = (v) => Math.round(Math.max(0, Math.min(1, v)) * 7);
    for (let column = 0; column < columns; column += 1) {
      const ratio = start + (span * column) / columns;
      if (ratio < 0 || ratio > 1) continue;
      const index = Math.floor(ratio * last);
      const total = band.all[index] || 0;
      if (total <= 0.001) continue;
      const low = band.low[index] || 0; const mid = (band.mid[index] || 0) * 1.3; const high = (band.high[index] || 0) * 1.8;
      const peak = Math.max(low, mid, high, 1e-6);
      const key = `${q(low / peak)}${q(mid / peak)}${q(high / peak)}`;
      const barHeight = total * half;
      if (!buckets.has(key)) buckets.set(key, []);
      buckets.get(key).push([x + (width * column) / columns, barHeight]);
    }
    for (const [key, bars] of buckets) {
      const [r, g, b] = key.split('').map((d) => Math.round(60 + (Number(d) / 7) * 195));
      ctx.beginPath();
      for (const [barX, barHeight] of bars) ctx.rect(barX, baseline - barHeight, barWidth, mirror ? barHeight * 2 : barHeight);
      ctx.fillStyle = `rgb(${r},${g},${b})`;
      ctx.fill();
    }
  },
};
export function paintRestoredWave(panel){
 const view=Object.assign(Object.create(panel),wavePresentation);
 Object.defineProperty(view,'waveAnchor',{value:panel.wavePosition==='LEFT'?.27:.5});
 Object.defineProperty(view,'keyMatches',{value:panel.keyMatches()});
 view.hotCueAutoLoad=panel.deck.hotCueAutoLoad;
 view.region=(id,box,payload)=>panel.region(id,box.x,box.y,box.w,box.h,payload);
 const ctx=panel.displayCtx;ctx.setTransform(panel.display.width/960,0,0,panel.display.height/540,0,0);ctx.fillStyle=C.bg;ctx.fillRect(0,0,960,540);
 view.drawWaveScreen(ctx);
 // The historical overview remains a direct needle-drop target.
 const duration=panel.deck.trackSeconds||1;for(let n=0;n<74;n++)panel.region('needle',100+n*10,456,10,50,n/74*duration);
}
