(async () => {
  const { syncProbe, summarise } = await import('/src/dev/sync-probe.js');
  const SECONDS = window.__SECS || 300; const SR = window.__SR || 44100;
  const bend = (id, at, frames = 30, turns = 0.02) => [...Array.from({ length: frames }, (_, i) => ({ at: at + i / 60, run: (rig) => { const d = rig.deck(id); d.touchJog({ outer: true }); d.rotateJog(turns, { outer: true }); } })), { at: at + frames / 60 + 0.01, run: (rig) => rig.deck(id).releaseJog() }];
  const hc = (id) => (r) => { const d = r.deck(id); d.hotCueDown(0); d.hotCueUp(); };
  const S = {
    'base 128/125': {},
    '90/92': { bpmA: 90, bpmB: 92 },
    '174/172 ±16': { bpmA: 174, bpmB: 172, range: 16 },
    'half 174→87 (x2)': { bpmA: 174, bpmB: 87 },
    'double 70→140 (x½)': { bpmA: 70, bpmB: 140 },
    'WIDE 128/100': { bpmA: 128, bpmB: 100, range: 'WIDE' },
    'fractional 127.93/124.37': { bpmA: 127.93, bpmB: 124.37 },
    'own-file grid B': { bpmA: 128, bpmB: 124.37, gridB: 'own' },
    'B bend then SYNC again': { events: [...bend('B', 60), { at: 62, run: (r) => r.pressSync('B') }], quiet: [[60, 63]] },
    'master A jog nudge': { events: bend('A', 60), quiet: [[60, 62]] },
    'B hot cue jump (Q on)': { events: [{ at: 30, run: hc('B') }, { at: 50.2, run: hc('B') }], quiet: [[30, 31], [50, 51.5]] },
    'B hot cue jump (Q off)': { quantize: false, events: [{ at: 30, run: hc('B') }, { at: 50.2, run: hc('B') }], quiet: [[30, 31], [50, 51.5]] },
    'B 4-beat loop 60-80s': { events: [{ at: 40, run: (r) => r.deck("B").fourBeatLoop() }, { at: 55, run: (r) => r.deck("B").exitLoop() }], quiet: [[60, 61]] },
    'A (master) loop 60-80s': { events: [{ at: 60, run: (r) => r.deck('A').fourBeatLoop() }, { at: 80, run: (r) => r.deck('A').exitLoop() }], quiet: [[60, 61]] },
    'SYNC off 60, on 90': { events: [{ at: 60, run: (r) => r.pressSync('B') }, { at: 90, run: (r) => r.pressSync('B') }], quiet: [[60, 91]] },
  };
  const only = window.__ONLY; const out = {};
  for (const [name, o] of Object.entries(S)) {
    if (only && !only.some((k) => name.includes(k))) continue;
    const { quiet = [], ...opts } = o;
    const r = await syncProbe({ seconds: SECONDS, sampleRate: SR, ...opts });
    out[name] = { ...summarise(r.errors, { from: 1.5, quiet }), syncOn: r.syncB, counts: r.counts, rateB: +r.finalRateB.toFixed(4), sr: r.syncResult, bpmB: +r.bpmB.toFixed(3), sec: Math.round(r.renderMs / 1000) };
  }
  return out;
})()
