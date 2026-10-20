import assert from 'node:assert/strict';
import { Rig } from '../public/src/core/rig.js';
let n = 0; const t = (name, fn) => { fn(); n += 1; console.log('ok', name); };
t('decks boot on CH1/CH2', () => { const r = new Rig(); assert.deepEqual(r.decks.map((d) => d.mixerChannel), [0, 1]); });
t('patch deck A to CH3 frees CH1 (p.10-11)', () => {
  const r = new Rig(); r.patchDeck('A', 2);
  assert.equal(r.deck('A').mixerChannel, 2); assert.equal(r.mixer.channels[2].source, 'DECK A'); assert.equal(r.mixer.channels[0].source, 'CH1');
});
t('patching onto an occupied channel swaps the decks', () => {
  const r = new Rig(); r.patchDeck('A', 1);
  assert.equal(r.deck('A').mixerChannel, 1); assert.equal(r.deck('B').mixerChannel, 0);
});
t('invalid channel is refused', () => { const r = new Rig(); assert.equal(r.patchDeck('A', 7), null); assert.equal(r.deck('A').mixerChannel, 0); });
console.log(n, 'passed');
