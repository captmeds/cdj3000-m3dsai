// Records TrackLoader's message protocol against a scripted fake Worker.
import { writeFileSync } from 'node:fs';
export async function script(L) {
  const out = [L.STALL_MS, L.jobTimeoutMs(), L.jobTimeoutMs(600)];
  const tick = () => new Promise((r) => setTimeout(r, 0));
  let workers = [];
  class FW { constructor(url, o) { this.sent = []; this.o = o; workers.push(this); } postMessage(m, t) { this.sent.push([m.type, m.id ?? null, (t || []).length, m.track ?? null]); } terminate() { this.dead = true; } }
  globalThis.Worker = FW;
  const logs = [], relays = [], restarts = [];
  const ld = new L.TrackLoader({ url: 'x', connect: () => ({ port: 1 }), relay: (m) => relays.push(m), log: (l, e, d) => logs.push([l, e, Object.keys(d)]), onRestart: () => restarts.push(1) });
  out.push(ld.mode); ld.start(); out.push(ld.mode, ld.state);
  ld.useRelay(); ld.want('t', [1]); ld.close('t');
  const ready = ld.whenReady(); const w = workers[0]; w.onmessage({ data: { ready: true } }); out.push(await ready, ld.mode, w.sent);
  ld.want('t', [1, 2]); ld.close('t');
  const prog = []; const op = ld.open('t1', { name: 'f' }, { onProgress: (p) => prog.push(p) }); await tick();
  const id = w.sent[w.sent.length - 1][1]; w.onmessage({ data: { id, progress: 0.5 } }); w.onmessage({ data: { id: 999 } });
  w.onmessage({ data: { type: 'relay', message: 'm' } }); w.onmessage({ data: { type: 'stream-error', track: 't', error: 'e' } });
  w.onmessage({ data: { id, ms: 5, meta: { frames: 1 } } }); out.push(await op, prog);
  const op2 = ld.open('t2', {}); await tick(); const id2 = w.sent[w.sent.length - 1][1];
  w.onmessage({ data: { id: id2, error: 'bad', unsupported: true, probe: { rate: 1 } } });
  try { await op2; } catch (e) { out.push([e.message, e.unsupported, e.probe]); }
  const fakeBuf = { numberOfChannels: 3, length: 70000, sampleRate: 44100, getChannelData: (c) => new Float32Array(70000).fill(c) };
  const ib = ld.ingestBuffer('t3', fakeBuf); await tick(); await tick(); const id3 = w.sent.find((s) => s[0] === 'pcm')[1];
  w.onmessage({ data: { id: id3, ms: 1, ok: 1 } }); out.push((await ib).ok, w.sent.slice(-6));
  const op4 = ld.open('t4', {}); await tick(); w.onerror({ message: 'boom', preventDefault() {} });
  try { await op4; } catch (e) { out.push(e.message); }
  out.push(ld.state, restarts.length, w.dead, workers.length);
  const r2 = ld.whenReady(); workers[1].onmessage({ data: { ready: true } }); await r2;
  for (let i = 0; i < 3; i++) { workers[workers.length - 1].onerror({}); out.push(ld.state); if (ld.state === 'idle') { ld.start(); workers[workers.length - 1].onmessage({ data: { ready: true } }); } }
  out.push(ld.state, ld.mode, ld.restarts, workers.length);
  const demo = await ld.renderDemo('d', { seconds: 1 }).catch((e) => 'ERR ' + e.message);
  out.push(typeof demo === 'object' ? Object.keys(demo).sort() : demo);
  try { await ld.open('t5', {}); } catch (e) { out.push(e.message, e.unsupported); }
  delete globalThis.Worker; const l2 = new L.TrackLoader({ log: (l, e, d) => logs.push([l, e, d.reason]) }); out.push(await l2.whenReady(), l2.mode);
  out.push(logs, relays);
  return JSON.parse(JSON.stringify(out));
}
if (process.argv[2]) { const L = await import(process.argv[2]); writeFileSync(new URL('./loader-golden.json', import.meta.url), JSON.stringify(await script(L))); }
