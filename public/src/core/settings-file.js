// Copyright (c) 2026 M3DS AI. All rights reserved. See LICENSE.
/**
 * MY SETTINGS as a file (browser extra standing in for the storage device).
 *
 * The DJM-A9 saves MY SETTINGS to a storage device and calls them back from one
 * (manual p79, p85-86); the CDJ-3000 does the same with its own MY SETTINGS (p.81-82).
 * A page has no storage device, so SAVE TO FILE downloads one JSON file holding the
 * mixer's MY SETTINGS menu, the stored Beat FX setting (beat + FX FREQUENCY per effect,
 * p79) and each deck's MY SETTINGS, and LOAD FROM FILE reads such a file back. The
 * browser-storage SAVE/LOAD items stay as they were.
 *
 * Every value is re-snapped through the owning model's value lists on load, and a file
 * that is not one of ours is refused as a whole with a message saying why.
 */
import { settingsItem, isValueItem } from './settings.js';
import { BEAT_FX_DEFAULT_BEATS, FX_FREQUENCY_BANDS } from './fx.js';

export const SETTINGS_FILE_FORMAT = 'm3dsai-cdj3000-my-settings';
export const SETTINGS_FILE_VERSION = 1;
export const SETTINGS_FILE_MAX_BYTES = 256 * 1024;

const isPlainObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

/** Build the file contents from the live rig. `decks` is [{ id, deck, panel }]. */
export function buildSettingsFile({ settings, beatFx, decks = [], now = new Date() }) {
  if (settings && typeof settings.syncFrom === 'function') settings.syncFrom();
  const file = {
    format: SETTINGS_FILE_FORMAT,
    version: SETTINGS_FILE_VERSION,
    savedAt: now.toISOString(),
    mixer: {
      mySettings: settings ? settings.snapshot('MY SETTINGS') : {},
      beatFxSetting: beatFx ? (beatFx.storedSetting || null) : null,
    },
    decks: {},
  };
  for (const { id, deck, panel } of decks) {
    if (!deck || typeof deck.settingsSnapshot !== 'function') continue;
    const display = panel && typeof panel.savedDisplaySettings === 'function' ? panel.savedDisplaySettings() : undefined;
    file.decks[id] = { ...deck.settingsSnapshot(), ...(display ? { display } : {}) };
  }
  return file;
}

export function settingsFileName(now = new Date()) {
  const pad = (n) => String(n).padStart(2, '0');
  return `cdj3000-my-settings-${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}.json`;
}

function validBeatFxSetting(value) {
  if (value === null || value === undefined) return { ok: true, value: null };
  if (!isPlainObject(value) || !isPlainObject(value.beats) || !isPlainObject(value.bands)) return { ok: false };
  const beats = {};
  for (const [type, beat] of Object.entries(value.beats)) {
    if (!(type in BEAT_FX_DEFAULT_BEATS)) return { ok: false };
    if (typeof beat !== 'number' || !Number.isFinite(beat) || beat <= 0 || beat > 1000) return { ok: false };
    beats[type] = beat;
  }
  const bands = {};
  const known = FX_FREQUENCY_BANDS.map((band) => band.toLowerCase());
  for (const [band, on] of Object.entries(value.bands)) {
    if (!known.includes(band) || typeof on !== 'boolean') return { ok: false };
    bands[band] = on;
  }
  return { ok: true, value: { beats: { ...BEAT_FX_DEFAULT_BEATS, ...beats }, bands } };
}

/**
 * Parse and validate file text. Returns { ok: true, data } or { ok: false, error }.
 * Unknown mixer keys or a wrong shape refuse the whole file, so nothing half-loads.
 */
export function parseSettingsFile(text) {
  const fail = (error) => ({ ok: false, error });
  if (typeof text !== 'string' || !text.trim()) return fail('FILE IS EMPTY');
  if (text.length > SETTINGS_FILE_MAX_BYTES) return fail('FILE IS TOO LARGE FOR A MY SETTINGS FILE');
  let data;
  try { data = JSON.parse(text); } catch { return fail('NOT A MY SETTINGS FILE (not valid JSON)'); }
  if (!isPlainObject(data) || data.format !== SETTINGS_FILE_FORMAT) return fail('NOT A MY SETTINGS FILE (unknown format)');
  if (data.version !== SETTINGS_FILE_VERSION) return fail(`UNSUPPORTED MY SETTINGS FILE VERSION (${String(data.version)})`);
  if (!isPlainObject(data.mixer) || !isPlainObject(data.mixer.mySettings)) return fail('MY SETTINGS FILE IS DAMAGED (mixer section missing)');
  for (const key of Object.keys(data.mixer.mySettings)) {
    const item = settingsItem(key);
    if (!item || item.menu !== 'MY SETTINGS' || !isValueItem(item)) return fail(`MY SETTINGS FILE IS DAMAGED (unknown item ${key.slice(0, 40)})`);
  }
  const fxSetting = validBeatFxSetting(data.mixer.beatFxSetting);
  if (!fxSetting.ok) return fail('MY SETTINGS FILE IS DAMAGED (Beat FX setting)');
  const decks = {};
  if (data.decks !== undefined) {
    if (!isPlainObject(data.decks)) return fail('MY SETTINGS FILE IS DAMAGED (deck section)');
    for (const [id, snapshot] of Object.entries(data.decks)) {
      if (!/^[A-D]$/.test(id) || !isPlainObject(snapshot)) return fail('MY SETTINGS FILE IS DAMAGED (deck section)');
      decks[id] = snapshot;
    }
  }
  return { ok: true, data: { mixer: { mySettings: data.mixer.mySettings, beatFxSetting: fxSetting.value }, decks, savedAt: data.savedAt } };
}

/**
 * Apply a parsed file. The mixer's values go through applySnapshot/applyTo (which snap
 * them onto their lists and keep HEADPHONES MONO SPLIT NONE's rule, p79); the stored Beat
 * FX setting becomes the stored one and is loaded; a deck that is playing refuses its part
 * (CDJ p.82 "You cannot load the settings while a track is playing").
 */
export function applySettingsFile(data, { settings, beatFx, decks = [] }) {
  const report = { mixer: false, beatFx: false, decks: {}, skipped: [] };
  if (settings) {
    settings.applySnapshot(data.mixer.mySettings);
    settings.applyTo();
    report.mixer = true;
  }
  if (beatFx && data.mixer.beatFxSetting) {
    beatFx.storedSetting = { beats: { ...data.mixer.beatFxSetting.beats }, bands: { ...beatFx.frequencyBands, ...data.mixer.beatFxSetting.bands } };
    beatFx.loadSetting();
    report.beatFx = true;
  }
  for (const { id, deck, panel } of decks) {
    const snapshot = data.decks[id];
    if (!snapshot || !deck) continue;
    if (deck.playing) { report.skipped.push(id); continue; }
    deck.applySettings(snapshot);
    if (panel && typeof panel.applyDisplaySettings === 'function' && snapshot.display) panel.applyDisplaySettings(snapshot.display);
    report.decks[id] = true;
  }
  return report;
}

export function describeLoad(report) {
  const parts = ['MY SETTINGS FILE LOADED'];
  const loaded = Object.keys(report.decks);
  if (loaded.length) parts.push(`decks ${loaded.join('/')}`);
  if (report.beatFx) parts.push('Beat FX setting');
  if (report.skipped.length) parts.push(`deck ${report.skipped.join('/')} skipped: NOT AVAILABLE DURING PLAYBACK (CDJ p.82)`);
  return parts.join(' · ');
}
