// Portions (c) Dinkum, MIT, see THIRD-PARTY-NOTICES.md. Other parts Copyright (c) 2026 M3DS AI. All rights reserved. See LICENSE.
import { diagnostics } from '../core/diagnostics.js';
import { gates } from './redraw.js';
import { el } from './controls.js';

/**
 * The diagnostics overlay and the page's side of the diagnostics record
 * (src/core/diagnostics.js): error capture, the once-a-second samples, and a report a
 * user can copy or save and send back.
 *
 * The overlay opens with the ` key or `?debug` in the address; `?debug` also echoes
 * every log entry to the browser console. It redraws four times a second from the
 * record the frame loop keeps anyway, so opening it costs next to nothing and the
 * numbers it shows are the ones the report carries.
 */

const HUD_REFRESH_MS = 250;
const SAMPLE_MS = 1000;
const LOG_LINES = 8;

export function attachDiagnostics({ rig, engine, quality = null, version = null }) {
  // ------------------------------------------------------------- error capture
  // An exception outside the frame loop (an event handler, a promise nobody awaited)
  // would otherwise reach only a console nobody has open.
  window.addEventListener('error', (event) => {
    diagnostics.error('page.error', event.error || event.message, {
      source: event.filename ? `${event.filename.split('/').pop()}:${event.lineno}` : undefined,
    });
  });
  window.addEventListener('unhandledrejection', (event) => diagnostics.error('page.rejection', event.reason));
  document.addEventListener('visibilitychange', () => diagnostics.log('info', 'page.visibility', { state: document.visibilityState }));
  diagnostics.sink = (entry) => {
    const write = entry.level === 'error' ? console.error : entry.level === 'warn' ? console.warn : console.log;
    write.call(console, `[cdj +${entry.t}ms] ${entry.event}`, entry.detail);
  };
  // Stalls the frame loop cannot see — a long task between frames — where the browser
  // reports them (Chromium; Safari has no long task timing).
  try {
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        diagnostics.count('page.longTasks');
        if (entry.duration >= 200) diagnostics.log('warn', 'page.long-task', { ms: Math.round(entry.duration) });
      }
    }).observe({ type: 'longtask', buffered: true });
  } catch { /* not supported here */ }
  diagnostics.log('info', 'page.start', environment(version));

  // ------------------------------------------------------------ once a second
  const sample = () => {
    const memory = performance.memory;
    if (memory) diagnostics.gauge('page.heapMB', Math.round(memory.usedJSHeapSize / 1048576));
    diagnostics.gauge('page.domNodes', document.getElementsByTagName('*').length);
    if (engine) diagnostics.gauge('audio.residentMB', Math.round(engine.residentBytes / 1048576));
    const ctx = engine && engine.ctx;
    if (ctx) {
      diagnostics.gauge('audio.state', ctx.state);
      if (Number.isFinite(ctx.outputLatency)) diagnostics.gauge('audio.outputLatencyMs', Math.round(ctx.outputLatency * 1000));
    }
    // One line a second while frames are being dropped, rather than one per frame.
    const worst = diagnostics.takeWorstInterval();
    if (worst.count > 0) diagnostics.log('warn', 'frame.long', { count: worst.count, worstMs: Math.round(worst.ms) });
  };
  setInterval(sample, SAMPLE_MS);

  // ---------------------------------------------------------------- the overlay
  const root = el('div', 'diag');
  root.setAttribute('role', 'region');
  root.setAttribute('aria-label', 'Diagnostics');
  const body = el('pre', 'diag-body');
  const actions = el('div', 'diag-actions');
  const button = (label, onClick) => {
    const node = el('button', 'meta-btn', label);
    node.type = 'button';
    node.addEventListener('click', (event) => {
      if (event.detail > 0) node.blur();
      onClick(node);
    });
    actions.append(node);
    return node;
  };
  button('COPY REPORT', (node) => copyReport(node));
  button('SAVE', () => saveReport());
  const echo = button('CONSOLE: OFF', (node) => {
    diagnostics.echo = !diagnostics.echo;
    node.textContent = `CONSOLE: ${diagnostics.echo ? 'ON' : 'OFF'}`;
  });
  // The render quality (src/ui/quality.js): AUTO, or one level pinned by hand, to see
  // what a level costs on this machine or to take the governor out of a comparison.
  if (quality) {
    const label = () => `QUALITY: ${quality.override === null ? 'AUTO' : quality.current.name}`;
    const pin = button(label(), () => {
      const next = quality.override === null ? 0 : quality.override + 1;
      quality.setOverride(next < quality.levels.length ? next : null);
      pin.textContent = label();
    });
  }
  button('CLOSE', () => setOpen(false));
  root.append(body, actions);
  document.body.append(root);

  let timer = null;
  let last = { at: performance.now(), counts: gates.map((gate) => gate.drawn) };
  const refresh = () => {
    const now = performance.now();
    const seconds = Math.max(0.001, (now - last.at) / 1000);
    const perSecond = gates.map((gate, index) => `${gate.name} ${Math.round((gate.drawn - (last.counts[index] || 0)) / seconds)}`);
    last = { at: now, counts: gates.map((gate) => gate.drawn) };
    body.textContent = hudText({ rig, engine, quality, perSecond });
  };
  const setOpen = (open) => {
    root.classList.toggle('open', open);
    clearInterval(timer);
    timer = open ? setInterval(refresh, HUD_REFRESH_MS) : null;
    if (open) refresh();
  };

  const params = new URLSearchParams(window.location.search);
  if (params.has('debug')) {
    diagnostics.echo = true;
    echo.textContent = 'CONSOLE: ON';
    setOpen(true);
  }

  const report = () => buildReport({ rig, engine, quality, version });
  async function copyReport(node) {
    const text = JSON.stringify(report(), null, 2);
    try {
      await navigator.clipboard.writeText(text);
      node.textContent = 'COPIED';
    } catch {
      // No clipboard for this page (an insecure origin, a refused permission): the
      // file is the other way out.
      saveReport();
      node.textContent = 'SAVED INSTEAD';
    }
    setTimeout(() => { node.textContent = 'COPY REPORT'; }, 1600);
  }
  function saveReport() {
    const blob = new Blob([JSON.stringify(report(), null, 2)], { type: 'application/json' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = `cdj-diagnostics-${new Date().toISOString().replace(/[:.]/g, '-')}.json`;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  }

  return {
    report,
    toggle: () => setOpen(!root.classList.contains('open')),
    get open() { return root.classList.contains('open'); },
    setOpen,
  };
}

/** What the page can say about where it is running. */
function environment(version) {
  const nav = window.navigator;
  return {
    version,
    userAgent: nav.userAgent,
    platform: nav.userAgentData?.platform || nav.platform || null,
    language: nav.language,
    cores: nav.hardwareConcurrency || null,
    deviceMemoryGB: nav.deviceMemory || null,
    devicePixelRatio: window.devicePixelRatio,
    viewport: `${window.innerWidth}x${window.innerHeight}`,
    screen: `${window.screen.width}x${window.screen.height}`,
  };
}

function buildReport({ rig, engine, quality, version }) {
  const ctx = engine && engine.ctx;
  return {
    generated: new Date().toISOString(),
    page: window.location.origin + window.location.pathname,
    environment: environment(version),
    visibility: document.visibilityState,
    audio: ctx ? {
      state: ctx.state,
      sampleRate: ctx.sampleRate,
      baseLatencyMs: Number.isFinite(ctx.baseLatency) ? Math.round(ctx.baseLatency * 1000) : null,
      outputLatencyMs: Number.isFinite(ctx.outputLatency) ? Math.round(ctx.outputLatency * 1000) : null,
      currentTime: Math.round(ctx.currentTime * 1000) / 1000,
      tracks: engine.loader.mode,
      residentMB: Math.round(engine.residentBytes / 1048576),
      trackCount: engine.tracks.size,
      underruns: diagnostics.counters.get('audio.underruns') || 0,
    } : { state: 'not started', tracks: engine ? engine.loader.mode : null },
    canvases: gates.map((gate) => ({ name: gate.name, drawn: gate.drawn, skipped: gate.skipped })),
    canvasPixels: [...document.querySelectorAll('canvas')].map((canvas) => `${canvas.className || 'canvas'} ${canvas.width}x${canvas.height}`),
    quality: quality ? quality.describe() : null,
    rig: rig.decks.map((deck) => ({
      id: deck.id,
      track: deck.track ? deck.track.name : null,
      playing: deck.playing,
      position: Math.round(deck.position * 1000) / 1000,
      bpm: Math.round(deck.bpm * 100) / 100,
      master: deck.master,
      sync: deck.sync,
    })),
    ...diagnostics.report(),
  };
}

/** The overlay's text: the numbers that answer "why is it slow" first. */
function hudText({ rig, engine, quality, perSecond }) {
  const stats = diagnostics.frameStats();
  const gauges = Object.fromEntries(diagnostics.gauges);
  const counters = Object.fromEntries(diagnostics.counters);
  const phases = Object.entries(stats.phases)
    .map(([name, phase]) => `${name} ${phase.mean.toFixed(2)}/${phase.p95.toFixed(1)}`)
    .join('  ');
  const ctx = engine && engine.ctx;
  const lines = [
    `FPS ${stats.fps}  frame ${stats.interval.mean.toFixed(1)}ms p95 ${stats.interval.p95.toFixed(1)} max ${stats.interval.max.toFixed(0)}  long ${stats.longFrames}`,
    `work ${stats.work.mean.toFixed(2)}ms p95 ${stats.work.p95.toFixed(1)} max ${stats.work.max.toFixed(1)}  (mean/p95 ms)`,
    `  ${phases}`,
    `draws/s  ${perSecond.join(' · ')}`,
    `memory  heap ${gauges['page.heapMB'] ?? 'n/a'} MB · audio blocks ${gauges['audio.residentMB'] ?? 0} MB · DOM ${gauges['page.domNodes'] ?? '?'}`,
    ctx
      ? `audio  ${ctx.state} ${ctx.sampleRate} Hz · base ${Math.round((ctx.baseLatency || 0) * 1000)} ms · out ${gauges['audio.outputLatencyMs'] ?? '?'} ms · drift fixes ${counters['audio.driftCorrections'] || 0} · underruns ${counters['audio.underruns'] || 0} · tracks ${engine.loader.mode}`
      : `audio  not started · tracks ${engine ? engine.loader.mode : '?'}`,
    quality ? qualityLine(quality.describe()) : null,
    `decks  ${rig.decks.map((deck) => `${deck.id} ${deck.track ? deck.track.name : '—'} ${deck.playing ? '▶' : '❚❚'} ${deck.position.toFixed(1)}s`).join(' · ')}`,
    `log  ${diagnostics.levelCounts.error} errors · ${diagnostics.levelCounts.warn} warnings · frame errors ${counters['frame.errors'] || 0}`,
    ...diagnostics.entries.slice(-LOG_LINES).map((entry) => `  +${(entry.t / 1000).toFixed(1)}s ${entry.level.toUpperCase()} ${entry.event} ${compact(entry.detail)}`),
  ];
  return lines.filter((line) => line !== null).join('\n');
}

/** The render quality line: the level, the ratio it draws at, the refresh the governor
 *  has learnt, and the last window it judged. */
function qualityLine(state) {
  const last = state.last ? ` · last window ${state.last.fps} fps, ${Math.round(state.last.missed * 100)}% missed` : '';
  const trial = state.trial ? ` · trying ${state.trial}` : '';
  return `quality  ${state.mode} ${state.level} · ratio ${state.ratio} · refresh ${state.refreshMs} ms${trial}${last}`;
}

function compact(detail) {
  if (!detail || typeof detail !== 'object') return '';
  const { stack, ...rest } = detail;
  const text = JSON.stringify(rest);
  return text.length > 140 ? `${text.slice(0, 139)}…` : text;
}
