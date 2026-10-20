import assert from 'node:assert/strict';
import { Rig } from '../public/src/core/rig.js';
import { ProLink } from '../public/src/core/prolink.js';
let n = 0; const t = (name, fn) => { fn(); n += 1; console.log('ok', name); };
const mk = (bpm) => ({ duration: 300, bpm, gridOffset: 0, name: `t${bpm}`, artist: 'x', keySemitone: 0 });
// An in-memory BroadcastChannel bus.
const bus = () => { const members = []; return () => { const ch = { onmessage: null, postMessage: (m) => members.filter((x) => x !== ch).forEach((x) => x.onmessage && x.onmessage({ data: structuredClone(m) })) }; members.push(ch); return ch; }; };
let clock = 1000; const now = () => clock;
const tab = (join, id, bpms) => { const rig = new Rig({}); rig.decks.forEach((d, i) => d.loadTrack(mk(bpms[i]))); const link = new ProLink(rig, { now, id }); link.enable(join()); return { rig, link }; };
t('two tabs get distinct player numbers 1-2 and 3-4', () => {
  const join = bus(); const a = tab(join, 'a', [128, 126]); clock += 10; a.link.tick(); const b = tab(join, 'b', [120, 124]); clock += 200; a.link.tick(); b.link.tick();
  const nums = [...a.rig.decks, ...b.rig.decks].map((d, i) => (i < 2 ? a : b).link.playerNumber(d)).sort();
  assert.deepEqual(nums, [1, 2, 3, 4]); assert.match(a.link.status(), /players 1, 2, 3, 4/);
});
t('master is link-wide: the latest MASTER press wins', () => {
  const join = bus(); const a = tab(join, 'a', [128, 126]); clock += 10; const b = tab(join, 'b', [120, 124]); clock += 200; a.link.tick(); b.link.tick();
  assert.equal(a.link.master.tab, 'b'); // b joined (claimed) last
  clock += 10; a.rig.setMaster('B'); a.link.tick(); b.link.tick(); assert.equal(b.link.master.tab, 'a'); assert.equal(b.link.master.player, a.link.playerNumber(a.rig.deck('B')));
});
t('a synced deck in another tab follows the remote master tempo and phase', () => {
  const join = bus(); const b = tab(join, 'b', [120, 124]); clock += 10; const a = tab(join, 'a', [128, 126]); // a claims master (deck A 128)
  a.rig.deck('A').play(); clock += 100; a.rig.advance(0.1); a.link.tick(); b.link.tick();
  const follower = b.rig.deck('A'); follower.setSync ? follower.setSync(true) : (follower.sync = true); follower.play();
  for (let i = 0; i < 20; i += 1) { clock += 50; a.rig.advance(0.05); b.rig.advance(0.05); a.link.tick(); b.link.tick(); }
  assert.ok(Math.abs(follower.bpm - 128) < 0.01, `bpm ${follower.bpm}`);
  const remote = b.link.remoteMaster(); const ph = (x) => ((x % 1) + 1) % 1; const d = Math.abs(ph(remote.beat) - ph(follower.grid.positionToBeat(follower.position)));
  assert.ok(Math.min(d, 1 - d) < 0.05, `phase ${d}`);
});
t('a master tab leaving hands the master back', () => {
  const join = bus(); const a = tab(join, 'a', [128, 126]); clock += 10; const b = tab(join, 'b', [120, 124]); clock += 100; a.link.tick();
  assert.equal(a.link.master.tab, 'b'); b.link.disable(); assert.equal(a.link.master.tab, 'a'); assert.equal(a.rig.linkMaster, null);
});
t('without a link the rig syncs locally as before', () => { const rig = new Rig({}); rig.decks.forEach((d) => d.loadTrack(mk(128))); assert.equal(rig.linkMaster, undefined); });
console.log(`PASS ${n} tests`);
