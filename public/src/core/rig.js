import { Deck } from './deck.js';
import { Mixer } from './mixer.js';
import { clamp } from './units.js';

/**
 * Rig — two decks and the mixer between them, wired the way the club setup is:
 *
 *   [ CDJ-3000 ]   [ CDJ-3000 ]
 *          \         /
 *           [ DJM-A9 ]
 *
 * Deck 1 lands on mixer channel 1 and deck 2 on channel 2, with channels 1 and 2
 * assigned to the two sides of the crossfader. BEAT SYNC is resolved here because
 * it is a property of the rig, not of one deck: a synced deck follows the master
 * deck's tempo and lines its beats up with the master's phase.
 */
export class Rig {
  constructor({ deckCount = 2, channels = 4, tempoRange = 10, vinylSpeedAdjust = 0 } = {}) {
    this.decks = [];
    for (let i = 0; i < deckCount; i += 1) {
      const deck = new Deck({ id: String.fromCharCode(65 + i), tempoRange, vinylSpeedAdjust });
      deck.mixerChannel = i;
      this.decks.push(deck);
    }
    this.mixer = new Mixer(channels);
    this.mixer.channels[0].crossfaderAssign = 'A';
    this.mixer.channels[1].crossfaderAssign = 'B';
    this.mixer.channels[0].source = 'DECK A';
    this.mixer.channels[1].source = 'DECK B';
    this.masterDeckId = this.decks[0].id;
    this.decks[0].setMaster(true);
    this.mixer.setBpm(this.masterDeck.bpm);
  }

  get deckA() {
    return this.decks[0];
  }

  get deckB() {
    return this.decks[1];
  }

  get masterDeck() {
    return this.decks.find((deck) => deck.id === this.masterDeckId) || this.decks[0];
  }

  deck(id) {
    return this.decks.find((deck) => deck.id === id) || null;
  }

  setMaster(id) {
    const target = this.deck(id);
    if (!target) return null;
    this.masterDeckId = id;
    for (const deck of this.decks) deck.setMaster(deck.id === id);
    return target;
  }

  /** MASTER button: a deck that is already master is left alone (it cannot unsync itself). */
  pressMaster(id) {
    if (this.masterDeckId === id) return this.masterDeck;
    return this.setMaster(id);
  }

  /** SYNC button. Engaging sync matches tempo and phase to the master deck. */
  toggleSync(id) {
    const deck = this.deck(id);
    if (!deck || deck.master) return null;
    if (deck.sync) {
      deck.setSync(false);
      return false;
    }
    deck.setSync(true);
    const applied = this.applySync(deck);
    if (!applied) deck.setSync(false);
    return applied ? true : false;
  }

  /**
   * Tempo + phase match against the master deck. Returns false when the master's
   * tempo is outside the synced deck's selected tempo range — the hardware refuses
   * to sync in that case rather than jumping the fader past its end stop.
   */
  applySync(deck) {
    const master = this.masterDeck;
    if (!deck || !master || deck === master || !deck.loaded || !master.loaded) return false;
    const percent = (master.bpm / deck.grid.bpm - 1) * 100;
    const half = deck.tempo.rangePercent;
    if (Math.abs(percent) > half) return false;
    deck.tempo.setSlider(percent / half);
    this.alignPhase(deck, master);
    return true;
  }

  /** Beat-phase alignment: the deck's beat is nudged onto the master's beat. */
  alignPhase(deck, master = this.masterDeck) {
    if (!deck || !master || deck === master || !deck.loaded || !master.loaded) return 0;
    // The grid lives in audio time, so a phase nudge is expressed in grid beats.
    const deckBeatSeconds = deck.grid.beatSeconds;
    const phase = deck.grid.phase(deck.position);
    const masterPhase = master.grid.phase(master.position);
    let delta = masterPhase - phase;
    if (delta > 0.5) delta -= 1;
    if (delta < -0.5) delta += 1;
    let target = deck.position + delta * deckBeatSeconds;
    if (target < 0 || target > deck.trackSeconds) {
      // Too close to an end of the track to nudge that way: align on the other side.
      delta += delta > 0 ? -1 : 1;
      target = deck.position + delta * deckBeatSeconds;
    }
    deck.seek(clamp(target, 0, deck.trackSeconds));
    return delta;
  }

  /** Every synced deck follows the master tempo and holds its phase. */
  updateSync() {
    for (const deck of this.decks) {
      if (!deck.sync || deck.master) continue;
      const master = this.masterDeck;
      if (!master.loaded || !deck.loaded) continue;
      const percent = (master.bpm / deck.grid.bpm - 1) * 100;
      const half = deck.tempo.rangePercent;
      if (Math.abs(percent) > half) {
        deck.setSync(false);
        continue;
      }
      if (Math.abs(deck.tempo.tempoPercent - percent) > 1e-6) deck.tempo.setSlider(percent / half);
    }
  }

  /** Play/pause both decks together, the way a link cable would. */
  startAll() {
    for (const deck of this.decks) deck.play();
  }

  stopAll() {
    for (const deck of this.decks) deck.pause();
  }

  advance(dt) {
    for (const deck of this.decks) deck.advance(dt);
    this.updateSync();
    this.mixer.setBpm(this.masterDeck.bpm);
    return dt;
  }

  state() {
    return {
      master: this.masterDeckId,
      decks: this.decks.map((deck) => deck.state()),
      mixer: this.mixer.toJSON(),
    };
  }
}
