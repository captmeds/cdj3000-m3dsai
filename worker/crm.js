// CRM contact and consent synchronization. No email operations.
const OPTIN_TAG = 'djpro3000-updates';
export function crmContactBody(user) {
  const on = !!user.marketing_opt_in;
  const tags = on ? ['cdj3000', OPTIN_TAG] : ['cdj3000'];
  return { displayName: user.full_name, email: user.email, phone: user.phone || undefined, source: 'cdj3000', acquisitionSource: 'Website', tags, metadata: { tags, signup: 'cdj3000.m3dsai.com', whatsapp: user.phone || undefined, djpro3000_updates: { opted_in: on, consent_at: on ? user.opt_in_at : null } } };
}
/** Sync a consent change to the CRM (wa-m3dsai POST /platform/api/businesses/<id>/consent, needs a consent:write key in CRM_CONSENT_KEY).
 *  Until the CRM side is live this fails softly: the change stays in D1 with crm_consent_pending = 1
 *  and is retried on the next account visit. Never sends any email. */
export async function syncConsent(env, user) {
  const log = (status, detail) => env.DB.prepare('INSERT INTO crm_push_log (user_id, status, detail) VALUES (?, ?, ?)').bind(user.id, status, String(detail).slice(0, 500)).run();
  const setPending = (n) => env.DB.prepare('UPDATE users SET crm_consent_pending = ? WHERE id = ?').bind(n, user.id).run();
  try {
    if (!(env.CRM_CONSENT_KEY || env.CRM_API_KEY) || !env.CRM_BUSINESS_ID) { await setPending(1); return log('consent_skipped', 'not configured'); }
    const on = !!user.marketing_opt_in;
    const res = await fetch(`${env.CRM_BASE}/platform/api/businesses/${encodeURIComponent(env.CRM_BUSINESS_ID)}/consent`, {
      method: 'POST', headers: { authorization: `Bearer ${env.CRM_CONSENT_KEY || env.CRM_API_KEY}`, 'content-type': 'application/json' },
      body: JSON.stringify({ email: user.email, displayName: user.full_name, tag: OPTIN_TAG, optedIn: on, at: on ? user.opt_in_at : user.opt_out_at, source: 'cdj3000' }),
    });
    if (!res.ok) { await setPending(1); return log('consent_pending', `${res.status}`); }
    await setPending(0); return log('consent_ok', on ? 'opt-in' : 'opt-out');
  } catch (e) { await setPending(1); return log('consent_error', e?.message || e); }
}

export async function pushToCrm(env, user) {
  const log = (status, detail) => env.DB.prepare('INSERT INTO crm_push_log (user_id, status, detail) VALUES (?, ?, ?)').bind(user.id, status, String(detail).slice(0, 500)).run();
  try {
    if (!env.CRM_API_KEY || !env.CRM_BUSINESS_ID) { console.log('crm_push skipped: CRM_API_KEY/CRM_BUSINESS_ID not configured'); return log('skipped', 'not configured'); }
    const res = await fetch(`${env.CRM_BASE}/platform/api/businesses/${encodeURIComponent(env.CRM_BUSINESS_ID)}/contacts`, {
      method: 'POST',
      headers: { authorization: `Bearer ${env.CRM_API_KEY}`, 'content-type': 'application/json' },
      body: JSON.stringify(crmContactBody(user)),
    });
    const text = await res.text();
    if (!res.ok) { console.error('crm_push failed', res.status, text.slice(0, 200)); return log('failed', `${res.status} ${text.slice(0, 200)}`); }
    let id = null; try { const j = JSON.parse(text); id = j?.data?.id || j?.id || j?.contact?.id || null; } catch {}
    if (id) await env.DB.prepare('UPDATE users SET crm_contact_id = ? WHERE id = ?').bind(id, user.id).run();
    await log('ok', id || 'created');
    return id;
  } catch (e) { console.error('crm_push error', e?.message); return log('error', e?.message || e); }
}

/** Retry failed verified signups after the immediate registration request has finished.
 * Limit work per tick and leave failures eligible for the next run. */
export async function retryCrmSync(env) {
  if (!env.CRM_BUSINESS_ID) return;
  if (env.CRM_API_KEY) {
    const missing = await env.DB.prepare(`SELECT id, email, full_name, phone, marketing_opt_in, opt_in_at, opt_out_at
      FROM users WHERE crm_contact_id IS NULL AND email_verified_at IS NOT NULL
        AND datetime(created_at) < datetime('now', '-2 minutes')
      ORDER BY created_at ASC LIMIT 10`).all();
    for (const user of missing.results || []) await pushToCrm(env, user);
  }
  if (env.CRM_CONSENT_KEY || env.CRM_API_KEY) {
    const pending = await env.DB.prepare(`SELECT id, email, full_name, marketing_opt_in, opt_in_at, opt_out_at
      FROM users WHERE crm_consent_pending = 1 AND crm_contact_id IS NOT NULL
      ORDER BY created_at ASC LIMIT 10`).all();
    for (const user of pending.results || []) await syncConsent(env, user);
  }
}
