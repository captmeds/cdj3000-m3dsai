// Black-box recorder for core/tempo.js: drives the public API with fixed and pseudo-random
// operation sequences and snapshots the observable state after each call. No source reading.
export async function script(M) {
  const out = [];
  const snap = (t) => ({ ...JSON.parse(JSON.stringify(t)), rangePercent: t.rangePercent, stepPercent: t.stepPercent, tempoPercent: t.tempoPercent, matches: t.faderMatchesRate() });
  const r = (v) => (typeof v === 'number' ? +v.toPrecision(12) : v);
  out.push({ KEY_SHIFT_LIMIT: M.KEY_SHIFT_LIMIT, KEY_SHIFT_STEP: M.KEY_SHIFT_STEP, KEY_SYNC_INTERVALS: M.KEY_SYNC_INTERVALS, TEMPO_RANGES: M.TEMPO_RANGES, TEMPO_RANGE_STEPS: M.TEMPO_RANGE_STEPS });
  for (let a = -2; a < 14; a++) for (let b = -2; b < 14; b++) out.push([a, b, M.isRelatedKey(a, b), M.keySyncShift(a, b)]);
  for (const x of [null, undefined, NaN, 3.5, '3']) out.push([String(x), M.isRelatedKey(x, 0), M.keySyncShift(x, 0), M.keySyncShift(0, x)]);
  for (const opts of [undefined, {}, { range: 6 }, { range: 16 }, { range: 'WIDE' }, { range: 7 }, { range: 'x' }]) out.push(snap(new M.TempoControl(opts)));
  const ops = [
    ['setSlider', [0.5]], ['setSlider', [-1]], ['setSlider', [2]], ['setSlider', [-3]], ['setSlider', [NaN]], ['setSlider', [0.123456]],
    ['faderPositionFor', [1.05]], ['faderPositionFor', [0.9]], ['faderPositionFor', [2]], ['faderPositionFor', [1]],
    ['moveFader', [0.3]], ['moveFader', [-0.3]], ['moveFader', [0]], ['moveFader', [1]], ['moveFader', [-1]], ['moveFader', [0.05]],
    ['setSyncLock', [true]], ['setSyncLock', [false]],
    ['setRange', [6]], ['setRange', [10]], ['setRange', [16]], ['setRange', ['WIDE']], ['setRange', [99]],
    ['nextRange', []], ['nextRange', [-1]], ['nextRange', [1]],
    ['setTempoReset', [true]], ['setTempoReset', [false]],
    ['setMasterTempo', [true]], ['setMasterTempo', [false]],
    ['setKeyShift', [3]], ['setKeyShift', [-13]], ['setKeyShift', [13]], ['setKeyShift', [1.6]], ['setKeyShift', [NaN]], ['setKeyShift', [0]],
  ];
  const run = (t, [m, args]) => { let ret; try { ret = t[m](...args); } catch (e) { ret = 'THROW ' + e.message; } out.push([m, args.map(String), typeof ret === 'number' ? r(ret) : ret === undefined ? 'undef' : ret, snap(t)]); };
  { const t = new M.TempoControl(); for (const op of ops) run(t, op); }
  let s = 12345; const rnd = () => ((s = (s * 1103515245 + 12345) % 2147483648) / 2147483648);
  for (let seq = 0; seq < 40; seq++) {
    const t = new M.TempoControl({ range: M.TEMPO_RANGES[seq % 4] });
    for (let k = 0; k < 30; k++) {
      const op = ops[Math.floor(rnd() * ops.length)];
      if (op[0] === 'setSlider' && rnd() < 0.5) run(t, ['setSlider', [Math.round((rnd() * 2 - 1) * 1000) / 1000]]);
      else if (op[0] === 'moveFader' && rnd() < 0.5) run(t, ['moveFader', [Math.round((rnd() * 2 - 1) * 1000) / 1000]]);
      else run(t, op);
    }
  }
  return JSON.parse(JSON.stringify(out, (k, v) => (typeof v === 'number' ? r(v) : v)));
}
