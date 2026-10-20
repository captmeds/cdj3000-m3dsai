// One-time, dismissible prompt for existing accounts without a WhatsApp number (not blocking).
export const PHONE_PROMPT_KEY = 'cdj3000.phonePrompt.v1';
export async function maybePromptPhone({ doc = document, storage = localStorage, fetchFn = fetch } = {}) {
  try {
    if (new URLSearchParams(location.search).get('phone') === 'saved') { storage.setItem(PHONE_PROMPT_KEY, 'saved'); history.replaceState(null, '', location.pathname + location.hash); }
    if (storage.getItem(PHONE_PROMPT_KEY)) return null;
    const r = await fetchFn('/auth/me', { credentials: 'same-origin' });
    if (!r.ok) return null;
    const me = await r.json();
    if (!me.signedIn || me.hasPhone) return null;
    storage.setItem(PHONE_PROMPT_KEY, 'shown'); // prompt once per browser
    const bar = doc.createElement('div');
    bar.className = 'phone-prompt'; bar.setAttribute('role', 'status');
    bar.innerHTML = '<span>Add your WhatsApp number — used for verification and password resets.</span> <a href="/auth/phone">Add number</a> <button type="button" aria-label="Dismiss">Not now</button>';
    bar.style.cssText = 'position:fixed;left:50%;transform:translateX(-50%);bottom:28px;z-index:9000;background:#111c;color:#eee;border:1px solid #444;border-radius:8px;padding:8px 12px;font:12px system-ui;display:flex;gap:10px;align-items:center;max-width:94vw;flex-wrap:wrap';
    bar.querySelector('a').style.cssText = 'color:#6cf;font-weight:600';
    bar.querySelector('button').style.cssText = 'min-height:36px;padding:0 10px;background:#333;color:#eee;border:1px solid #555;border-radius:6px;cursor:pointer';
    bar.querySelector('button').onclick = () => { storage.setItem(PHONE_PROMPT_KEY, 'dismissed'); bar.remove(); };
    doc.body.appendChild(bar);
    return bar;
  } catch { return null; }
}
