// Copyright (c) 2026 M3DS AI. All rights reserved. See LICENSE.
import { parseRekordboxXml, flattenPlaylists, matchFiles, mediaEntryFor, applyToDeck, captureFromDeck, exportRekordboxXml } from '../core/rekordbox.js';
import * as audioLibrary from '../audio/library.js';
const isAudioName = (name, type) => audioLibrary.isSupportedAudioFile(name, type);
import { libraryFromExport } from '../core/usb-export.js';

/**
 * Browser side of the rekordbox import: the pickers, IndexedDB, and handing the
 * collection to the decks' browse lists. Audio never leaves the machine — the
 * folder's files (or their handles) are only read when a track is loaded.
 *
 * Folder access: Chrome/Edge use the File System Access API (showDirectoryPicker),
 * whose handle can be stored and re-opened after a reload with one permission prompt.
 * Safari and Firefox fall back to <input webkitdirectory>; those File objects cannot
 * be stored, so after a reload the folder is picked again (the library itself stays).
 */

const DB_NAME = 'cdj-rekordbox';
const STORE = 'kv';

function idb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
async function idbGet(key) {
  const db = await idb();
  return new Promise((resolve, reject) => {
    const req = db.transaction(STORE).objectStore(STORE).get(key);
    req.onsuccess = () => resolve(req.result ?? null);
    req.onerror = () => reject(req.error);
  });
}
async function idbSet(key, value) {
  const db = await idb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).put(value, key);
    tx.oncomplete = () => resolve(true);
    tx.onerror = () => reject(tx.error);
  });
}

export class RekordboxImport {
  constructor({ rig, fileSources, fileKey, setStatus }) {
    this.rig = rig;
    this.fileSources = fileSources;
    this.fileKey = fileKey;
    this.setStatus = setStatus || (() => {});
    this.library = null;
    this.tracksById = new Map();
    this.files = new Map(); // trackId → File or FileSystemFileHandle
    this.dirHandle = null;
  }

  get trackCount() { return this.library ? this.library.tracks.length : 0; }
  get matchedCount() { return this.files.size; }

  track(id) { return this.tracksById.get(String(id)) || null; }

  /** Read a rekordbox XML file, keep it in IndexedDB and list it on both decks. */
  async importXml(file) {
    const text = await file.text();
    const library = parseRekordboxXml(text);
    this.setLibrary(library);
    try { await idbSet('library', library); } catch { /* kept for this session */ }
    return library;
  }

  setLibrary(library) {
    this.library = library;
    this.tracksById = new Map(library.tracks.map((t) => [t.id, t]));
    this.files = new Map();
    this.populateDecks();
  }

  /** Every deck's media list gets the collection and its playlists (folder path in the name). */
  populateDecks() {
    if (!this.library) return;
    const playlists = flattenPlaylists(this.library.tree);
    for (const deck of this.rig.decks) {
      const media = deck.media;
      media.restoring = true;
      // Drop a previous import, keep the deck's own files and demos.
      for (const entry of media.entries.filter((e) => e.rb)) media.removeById(entry.id);
      media.playlists = media.playlists.filter((p) => !p.rb);
      const idFor = new Map();
      try {
        for (const track of this.library.tracks) {
          const entry = media.push(mediaEntryFor(track));
          if (entry) idFor.set(track.id, entry.id);
        }
        for (const list of playlists) {
          media.playlists.push({
            id: `rb-playlist-${media.playlistCounter++}`,
            name: list.name,
            path: list.path,
            rb: true,
            entryIds: list.trackIds.map((id) => idFor.get(id)).filter(Boolean),
          });
        }
      } finally {
        media.restoring = false;
      }
    }
  }

  /**
   * R2: a rekordbox USB/SD export. `entries` is a list of `{ path, name, size, file|handle }`
   * relative to the device root ("PIONEER/rekordbox/export.pdb", "Contents/…"). The
   * database and the analysis files are read here, in the browser; nothing is uploaded.
   */
  async importExport(entries) {
    const byPath = new Map(entries.map((e) => [e.path.replace(/^\/+/, '').toLowerCase(), e]));
    const read = async (path) => {
      const e = byPath.get(String(path).replace(/^\/+/, '').toLowerCase());
      if (!e) return null;
      const file = e.file || (e.handle && await e.handle.getFile());
      return file ? new Uint8Array(await file.arrayBuffer()) : null;
    };
    const pdb = await read('PIONEER/rekordbox/export.pdb');
    if (!pdb) throw new Error('No PIONEER/rekordbox/export.pdb on this device');
    const library = await libraryFromExport(pdb, read);
    this.setLibrary(library);
    try { await idbSet('library', library); } catch { /* kept for this session */ }
    this.useFiles(entries.filter((e) => isAudioName(e.name, '')));
    return library;
  }

