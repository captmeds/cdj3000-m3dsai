// Copyright (c) 2026 M3DS AI. All rights reserved. See LICENSE.
// Diagnostics overlay (` key or ?debug): page error capture, 1 Hz health samples,
// a live text panel and a JSON report the user can copy or save.
import { diagnostics as D } from '../core/diagnostics.js';
import { gates } from './redraw.js';
import { el } from './controls.js';

const PANEL_TICK = 250;
const SAMPLE_TICK = 1000;
const TAIL = 8;
const MB = 1048576;
const ms = (s) => Math.round(s * 1000);
const fin = (v) => Number.isFinite(v);

function envInfo(version) {
  const n = navigator;
  return {
    version,
    userAgent: n.userAgent,
    platform: (n.userAgentData && n.userAgentData.platform) || n.platform || null,
    language: n.language,
    cores: n.hardwareConcurrency || null,
    deviceMemoryGB: n.deviceMemory || null,
    devicePixelRatio: devicePixelRatio,
    viewport: innerWidth + 'x' + innerHeight,
    screen: screen.width + 'x' + screen.height,
  };
}

function shortDetail(detail) {
  if (!detail || typeof detail !== 'object') return '';
  const copy = Object.assign({}, detail);
  delete copy.stack;
  const s = JSON.stringify(copy);
  return s.length <= 140 ? s : s.slice(0, 139) + '…';
}

function deckSummary(rig) {
  return rig.decks.map((d) => ({
    id: d.id, track: d.track ? d.track.name : null, playing: d.playing,
    position: Math.round(d.position * 1000) / 1000, bpm: Math.round(d.bpm * 100) / 100, master: d.master, sync: d.sync,
  }));
}

function audioSummary(engine) {
  const ctx = engine && engine.ctx;
  if (!ctx) return { state: 'not started', tracks: engine ? engine.loader.mode : null };
  return {
    state: ctx.state, sampleRate: ctx.sampleRate,
    baseLatencyMs: fin(ctx.baseLatency) ? ms(ctx.baseLatency) : null,
    outputLatencyMs: fin(ctx.outputLatency) ? ms(ctx.outputLatency) : null,
    currentTime: Math.round(ctx.currentTime * 1000) / 1000,
    tracks: engine.loader.mode, residentMB: Math.round(engine.residentBytes / MB), trackCount: engine.tracks.size,
    underruns: D.counters.get('audio.underruns') || 0,
  };
}

function panelText({ rig, engine, quality, rates }) {
  const f = D.frameStats();
  const g = Object.fromEntries(D.gauges);
  const c = Object.fromEntries(D.counters);
  const ctx = engine && engine.ctx;
  const phaseText = Object.keys(f.phases).map((k) => `${k} ${f.phases[k].mean.toFixed(2)}/${f.phases[k].p95.toFixed(1)}`).join('  ');
  const out = [];
  out.push(`FPS ${f.fps}  frame ${f.interval.mean.toFixed(1)}ms p95 ${f.interval.p95.toFixed(1)} max ${f.interval.max.toFixed(0)}  long ${f.longFrames}`);
  out.push(`work ${f.work.mean.toFixed(2)}ms p95 ${f.work.p95.toFixed(1)} max ${f.work.max.toFixed(1)}  (mean/p95 ms)`);
  out.push('  ' + phaseText);
  out.push('draws/s  ' + rates.join(' · '));
  out.push(`memory  heap ${g['page.heapMB'] ?? 'n/a'} MB · audio blocks ${g['audio.residentMB'] ?? 0} MB · DOM ${g['page.domNodes'] ?? '?'}`);
  if (ctx) {
    out.push(`audio  ${ctx.state} ${ctx.sampleRate} Hz · base ${ms(ctx.baseLatency || 0)} ms · out ${g['audio.outputLatencyMs'] ?? '?'} ms · drift fixes ${c['audio.driftCorrections'] || 0} · underruns ${c['audio.underruns'] || 0} · tracks ${engine.loader.mode}`);
  } else {
    out.push(`audio  not started · tracks ${engine ? engine.loader.mode : '?'}`);
  }
  if (quality) {
    const q = quality.describe();
    const tr = q.trial ? ` · trying ${q.trial}` : '';
    const lw = q.last ? ` · last window ${q.last.fps} fps, ${Math.round(q.last.missed * 100)}% missed` : '';
    out.push(`quality  ${q.mode} ${q.level} · ratio ${q.ratio} · refresh ${q.refreshMs} ms${tr}${lw}`);
  }
  out.push('decks  ' + rig.decks.map((d) => `${d.id} ${d.track ? d.track.name : '—'} ${d.playing ? '▶' : '❚❚'} ${d.position.toFixed(1)}s`).join(' · '));
  out.push(`log  ${D.levelCounts.error} errors · ${D.levelCounts.warn} warnings · frame errors ${c['frame.errors'] || 0}`);
  for (const e of D.entries.slice(-TAIL)) out.push(`  +${(e.t / 1000).toFixed(1)}s ${e.level.toUpperCase()} ${e.event} ${shortDetail(e.detail)}`);
  return out.join('\n');
}

