// Copyright (c) 2026 M3DS AI. All rights reserved. See LICENSE.
/**
 * Multiplayer (B2B) panel (browser extra). Solo is the default and nothing here runs
 * until MULTIPLAYER is used. Create a room (a link to share) or open a room link; each
 * signed-in DJ claims Deck 1 or Deck 2. The mixer is shared live. Audio: the host's
 * computer renders the final mix; a guest's deck audio goes to the host over WebRTC
 * (STUN only) and the host's master comes back. Without a WebRTC path the room falls
 * back to the host playing both decks, with the guest's deck buttons sent as control
 * events. Music files are never uploaded: only live audio between the two browsers.
 */
import { MpClient, makeRoomCode, normaliseRoomCode, roomLink, applyDeckEvent } from '../core/mp.js';

const MP_RTC_TIMEOUT_MS = 12000;
const ICE = [{ urls: 'stun:stun.cloudflare.com:3478' }, { urls: 'stun:stun.l.google.com:19302' }];
// Keep pressed text nodes and focused roster controls intact during ping/status updates.
const put=(node,value)=>{if(node.textContent!==value)node.textContent=value;};
const DECK_NAME = { A: 'DECK 1', B: 'DECK 2' };

export function createMpPanel({ engine, rig, ensureAudio, button, deckRoots = () => new Map(), invalidate = () => {}, location = window.location }) {
  const st = { client: null, box: null, pcs: new Map(), rtc: 'off', mode: 'none', audioEl: null, sinkEls: [], timer: null, lastDeck: {}, note: '' };
  const hasRtc = typeof RTCPeerConnection === 'function';

  function wsUrl(code) { return `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/mp/ws?room=${code}`; }

  async function join(code) {
    const room = normaliseRoomCode(code);
    if (!room) { st.note = 'Room code must be 6 characters'; paint(); return null; }
    leave(true);
    try { await ensureAudio(); } catch {}
    unlock();
    const c = new MpClient(room, { url: wsUrl(room), mixer: rig.mixer });
    st.client = c;st.lastDeck={};st.lastCount=0;st.pairAt=0;st.remoteState=null; st.note = '';
    c.on('disconnect',({wasHost})=>{if(st.client!==c)return;const streamed=st.mode==='stream';for(const pc of st.pcs.values()){clearTimeout(pc.deadline);pc.close();}st.pcs.clear();for(const id of ['A','B'])if(engine.setRemoteDeck&&engine.chains)engine.setRemoteDeck(id,null);if(streamed&&!wasHost)for(const d of rig.decks)d.pause();if(engine.setLocalOutputMuted&&engine.localOut)engine.setLocalOutputMuted(false);if(st.audioEl){st.audioEl.pause();st.audioEl.srcObject=null;}for(const el of st.sinkEls){el.pause();el.srcObject=null;}st.sinkEls=[];st.mode='none';st.rtc='off';lockDecks(null);st.note=/removed|banned/i.test(c.error||'')?'The host removed you from the room. Leave to return to solo.':streamed&&!wasHost?'Connection lost. Local playback is paused. RECONNECT, then claim an available deck.':'Connection lost. RECONNECT, then claim an available deck. Your local mix remains available.';paint();}).on('status', paint).on('roster', onRoster).on('error', (m) => { st.note = `server: ${m.code.replace(/_/g, ' ')}`; paint(); })
      .on('rtc', (m) => onRtc(m)).on('deck', (m) => onDeckEvent(m)).on('deckstate', (m) => { st.remoteState = m; paint(); });
    c.open();
    try { history.replaceState(null, '', `?mp=${room}`); } catch {}
    clearInterval(st.timer); st.timer = setInterval(tick, 100);
    paint();
    return c;
  }

  function leave(silent) {
    clearInterval(st.timer);
    for (const pc of st.pcs.values()) try { clearTimeout(pc.deadline); pc.close(); } catch {}
    st.pcs.clear(); st.rtc = 'off'; st.mode = 'none';
    if (st.client) st.client.close(); st.client = null;
    for (const id of ['A', 'B']) engine.setRemoteDeck && engine.chains && engine.setRemoteDeck(id, null);
    if (engine.setLocalOutputMuted && engine.localOut) engine.setLocalOutputMuted(false);
    if (st.audioEl) { st.audioEl.pause(); st.audioEl.srcObject = null; }
    for (const el of st.sinkEls) { el.pause(); el.srcObject = null; } st.sinkEls = [];
    lockDecks(null);
    if (!silent) { try { history.replaceState(null, '', location.pathname); } catch {} paint(); }
  }

  /** iPhone/Safari: audio may only start inside a tap. */
  function unlock() {
    try { const ctx = engine.context ? engine.context() : engine.ctx; if (ctx && ctx.state !== 'running') ctx.resume(); } catch {}
    if (!st.audioEl) { st.audioEl = new Audio(); st.audioEl.autoplay = true; st.audioEl.playsInline = true; st.audioEl.setAttribute('playsinline', ''); }
    st.audioEl.play().catch(() => {});
  }

  function lockDecks(myDeck) {
    for (const [id, root] of deckRoots()) {
      const other = Boolean(myDeck) && id !== myDeck;
      root.classList.toggle('mp-locked', other);
      root.dataset.mpOwner = other ? (ownerName(id) || 'free') : '';
    }
  }
  const ownerName = (deck) => { const p = st.client && st.client.people.find((x) => x.deck === deck); return p ? p.name : ''; };

  function onRoster() {
    const c = st.client; if (!c) return;
    const n = c.people.length;
    if (c.host && n > (st.lastCount || 0)) c.sendFull();
    st.lastCount = n;
    lockDecks(c.myDeck());
    for (const [uid, pc] of st.pcs) if (!c.people.some((p) => p.uid === uid)) { try { clearTimeout(pc.deadline); pc.close(); } catch {} if (pc.remoteDeck) engine.setRemoteDeck(pc.remoteDeck, null); st.pcs.delete(uid); }
    maybeConnect().catch((e) => {if(st.client!==c||c.state!=='open')return; st.lastRtcError = String(e && e.message || e); for (const pc of st.pcs.values()) toFallback(pc); if (!st.pcs.size) toFallback({}); }); paint();
  }

  // ------------------------------------------------------------- WebRTC
  function newPc(uid) {
    const pc = new RTCPeerConnection({ iceServers: ICE });pc.peerUid=uid;pc.roomClient=st.client;
    pc.onicecandidate = (e) => { if (currentPc(pc)&&e.candidate) st.client.send({ t: 'rtc', to: uid, cand: e.candidate.toJSON ? e.candidate.toJSON() : e.candidate }); };
    // Audio only switches over once the peer link is really up; until then (or if it never
    // comes up: strict NAT, no TURN, no usable network) each side keeps the fallback path.
    pc.onconnectionstatechange = () => {if(!currentPc(pc))return;
      st.rtc = pc.connectionState;
      if (pc.connectionState === 'connected') { clearTimeout(pc.deadline); useStream(pc); }
      if (pc.connectionState === 'failed') toFallback(pc);
      paint();
    };
    pc.deadline = setTimeout(() => { if (currentPc(pc)&&pc.connectionState !== 'connected') toFallback(pc); }, MP_RTC_TIMEOUT_MS);
    pc.pendingCands = []; // ICE that arrives before the remote description is queued, not dropped
    st.pcs.set(uid, pc); return pc;
  }

  const mids = (sdp) => String(sdp || '').split(/\r?\nm=/).slice(1).map((sec) => ({ mid: (sec.match(/a=mid:(\S+)/) || [])[1], dir: (sec.match(/a=(sendrecv|sendonly|recvonly|inactive)/) || [])[1] }));
  const recvMid = (sdp) => { const x = mids(sdp).find((q) => q.dir === 'recvonly'); return x ? x.mid : null; };
  function deckMid(pc) { const x = mids(pc.remoteDescription && pc.remoteDescription.sdp).find((q) => q.dir === 'sendrecv' || q.dir === 'sendonly'); return x ? x.mid : null; }

  function currentPc(pc){return st.client===pc.roomClient&&st.pcs.get(pc.peerUid)===pc;}
  function useStream(pc) {
    if (!currentPc(pc)||!pc.remote) return;
    if (st.client && st.client.host) { if (pc.remoteDeck && !engine.setRemoteDeck(pc.remoteDeck, pc.remote)) { toFallback(pc); return; } }
    else {
      if (st.audioEl.srcObject !== pc.remote) { st.audioEl.srcObject = pc.remote; st.audioEl.play().catch(() => { st.note = 'Tap "ENABLE AUDIO" to hear the room'; paint(); }); }
      engine.setLocalOutputMuted(true);
    }
    st.mode = 'stream'; st.note = ''; invalidate();
  }
  function toFallback(pc) {
    if(pc.peerUid&&!currentPc(pc))return;
    if (pc.deadline) clearTimeout(pc.deadline);
    if (st.mode === 'stream' && (!pc.connectionState || pc.connectionState === 'connected')) return;
    if (pc.remoteDeck) engine.setRemoteDeck(pc.remoteDeck, null);
    if (st.client && !st.client.host) engine.setLocalOutputMuted(false);
    st.mode = 'fallback'; st.note = 'No direct audio path (strict NAT, no TURN): the host plays both decks from the same tracks; your deck buttons are sent to the host.';
    paint(); invalidate();
  }

  async function flushCands(pc) { const q = pc.pendingCands.splice(0); for (const cand of q) await pc.addIceCandidate(cand).catch(() => {}); }

  async function maybeConnect() {
    const c = st.client; if (!c || c.host) return;
    const host = c.hostUid(); const mine = c.myDeck();
    if (!host || !mine || st.pcs.has(host)) return;
    if (!hasRtc) { st.mode = 'fallback'; st.note = 'This browser has no WebRTC: the host plays both decks; your deck buttons are sent to the host.'; paint(); return; }
    const pc = newPc(host);
    const stream = engine.deckStream(mine);
    if (stream) for (const tr of stream.getTracks()) pc.addTrack(tr, stream);
    pc.addTransceiver('audio', { direction: 'recvonly' });
    pc.ontrack = (e) => { // the host's final mix
      pc.remote = e.streams[0] || new MediaStream([e.track]);
      if (pc.connectionState === 'connected') useStream(pc);
    };
    const offer = await pc.createOffer(); await pc.setLocalDescription(offer);
    c.send({ t: 'rtc', to: host, sdp: pc.localDescription.toJSON ? pc.localDescription.toJSON() : { type: offer.type, sdp: offer.sdp }, deck: mine });
    if(st.client!==c||!currentPc(pc))return;st.rtc = 'connecting'; paint();
  }

  async function onRtc(m) {
    const c = st.client; if (!c) return;
    let pc = st.pcs.get(m.from);
    if (m.sdp && m.sdp.type === 'offer') {
      if (!c.host || !hasRtc) return;
      if (pc) { try { clearTimeout(pc.deadline); pc.close(); } catch {} }
      pc = newPc(m.from);
      const guestDeck = (c.people.find((p) => p.uid === m.from) || {}).deck || m.deck;
      pc.ontrack = (e) => {
        // Two transceivers arrive: the guest's deck (sendrecv/recv) and the one we turn round
        // to send our master on. Only a live audio track from the guest is the deck.
        // m-line order is fixed by the guest's offer: mid 0 = guest deck (sendrecv), mid 1 = recvonly.
        if (e.track.kind !== 'audio' || (e.transceiver && e.transceiver.mid !== null && e.transceiver.mid !== deckMid(pc)) || pc.remote) return;
        const s = new MediaStream([e.track]);
        // Chrome needs a remote stream on a (muted) element before Web Audio hears it.
        const el = new Audio(); el.muted = true; el.srcObject = s; el.play().catch(() => {}); st.sinkEls.push(el);
        pc.remote = s; pc.remoteDeck = guestDeck; if (pc.connectionState === 'connected') useStream(pc);
      };
      const master = engine.masterStream();
      await pc.setRemoteDescription(m.sdp); await flushCands(pc);
      const tr = master && master.getAudioTracks()[0];
      // Answer the guest's recvonly m-line with our master; never the one carrying the guest's deck
      // (both arrive as recvonly on this side, so pick by the direction in the guest's offer).
      const recv = pc.getTransceivers().find((t) => t.mid === recvMid(m.sdp.sdp));
      if (tr && recv) { recv.direction = 'sendonly'; await recv.sender.replaceTrack(tr); recv.sender.setStreams && recv.sender.setStreams(master); }
      else if (tr) pc.addTrack(tr, master);
      const ans = await pc.createAnswer(); await pc.setLocalDescription(ans);
      c.send({ t: 'rtc', to: m.from, sdp: pc.localDescription.toJSON ? pc.localDescription.toJSON() : { type: ans.type, sdp: ans.sdp } });
      return;
    }
    if (!pc) return;
    if (m.sdp && m.sdp.type === 'answer') { await pc.setRemoteDescription(m.sdp).catch(() => {}); await flushCands(pc); }
    if (m.cand) { if (pc.remoteDescription) await pc.addIceCandidate(m.cand).catch(() => {}); else pc.pendingCands.push(m.cand); }
  }

  // ------------------------------------------------- deck control events
  function onDeckEvent(m) {
    // Host only, and only in fallback (no audio stream for that deck): the host's copy plays it.
    const c = st.client; if (!c || !c.host) return;
    if (engine.remoteDecks && engine.remoteDecks[m.deck]) return;
    applyDeckEvent(rig.deck(m.deck), m); invalidate();
  }

  function tick() {
    const c = st.client; if (!c || c.state !== 'open') return;
    c.syncMixer();
    // Watchdog: two DJs on two decks but no audio path decided yet (the offer never came,
    // or no peer connection was made at all) -> fall back instead of waiting forever.
    const paired = c.people.filter((p) => p.deck).length >= 2;
    if (!paired) st.pairAt = 0; else if (!st.pairAt) st.pairAt = performance.now();
    if (paired && st.mode === 'none' && performance.now() - st.pairAt > MP_RTC_TIMEOUT_MS + 3000) toFallback({});
    const mine = c.myDeck(); if (!mine) return;
    const d = rig.deck(mine); if (!d) return;
    const prev = st.lastDeck[mine] || {};
    const now = { playing: Boolean(d.playing), tempo: d.tempo ? Math.round(d.tempo.slider * 1000) / 1000 : 0, sync: Boolean(d.sync) };
    if (prev.playing !== undefined) {
      if (now.playing !== prev.playing) c.send({ t: 'deck', deck: mine, action: now.playing ? 'play' : 'pause' });
      if (now.tempo !== prev.tempo) c.send({ t: 'deck', deck: mine, action: 'tempo', value: now.tempo });
      if (now.sync !== prev.sync) c.send({ t: 'deck', deck: mine, action: 'sync', value: now.sync });
    }
    st.lastDeck[mine] = now;
    if (!st.stateAt || performance.now() - st.stateAt > 1000) { st.stateAt = performance.now(); c.send({ t: 'deckstate', deck: mine, playing: now.playing, bpm: d.bpm, title: d.track ? d.track.name : '' }); }
  }

  // ------------------------------------------------------------------ UI
  function paint() {
    if (button) { button.classList.toggle('on', Boolean(st.client)); put(button,st.client ? `MULTI ${st.client.code}` : 'MULTIPLAYER'); }
    if (!st.box || !st.box.isConnected) return;
    const c = st.client; const q = (k) => st.box.querySelector(`[data-mp="${k}"]`);
    q('solo').hidden = Boolean(c); q('room').hidden = !c;
    put(q('note'),st.note); q('note').hidden = !st.note;
    if (!c) return;
    put(q('code'),c.code); q('link').value = roomLink(location.origin, c.code);
    const wsTxt = { open: 'connected', connecting: 'connecting…', closed: `disconnected${c.error ? ` (${c.error})` : ''}`, unsupported: 'no WebSocket' }[c.state] || c.state;
    q('retry').hidden=c.state!=='closed'||/removed|banned/i.test(c.error||'');q('release').disabled=c.state!=='open';
    put(q('status'),`Room: ${wsTxt} · ping ${c.rttMs != null ? `${c.rttMs} ms` : '–'} · you are ${c.host ? 'HOST (your computer plays the final mix)' : 'GUEST'} · audio: ${st.mode === 'stream' ? 'live stream' : st.mode === 'fallback' ? 'fallback (host plays both decks)' : (c.host ? 'waiting for a guest' : st.rtc)}`);
    const list = q('people'),signature=JSON.stringify([c.me,c.host,c.people]);
    if(list.mpClient!==c||list.dataset.signature!==signature){list.mpClient=c;list.dataset.signature=signature;list.replaceChildren();
    for (const p of c.people) {
      const li = document.createElement('li');
      li.textContent = `${p.name || 'DJ'}${p.uid === c.me ? ' (you)' : ''}${p.host ? ' · HOST' : ''} · ${p.deck ? DECK_NAME[p.deck] : 'no deck'}`;
      if (c.host && p.uid !== c.me) { const k = document.createElement('button'); k.type = 'button'; k.className = 'meta-btn'; k.textContent = 'KICK'; k.dataset.kick = p.uid; k.onclick = () => c.kick(p.uid); li.append(' ', k); }
      list.append(li);
    }}
    const mine = c.myDeck();
    for (const id of ['A', 'B']) { const b = q(`claim${id}`); const taken = c.people.find((p) => p.deck === id && p.uid !== c.me); b.disabled = c.state!=='open'||!c.me||!c.people.some(p=>p.uid===c.me)||Boolean(taken) || mine === id; put(b,taken ? `${DECK_NAME[id]}: ${taken.name}` : (mine === id ? `${DECK_NAME[id]} (yours)` : `CLAIM ${DECK_NAME[id]}`)); }
  }

  function open() {
    if (st.box && st.box.isConnected) { st.box.remove(); st.box = null; return null; }
    const box = document.createElement('div'); box.className = 'mp-panel'; box.setAttribute('role', 'dialog'); box.setAttribute('aria-label', 'Multiplayer');
    box.innerHTML = `<div class="mp-head"><b>MULTIPLAYER (B2B)</b><button type="button" class="meta-btn" data-mp="x" aria-label="Close">✕</button></div>
      <div class="ap-note" data-mp="note" hidden></div>
      <div data-mp="solo"><p class="ap-small">Play back-to-back with another signed-in DJ: each takes a deck and you share one mixer. Solo stays as it is until you start or join a room.</p>
        <button type="button" class="meta-btn" data-mp="create">CREATE ROOM</button>
        <span> or </span><input data-mp="joincode" maxlength="6" placeholder="ROOM CODE" aria-label="Room code" style="width:7em;text-transform:uppercase"><button type="button" class="meta-btn" data-mp="join">JOIN</button></div>
      <div data-mp="room" hidden>
        <p>Room <b data-mp="code"></b> · share: <input data-mp="link" readonly style="width:15em" aria-label="Room link"><button type="button" class="meta-btn" data-mp="copy">COPY</button></p>
        <p class="ap-small" data-mp="status" role="status" aria-live="polite"></p>
        <ul data-mp="people" class="mp-people"></ul>
        <p><button type="button" class="meta-btn" data-mp="claimA"></button> <button type="button" class="meta-btn" data-mp="claimB"></button> <button type="button" class="meta-btn" data-mp="release">RELEASE</button>
          <button type="button" class="meta-btn" data-mp="retry" hidden>RECONNECT</button> <button type="button" class="meta-btn" data-mp="unlock">ENABLE AUDIO</button> <button type="button" class="meta-btn" data-mp="leave">LEAVE</button></p>
        <details><summary>How it works and limits</summary><p class="ap-small">The host's computer plays the final mix. Your deck's sound goes to the host directly between the two browsers (WebRTC), and the host's mix comes back to you. Expect about 100–300 ms delay for the guest, so the guest should cue in the headphones and let the host judge the mix. Music files are never uploaded. Some networks (strict company or mobile NAT) block direct audio; then the host plays both decks and your deck buttons are sent to the host (the host needs the same track loaded). On iPhone, tap ENABLE AUDIO after joining and keep the screen on.</p></details>
      </div>`;
    document.body.append(box); st.box = box;
    const q = (k) => box.querySelector(`[data-mp="${k}"]`);
    q('x').onclick = () => { box.remove(); st.box = null; };
    q('retry').onclick=()=>{const code=st.client?.code;if(code)join(code);};
    q('create').onclick = () => join(makeRoomCode());
    q('join').onclick = () => join(q('joincode').value);
    q('copy').onclick = () => { try { navigator.clipboard.writeText(q('link').value); st.note = 'Link copied'; } catch { q('link').select(); } paint(); };
    q('claimA').onclick = () => st.client && st.client.claim('A');
    q('claimB').onclick = () => st.client && st.client.claim('B');
    q('release').onclick = () => st.client && st.client.release();
    q('unlock').onclick = () => { unlock(); st.note = ''; paint(); };
    q('leave').onclick = () => leave(false);
    paint(); return box;
  }
  if (button) button.addEventListener('click', open);
  // A room link (?mp=CODE) opens the panel with the code filled in; joining waits for a tap (audio unlock).
  try { const code = normaliseRoomCode(new URLSearchParams(location.search).get('mp') || ''); if (code) { open(); st.box.querySelector('[data-mp="joincode"]').value = code; st.note = `Room ${code}: tap JOIN to enter`; paint(); } } catch {}
  return { open, join, leave, get client() { return st.client; }, get state() { return st; } };
}
