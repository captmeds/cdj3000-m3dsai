// Portions (c) Dinkum, MIT, see THIRD-PARTY-NOTICES.md. Other parts Copyright (c) 2026 M3DS AI. All rights reserved. See LICENSE.
/**
 * CueBank — HOT CUE A–H plus the saved cue/loop point list.
 *
 * CDJ-3000 rules modelled here (manual p.52–53, p.57–60, p.85):
 *  - Eight Hot Cues A–H, one per button. A slot with no cue stores the current
 *    position when its button is pressed; pressing a set button starts playback
 *    from it. A slot cannot be overwritten: delete it first.
 *  - A slot set during loop playback holds the loop instead of a cue point, and
 *    pressing it starts loop playback.
 *  - DELETE (CALL/DELETE + the button) removes a slot; CALL/DELETE alone puts the
 *    buttons that hold something into call-up mode.
 *  - MEMORY saves the current cue point or loop into one list of at most ten saved
 *    points per track; CUE/LOOP CALL steps through it and DELETE removes the entry.
 *  - Button lighting follows [HOT CUE COLOR]: a cue point is green (or the fixed
 *    button colour when the setting is ON), a loop is orange, an empty slot dark.
 *  - A Hot Cue Bank is a set of Hot Cues prepared in rekordbox: choosing one assigns its
 *    Hot Cues to the eight buttons, and banks "cannot be edited via the unit" (p.42).
 *  - The banks live in a store of their own (`HotCueBankStore`) over the `{ read, write }`
 *    shape the rest of the repo persists through, because the unit reads banks and never
 *    writes them: the category lists them, one is loaded onto the buttons, and the save
 *    and delete belong to the library side the manual sends to rekordbox (p.42).
 *  - The bank serialises — the eight slots, the saved point list and the button colour
 *    setting — so a store can keep a track's Hot Cues and a load can call them back up
 *    (HOT CUE AUTO LOAD, p.59).
 */
export const HOT_CUE_SLOTS = 8;
/** The pads' own colours, A to H, as the unit prints them under each letter and lights
 *  them with [HOT CUE COLOR] ON (references/cdj-3000-top.webp; manual p.58). */
export const HOT_CUE_COLORS = [
  '#f0414f', // A red
  '#3ee0e0', // B cyan
  '#c8ef28', // C lime
  '#b58cf0', // D violet
  '#4bd93a', // E green
  '#f5a623', // F orange
  '#1f8fe0', // G blue
  '#f2e03a', // H yellow
];
export const HOT_CUE_COLOR_SETTINGS = ['OFF', 'ON'];
export const HOT_CUE_LIGHT = { cue: '#00e07a', loop: '#ffa000' };
export const MEMORY_CUE_LIMIT = 10;

/**
 * The key a Hot Cue Bank store keeps the banks under, in the `{ read(key), write(key,
 * value) }` shape the media list's library and the deck's Hot Cue store both use. The
 * banks are the library's own — rekordbox writes them and the unit reads them (manual
 * p.42) — so they have a key of their own rather than riding on a track's Hot Cues.
 */
export const HOT_CUE_BANK_STORE_KEY = 'hotCueBanks';

/**
 * A store over a map: `{ read(key), write(key, value) }`. This is what a bank store keeps
 * its banks in until it is handed something else, so the model stays free of the DOM and
 * the tests can drive it. The shape is the repo's own (src/core/media.js `memoryStore`),
 * written again here rather than imported so this module stays standalone: the media list
 * is what lists the banks, so a dependency the other way would be a cycle.
 */
export function memoryBankStore(initial = {}) {
  const held = new Map(Object.entries(initial));
  return {
    read(key) {
      return held.has(key) ? held.get(key) : null;
    },
    write(key, value) {
      held.set(key, value);
      return value;
    },
  };
}