export function attachDiagnostics({ rig, engine, quality = null, version = null }) {
  addEventListener('error', (ev) => D.error('page.error', ev.error || ev.message, {
    source: ev.filename ? ev.filename.slice(ev.filename.lastIndexOf('/') + 1) + ':' + ev.lineno : undefined,
  }));
  addEventListener('unhandledrejection', (ev) => D.error('page.rejection', ev.reason));
  document.addEventListener('visibilitychange', () => D.log('info', 'page.visibility', { state: document.visibilityState }));
  D.sink = (e) => {
    const fn = { error: console.error, warn: console.warn }[e.level] || console.log;
    fn.call(console, `[cdj +${e.t}ms] ${e.event}`, e.detail);
  };
  if (typeof PerformanceObserver === 'function') {
    try {
      const po = new PerformanceObserver((list) => list.getEntries().forEach((t) => {
        D.count('page.longTasks');
        if (t.duration >= 200) D.log('warn', 'page.long-task', { ms: Math.round(t.duration) });
      }));
      po.observe({ type: 'longtask', buffered: true });
    } catch (_) { /* longtask timing unsupported (Safari) */ }
  }
  D.log('info', 'page.start', envInfo(version));

  setInterval(() => {
    if (performance.memory) D.gauge('page.heapMB', Math.round(performance.memory.usedJSHeapSize / MB));
    D.gauge('page.domNodes', document.getElementsByTagName('*').length);
    if (engine) D.gauge('audio.residentMB', Math.round(engine.residentBytes / MB));
    const ctx = engine && engine.ctx;
    if (ctx) {
      D.gauge('audio.state', ctx.state);
      if (fin(ctx.outputLatency)) D.gauge('audio.outputLatencyMs', ms(ctx.outputLatency));
    }
    const worst = D.takeWorstInterval();
    if (worst.count) D.log('warn', 'frame.long', { count: worst.count, worstMs: Math.round(worst.ms) });
  }, SAMPLE_TICK);

  const panel = el('div', 'diag');
  panel.setAttribute('role', 'region');
  panel.setAttribute('aria-label', 'Diagnostics');
  const text = el('pre', 'diag-body');
  const bar = el('div', 'diag-actions');
  const addButton = (label, action) => {
    const b = el('button', 'meta-btn', label);
    b.type = 'button';
    b.addEventListener('click', (ev) => { if (ev.detail) b.blur(); action(b); });
    bar.append(b);
    return b;
  };

  const report = () => ({
    generated: new Date().toISOString(),
    page: location.origin + location.pathname,
    environment: envInfo(version),
    visibility: document.visibilityState,
    audio: audioSummary(engine),
    canvases: gates.map((g) => ({ name: g.name, drawn: g.drawn, skipped: g.skipped })),
    canvasPixels: Array.from(document.querySelectorAll('canvas'), (c) => `${c.className || 'canvas'} ${c.width}x${c.height}`),
    quality: quality ? quality.describe() : null,
    rig: deckSummary(rig),
    ...D.report(),
  });
  const save = () => {
    const url = URL.createObjectURL(new Blob([JSON.stringify(report(), null, 2)], { type: 'application/json' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = 'cdj-diagnostics-' + new Date().toISOString().replace(/[:.]/g, '-') + '.json';
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  addButton('COPY REPORT', async (b) => {
    try {
      await navigator.clipboard.writeText(JSON.stringify(report(), null, 2));
      b.textContent = 'COPIED';
    } catch (_) {
      save();
      b.textContent = 'SAVED INSTEAD';
    }
    setTimeout(() => { b.textContent = 'COPY REPORT'; }, 1600);
  });
  addButton('SAVE', save);
  const consoleLabel = () => 'CONSOLE: ' + (D.echo ? 'ON' : 'OFF');
  const consoleBtn = addButton('CONSOLE: OFF', (b) => { D.echo = !D.echo; b.textContent = consoleLabel(); });
  if (quality) {
    const qLabel = () => 'QUALITY: ' + (quality.override === null ? 'AUTO' : quality.current.name);
    addButton(qLabel(), (b) => {
      const nxt = quality.override === null ? 0 : quality.override + 1;
      quality.setOverride(nxt >= quality.levels.length ? null : nxt);
      b.textContent = qLabel();
    });
  }
  addButton('CLOSE', () => setOpen(false));
  panel.append(text, bar);
  document.body.append(panel);

  let ticker = null;
  let mark = { at: performance.now(), drawn: gates.map((g) => g.drawn) };
  const paint = () => {
    const t = performance.now();
    const secs = Math.max(0.001, (t - mark.at) / 1000);
    const rates = gates.map((g, i) => g.name + ' ' + Math.round((g.drawn - (mark.drawn[i] || 0)) / secs));
    mark = { at: t, drawn: gates.map((g) => g.drawn) };
    text.textContent = panelText({ rig, engine, quality, rates });
  };
  function setOpen(open) {
    panel.classList.toggle('open', open);
    if (ticker !== null) clearInterval(ticker);
    ticker = null;
    if (open) { ticker = setInterval(paint, PANEL_TICK); paint(); }
  }

  if (new URLSearchParams(location.search).has('debug')) {
    D.echo = true;
    consoleBtn.textContent = consoleLabel();
    setOpen(true);
  }

  return {
    report,
    toggle: () => setOpen(!panel.classList.contains('open')),
    get open() { return panel.classList.contains('open'); },
    setOpen,
  };
}
