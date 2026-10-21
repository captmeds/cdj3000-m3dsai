import assert from 'node:assert/strict';
import { Rig } from '../public/src/core/rig.js';
import { MpClient, mixerSnapshot, diffSnapshot, applyMixerPatch, applyDeckEvent, normaliseRoomCode, roomLink } from '../public/src/core/mp.js';
import { mpDecide } from '../worker/mp-rules.js';
let n = 0; const t = (name, fn) => { fn(); n += 1; console.log('ok', name); };
const mk = (bpm) => ({ duration: 300, bpm, gridOffset: 0, name: `t${bpm}`, artist: 'x', keySemitone: 0 });
t('server: claim a free deck, refuse a taken one', () => {
  assert.deepEqual(mpDecide({ t: 'claim', deck: 'A' }, { uid: 1 }, [{ uid: 2, deck: 'B' }]), { claim: 'A' });
  assert.equal(mpDecide({ t: 'claim', deck: 'B' }, { uid: 1 }, [{ uid: 2, deck: 'B' }]).reject, 'deck_taken');
  assert.equal(mpDecide({ t: 'claim', deck: 'C' }, { uid: 1 }, []).reject, 'bad_deck');
});
t('server: control of the other deck is rejected', () => {
  assert.equal(mpDecide({ t: 'deck', deck: 'B', action: 'play' }, { uid: 1, deck: 'A' }, []).reject, 'not_your_deck');
  assert.equal(mpDecide({ t: 'deck', deck: 'A', action: 'play' }, { uid: 1, deck: null }, []).reject, 'claim_a_deck_first');
  assert.deepEqual(mpDecide({ t: 'deck', deck: 'A', action: 'play' }, { uid: 1, deck: 'A' }, []), { relay: 'all' });
});
t('server: only the host kicks; rtc goes to one person; mixer to all', () => {
  assert.equal(mpDecide({ t: 'kick', uid: 2 }, { uid: 1, host: false }, [{ uid: 2 }]).reject, 'host_only');
  assert.deepEqual(mpDecide({ t: 'kick', uid: 2 }, { uid: 1, host: true }, [{ uid: 2 }]), { kick: 2 });
  assert.deepEqual(mpDecide({ t: 'rtc', to: 2 }, { uid: 1 }, [{ uid: 2 }]), { relay: 2 });
  assert.deepEqual(mpDecide({ t: 'mixer', patch: {} }, { uid: 1 }, []), { relay: 'all' });
  assert.equal(mpDecide({ t: 'nope' }, { uid: 1 }, []).reject, 'unknown_type');
});
t('mixer snapshot round-trips through the setters', () => {
  const a = new Rig({}); const b = new Rig({});
  a.mixer.channels[0].setFader(0.25); a.mixer.channels[1].setEq('low', -12); a.mixer.setCrossfader(-0.5); a.mixer.channels[1].setCueFor('A', true); a.mixer.channels[0].setTrimDb(3);
  a.mixer.beatFx.setChannel(a.mixer.beatFx.channel); a.mixer.beatFx.toggle();
  applyMixerPatch(b.mixer, diffSnapshot(null, mixerSnapshot(a.mixer)));
  assert.deepEqual(mixerSnapshot(b.mixer), mixerSnapshot(a.mixer));
  assert.equal(diffSnapshot(mixerSnapshot(a.mixer), mixerSnapshot(b.mixer)), null);
});
t('deck events drive the host copy of a deck', () => {
  const r = new Rig({}); const d = r.deck('B'); d.loadTrack(mk(120));
  assert.ok(applyDeckEvent(d, { action: 'play' })); assert.equal(d.playing, true);
  applyDeckEvent(d, { action: 'pause' }); assert.equal(d.playing, false); assert.equal(applyDeckEvent(d, { action: 'rm -rf' }), false);
});
t('room codes and links', () => { assert.equal(normaliseRoomCode(' ab2cd3'), 'AB2CD3'); assert.equal(normaliseRoomCode('me'), null); assert.equal(roomLink('https://x', 'AB2CD3'), 'https://x/?mp=AB2CD3'); });
t('client: roster, ping, mixer sync sends only changes and does not echo', () => {
  const sent = []; let tm = 1000;
  class WS { constructor() { this.readyState = 1; WS.i = this; } send(s) { sent.push(JSON.parse(s)); } close() {} }
  const rig = new Rig({}); const c = new MpClient('AB2CD3', { url: 'ws://x', WebSocketImpl: WS, now: () => tm, mixer: rig.mixer });
  c.open(); WS.i.onopen(); clearInterval(c.pinger);
  assert.equal(sent[0].t, 'hello');
  WS.i.onmessage({ data: JSON.stringify({ t: 'welcome', uid: 7, host: true }) });
  WS.i.onmessage({ data: JSON.stringify({ t: 'roster', people: [{ uid: 7, deck: 'A', host: true }, { uid: 8, deck: 'B', host: false }] }) });
  assert.equal(c.myDeck(), 'A'); assert.equal(c.host, true);
  tm += 40; WS.i.onmessage({ data: JSON.stringify({ t: 'pong', sent: 1000 }) }); assert.equal(c.rttMs, 40);
  c.syncMixer(); sent.length = 0; c.syncMixer(); assert.equal(sent.length, 0);
  rig.mixer.channels[0].setFader(0.1); c.syncMixer(); assert.deepEqual(sent.map((m) => m.t), ['mixer']); assert.deepEqual(Object.keys(sent[0].patch), ['c0.fader']);
  sent.length = 0; WS.i.onmessage({ data: JSON.stringify({ t: 'mixer', patch: { 'c1.fader': 0.3 } }) });
  assert.equal(rig.mixer.channels[1].fader, 0.3); c.syncMixer(); assert.equal(sent.length, 0, 'remote change not echoed');
});
console.log(`${n} passed`);