/**
 * HotCueBankStore — the [HOT CUE BANK] category (manual p.42).
 *
 * A Hot Cue Bank is a set of Hot Cues prepared in rekordbox, one cue point, one loop or
 * nothing per [HOT CUE] button, and choosing one "sets Hot Cues registered in the selected
 * Hot Cue Bank to the [HOT CUE] (A to H) buttons on the unit" (p.42). What the manual
 * prints is all this model claims:
 *
 *  - The category shows the bank list and a bank shows its Hot Cues (p.42 steps 2 and 3),
 *    which is `list` and `load`.
 *  - Loading one puts its Hot Cues on the eight buttons and nothing else — the saved cue
 *    and loop points and the button colour setting are the track's and the unit's, not the
 *    bank's — which is `applyTo` over `CueBank.applyBank` (p.42 step 4).
 *  - "Hot Cue Banks cannot be edited via the unit. You will need to use rekordbox for
 *    editing" (p.42), so `save` and `delete` are the library side of the store and not a
 *    button on the unit: nothing here is reachable from the deck's panel. What a delete
 *    does to the buttons the unit is holding is not printed either, so it leaves them
 *    alone; `CueBank.releaseBank` is how the assignment is dropped when a caller decides
 *    the buttons no longer hold that bank.
 *  - The manual prints no count of banks — not for a track and not for a device — and no
 *    ordering for the list, so the store imposes no bound and keeps the banks in the order
 *    they were saved. That is marked here as unsourced rather than guessed at: a device
 *    with two hundred banks lists two hundred banks.
 */
export class HotCueBankStore {
  constructor(store = null) {
    this.store = memoryBankStore();
    /** The banks, in the order they were saved. */
    this.banks = [];
    this.restoring = false;
    // A store handed in is read at once; with none, the banks live in memory for the session.
    if (store) this.setStore(store);
  }

  /**
   * The store the banks are kept in. A caller that hands in something which is not a store
   * changes nothing, `null` puts the in-memory one back, and setting a store is the moment
   * the banks come back out of it — a store with nothing in it leaves the banks already in
   * memory alone, like the library (src/core/media.js `setStore`).
   */
  setStore(store = null) {
    if (store === null || store === undefined) {
      this.store = memoryBankStore();
      return this.store;
    }
    if (typeof store.read !== 'function' || typeof store.write !== 'function') return this.store;
    this.store = store;
    this.loadBanks(this.readBanks());
    return this.store;
  }

  /** What the store holds for the banks, or null — including when the store itself throws. */
  readBanks() {
    try {
      return this.store.read(HOT_CUE_BANK_STORE_KEY) || null;
    } catch {
      // A store that cannot be read is a store with nothing in it: the banks go on.
      return null;
    }
  }

  /** Write the banks through the store. A store that throws is caught: what is lost is what was remembered. */
  saveBanks() {
    if (this.restoring) return false;
    try {
      this.store.write(HOT_CUE_BANK_STORE_KEY, { banks: this.banks.map((bank) => bankShape(bank)) });
      return true;
    } catch {
      return false;
    }
  }

  /** The bank list the category shows (manual p.42 step 2), in the order the banks were saved. */
  list() {
    return this.banks.map((bank) => bankShape(bank));
  }

  /** One bank as the category shows it (manual p.42 step 3), or null when the store holds none with that id. */
  load(id) {
    const bank = this.banks.find((held) => held.id === id);
    return bank ? bankShape(bank) : null;
  }

  /**
   * Put a bank in the store. A bank is named by its id — a bank nothing can name is not a
   * bank the category can list or load, so one without an id is refused (null) — and the
   * cues are held as the model's own slots: a cue point, a loop or nothing, at most the
   * eight [HOT CUE] buttons (p.42). Saving an id the store already holds replaces that
   * bank in place, which is what an edit in rekordbox amounts to (p.42).
   */
  save(bank) {
    const stored = bankShape(bank);
    if (!stored) return null;
    const at = this.banks.findIndex((held) => held.id === stored.id);
    if (at < 0) this.banks.push(stored);
    else this.banks[at] = stored;
    this.saveBanks();
    return bankShape(stored);
  }

