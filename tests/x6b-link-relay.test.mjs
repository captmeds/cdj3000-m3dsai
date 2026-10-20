import test from 'node:test';
import assert from 'node:assert/strict';
import { LinkRelay, makeLinkCode, normaliseLinkCode, ProLink } from '../public/src/core/prolink.js';

class FakeWS { constructor(url) { this.url = url; this.readyState = 1; this.sent = []; FakeWS.last = this; } send(t) { this.sent.push(JSON.parse(t)); } close() { this.readyState = 3; } }

test('link codes: 6 chars from the unambiguous alphabet, ME = my devices', () => {
  const c = makeLinkCode(); assert.match(c, /^[A-HJ-NP-Z2-9]{6}$/);
  assert.equal(normaliseLinkCode(' ab2cd3 '), 'AB2CD3');
  assert.equal(normaliseLinkCode('me'), 'me');
  for (const bad of ['', 'ABC', 'ABCDEFG', 'ABCDE0', 'ABCDEI', '../x', 'AB CD3']) assert.equal(normaliseLinkCode(bad), null);
});

test('relay: state throttled to 2.5 Hz, pong measures RTT and is not relayed', () => {
  let t = 1000; const r = new LinkRelay('AB2CD3', { url: 'ws://x/link/ws?room=AB2CD3', WebSocketImpl: FakeWS, now: () => t });
  const got = []; r.onmessage = (e) => got.push(e);
  r.open(); r.ws.onopen(); clearInterval(r.pinger);
  const ws = FakeWS.last; assert.equal(ws.sent[0].t, 'ping');
  r.postMessage({ t: 'state' }); t += 300; r.postMessage({ t: 'state' }); t += 150; r.postMessage({ t: 'state' }); r.postMessage({ t: 'master' });
  assert.deepEqual(ws.sent.slice(1).map((m) => m.t), ['state', 'state', 'master']);
  t += 40; ws.onmessage({ data: JSON.stringify({ t: 'pong', sent: t - 80 }) });
  assert.equal(r.rttMs, 80); assert.equal(got.length, 0);
  ws.onmessage({ data: '{bad' }); ws.onmessage({ data: JSON.stringify({ t: 'hello', tab: 'z' }) });
  assert.equal(got.length, 1); assert.equal(got[0].via, 'relay');
  r.postMessage({ t: 'state', pad: 'x'.repeat(3000) }); // oversize never sent
  r.close();
});

function fakeRig() {
  const deck = (id) => ({ id, bpm: 128, playing: false, loaded: false, sync: false, master: id === 'A', grid: { bpm: 128, positionToBeat: () => 0 } });
  const decks = [deck('A'), deck('B')];
  return { decks, masterDeckId: 'A', get masterDeck() { return decks[0]; }, deck: (id) => decks.find((d) => d.id === id), setMaster() {} };
}

test('peer timing uses local arrival (sender clock ignored) and tab copy wins over relay copy', () => {
  let t = 5000; const sent = [];
  const link = new ProLink(fakeRig(), { channel: { postMessage: (m) => sent.push(m) }, now: () => t, id: 'm' });
  link.enable();
  link.relay = { rttMs: 100, postMessage() {}, close() {}, room: 'AB2CD3', state: 'open' };
  const state = { t: 'state', tab: 'p', slot: 1, at: 999999999, decks: [{ player: 3, bpm: 124, playing: true, loaded: true, beat: 10 }] };
  link.receive(state, 'relay');
  assert.equal(link.peers.get('p').at, 5000 - 50);
  link.receive(state, 'tab'); assert.equal(link.peers.get('p').via, 'tab');
  link.receive({ ...state, slot: 2 }, 'relay'); assert.equal(link.peers.get('p').slot, 1);
  link.receive({ t: 'state', tab: 'q', decks: 'nope' }, 'relay'); assert.equal(link.peers.has('q'), false);
  assert.match(link.status(), /RELAY AB2CD3 OPEN 100ms/);
});

test('relay: daily-limit close stops retrying and shows the message', () => {
  const r = new LinkRelay('AB2CD3', { url: 'ws://x/link/ws?room=AB2CD3', WebSocketImpl: FakeWS });
  r.open(); r.ws.onopen(); const ws = FakeWS.last;
  ws.onclose({ code: 4000, reason: 'daily link limit reached, resets 00:00 UTC' });
  assert.equal(r.state, 'limit'); assert.equal(r.closed, true); assert.match(r.message, /resets 00:00 UTC/); assert.equal(r.pinger, null);
});
