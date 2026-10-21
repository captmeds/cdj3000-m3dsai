// Copyright (c) 2026 M3DS AI. All rights reserved. See LICENSE.
/**
 * Wallpaper picker (owner request, under HELP): M3DS AI (default), None, Deck Society, Astronaut DJ, Club
 * Crowd, or the user's own picture. An upload is downscaled in the browser and kept in
 * IndexedDB on this device only; it is never sent to the server. The choice and the
 * dim level are kept in localStorage; index.html applies a built-in before first paint.
 */
export const WALL_KEY = 'cdj:wallpaper';
export const WALL_DIM_KEY = 'cdj:wallpaperDim';
export const BUILT_INS = { m3dsai: 'M3DS AI', decksociety: 'Deck Society', astro: 'Astronaut DJ', crowd: 'Club Crowd' };
// Default for new users and anyone who never picked one; a saved choice is kept.
export const DEFAULT_WALL = 'm3dsai';

export function wallChoice(storage = globalThis.localStorage) {
  let v = null; try { v = storage.getItem(WALL_KEY); } catch { /* none */ }
  if (v === 'off') return 'none';
  return v === 'none' || v === 'own' || (v && BUILT_INS[v]) ? v : DEFAULT_WALL;
}
export function wallDim(storage = globalThis.localStorage) {
  let v = NaN; try { v = Number(storage.getItem(WALL_DIM_KEY)); } catch { /* none */ }
  return Number.isFinite(v) && v >= 0.3 && v <= 0.9 ? v : 0.66;
}
/** The CSS image for a built-in at a width that suits the screen. */
export function builtInImage(key, cssWidth, dpr = 1, cssHeight = 0) {
  if (key === 'm3dsai') return 'url("/brand/wallpaper/tile-m3dsai.svg")';
  let size;
  if (key === 'decksociety') size = cssHeight > cssWidth ? 'portrait' : cssWidth * dpr > 1920 ? 3840 : 1920;
  else size = cssWidth * dpr > 1400 ? 2560 : 1280;
  const base = `/brand/wallpaper/wall-${key}-${size}`;
  return `image-set(url("${base}.webp") type("image/webp"), url("${base}.jpg") type("image/jpeg"))`;
}

