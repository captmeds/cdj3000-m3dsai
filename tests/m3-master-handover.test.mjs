import assert from 'node:assert/strict';
import { Rig } from '../public/src/core/rig.js';
let n = 0; const t = (name, fn) => { fn(); n += 1; console.log('ok', name); };
const mk = (bpm, name = `t${bpm}`) => ({ duration: 300, bpm, gridOffset: 0, name, artist: 'x', keySemitone: 0 });
const setup = () => { const rig = new Rig({}); const [A, B] = rig.decks; A.loadTrack(mk(128)); B.loadTrack(mk(126)); rig.advance(0); return { rig, A, B }; };
t('MASTER on another player makes it master (p.67)', () => {
  const { rig, A, B } = setup();
  rig.pressMaster('B'); assert.equal(rig.masterDeckId, 'B'); assert.equal(B.master, true); assert.equal(A.master, false);
});
t('MASTER on the sync master hands it to the other player (p.67)', () => {
  const { rig, B } = setup();
  rig.pressMaster('A'); assert.equal(rig.masterDeckId, 'B'); assert.equal(B.master, true);
});
t('MASTER on the master with no other track: stays', () => {
  const rig = new Rig({}); rig.decks[0].loadTrack(mk(128));
  rig.pressMaster('A'); assert.equal(rig.masterDeckId, 'A');
});
t('handover turns the new master sync off and keeps tempo', () => {
  const { rig, A, B } = setup();
  rig.pressSync('B'); assert.equal(B.sync, true); const bpm = B.bpm;
  rig.pressMaster('A'); assert.equal(B.master, true); assert.equal(B.sync, false); assert.ok(Math.abs(B.bpm - bpm) < 1e-9);
});
t('pausing the master while another plays hands over (p.67)', () => {
  const { rig, A, B } = setup();
  A.play(); B.play(); rig.advance(0.01);
  A.pause(); rig.advance(0.01);
  assert.equal(rig.masterDeckId, 'B');
});
t('pausing the master with nothing else playing keeps it', () => {
  const { rig, A } = setup();
  A.play(); rig.advance(0.01); A.pause(); rig.advance(0.01);
  assert.equal(rig.masterDeckId, 'A');
});
t('changing the master track while another plays hands over (p.67)', () => {
  const { rig, A, B } = setup();
  B.play(); rig.advance(0.01);
  A.loadTrack(mk(120, 'new')); rig.advance(0.01);
  assert.equal(rig.masterDeckId, 'B');
});
t('the old master can then sync to the new master', () => {
  const { rig, A, B } = setup();
  A.play(); B.play(); rig.advance(0.01); A.pause(); rig.advance(0.01);
  assert.equal(rig.pressSync('A').on, true); assert.ok(Math.abs(A.bpm - B.bpm) < 0.01);
});
console.log(`PASS ${n} tests`);
