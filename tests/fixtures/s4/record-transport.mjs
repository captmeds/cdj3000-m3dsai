// Black-box recorder for core/transport.js (Playhead): fixed and pseudo-random operation
// sequences (including time advance) against the public API and its public fields.
export async function script(M) {
  const out = [M.VINYL_SPEED_ADJUST_MODES];
  const G = ['spinTime', 'brakeTime', 'effectiveRate', 'moving', 'platterLag'];
  const snap = (p) => { const o = JSON.parse(JSON.stringify(p)); for (const g of G) o[g] = p[g]; return o; };
  const call = (p, m, args) => {
    let ret; try { ret = m === 'set' ? (p[args[0]] = args[1]) : p[m](...args); } catch (e) { ret = 'THROW ' + e.message; }
    out.push([m, JSON.stringify(args), ret === undefined ? 'undef' : JSON.parse(JSON.stringify(ret ?? null)), snap(p)]);
  };
  for (const o of [undefined, {}, { vinylSpeedAdjust: 0.5 }, { vinylSpeedAdjustMode: 'RELEASE' }, { vinylSpeedAdjustMode: 'X' }, { vinylSpeedAdjust: 0.3, vinylSpeedAdjustMode: 'TOUCH&RELEASE' }]) out.push(snap(new M.Playhead(o)));
  const fixed = (p) => [
    ['set', ['trackSeconds', 60]], ['play', []], ['advance', [0.01]], ['advance', [0.1]], ['advance', [0.5]], ['setRate', [1.05]], ['advance', [0.2]],
    ['pause', []], ['advance', [0.01]], ['advance', [0.1]], ['advance', [1]], ['play', []], ['advance', [0.05]], ['seek', [30]], ['seek', [-5]], ['seek', [100]], ['advance', [0.2]],
    ['seek', [10]], ['setBend', [0.5]], ['advance', [0.1]], ['releaseBend', []], ['advance', [0.1]], ['setDirection', [-1]], ['advance', [0.3]], ['toggleDirection', []], ['advance', [0.3]],
    ['jogTouch', []], ['advance', [0.05]], ['jogRotate', [0.25]], ['advance', [0.05]], ['jogRotate', [-0.1]], ['advance', [0.05]], ['advance', [0.05]], ['jogRelease', []], ['advance', [0.05]], ['advance', [0.3]],
    ['set', ['slipEnabled', true]], ['beginSlip', []], ['advance', [0.2]], ['jogTouch', []], ['jogRotate', [-0.5]], ['advance', [0.1]], ['jogRelease', []], ['endSlip', []], ['advance', [0.1]],
    ['pause', []], ['frameSearch', [0.1]], ['frameSearch', [-0.3]], ['advance', [0.1]],
    ['setVinylSpeedAdjustMode', ['RELEASE']], ['set', ['vinylSpeedAdjust', 0.6]], ['play', []], ['advance', [0.1]], ['advance', [0.3]], ['advance', [0.5]], ['pause', []], ['advance', [0.1]], ['advance', [0.3]], ['advance', [0.5]],
    ['setVinylSpeedAdjustMode', ['TOUCH&RELEASE']], ['play', []], ['advance', [0.2]], ['jogTouch', []], ['advance', [0.2]], ['jogRelease', []], ['advance', [0.2]],
    ['setVinylSpeedAdjustMode', ['bogus']], ['set', ['platterTension', 1]], ['set', ['syncTrim', 1.01]], ['advance', [0.2]], ['seek', [59.9]], ['advance', [0.5]], ['play', []], ['advance', [0.1]],
    ['set', ['stopAtEnd', false]], ['seek', [59.95]], ['play', []], ['advance', [0.5]],
  ];
  { const p = new M.Playhead(); for (const [m, a] of fixed(p)) call(p, m, a); }
  let s = 4242; const rnd = () => ((s = (s * 1103515245 + 12345) % 2147483648) / 2147483648);
  const pick = (a) => a[Math.floor(rnd() * a.length)];
  const gens = [
    () => ['play', []], () => ['pause', []], () => ['advance', [pick([0.003, 0.01, 0.0166, 0.05, 0.1, 0.4])]], () => ['advance', [pick([0.003, 0.01, 0.0166, 0.05])]],
    () => ['setRate', [pick([0.9, 1, 1.02, 1.1, 0])]], () => ['seek', [Math.round(rnd() * 700) / 10]], () => ['frameSearch', [Math.round((rnd() - 0.5) * 100) / 100]],
    () => ['setBend', [Math.round((rnd() * 2 - 1) * 100) / 100]], () => ['releaseBend', []], () => ['setDirection', [pick([1, -1])]], () => ['toggleDirection', []],
    () => ['jogTouch', []], () => ['jogRotate', [Math.round((rnd() - 0.5) * 100) / 100]], () => ['jogRelease', []], () => ['beginSlip', []], () => ['endSlip', []],
    () => ['setVinylSpeedAdjustMode', [pick(M.VINYL_SPEED_ADJUST_MODES)]], () => ['set', ['vinylSpeedAdjust', pick([0, 0.2, 0.8])]], () => ['set', ['slipEnabled', rnd() < 0.5]],
    () => ['set', ['platterTension', pick([0, 0.5, 1])]], () => ['set', ['stopAtEnd', rnd() < 0.7]], () => ['set', ['syncTrim', pick([1, 0.995, 1.004])]],
  ];
  for (let seq = 0; seq < 50; seq++) {
    const p = new M.Playhead(seq % 3 ? undefined : { vinylSpeedAdjust: 0.4, vinylSpeedAdjustMode: pick(M.VINYL_SPEED_ADJUST_MODES) });
    call(p, 'set', ['trackSeconds', pick([0, 30, 70])]);
    for (let k = 0; k < 40; k++) { const [m, a] = pick(gens)(); call(p, m, a); }
  }
  return JSON.parse(JSON.stringify(out, (k, v) => (typeof v === 'number' ? +v.toPrecision(12) : v)));
}