  /**
   * Drop a bank from the store, returning the bank it dropped or null. The manual sends
   * editing to rekordbox (p.42) and prints nothing about a delete on the unit, so this is
   * the library side: the buttons the unit is holding are not touched.
   */
  delete(id) {
    const at = this.banks.findIndex((held) => held.id === id);
    if (at < 0) return null;
    const [dropped] = this.banks.splice(at, 1);
    this.saveBanks();
    return bankShape(dropped);
  }

  /**
   * Step 4 of p.42: the chosen bank's Hot Cues go to the [HOT CUE] (A to H) buttons, which
   * is what makes `CueBank.bankId` name the bank the buttons are holding. A bank the store
   * does not hold fills nothing.
   */
  applyTo(cueBank, id) {
    const bank = this.load(id);
    if (!bank || !cueBank || typeof cueBank.applyBank !== 'function') return 0;
    return cueBank.applyBank(bank);
  }

  /**
   * Take the banks back from what the store handed over. Only what the model holds comes
   * back: a bank with no id cannot be named and is dropped, a cue that is not a cue point
   * or a loop is dropped, and the slots stop at the eight buttons. A second bank under an
   * id already taken is skipped — the manual prints nothing about two banks sharing a name,
   * and the category can only load one of them (marked unsourced).
   */
  loadBanks(state) {
    if (!state || typeof state !== 'object') return 0;
    this.restoring = true;
    try {
      this.banks = [];
      for (const held of Array.isArray(state.banks) ? state.banks : []) {
        const bank = bankShape(held);
        if (!bank || this.banks.some((kept) => kept.id === bank.id)) continue;
        this.banks.push(bank);
      }
    } finally {
      this.restoring = false;
    }
    return this.banks.length;
  }
}

/** A bank as the model holds it: an id, a name and one slot per [HOT CUE] button, or null. */
function bankShape(bank) {
  const id = bank && typeof bank.id === 'string' && bank.id ? bank.id : null;
  if (!id) return null;
  const cues = Array.isArray(bank.cues) ? bank.cues : [];
  const slots = [];
  for (let index = 0; index < HOT_CUE_SLOTS; index += 1) slots.push(copySlot(cues[index]));
  return { id, name: typeof bank.name === 'string' && bank.name ? bank.name : null, cues: slots };
}

export class CueBank {
  constructor(slots = HOT_CUE_SLOTS) {
    this.values = new Array(slots).fill(null);
    this.memory = [];
    this.active = -1;
    this.colorSetting = 'OFF';
    this.callMode = false;
    /** The Hot Cue Bank the slots were assigned from, if any (manual p.42). */
    this.bankId = null;
    this.bankName = null;
  }

  isLoop(index) {
    const value = this.values[index];
    return Boolean(value && typeof value === 'object');
  }

  /** The position a slot holds: a cue point, or a loop's entry. */
  at(index) {
    const value = this.values[index];
    if (value === null || value === undefined) return null;
    return typeof value === 'object' ? value.in : value;
  }

  set(index, seconds) {
    this.values[index] = seconds;
    this.active = index;
    return seconds;
  }

  setLoop(index, loop) {
    this.values[index] = { in: loop.in, out: loop.out };
    this.active = index;
    return this.values[index];
  }

  recall(index) {
    const value = this.values[index];
    if (value === null) return null;
    this.active = index;
    return value;
  }

  /** Hardware behaviour: unset slot stores the position or loop, set slot recalls it. */
  toggle(index, seconds, loop = null) {
    if (this.values[index] === null) {
      return loop ? { action: 'set-loop', loop: this.setLoop(index, loop) } : { action: 'set', seconds: this.set(index, seconds) };
    }
    const value = this.recall(index);
    return typeof value === 'object' ? { action: 'recall-loop', loop: value } : { action: 'recall', seconds: value };
  }

  clear(index) {
    const existed = this.values[index] !== null;
    this.values[index] = null;
    if (this.active === index) this.active = -1;
    return existed;
  }