  /** Chrome/Edge: pick the USB/SD root with showDirectoryPicker. */
  async pickExport() {
    if (typeof window.showDirectoryPicker !== 'function') return null;
    const root = await window.showDirectoryPicker({ id: 'cdj-usb', mode: 'read' });
    const list = [];
    const walk = async (dir, prefix, depth) => {
      if (depth > 8) return;
      for await (const [name, handle] of dir.entries()) {
        if (handle.kind === 'directory') await walk(handle, `${prefix}${name}/`, depth + 1);
        else list.push({ path: `${prefix}${name}`, name, handle });
      }
    };
    await walk(root, '', 0);
    this.dirHandle = root;
    try { await idbSet('dir', root); } catch { /* this session only */ }
    return this.importExport(list);
  }

  /** Safari/Firefox: the files of an <input webkitdirectory> on the device root. */
  importExportFileList(fileList) {
    const list = [...fileList].map((f) => ({ path: (f.webkitRelativePath || f.name).split('/').slice(1).join('/') || f.name, name: f.name, size: f.size, file: f }));
    return this.importExport(list);
  }

  /** Restore the library (and the folder handle, Chrome) saved by a previous visit. */
  async restore() {
    let library = null;
    try { library = await idbGet('library'); } catch { library = null; }
    if (!library || !Array.isArray(library.tracks)) return false;
    this.setLibrary(library);
    try { this.dirHandle = await idbGet('dir'); } catch { this.dirHandle = null; }
    return true;
  }

  /** Re-open the stored folder handle; needs a user gesture for the permission prompt. */
  async reconnectFolder() {
    if (!this.dirHandle) return false;
    let state = await this.dirHandle.queryPermission?.({ mode: 'read' });
    if (state !== 'granted') state = await this.dirHandle.requestPermission?.({ mode: 'read' });
    if (state !== 'granted') return false;
    await this.scanHandle(this.dirHandle);
    return true;
  }

  /** Chrome/Edge: pick the music folder with showDirectoryPicker. */
  async pickFolder() {
    if (typeof window.showDirectoryPicker !== 'function') return null;
    const handle = await window.showDirectoryPicker({ id: 'cdj-music', mode: 'read' });
    this.dirHandle = handle;
    try { await idbSet('dir', handle); } catch { /* handle kept for this session */ }
    await this.scanHandle(handle);
    return handle;
  }

  async scanHandle(root) {
    const list = [];
    const walk = async (dir, prefix) => {
      for await (const [name, handle] of dir.entries()) {
        if (handle.kind === 'directory') await walk(handle, `${prefix}${name}/`);
        else if (isAudioName(name, '')) {
          let size = null;
          try { size = (await handle.getFile()).size; } catch { size = null; }
          list.push({ path: `${prefix}${name}`, name, size, handle });
        }
      }
    };
    await walk(root, '');
    return this.useFiles(list);
  }

  /** Safari/Firefox: the files of an <input webkitdirectory>. */
  useFileList(fileList) {
    const list = [...fileList]
      .filter((f) => isAudioName(f.name, f.type))
      .map((f) => ({ path: (f.webkitRelativePath || f.name).split('/').slice(1).join('/') || f.name, name: f.name, size: f.size, file: f }));
    return this.useFiles(list);
  }

  useFiles(list) {
    if (!this.library) return 0;
    const matches = matchFiles(this.library.tracks, list);
    this.files = new Map([...matches].map(([id, f]) => [id, f.file || f.handle]));
    return this.files.size;
  }

  /** The audio for a listed rekordbox row, or null when its file was not found in the folder. */
  async fileFor(entry) {
    const source = entry && entry.rb ? this.files.get(entry.rb) : null;
    if (!source) return null;
    return typeof source.getFile === 'function' ? source.getFile() : source;
  }

  /** After the audio is loaded: the rekordbox grid and cues replace the analysed ones. */
  apply(deck, entry) {
    this.capture(deck);
    const track = entry && entry.rb ? this.track(entry.rb) : null;
    deck.rbTrackId = track ? track.id : null;
    return track ? applyToDeck(deck, track) : false;
  }

  /** Keep the cue edits made on a deck holding a rekordbox track (R3). */
  capture(deck) {
    const track = deck && deck.rbTrackId ? this.track(deck.rbTrackId) : null;
    if (!track || !deck.track) return false;
    captureFromDeck(track, deck);
    return true;
  }

  /** The library, with the decks' cue edits, as rekordbox XML (File > Import in rekordbox). */
  async exportXml(decks = []) {
    if (!this.library) return null;
    for (const deck of decks) this.capture(deck);
    try { await idbSet('library', this.library); } catch { /* exported anyway */ }
    return exportRekordboxXml(this.library);
  }
}
