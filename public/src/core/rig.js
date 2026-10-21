// Portions (c) Dinkum, MIT, see THIRD-PARTY-NOTICES.md. Other parts Copyright (c) 2026 M3DS AI. All rights reserved. See LICENSE.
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
/**
 * The tempo a synced deck is set to: the master's BPM, or double or half of it, whichever
 * needs the smallest tempo change and fits the deck's tempo range — so a 70 BPM track
 * syncs to a 140 BPM master at ×2 instead of refusing (CDJ-3000 Beat Sync, p.66; the
 * hardware matches at double/half tempo). `prefer` keeps an engaged factor while it still
 * fits, so a sync does not flip between ×1 and ×2 as the master moves.
 * Returns { factor, percent } or null when no factor fits.
 */
/** beatFxBpm(): the selected path carries no sound AUTO could measure (p49). */
export const UNMEASURED = Symbol('UNMEASURED');

export const SYNC_FACTORS = [1, 2, 0.5];
/**
 * BEAT SYNC phase lock (precision pass, 21 Oct 2026). The hardware keeps a synced player's
 * beats on the master's beats, not only its tempo (p.66): a nudge of the master, a hot
 * cue, beat jump or loop on either deck is pulled back into phase. Small errors are
 * removed by trimming the synced deck's speed (at most PHASE_TRIM_MAX, a correction
 * time of PHASE_TRIM_SECONDS) so nothing is heard but a brief, tiny pitch change; an
 * error over PHASE_SNAP_SECONDS (a jump) is closed at once with a crossfaded seek.
 * The BPM shown and the tempo the deck reports are the synced tempo, untrimmed.
 */