  clearAll() {
    this.values.fill(null);
    this.colors = null;
    this.names = null;
    this.active = -1;
    this.callMode = false;
    // The buttons clear when the track does, so the bank assignment goes with them.
    this.bankId = null;
    this.bankName = null;
  }

  /**
   * Drop the saved cue and loop points. MEMORY saves a point "to the track" (manual
   * p.52), so the list belongs to the track that is loaded and a load clears it —
   * separately from `clearAll`, which is the buttons and leaves the saved points alone.
   */
  clearMemory() {
    const removed = this.memory.length;
    this.memory = [];
    return removed;
  }

  /** CALL/DELETE alone: the buttons that hold something blink until one is pressed. */
  beginCall() {
    this.callMode = this.values.some((value) => value !== null);
    return this.callMode;
  }

  endCall() {
    const was = this.callMode;
    this.callMode = false;
    return was;
  }

  /** Button light for the current [HOT CUE COLOR] setting; null is an unlit button. */
  lightFor(index) {
    if (this.values[index] === null) return null;
    if (this.colorSetting === 'ON') return this.isLoop(index) ? HOT_CUE_LIGHT.loop : this.colorFor(index);
    return this.isLoop(index) ? HOT_CUE_LIGHT.loop : HOT_CUE_LIGHT.cue;
  }

  /**
   * A slot's colour: the one rekordbox gave it (manual p.58, "You can change the colors
   * using rekordbox"), else the unit's fixed colour for that button.
   */
  colorFor(index) {
    return (this.colors && this.colors[index]) || HOT_CUE_COLORS[index];
  }

  /** The name rekordbox gave a Hot Cue (its comment), or ''. */
  nameFor(index) {
    return (this.names && this.names[index]) || '';
  }

  setColorSetting(setting) {
    if (HOT_CUE_COLOR_SETTINGS.includes(setting)) this.colorSetting = setting;
    return this.colorSetting;
  }

  /** Save the current cue point. Duplicates and a full list are rejected. */
  saveMemory(seconds) {
    return this.saveEntry({ at: seconds, loop: null });
  }

  /** MEMORY pressed during loop playback saves the loop (manual p.57). */
  saveMemoryLoop(loop) {
    if (!loop) return false;
    return this.saveEntry({ at: loop.in, loop: { in: loop.in, out: loop.out } });
  }

  saveEntry(entry) {
    if (this.memory.some((saved) => Math.abs(saved.at - entry.at) < 1e-3)) return false;
    if (this.memory.length >= MEMORY_CUE_LIMIT) return false;
    this.memory.push(entry);
    this.memory.sort((a, b) => a.at - b.at);
    return true;
  }

  /** CUE/LOOP CALL: the next or previous saved point, cue or loop. */
  callMemory(seconds, direction = 1) {
    if (this.memory.length === 0) return null;
    const forward = direction >= 0;
    const candidates = this.memory.filter((entry) => (forward ? entry.at > seconds + 1e-3 : entry.at < seconds - 1e-3));
    if (candidates.length === 0) return null;
    return forward ? candidates[0] : candidates[candidates.length - 1];
  }

  deleteMemory(index) {
    if (index < 0 || index >= this.memory.length) return false;
    this.memory.splice(index, 1);
    return true;
  }

  toJSON() {
    return this.snapshot();
  }

  // ------------------------------------------------------------ hot cue bank

