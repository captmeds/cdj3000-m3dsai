import { subscriptionSummary } from './subscription.js';
// CRM synchronization never sends email. Profiles and consent use separate scoped keys.
const OPTIN_TAG = 'djpro3000-updates';
const snapshotColumns = 'id,email,full_name,phone,created_at,marketing_opt_in,opt_in_at,opt_out_at,crm_sync_version';
const iso = value => value ? new Date(/Z$|[+-]\d\d:\d\d$/.test(value) ? value : value.replace(' ', 'T') + 'Z').toISOString() : null;
export function crmContactBody(user, subscription = null) {
  const tags = ['cdj3000'];
  return { displayName: user.full_name, email: user.email.trim().toLowerCase(), phone: user.phone || undefined,
    source: 'cdj3000', acquisitionSource: 'Website', tags,
    metadata: { tags, signup: 'prodj3000.m3dsai.com', whatsapp: user.phone || undefined,
      cdj3000_profile: { user_id: user.id, version: user.crm_sync_version, ...(subscription ? { subscription: { plan: 'PRODJ3000', status: subscription.status, paid: subscription.paid, paid_until: subscription.paidUntil, renews_at: subscription.renewsAt, cancel_at: subscription.cancelAt, amount_minor: 300, currency: 'USD', interval: 'month' } } : {}) } } };
}
export function crmConsentBody(user) {
  const on = !!user.marketing_opt_in;
  return { email: user.email, displayName: user.full_name, tag: OPTIN_TAG, optedIn: on,
    at: iso((on ? user.opt_in_at : user.opt_out_at) || user.created_at), previousConsentAt: iso(user.opt_in_at),
    source: 'cdj3000', sourceUserId: user.id, sourceVersion: user.crm_sync_version };
}
async function send(env, path, key, body, headers = {}) {
  const response = await fetch(`${env.CRM_BASE}/platform/api/businesses/${encodeURIComponent(env.CRM_BUSINESS_ID)}/${path}`, {
    method: 'POST', headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json', ...headers },
    body: JSON.stringify(body), signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) throw new Error(`${path}: HTTP ${response.status}`);
  return response.json();
}
export async function pushToCrm(env, account) {
  if (!env.CRM_API_KEY || !env.CRM_CONSENT_KEY || !env.CRM_BUSINESS_ID) return false;
  const token = crypto.randomUUID();
  // Claim atomically: signup, cron and browser requests cannot send overlapping snapshots.
  const user = await env.DB.prepare(`UPDATE users SET crm_sync_lease_token = ?, crm_sync_lease_until = unixepoch() + 120,
      crm_sync_attempt_at = unixepoch() WHERE id = ? AND crm_sync_lease_until <= unixepoch()
      RETURNING ${snapshotColumns}`).bind(token, account.id).first();
  if (!user) return false;
  const log = (status, detail) => env.DB.prepare('INSERT INTO crm_push_log (user_id,status,detail) VALUES (?,?,?)')
    .bind(user.id, status, String(detail).slice(0, 500)).run();
  try {
    const membership = await env.DB.prepare('SELECT * FROM app_subscriptions WHERE user_id = ?').bind(user.id).first();
    const summary = subscriptionSummary(membership);
    const profile = await send(env, 'contacts', env.CRM_API_KEY, crmContactBody(user, summary), { 'x-m3dsai-contact-sync': 'cdj3000' });
    const id = profile?.data?.id;
    if (!id) throw new Error('CRM did not acknowledge a contact ID');
    await env.DB.prepare('UPDATE users SET crm_contact_id = ? WHERE id = ? AND crm_sync_lease_token = ?').bind(id, user.id, token).run();
    const consent = await send(env, 'consent', env.CRM_CONSENT_KEY, crmConsentBody(user));
    if (consent?.data?.contactId !== id || !['opted_in', 'opted_out', 'unchanged'].includes(consent.data.state))
      throw new Error('CRM did not acknowledge consent for the same contact');
    // A change made while the request was running stays pending for a fresh snapshot.
    await env.DB.prepare(`UPDATE users SET crm_sync_pending = CASE WHEN crm_sync_version = ? THEN 0 ELSE 1 END,
      crm_consent_pending = CASE WHEN crm_sync_version = ? THEN 0 ELSE 1 END,
      crm_sync_lease_until = 0, crm_sync_lease_token = NULL WHERE id = ? AND crm_sync_lease_token = ?`)
      .bind(user.crm_sync_version, user.crm_sync_version, user.id, token).run();
    if (membership) await env.DB.prepare('UPDATE app_subscriptions SET crm_synced_paid = ? WHERE user_id = ? AND updated_at = ?').bind(summary.paid ? 1 : 0, user.id, membership.updated_at).run();
    await log('ok', id);
    return id;
  } catch (error) {
    await env.DB.prepare(`UPDATE users SET crm_sync_pending = 1, crm_consent_pending = 1,
      crm_sync_lease_until = 0, crm_sync_lease_token = NULL WHERE id = ? AND crm_sync_lease_token = ?`).bind(user.id, token).run();
    await log('failed', error?.message || 'CRM sync failed');
    return false;
  }
}
export const syncConsent = pushToCrm;
export async function retryCrmSync(env) {
  if (!env.CRM_API_KEY || !env.CRM_CONSENT_KEY || !env.CRM_BUSINESS_ID) return;
  const pending = await env.DB.prepare(`SELECT id FROM users WHERE
    (crm_sync_pending = 1 OR crm_consent_pending = 1 OR (crm_contact_id IS NULL AND email_verified_at IS NOT NULL) OR EXISTS (SELECT 1 FROM app_subscriptions a WHERE a.user_id = users.id AND a.crm_synced_paid != CASE WHEN a.paid_until > unixepoch() AND (a.cancel_at = 0 OR a.cancel_at > unixepoch()) AND a.status IN ('active','past_due','trialing') THEN 1 ELSE 0 END))
    AND crm_sync_lease_until <= unixepoch()
    ORDER BY crm_sync_attempt_at ASC, created_at ASC LIMIT 10`).all();
  for (const user of pending.results || []) {
    await env.DB.prepare('UPDATE users SET crm_sync_version = crm_sync_version + 1, crm_sync_pending = 1 WHERE id = ? AND crm_sync_pending = 0 AND crm_consent_pending = 0').bind(user.id).run();
    await pushToCrm(env, user);
  }
}