export const PHASE_TRIM_MAX = 0.01;
export const PHASE_TRIM_SECONDS = 0.25;
export const PHASE_SNAP_SECONDS = 0.015;
export function syncTarget(deck, master, prefer = null) {
  const half = deck.tempo.rangePercent;
  const fits = (factor) => {
    const percent = ((master.bpm * factor) / deck.grid.bpm - 1) * 100;
    return Math.abs(percent) <= half + 1e-9 ? { factor, percent } : null;
  };
  if (prefer) {
    const kept = fits(prefer);
    if (kept) return kept;
  }
  let best = null;
  for (const factor of SYNC_FACTORS) {
    const hit = fits(factor);
    if (hit && (!best || Math.abs(hit.percent) < Math.abs(best.percent))) best = hit;
  }
  return best;
}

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

  /**
   * Patch a player into a mixer channel (DJM-A9 rear panel CH1–CH4 inputs, p.10-11;
   * input selector p.24): the deck moves to the channel; a deck already there swaps
   * into the moved deck's old channel, as re-cabling two players would.
   */
  patchDeck(deckId, channelIndex) {
    const deck = this.decks.find((d) => d.id === deckId);
    if (!deck || !Number.isInteger(channelIndex) || !this.mixer.channels[channelIndex]) return null;
    const other = this.decks.find((d) => d !== deck && d.mixerChannel === channelIndex);
    if (other) other.mixerChannel = deck.mixerChannel;
    deck.mixerChannel = channelIndex;
    for (const d of this.decks) {
      const ch = this.mixer.channels[d.mixerChannel];
      if (ch) ch.source = `DECK ${d.id}`;
    }
    this.mixer.channels.forEach((ch, i) => { if (!this.decks.some((d) => d.mixerChannel === i)) ch.source = `CH${i + 1}`; });
    return this.decks.map((d) => [d.id, d.mixerChannel]);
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
    this.masterTrack = target.track;
    this.masterWasPlaying = target.playing;
    return target;
  }

  /**
   * MASTER button (manual p.67, "Changing the sync master"): pressed on another player it
   * makes that player the sync master; pressed on the sync master it hands the role to
   * another player — a playing one first, else any with a track. With no other player to
   * take it, the master stays where it is.
   */
  pressMaster(id) {
    // PRO DJ LINK (extra): with the master on another linked player, MASTER takes it here.
    if (this.onLinkMasterPress && this.onLinkMasterPress(id)) return this.masterDeck;
    if (this.masterDeckId === id) return this.handOverMaster() || this.masterDeck;
    return this.setMaster(id);
  }

  /** The player that takes over the sync master role, or null when none can (p.67). */
  masterSuccessor({ playingOnly = false } = {}) {
    const others = this.decks.filter((deck) => deck.id !== this.masterDeckId && deck.loaded);
    return others.find((deck) => deck.playing) || (playingOnly ? null : others[0]) || null;
  }

  handOverMaster(options) {
    const next = this.masterSuccessor(options);
    return next ? this.setMaster(next.id) : null;
  }

  /**
   * The automatic changes p.67 lists: the sync master's track changes, or its playback is
   * paused, while another player is playing — the playing player becomes the master.
   */
  updateMaster() {
    const master = this.masterDeck;
    const track = master.track;
    const changed = this.masterTrack !== undefined && track !== this.masterTrack;
    const paused = Boolean(this.masterWasPlaying) && !master.playing;
    if ((changed || paused) && this.handOverMaster({ playingOnly: true })) {
      this.masterTrack = this.masterDeck.track;
      this.masterWasPlaying = this.masterDeck.playing;
      return true;
    }
    this.masterTrack = track;
    this.masterWasPlaying = master.playing;
    return false;
  }

  /**
   * Why BEAT SYNC cannot engage on this deck right now, as a short deck-display line,
   * or null when it can. The hardware simply does not light SYNC in these cases; the
   * line tells the DJ why instead of the press doing nothing.
   */
  syncBlocker(id) {
    const deck = this.deck(id);
    if (!deck) return null;
    const master = this.masterDeck;
    if (deck.master || deck === master) return 'SYNC: THIS DECK IS MASTER - PRESS MASTER ON THE OTHER DECK FIRST';
    if (!deck.loaded) return 'SYNC: LOAD A TRACK FIRST';
    if (!master || !master.loaded) return 'SYNC: NO MASTER TRACK LOADED';
    const percent = (master.bpm / deck.grid.bpm - 1) * 100;
    const half = deck.tempo.rangePercent;
    if (!syncTarget(deck, master)) {
      const need = Math.abs(percent).toFixed(1);
      return deck.tempo.range === 'WIDE'
        ? `SYNC: MASTER BPM OUT OF RANGE (${need}%)`
        : `SYNC: MASTER BPM ${need}% AWAY - OUT OF \u00b1${deck.tempo.range}%. SET TEMPO ${Math.abs(percent) <= 16 ? '\u00b116 OR WIDE' : 'WIDE'}`;
    }
    return null;
  }

  /** SYNC press with feedback: returns { on, message } where message explains a refusal. */
  pressSync(id) {
    const deck = this.deck(id);
    if (deck && deck.sync && !deck.master) return { on: this.toggleSync(id), message: null };
    const message = this.syncBlocker(id);
    if (message) return { on: false, message };
    const on = this.toggleSync(id);
    return { on, message: on ? null : 'SYNC: CANNOT SYNC THIS TRACK' };
  }

  /** SYNC button. Engaging sync matches tempo and phase to the master deck. */
  toggleSync(id) {
    const deck = this.deck(id);
    if (!deck) return null;
    // With the link master on another player (PRO DJ LINK extra) every local deck can sync to it.
    if (deck.master && !this.linkMaster) return null;
    if (deck.sync) {
      deck.setSync(false);
      return false;
    }
    deck.setSync(true);
    const applied = this.linkMaster ? (this.linkFollow ? this.linkFollow(deck) : true) : this.applySync(deck);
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
    const target = syncTarget(deck, master);
    if (!target) return false;
    deck.syncFactor = target.factor;
    deck.tempo.setSlider(target.percent / deck.tempo.rangePercent);
    this.alignPhase(deck, master, target.factor);
    return true;
  }

  /** Beat-phase alignment: the deck's beat is nudged onto the master's beat. */
  alignPhase(deck, master = this.masterDeck, factor = deck && deck.syncFactor ? deck.syncFactor : 1) {
    if (!deck || !master || deck === master || !deck.loaded || !master.loaded) return 0;
    // The grid lives in audio time, so a phase nudge is expressed in grid beats.
    const deckBeatSeconds = deck.grid.beatSeconds;
    const phase = deck.grid.phase(deck.position);
    // At double/half tempo (M2) the deck's beat is half or two of the master's beats, so
    // the master's position is read on that scale: ×2 → twice per master beat; ×½ → the
    // deck's beat spans an even pair of master beats.
    const masterBeat = master.grid.positionToBeat(master.position);
    const scaled = masterBeat * factor;
    const masterPhase = scaled - Math.floor(scaled);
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
    // A tempo master on another linked player (PRO DJ LINK extra) owns synced decks.
    if (this.linkMaster) return;
    for (const deck of this.decks) {
      if (!deck.sync || deck.master) continue;
      const master = this.masterDeck;
      if (!master.loaded || !deck.loaded) continue;
      const target = syncTarget(deck, master, deck.syncFactor || 1);
      if (!target) {
        deck.setSync(false);
        continue;
      }
      deck.syncFactor = target.factor;
      const half = deck.tempo.rangePercent;
      if (Math.abs(deck.tempo.tempoPercent - target.percent) > 1e-6) deck.tempo.setSlider(target.percent / half);
      this.lockPhase(deck, master, target.factor);
    }
    for (const deck of this.decks) if ((!deck.sync || deck.master) && deck.playhead.syncTrim !== 1) deck.playhead.syncTrim = 1;
  }

  /** The synced deck's phase error to the master, in seconds of its own track (+ = behind). */
  phaseError(deck, master, factor = deck.syncFactor || 1) {
    // Where each deck is heard: the model plus the engine's measured DSP offset.
    const heard = (d) => d.position + (Number.isFinite(d.audioOffset) ? clamp(d.audioOffset, -0.03, 0.03) : 0);
    const phase = deck.grid.phase(heard(deck));
    const scaled = master.grid.positionToBeat(heard(master)) * factor;
    let delta = (scaled - Math.floor(scaled)) - phase;
    if (delta > 0.5) delta -= 1;
    if (delta < -0.5) delta += 1;
    return delta * deck.grid.beatSeconds;
  }

  /** One frame of the phase lock (see PHASE_TRIM_MAX). */
  lockPhase(deck, master, factor) {
    const ph = deck.playhead;
    const steady = (d) => d.playing && d.playhead.envelope >= 1 && d.playhead.direction > 0 && !d.playhead.scratching;
    if (!steady(deck) || !steady(master) || deck.jogTouching) { ph.syncTrim = 1; return; }
    const error = this.phaseError(deck, master, factor);
    if (Math.abs(error) > PHASE_SNAP_SECONDS) {
      // A loop that is not a whole number of beats would be re-snapped on every pass.
      const loop = deck.loops.active ? deck.loops.lengthSeconds / deck.grid.beatSeconds : 0;
      if (!loop || Math.abs(loop - Math.round(loop)) < 1e-3) {
        ph.syncTrim = 1;
        deck.seek(clamp(deck.position + error, 0, deck.trackSeconds));
        return;
      }
    }
    const rate = Math.max(1e-3, Math.abs(ph.baseRate || 1));
    ph.syncTrim = 1 + clamp(error / (rate * PHASE_TRIM_SECONDS), -PHASE_TRIM_MAX, PHASE_TRIM_MAX);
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
    this.updateMaster();
    this.updateSync();
    this.updateFaderStart();
    const bpm = this.beatFxBpm();
    if (bpm === UNMEASURED) this.mixer.beatFx.setUnmeasured();
    else if (bpm !== null) this.mixer.setBpm(bpm);
    return dt;
  }

  /**
   * Fader start / crossfader start (extra, not in either manual; owner request; off by
   * default). Per mixer channel, whichever deck is patched to it (M6 patch aware):
   * - FADER START: the channel fader leaving 0 plays the deck from its cue point; the
   *   fader reaching 0 again returns a playing deck to its cue point and pauses (back cue).
   * - CROSSFADER START: the same for a channel assigned A or B when the crossfader opens
   *   or fully closes that side (THRU channels are not affected).
   * The first call only records the positions, so turning the option on does not fire.
   */
  updateFaderStart() {
    const mixer = this.mixer;
    if (!this.faderStartPrev) this.faderStartPrev = [];
    mixer.channels.forEach((channel, index) => {
      const faderOpen = channel.fader > 0;
      const xfOpen = channel.crossfaderAssign === 'THRU' ? null : mixer.gainForChannel(index) > 0;
      const prev = this.faderStartPrev[index];
      this.faderStartPrev[index] = { faderOpen, xfOpen };
      if (!prev) return;
      let open = null;
      if (mixer.faderStart && prev.faderOpen !== faderOpen) open = faderOpen;
      if (mixer.crossfaderStart && xfOpen !== null && prev.xfOpen !== null && prev.xfOpen !== xfOpen) open = xfOpen;
      if (open === null) return;
      // With both on, the deck only starts once both paths are open.
      if (open && mixer.faderStart && !faderOpen) return;
      if (open && mixer.crossfaderStart && xfOpen === false) return;
      const deck = this.decks.find((d) => d.mixerChannel === index && d.loaded);
      if (!deck || deck.locked) return;
      if (open) {
        if (deck.playing) return;
        deck.seek(deck.cuePoint);
        deck.play();
        this.lastFaderStart = { deck: deck.id, channel: index + 1, action: 'start' };
      } else if (deck.playing) {
        deck.seek(deck.cuePoint);
        deck.pause();
        deck.seek(deck.cuePoint);
        this.lastFaderStart = { deck: deck.id, channel: index + 1, action: 'back-cue' };
      }
    });
  }

  /**
   * The tempo Beat FX AUTO measures (DJM-A9 p48 item 7, p49, p51): the input sound of the
   * path CH SELECT picked. CH1-CH4 hear the deck patched to that channel (M6 patch aware);
   * CF.A/CF.B hear the playing decks on the channels assigned to that crossfader side
   * (loudest first); MASTER hears the master mix, i.e. the loudest playing deck that is
   * actually reaching the master. The deck's current playing tempo is used (grid BPM x
   * TEMPO, so a pitched or synced deck reads true). A path with no playing deck has no
   * sound to measure, so the result is UNMEASURED and the readout blinks (p49).
   * MIC returns null: the browser mic's tempo is not analysed, the last value is kept.
   */
  beatFxBpm() {
    const mixer = this.mixer;
    const select = mixer.beatFx.channel;
    if (select === 'MIC') return null;
    const deckOn = (index) => this.decks.find((deck) => deck.mixerChannel === index && deck.loaded) || null;
    const sounding = (deck) => deck && deck.playing && Number.isFinite(deck.bpm) && deck.bpm > 0;
    const match = /^CH([1-4])$/.exec(select);
    if (match) {
      const deck = deckOn(Number(match[1]) - 1);
      return sounding(deck) ? deck.bpm : UNMEASURED;
    }
    const side = select === 'CF.A' ? 'A' : select === 'CF.B' ? 'B' : null;
    let best = null;
    let loudest = -1;
    mixer.channels.forEach((channel, index) => {
      if (side && channel.crossfaderAssign !== side) return;
      const deck = deckOn(index);
      if (!sounding(deck)) return;
      // CF.A/CF.B tap the channel ahead of its fader; MASTER only hears what reaches the mix.
      const level = mixer.channelLevel(index);
      if (!side && level <= 0) return;
      if (level > loudest) { loudest = level; best = deck; }
    });
    return best ? best.bpm : UNMEASURED;
  }

  /**
   * The deck the MULTI I/O send carries (DJM-A9 p44 SEND CH): what the EFX-1000's AUTO
   * counter hears (EFX-1000 p20). A channel position is that channel's deck; CF.A/CF.B
   * and MASTER the loudest playing deck among those sent. Null when nothing plays.
   */
  multiIoDeck() {
    const mixer = this.mixer; const select = mixer.insert.sendChannel;
    const deckOn = (index) => this.decks.find((deck) => deck.mixerChannel === index && deck.loaded) || null;
    const sounding = (deck) => deck && deck.playing && Number.isFinite(deck.bpm) && deck.bpm > 0;
    const match = /^CH([1-4])$/.exec(select);
    if (match) { const deck = deckOn(Number(match[1]) - 1); return sounding(deck) ? deck : null; }
    let best = null; let loudest = -1;
    mixer.channels.forEach((channel, index) => {
      if (mixer.insertSendGain(index) <= 0 && !(select === 'MASTER' || channel.crossfaderAssign === select.slice(3))) return;
      const deck = deckOn(index); if (!sounding(deck)) return;
      const level = mixer.channelLevel(index);
      if (level > loudest) { loudest = level; best = deck; }
    });
    return best;
  }

  state() {
    return {
      master: this.masterDeckId,
      decks: this.decks.map((deck) => deck.state()),
      mixer: this.mixer.toJSON(),
    };
  }
}
