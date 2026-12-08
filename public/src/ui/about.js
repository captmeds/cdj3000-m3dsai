import { restoreDialogFocus, trapDialogFocus } from './dialog-focus.js';
// Copyright (c) 2026 M3DS AI. All rights reserved. See LICENSE.
/**
 * HELP › About (M3DS AI): who makes PRODJ3000, the trademark disclaimer, and where the
 * licences of the third-party code it ships with are listed.
 */
export const DISCLAIMER = "CDJ, DJM and rekordbox are trademarks of AlphaTheta Corporation (Pioneer DJ). PRODJ3000 is an independent M3DS AI product and is not affiliated with, endorsed or sponsored by them.";
export const OWNERSHIP = 'M3DS AI makes its original PRODJ3000 code available under the PolyForm Noncommercial License 1.0.0.';
export const VENDOR_RIGHTS = 'Third-party libraries remain owned by their respective authors and are used under their own licences.';
export function aboutHtml(version = '') {
  const safeVersion = String(version).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  return `<div class="cl-panel"><div class="cl-head"><b>ABOUT</b><button type="button" class="cl-close" aria-label="Close">✕</button></div><div class="cl-body about-body">`
    + `<h3>PRODJ3000</h3><p><span class="about-version">${safeVersion ? `Version ${safeVersion} · ` : ''}</span>A Meds product. © 2026 m3dsai.com. All rights reserved.</p>`
    + `<p class="about-ownership">${OWNERSHIP}</p><p class="about-vendors">${VENDOR_RIGHTS}</p>`
    + `<p class="about-disclaimer">${DISCLAIMER}</p>`
    + `<p>Hardware manuals: <a href="https://support.alphatheta.com/en-us/articles/4404617347865" target="_blank" rel="noopener noreferrer">CDJ-3000</a> · <a href="https://support.alphatheta.com/en-us/articles/15916598774553" target="_blank" rel="noopener noreferrer">DJM-A9</a> (official AlphaTheta downloads).</p>`
    + `<p><a id="about-notices" href="/THIRD-PARTY-NOTICES.md" target="_blank" rel="noopener">Third-party notices</a> · <a id="about-terms" href="/terms" target="_blank" rel="noopener">Terms of use</a> · <a href="/LICENSE.txt" target="_blank" rel="noopener">Licence</a> · <a href="/NOTICE" target="_blank" rel="noopener">Attribution</a> · <a id="about-account" href="/auth/account">Account &amp; product updates</a> · <a href="/auth/subscription">Subscription &amp; renewal</a> · <a href="https://m3dsai.com/privacy-policy" target="_blank" rel="noopener">Privacy Policy</a> · <a href="https://m3dsai.com/terms-of-service" target="_blank" rel="noopener">Terms</a></p>`
    + `<p>Support: <a href="mailto:meds@m3dsai.com">meds@m3dsai.com</a></p></div></div>`;
}
export async function openAbout(fetchImpl = fetch) {
  const returnFocus = document.activeElement;
  document.querySelector('.about-modal')?.remove();
  const box = document.createElement('dialog');
  box.className = 'changelog-modal about-modal'; box.setAttribute('role', 'dialog'); box.setAttribute('aria-modal', 'true'); box.setAttribute('aria-label', 'About PRODJ3000');
  box.innerHTML = aboutHtml();
  document.body.append(box);
  let closed = false;
  const cleanup = () => { if (closed) return; closed = true; box.remove(); restoreDialogFocus(returnFocus); };
  const close = () => { box.close(); cleanup(); };
  box.addEventListener('close', cleanup, { once: true });
  box.addEventListener('cancel', event => { event.preventDefault(); close(); });
  box.addEventListener('click', (e) => { if (e.target === box) close(); });
  box.querySelector('.cl-close').onclick = close; trapDialogFocus(box); box.showModal(); box.querySelector('.cl-close').focus();
  try {
    const version = (await (await fetchImpl('/version.json', { cache: 'no-cache' })).json()).version;
    if (box.isConnected && version) box.querySelector('.about-version').textContent = `Version ${version} · `;
  } catch {}
  return box;
}
export function attachAbout(btn) { btn?.addEventListener('click', () => openAbout()); }
