import { restoreDialogFocus, trapDialogFocus } from './dialog-focus.js';
// Copyright (c) 2026 M3DS AI. All rights reserved. See LICENSE.
/**
 * HELP menu (owner request): Help, CDJ-3000 / DJM-A9 manuals (official AlphaTheta links), Changelog, Wallpaper, About.
 * A menu button: click/tap or Enter/Space/ArrowDown opens it, arrow keys move, Escape
 * or a click outside closes it and returns focus to the button.
 */
export function attachHelpMenu({ button, list }) {
  const items = () => [...list.querySelectorAll('[role="menuitem"],[role="menuitemcheckbox"]')];
  const setOpen = (open, focusFirst = false) => {
    list.hidden = !open; button.setAttribute('aria-expanded', String(open));
    if (open && focusFirst) items()[0]?.focus();
  };
  button.addEventListener('click', () => setOpen(list.hidden, false));
  button.addEventListener('keydown', (e) => { if (e.key === 'ArrowDown' || e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setOpen(true, true); } });
  list.addEventListener('keydown', (e) => {
    const all = items(); const i = all.indexOf(document.activeElement);
    if (e.key === 'ArrowDown') { e.preventDefault(); all[(i + 1) % all.length].focus(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); all[(i - 1 + all.length) % all.length].focus(); }
    else if (e.key === 'Home') { e.preventDefault(); all[0].focus(); }
    else if (e.key === 'End') { e.preventDefault(); all[all.length - 1].focus(); }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setOpen(false); button.focus(); }
    else if (e.key === 'Tab') setOpen(false);
  });
  list.addEventListener('click', (e) => {
    if (e.target.closest('[role="menuitem"],[role="menuitemcheckbox"]')) { setOpen(false); button.focus(); }
  }, true);
  document.addEventListener('pointerdown', (e) => { if (!list.hidden && !list.contains(e.target) && !button.contains(e.target)) setOpen(false); });
  window.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !list.hidden) { setOpen(false); button.focus(); } });
  return { open: () => setOpen(true, true), close: () => setOpen(false), get isOpen() { return !list.hidden; } };
}

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/** Changelog modal from /CHANGELOG.json: newest first, Added / Changed / Fixed. */
export function renderChangelog(data) {
  const groups = [['added', 'Added'], ['changed', 'Changed'], ['fixed', 'Fixed']];
  return (data.entries || []).map((e) => `<article class="cl-entry"><h3>${esc(e.title)}</h3><div class="cl-meta">${esc(e.date)}${e.version ? ` · v${esc(e.version)}` : ''}</div>${
    groups.filter(([k]) => e[k] && e[k].length).map(([k, label]) => `<h4>${label}</h4><ul>${e[k].map((x) => `<li>${esc(x)}</li>`).join('')}</ul>`).join('')}</article>`).join('');
}

export async function openChangelog(fetchImpl = fetch) {
  const returnFocus = document.activeElement;
  document.querySelector('.changelog-modal')?.remove();
  const box = document.createElement('dialog');
  box.className = 'changelog-modal'; box.setAttribute('role', 'dialog'); box.setAttribute('aria-modal', 'true'); box.setAttribute('aria-label', 'Changelog');
  box.innerHTML = '<div class="cl-panel"><div class="cl-head"><b>CHANGELOG</b><button type="button" class="cl-close" aria-label="Close">✕</button></div><div class="cl-body">Loading…</div></div>';
  document.body.append(box);
  let closed = false;
  const cleanup = () => { if (closed) return; closed = true; box.remove(); restoreDialogFocus(returnFocus); };
  const close = () => { box.close(); cleanup(); };
  box.addEventListener('close', cleanup, { once: true });
  box.addEventListener('cancel', event => { event.preventDefault(); close(); });
  box.addEventListener('click', (e) => { if (e.target === box) close(); });
  box.querySelector('.cl-close').onclick = close; trapDialogFocus(box); box.showModal(); box.querySelector('.cl-close').focus();
  try { const r = await fetchImpl('/CHANGELOG.json', { cache: 'no-cache' }); box.querySelector('.cl-body').innerHTML = renderChangelog(await r.json()); }
  catch { box.querySelector('.cl-body').textContent = 'Could not load the changelog.'; }
  return box;
}