  /**
   * HOT CUE BANK (manual p.42): a bank is a set of Hot Cues prepared in rekordbox and
   * held by the library — "[HOT CUE BANK] in the category" shows the bank list, and
   * choosing one "sets Hot Cues registered in the selected Hot Cue Bank to the [HOT
   * CUE] (A to H) buttons on the unit". The manual prints no list of banks and no
   * limits for them, so a bank is whatever the caller brings: `{ id, name, cues }`,
   * with a cue point, a loop or an empty slot per button. Nothing here writes a bank
   * back, which is the manual's "Hot Cue Banks cannot be edited via the unit".
   *
   * The bank the buttons came from is recorded in `bankId`/`bankName`, which is what the
   * deck publishes as `hotCueBank`: it is cleared whenever the buttons stop holding that
   * bank's cues — `clearAll` on a load, `restore` from a track's own store, or
   * `releaseBank` — so the name never outlives the assignment.
   */
  applyBank(bank) {
    if (!bank) return 0;
    const cues = Array.isArray(bank.cues) ? bank.cues : [];
    this.values = new Array(HOT_CUE_SLOTS).fill(null);
    let applied = 0;
    for (let index = 0; index < Math.min(cues.length, HOT_CUE_SLOTS); index += 1) {
      const slot = copySlot(cues[index]);
      if (slot === null) continue;
      this.values[index] = slot;
      applied += 1;
    }
    this.bankId = bank.id || null;
    this.bankName = bank.name || null;
    this.active = -1;
    this.callMode = false;
    return applied;
  }

  /**
   * Drop the bank assignment without touching the buttons: `bankId` says which bank the
   * slots were assigned from, so it is cleared the moment that stops being true. The manual
   * prints nothing about what deleting a bank does to the buttons the unit is holding
   * (p.42), so the cues stay where they are and only the name of the bank goes.
   */
  releaseBank() {
    const released = this.bankId;
    this.bankId = null;
    this.bankName = null;
    return released;
  }

  // ----------------------------------------------------------- serialisation

  /**
   * The bank as plain data: the eight slots, the saved point list and the button colour
   * setting. The deck's hot cue store keeps this per track, which is how a track's Hot
   * Cues and loops come back when it is loaded again (HOT CUE AUTO LOAD, manual p.59).
   */
  snapshot() {
    return {
      values: this.values.map((value) => (value && typeof value === 'object' ? { ...value } : value)),
      memory: this.memory.map((entry) => ({ at: entry.at, loop: entry.loop ? { ...entry.loop } : null })),
      colorSetting: this.colorSetting,
    };
  }

  /**
   * Restore a snapshot: the slots and the saved point list come back, because both
   * belong to the track. The colour setting is the unit's ([HOT CUE COLOR], manual
   * p.58) rather than the track's, so it is only taken when the caller asks for it.
   * Whatever the snapshot holds that is not a cue point or a loop is dropped, and a
   * restored bank is not in call-up mode. The bank assignment goes too: the buttons now
   * hold the snapshot, so `bankId` would be naming a bank they did not come from — the
   * snapshot is a track's own Hot Cues, and the manual prints nothing about a stored bank
   * being called up with them.
   */
  restore(snapshot, { colorSetting = false } = {}) {
    if (!snapshot) return 0;
    const values = Array.isArray(snapshot.values) ? snapshot.values : [];
    this.values = new Array(HOT_CUE_SLOTS).fill(null);
    let restored = 0;
    for (let index = 0; index < Math.min(values.length, HOT_CUE_SLOTS); index += 1) {
      const slot = copySlot(values[index]);
      if (slot === null) continue;
      this.values[index] = slot;
      restored += 1;
    }
    const memory = Array.isArray(snapshot.memory) ? snapshot.memory : [];
    this.memory = memory
      .filter((entry) => entry && Number.isFinite(entry.at))
      .map((entry) => ({ at: entry.at, loop: entry.loop ? copySlot(entry.loop) : null }))
      .sort((a, b) => a.at - b.at)
      .slice(0, MEMORY_CUE_LIMIT);
    if (colorSetting && HOT_CUE_COLOR_SETTINGS.includes(snapshot.colorSetting)) this.colorSetting = snapshot.colorSetting;
    this.active = -1;
    this.callMode = false;
    this.bankId = null;
    this.bankName = null;
    return restored;
  }
}

/** A slot value copied out of whatever a bank or a store gave back: a cue point, a loop, or nothing. */
function copySlot(value) {
  if (Number.isFinite(value)) return value;
  if (value && typeof value === 'object' && Number.isFinite(value.in) && Number.isFinite(value.out)) {
    return { in: value.in, out: value.out };
  }
  return null;
}
