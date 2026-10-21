// Records the observable behaviour of core/diagnostics.js under a scripted fake clock.
// Run against a build to produce tests/fixtures/s2/diagnostics-golden.json.
import { writeFileSync } from 'node:fs';
export function script(D) {
  let t = 1000; const now = () => t; const out = [];
  const d = new D.Diagnostics({ capacity: 5, frameWindow: 4, now });
  const echoed = []; d.sink = (e) => echoed.push(e.event);
  t += 3.4; d.log('info', 'a', { x: 1 }); d.log('bogus', 'b'); d.echo = true; d.log('warn', 'c');
  const e1 = new Error('boom'); e1.stack = 'Error: boom\n1\n2\n3\n4\n5\n6\n7';
  t += 10; d.error('frame.x', e1, { k: 2 }); t += 5; d.error('frame.x', new Error('boom')); d.error('frame.x', 'boom');
  d.error('frame.y', 'plain'); d.error('frame.y', null); d.log('debug', 'd'); d.log('error', 'e');
  d.count('c1'); d.count('c1', 4); d.gauge('g', 7); d.gauge('g', 'hi');
  out.push(JSON.parse(JSON.stringify(d.report({ extra: true }))));
  const starts = [0, 16, 33, 120, 136, 140, 260];
  for (const s of starts) { t = 5000 + s; const iv = d.beginFrame(t); d.phase('draw', 2 + s % 7); d.phase('draw', 1); if (s % 2) d.phase('ui', 3); t += 4; d.endFrame(); out.push(iv); }
  out.push(d.takeWorstInterval(), d.takeWorstInterval(), d.frameStats(), echoed, d.longFrames, d.LONG ?? D.LONG_FRAME_MS);
  const fresh = new D.Diagnostics({ now }); out.push(fresh.frameStats(), fresh.capacity, fresh.frameWindow, fresh.echo, fresh.sink);
  out.push(typeof D.diagnostics.log, D.diagnostics instanceof D.Diagnostics);
  return JSON.parse(JSON.stringify(out));
}
if (process.argv[2]) { const D = await import(process.argv[2]); writeFileSync(new URL('./diagnostics-golden.json', import.meta.url), JSON.stringify(script(D))); }
