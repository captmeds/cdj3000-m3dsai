import assert from 'node:assert/strict';
import { Rig } from '../public/src/core/rig.js';
import { ProLink } from '../public/src/core/prolink.js';
let n = 0; const t = (name, fn) => { fn(); n += 1; console.log('ok', name); };
const mk = (bpm) => ({ duration: 300, bpm, gridOffset: 0, name: `t${bpm}`, artist: 'x', keySemitone: 0 });
const bus = () => { const members = []; return () => { const ch = { onmessage: null, postMessage: (m) => members.filter((x) => x !== ch).forEach((x) => x.onmessage && x.onmessage({ data: structuredClone(m) })) }; members.push(ch); return ch; }; };
let clock = 1000; const now = () => clock;
const tab = (join, id) => { const rig = new Rig({}); rig.decks.forEach((d) => d.loadTrack(mk(120))); const link = new ProLink(rig, { now, id }); link.enable(join()); return { rig, link }; };
t('PLAYER No. fixed (p.76) is the link number; AUTO keeps the slot number', () => {
  const join = bus(); const a = tab(join, 'a'); a.rig.deck('A').setPlayerNumber('5'); assert.equal(a.link.playerNumber(a.rig.deck('A')), 5); assert.equal(a.link.playerNumber(a.rig.deck('B')), 2);
});
t('PLAYER No. conflict is reported in the link status', () => {
  const join = bus(); const a = tab(join, 'a'); clock += 10; const b = tab(join, 'b'); a.rig.deck('A').setPlayerNumber('3'); clock += 200; a.link.broadcastState(true); b.link.broadcastState(true);
  assert.match(a.link.status(), /CONFLICT 3/);
});
t('DUPLICATION over the link copies daggered settings; a playing player refuses', () => {
  const join = bus(); const a = tab(join, 'a'); clock += 10; const b = tab(join, 'b'); clock += 200; a.link.broadcastState(true); b.link.broadcastState(true);
  const src = a.rig.deck('A'); src.setPlayMode ? src.setPlayMode('SINGLE') : null; src.loadLock = 'LOCK';
  const snap = src.settingsSnapshot(); const sent = a.link.duplicate(src, 'ALL', snap); assert.ok(sent >= 2);
  assert.deepEqual(b.rig.deck('A').settingsSnapshot().loadLock, snap.loadLock);
  b.rig.deck('B').play(); src.loadLock = 'UNLOCK'; a.link.duplicate(src, String(b.link.playerNumber(b.rig.deck('B'))), src.settingsSnapshot()); assert.equal(b.link.lastDuplication.refused, true);
});
console.log(`${n} passed`);
