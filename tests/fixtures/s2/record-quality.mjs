// Records QualityGovernor / RefreshEstimate / ratio helpers behaviour under synthetic frame streams.
import { writeFileSync } from 'node:fs';
export function script(Q) {
  const out = [];
  out.push(Q.QUALITY_LEVELS, [Q.MIN_RATIO, Q.MAX_RATIO, Q.WINDOW_MS, Q.SETTLE_MS, Q.OVERLOADED, Q.COMFORTABLE, Q.MISSED_PERIODS, Q.STALL_MS, Q.MIN_FRAMES, Q.UP_WAIT_MS, Q.DOWN_HOLD_MS, Q.MAX_WAIT_MS, Q.GAIN, Q.FLAP_MS]);
  for (const d of [0, 1, 1.5, 2, 3, 4]) out.push(Q.QUALITY_LEVELS.map((l) => Q.ratioFor(l, d)));
  globalThis.devicePixelRatio = 2; Q.useGovernor(null); out.push(Q.renderRatio(), Q.drawInterval());
  const re = new Q.RefreshEstimate({ keep: 3 }); out.push(re.period);
  for (let t = 0, i = 0; t < 12000; t += 16.7, i++) re.add(i % 5 ? 16.7 : 33, t); out.push(re.period); re.resetTo(20); out.push(re.period);
  // scenario-driven governor: profile(level, t) -> interval
  const run = (dpr, profile, opts = {}) => {
    const logs = [], changes = []; let saved = opts.saved ?? null;
    const g = new Q.QualityGovernor({ devicePixelRatio: () => dpr, store: { read: () => saved, write: (v) => { saved = v; } }, onChange: (l) => changes.push(l.name), log: (lv, ev, d) => logs.push([lv, ev, d]) });
    let t = 0; const trace = [];
    for (let i = 0; i < (opts.frames || 6000); i++) {
      const iv = profile(g.level, t, i); t += iv;
      g.observe(t, iv, { loaded: opts.loaded ? opts.loaded(t) : true, gesturing: opts.gest ? opts.gest(t) : false, visible: true });
      if (i % 250 === 0) trace.push(g.describe());
      if (opts.pin && i === opts.pin[0]) g.setOverride(opts.pin[1]);
      if (opts.pin && i === opts.pin[2]) g.setOverride(null);
    }
    return { logs, changes, saved, trace, ratio: g.ratio, di: g.drawInterval, cur: g.current.name };
  };
  const H = [2, 4, 50, 1e9]; const hv = (lv, i) => (i % H[lv] === 0 ? 50 : 16.7); const heavy = { 0: 0 };
  out.push(run(2, (lv, t, i) => hv(lv, i)));
  out.push(run(2, (lv, t, i) => (i % 2 ? 16.7 : 50))); // drawing not the cause
  out.push(run(1, (lv, t, i) => hv(lv, i))); // dpr 1: 3/4 and 1/2 collapse
  out.push(run(2, (lv, t, i) => (t < 40000 ? hv(lv, i) : 16.7), { frames: 9000 }));
  out.push(run(2, (lv, t, i) => (lv === 0 ? 16.7 : 16.7) + (i % 9 === 0 ? 30 : 0), { saved: 3, frames: 8000 }));
  out.push(run(2, (lv, t, i) => (t > 20000 && t < 30000 ? (i % 2 ? 16.7 : 60) : hv(lv, i)), { frames: 8000 }));
  out.push(run(2, (lv, t, i) => hv(lv, i), { pin: [100, 2, 3000], frames: 5000 }));
  out.push(run(2, (lv, t, i) => (i % 40 === 0 ? 600 : hv(lv, i)), { gest: (t) => t % 10000 < 3000, loaded: (t) => t % 15000 < 12000 }));
  out.push(run(2, (lv, t, i) => (lv === 0 ? (t % 30000 < 15000 ? 16.7 : (i % 2 ? 16.7 : 45)) : 16.7), { frames: 12000 }));
  out.push(run(2, () => 16.7, { saved: 9 }));
  const g = Q.useGovernor(new Q.QualityGovernor({ devicePixelRatio: () => 2 })); g.setOverride(3); g.setOverride(7);
  out.push(Q.renderRatio(), Q.drawInterval(), g.describe());
  return JSON.parse(JSON.stringify(out));
}
if (process.argv[2]) { const Q = await import(process.argv[2]); writeFileSync(new URL('./quality-golden.json', import.meta.url), JSON.stringify(script(Q))); }
