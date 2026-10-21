// Copyright (c) 2026 M3DS AI. All rights reserved. See LICENSE.
// WhatsApp number is mandatory (owner, 21 Oct 2026). The server already blocks the app for an
// account without a number and sends it to /auth/phone; this is the in-page backstop for a tab that
// was open before the rule: it sends the page to /auth/phone. Nothing here can be dismissed.
export const PHONE_PROMPT_KEY = 'cdj3000.phonePrompt.v1';
export async function maybePromptPhone({ fetchFn = fetch, go = (u) => location.replace(u) } = {}) {
  try {
    if (new URLSearchParams(location.search).get('phone') === 'saved') history.replaceState(null, '', location.pathname + location.hash);
    const r = await fetchFn('/auth/me', { credentials: 'same-origin' });
    if (!r.ok) return null;
    const me = await r.json();
    if (!me.signedIn || me.hasPhone) return null;
    go('/auth/phone');
    return 'redirect';
  } catch { return null; }
}