const DB = 'cdj-wallpaper'; const STORE = 'img';
function idb() {
  return new Promise((res, rej) => { const r = indexedDB.open(DB, 1); r.onupgradeneeded = () => r.result.createObjectStore(STORE); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
}
async function idbPut(blob) { const buf = await blob.arrayBuffer(); const db = await idb(); return new Promise((res, rej) => { const t = db.transaction(STORE, 'readwrite'); t.objectStore(STORE).put({ type: blob.type, data: buf }, 'own'); t.oncomplete = () => res(true); t.onerror = () => rej(t.error); }); }
async function idbGet() { const db = await idb(); return new Promise((res) => { const t = db.transaction(STORE, 'readonly'); const q = t.objectStore(STORE).get('own'); q.onsuccess = () => { const v = q.result; res(v && v.data ? new Blob([v.data], { type: v.type || 'image/jpeg' }) : null); }; q.onerror = () => res(null); }); }

/** Downscale a picked image to at most 2560 px wide, JPEG ~0.82, in the browser. */
export async function downscale(file, maxW = 2560) {
  let bmp;
  try { bmp = await createImageBitmap(file); } catch {
    const url = URL.createObjectURL(file); bmp = new Image(); bmp.src = url;
    await bmp.decode(); URL.revokeObjectURL(url);
  }
  const w = Math.min(maxW, bmp.width); const h = Math.round(bmp.height * (w / bmp.width));
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  c.getContext('2d').drawImage(bmp, 0, 0, w, h);
  return new Promise((res) => c.toBlob(res, 'image/jpeg', 0.82));
}

export function createWallpaper({ storage = globalThis.localStorage } = {}) {
  const root = document.documentElement;
  let ownUrl = null;
  const save = (k, v) => { try { storage.setItem(k, v); } catch { /* private mode */ } };
  async function apply(choice = wallChoice(storage)) {
    root.style.setProperty('--wall-dim', String(wallDim(storage)));
    root.classList.toggle('wallpaper-m3dsai', choice === 'm3dsai');
    root.classList.toggle('wallpaper-ds', choice === 'decksociety');
    if (choice === 'none') { root.classList.add('wallpaper-off'); return choice; }
    if (choice === 'own') {
      const blob = await idbGet().catch(() => null);
      if (!blob) return apply(DEFAULT_WALL);
      if (ownUrl) URL.revokeObjectURL(ownUrl); ownUrl = URL.createObjectURL(blob);
      root.style.setProperty('--wall-img', `url("${ownUrl}")`);
    } else if (choice === 'decksociety' || choice === 'm3dsai') root.style.setProperty('--wall-img', 'none'); // logo is its own element (ds-logo.js)
    else root.style.setProperty('--wall-img', builtInImage(choice, innerWidth, devicePixelRatio || 1, innerHeight));
    root.classList.remove('wallpaper-off');
    return choice;
  }
  async function choose(choice) { save(WALL_KEY, choice); return apply(choice); }
  async function upload(file) {
    if (!file || !/^image\//.test(file.type)) throw new Error('not an image');
    const blob = await downscale(file); await idbPut(blob); return choose('own');
  }
  function setDim(v) { save(WALL_DIM_KEY, String(v)); root.style.setProperty('--wall-dim', String(wallDim(storage))); }

  function openPicker() {
    document.querySelector('.wall-picker')?.remove();
    const box = document.createElement('div'); box.className = 'wall-picker'; box.setAttribute('role', 'dialog'); box.setAttribute('aria-label', 'Wallpaper');
    const opts = [['m3dsai', BUILT_INS.m3dsai, '/brand/wallpaper/tile-m3dsai.svg'], ['none', 'None (plain)', ''], ['decksociety', BUILT_INS.decksociety, '/brand/wallpaper/thumb-decksociety.webp'], ['astro', BUILT_INS.astro, '/brand/wallpaper/thumb-astro.webp'], ['crowd', BUILT_INS.crowd, '/brand/wallpaper/thumb-crowd.webp'], ['own', 'Upload your own', '']];
    box.innerHTML = `<div class="wp-head"><b>WALLPAPER</b><button type="button" class="wp-close" aria-label="Close">✕</button></div>
      <div class="wp-grid" role="radiogroup">${opts.map(([k, l, t]) => `<button type="button" class="wp-opt" role="radio" data-k="${k}" aria-checked="false" style="${t ? `background-image:url('${t}')` : ''}"><span>${l}</span></button>`).join('')}</div>
      <input type="file" accept="image/*" hidden>
      <label>DIM <span class="wp-small">(darker = controls easier to read)</span></label>
      <input type="range" min="0.3" max="0.9" step="0.02" class="wp-dim" aria-label="Wallpaper dim">
      <div class="wp-small">Your own picture stays in this browser on this device; it is not uploaded.</div>`;
    document.body.append(box);
    const file = box.querySelector('input[type=file]');
    const mark = () => { const c = wallChoice(storage); box.querySelectorAll('.wp-opt').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.k === c))); };
    box.querySelectorAll('.wp-opt').forEach((b) => b.addEventListener('click', async () => {
      if (b.dataset.k === 'own') { file.click(); return; }
      await choose(b.dataset.k); mark();
    }));
    file.onchange = async () => { if (file.files[0]) { try { await upload(file.files[0]); } catch (e) { console.warn('wallpaper upload', e); } mark(); } };
    const dim = box.querySelector('.wp-dim'); dim.value = wallDim(storage); dim.oninput = () => setDim(Number(dim.value));
    const close = () => { box.remove(); window.removeEventListener('keydown', onKey); };
    const onKey = (e) => { if (e.key === 'Escape') close(); };
    window.addEventListener('keydown', onKey);
    box.querySelector('.wp-close').onclick = close;
    mark();
    return box;
  }
  return { apply, choose, upload, setDim, openPicker };
}
