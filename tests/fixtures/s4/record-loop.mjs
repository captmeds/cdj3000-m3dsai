// Black-box recorder for core/loop.js (LoopState): fixed and pseudo-random operation
// sequences against the public API; snapshot of observable state after each call.
export async function script(M) {
  const out = [M.AUTO_LOOP_BEATS];
  const snap = (l) => ({ ...JSON.parse(JSON.stringify(l)), lengthSeconds: l.lengthSeconds, beats: l.beats === undefined ? 'undef' : l.beats });
  const call = (l, m, args) => { let ret; try { ret = l[m](...args); } catch (e) { ret = 'THROW ' + e.message; } out.push([m, JSON.stringify(args), ret === undefined ? 'undef' : JSON.parse(JSON.stringify(ret ?? null)), snap(l)]); };
  const bs = 0.5;
  const fixed = [
    ['loopIn', [10]], ['loopOut', [12]], ['loopOut', [9]], ['beginAdjust', ['IN']], ['adjustIn', [0.1, 0.25, bs]], ['adjustIn', [-5, 0.25, bs]], ['adjustIn', [5, 0.25, bs]],
    ['endAdjust', []], ['beginAdjust', ['OUT']], ['adjustOut', [0.2, 0.25, bs]], ['adjustOut', [-9, 0.25, bs]], ['adjustOut', [100, 0.25, bs]], ['endAdjust', []], ['beginAdjust', ['X']],
    ['halve', [bs]], ['halve', [bs]], ['double', [bs]], ['scale', [4, bs]], ['scale', [0.001, bs]], ['scale', [1000, bs]], ['scale', [NaN, bs]],
    ['wrap', [5]], ['wrap', [11]], ['wrap', [12]], ['wrap', [12.7]], ['wrap', [30]], ['move', [2]], ['move', [-100]],
    ['reloopOrExit', [20]], ['reloopOrExit', [20]], ['reloopOrExit', [3]], ['wrap', [50]],
    ['autoLoop', [4, 30, bs]], ['autoLoop', [0.125, 30, bs]], ['autoLoop', [32, 30, bs]], ['autoLoop', [3, 30, bs]], ['autoLoop', [4, -1, bs]], ['autoLoop', [4, 30, 0]],
    ['setBeatsLength', [8, bs]], ['setBeatsLength', [0.5, bs]], ['setBeatsLength', [0, bs]], ['setBeatsLength', [7, bs]],
    ['restore', [{ in: 1, out: 3 }, bs]], ['restore', [{ in: 3, out: 1 }, bs]], ['restore', [null, bs]], ['restore', [{ in: 2, out: 2.0001 }, bs]], ['restore', [{ in: 'a', out: 4 }, bs]],
    ['loopIn', [null]], ['loopOut', [null]], ['loopIn', [-3]],
  ];
  { const l = new M.LoopState(); out.push(snap(l)); for (const [m, a] of fixed) call(l, m, a); }
  { const l = new M.LoopState(); for (const [m, a] of [['halve', [bs]], ['double', [bs]], ['wrap', [3]], ['move', [1]], ['reloopOrExit', [1]], ['beginAdjust', ['IN']], ['adjustIn', [1, 0.25, bs]], ['endAdjust', []], ['loopOut', [5]], ['setBeatsLength', [4, bs]], ['scale', [2, bs]]]) call(l, m, a); }
  let s = 777; const rnd = () => ((s = (s * 1103515245 + 12345) % 2147483648) / 2147483648);
  const gens = [
    () => ['loopIn', [Math.round(rnd() * 400) / 10]], () => ['loopOut', [Math.round(rnd() * 400) / 10]],
    () => ['autoLoop', [M.AUTO_LOOP_BEATS[Math.floor(rnd() * 9)], Math.round(rnd() * 400) / 10, [0.5, 0.468, 0.25][Math.floor(rnd() * 3)]]],
    () => ['beginAdjust', [rnd() < 0.5 ? 'IN' : 'OUT']], () => ['endAdjust', []],
    () => ['adjustIn', [Math.round((rnd() * 4 - 2) * 100) / 100, 0.25, 0.5]], () => ['adjustOut', [Math.round((rnd() * 4 - 2) * 100) / 100, 0.25, 0.5]],
    () => ['halve', [0.5]], () => ['double', [0.5]], () => ['scale', [[0.5, 2, 3, 0.25][Math.floor(rnd() * 4)], 0.5]],
    () => ['reloopOrExit', [Math.round(rnd() * 400) / 10]], () => ['move', [Math.round((rnd() * 8 - 4) * 10) / 10]], () => ['wrap', [Math.round(rnd() * 400) / 10]],
    () => ['setBeatsLength', [M.AUTO_LOOP_BEATS[Math.floor(rnd() * 9)], 0.5]],
    () => ['restore', [{ in: Math.round(rnd() * 200) / 10, out: Math.round(rnd() * 400) / 10 }, 0.5]],
  ];
  for (let seq = 0; seq < 60; seq++) { const l = new M.LoopState(); for (let k = 0; k < 25; k++) { const [m, a] = gens[Math.floor(rnd() * gens.length)](); call(l, m, a); } }
  return JSON.parse(JSON.stringify(out, (k, v) => (typeof v === 'number' ? +v.toPrecision(12) : v)));
}
