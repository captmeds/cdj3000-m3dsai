// Copyright (c) 2026 M3DS AI. All rights reserved. See LICENSE.
// Menu items may be hidden after opening a dialog. Return to their visible
// disclosure button so keyboard users can continue from the same place.
function focusableVisible(node) {
  if (!node?.isConnected || node.disabled || !node.getClientRects().length || node.checkVisibility?.() === false) return false;
  // Chromium keeps layout rectangles for controls inside folded details.
  for (let parent = node.parentElement; parent; parent = parent.parentElement) {
    if (parent.matches('details:not([open])') && !parent.querySelector(':scope > summary')?.contains(node)) return false;
  }
  return true;
}
export function restoreDialogFocus(target) {
  const visible = focusableVisible;
  if (visible(target)) { target.focus(); return; }
  for (let parent = target?.parentElement; parent; parent = parent.parentElement) {
    const trigger = [...parent.querySelectorAll('button[aria-expanded],summary')].find(visible);
    if (trigger) { trigger.focus(); return; }
  }
}

export function trapDialogFocus(box) {
  box.addEventListener('keydown', event => {
    if (event.key !== 'Tab') return;
    const items = [...box.querySelectorAll('a[href],button,input,select,textarea,summary,[tabindex]:not([tabindex="-1"])')]
      .filter(node => node.tabIndex >= 0 && focusableVisible(node));
    event.preventDefault();
    if (!items.length) return;
    const index = items.indexOf(document.activeElement);
    items[(index + (event.shiftKey ? -1 : 1) + items.length) % items.length].focus();
  });
}

// Existing help/rekordbox sheets are full-screen overlays rather than native
// dialogs. Keep their keyboard focus inside the visible sheet.
export function attachSheetFocus() {
  const sheets = [...document.querySelectorAll('.help[role="dialog"]')];
  if (!sheets.length) return;
  const visible = node => node.tabIndex >= 0 && focusableVisible(node);
  const focusable = box => [...box.querySelectorAll('a[href],button,input,select,textarea,summary,[tabindex]:not([tabindex="-1"])')].filter(visible);
  const current = () => sheets.filter(node => node.classList.contains('open')).at(-1);
  let active = null, returnFocus = null, outsideFocus = document.activeElement;
  document.addEventListener('focusin', event => {
    const sheet = current();
    if (!sheet) { outsideFocus = event.target; return; }
    if (sheet.contains(event.target) || document.querySelector('dialog[open]')) return;
    focusable(sheet)[0]?.focus();
  });
  document.addEventListener('keydown', event => {
    const sheet = current();
    if (!sheet || event.key !== 'Tab' || document.querySelector('dialog[open]')) return;
    const items = focusable(sheet);
    event.preventDefault();
    if (!items.length) return;
    const index = items.indexOf(document.activeElement);
    items[(index + (event.shiftKey ? -1 : 1) + items.length) % items.length].focus();
  }, true);
  const observer = new MutationObserver(() => {
    const next = current();
    if (next === active) return;
    if (next) {
      returnFocus = outsideFocus;
      if (!next.contains(document.activeElement)) focusable(next)[0]?.focus();
    } else restoreDialogFocus(returnFocus);
    active = next;
  });
  for (const sheet of sheets) observer.observe(sheet, { attributes: true, attributeFilter: ['class'] });
}
