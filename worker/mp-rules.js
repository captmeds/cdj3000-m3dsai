// Copyright (c) 2026 M3DS AI. All rights reserved. See LICENSE.
// Multiplayer room rules (pure; shared by the Durable Object and the unit tests).
export const MP_DECKS = ['A', 'B'];

/** Pure rules, shared with the unit tests. */
export function mpDecide(msg, me, others) {
  if (!msg || typeof msg !== 'object' || typeof msg.t !== 'string') return { reject: 'bad_message' };
  switch (msg.t) {
    case 'claim':
      if (!MP_DECKS.includes(msg.deck)) return { reject: 'bad_deck' };
      if (others.some((o) => o.deck === msg.deck)) return { reject: 'deck_taken' };
      return { claim: msg.deck };
    case 'release': return { claim: null };
    case 'kick':
      if (!me.host) return { reject: 'host_only' };
      if (!others.some((o) => o.uid === msg.uid)) return { reject: 'no_such_user' };
      return { kick: msg.uid };
    case 'deck':
      if (!me.deck) return { reject: 'claim_a_deck_first' };
      if (msg.deck !== me.deck) return { reject: 'not_your_deck' };
      return { relay: 'all' };
    case 'mixer': return { relay: 'all' };
    case 'deckstate': return msg.deck === me.deck ? { relay: 'all' } : { reject: 'not_your_deck' };
    case 'rtc': return others.some((o) => o.uid === msg.to) ? { relay: msg.to } : { reject: 'no_such_user' };
    case 'ping': return { pong: true };
    case 'hello': return { roster: true };
    default: return { reject: 'unknown_type' };
  }
}

