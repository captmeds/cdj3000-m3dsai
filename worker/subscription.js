// Copyright (c) 2026 M3DS AI. App membership never changes music-storage entitlements.
import { readLimited, verifyStripeSignature } from './music-billing.js';
import { pushToCrm } from './crm.js';
export const MEMBERSHIP = Object.freeze({ name: 'PRODJ3000', amount: 300, currency: 'USD', interval: 'month' });
const now = () => Math.floor(Date.now() / 1000);
const json = (data, status = 200) => Response.json(data, { status, headers: { 'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff' } });
export const subscriptionReady = env => !!(env.PRODJ_STRIPE_SECRET_KEY && env.PRODJ_STRIPE_WEBHOOK_SECRET && env.PRODJ_STRIPE_PRICE_ID);
export function subscriptionSummary(row, at = now()) {
  const paidUntil = Number(row?.paid_until) || 0, cancelAt = Number(row?.cancel_at) || 0;
  const paid = (cancelAt ? Math.min(cancelAt, paidUntil) : paidUntil) > at && !['canceled','unpaid','incomplete','incomplete_expired','none'].includes(row?.status || 'none');
  const renewsAt = !cancelAt && row?.status === 'active' && paid ? Number(row?.renews_at) || 0 : 0;
  const daysRemaining = paid ? Math.max(0, Math.ceil(((cancelAt ? Math.min(cancelAt, paidUntil) : paidUntil) - at) / 86400)) : 0;
  return { plan: MEMBERSHIP.name, amount: MEMBERSHIP.amount, currency: MEMBERSHIP.currency, interval: MEMBERSHIP.interval,
    status: row?.status || 'none', paid, paidUntil, renewsAt, cancelAt, daysRemaining,
    daysUntilRenewal: renewsAt > at ? Math.ceil((renewsAt - at) / 86400) : null,
    canManage: !!row?.stripe_customer, checkedAt: at };
}
export async function readSubscription(env, userId, at = now()) {
  const row = await env.DB.prepare('SELECT * FROM app_subscriptions WHERE user_id = ?').bind(userId).first();
  return subscriptionSummary(row, at);
}
async function stripe(env, path, { method = 'GET', params, idempotency } = {}) {
  const headers = { authorization: 'Bearer ' + env.PRODJ_STRIPE_SECRET_KEY, 'stripe-version': '2025-06-30.basil' };
  if (params) headers['content-type'] = 'application/x-www-form-urlencoded';
  if (idempotency) headers['idempotency-key'] = idempotency;
  const r = await fetch('https://api.stripe.com/v1' + path, { method, headers, body: params ? new URLSearchParams(params) : undefined, signal: AbortSignal.timeout(15000) });
  const data = await r.json(); if (!r.ok) throw new Error('Billing provider unavailable'); return data;
}
export function validMembershipPrice(price, requireActive = true) {
  return price && (!requireActive || price.active === true) && price.livemode === true && price.currency === 'usd' && price.unit_amount === 300 && price.type === 'recurring' &&
    price.recurring?.interval === 'month' && price.recurring.interval_count === 1 && price.recurring.usage_type === 'licensed' && price.billing_scheme === 'per_unit';
}
const providerId = x => typeof x === 'string' ? x : x?.id;
const providerUrl = (value, host) => { const u = new URL(value); if (u.protocol !== 'https:' || u.hostname !== host) throw new Error('Unexpected billing destination'); return u.href; };
export async function subscriptionRoutes(req, env, user, url) {
  if (!url.pathname.startsWith('/api/subscription')) return null;
  if (!user) return json({ error: 'Sign in required.' }, 401);
  if (url.pathname === '/api/subscription' && req.method === 'GET') return json({ ...await readSubscription(env, user.id), checkoutAvailable: env.APP_BILLING_ENABLED !== '0' && subscriptionReady(env) });
  if (!['/api/subscription/checkout','/api/subscription/portal'].includes(url.pathname)) return json({ error: 'Not found' }, 404);
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
  if (req.headers.get('origin') !== url.origin) return json({ error: 'Bad origin' }, 403);
  if (url.pathname.endsWith('/checkout') && env.APP_BILLING_ENABLED === '0') return json({ error: 'Paid membership is paused. Full platform access is free after signup.' }, 409);
  if (!subscriptionReady(env)) return json({ error: 'Membership checkout is not available yet. No payment has been taken.' }, 503);
  try {
    await env.DB.prepare('INSERT INTO app_subscriptions(user_id) VALUES (?) ON CONFLICT(user_id) DO NOTHING').bind(user.id).run();
    let a = await env.DB.prepare('SELECT * FROM app_subscriptions WHERE user_id = ?').bind(user.id).first();
    if (env.APP_BILLING_ENABLED === '1' && !url.pathname.endsWith('/portal') && await env.DB.prepare('SELECT user_id FROM app_free_accounts WHERE user_id=?').bind(user.id).first()) return json({ grandfathered: true, url: url.origin + '/' });
    if (url.pathname.endsWith('/portal')) {
      if (!a.stripe_customer) return json({ error: 'No billing account to manage.' }, 409);
      const s = await stripe(env, '/billing_portal/sessions', { method: 'POST', params: { customer: a.stripe_customer, return_url: url.origin + '/auth/subscription', ...(env.PRODJ_STRIPE_PORTAL_CONFIG_ID ? {configuration:env.PRODJ_STRIPE_PORTAL_CONFIG_ID} : {}) } });
      return json({ url: providerUrl(s.url, 'billing.stripe.com') });
    }
    if (a.stripe_subscription) {
      const sub = await stripe(env, '/subscriptions/' + encodeURIComponent(a.stripe_subscription));
      if (!['canceled','incomplete_expired'].includes(sub.status)) return json({ error: 'You already have a subscription. Use Manage subscription.' }, 409);
    }
    if (a.checkout_session) {
      const old = await stripe(env, '/checkout/sessions/' + encodeURIComponent(a.checkout_session));
      if (old.status === 'open' && old.url) {
        if (old.currency === 'usd' && old.amount_subtotal === 300 && old.adaptive_pricing?.enabled === false && old.automatic_tax?.enabled === true) return json({ url: providerUrl(old.url, 'checkout.stripe.com') });
        await stripe(env, '/checkout/sessions/' + encodeURIComponent(a.checkout_session) + '/expire', {method:'POST'});
      }
      if (old.status === 'complete' && !a.stripe_subscription) return json({ error: 'Your previous payment is processing. Please refresh shortly.' }, 409);
    }
    const price = await stripe(env, '/prices/' + encodeURIComponent(env.PRODJ_STRIPE_PRICE_ID));
    if (price.id !== env.PRODJ_STRIPE_PRICE_ID || !validMembershipPrice(price)) throw new Error('Membership must be USD 3 monthly');
    if (!a.stripe_customer) {
      const customer = await stripe(env, '/customers', { method: 'POST', idempotency: 'prodj3000-member:' + user.id, params: { email: user.email, 'metadata[m3ds_user_id]': user.id, 'metadata[app]': 'PRODJ3000' } });
      await env.DB.prepare('UPDATE app_subscriptions SET stripe_customer = ? WHERE user_id = ? AND stripe_customer IS NULL').bind(customer.id, user.id).run();
      a = await env.DB.prepare('SELECT * FROM app_subscriptions WHERE user_id = ?').bind(user.id).first();
    }
    const session = await stripe(env, '/checkout/sessions', { method: 'POST', idempotency: `prodj3000-checkout:${user.id}:${a.checkout_session || 'initial'}`, params: {
      mode: 'subscription', customer: a.stripe_customer, 'line_items[0][price]': env.PRODJ_STRIPE_PRICE_ID, 'line_items[0][quantity]': '1',
      client_reference_id: user.id, 'subscription_data[metadata][m3ds_user_id]': user.id, 'subscription_data[metadata][app]': 'PRODJ3000',
      'adaptive_pricing[enabled]': 'false', 'automatic_tax[enabled]': 'true', 'customer_update[address]': 'auto',
      success_url: url.origin + '/auth/subscription?payment=processing', cancel_url: url.origin + '/auth/subscription?payment=cancelled',
    } });
    await env.DB.prepare('UPDATE app_subscriptions SET checkout_session = ? WHERE user_id = ?').bind(session.id, user.id).run();
    return json({ url: providerUrl(session.url, 'checkout.stripe.com') });
  } catch { return json({ error: 'Billing is temporarily unavailable. Your plan has not been changed. Please retry.' }, 503); }
}
export async function subscriptionWebhook(req, env, ctx) {
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
  if (!subscriptionReady(env)) return json({ error: 'Membership billing unavailable' }, 503);
  let event;
  try { const body = await readLimited(req); if (!await verifyStripeSignature(body, req.headers.get('stripe-signature'), env.PRODJ_STRIPE_WEBHOOK_SECRET)) return json({ error: 'Invalid signature' }, 400); event = JSON.parse(body); }
  catch { return json({ error: 'Invalid webhook' }, 400); }
  if (event.livemode !== true) return json({ received: true });
  if (!/^evt_[a-zA-Z0-9]+$/.test(event.id || '')) return json({ error: 'Invalid event' }, 400);
  if (await env.DB.prepare('SELECT id FROM app_subscription_events WHERE id = ?').bind(event.id).first()) return json({ received: true });
  try {
    const object = event.data?.object; let subId, invoice;
    if (['invoice.paid','invoice.payment_failed'].includes(event.type) && object?.id) {
      invoice = await stripe(env, '/invoices/' + encodeURIComponent(object.id));
      subId = providerId(invoice.subscription || invoice.parent?.subscription_details?.subscription);
    } else if (event.type === 'checkout.session.completed' && object?.id) {
      const s = await stripe(env, '/checkout/sessions/' + encodeURIComponent(object.id));
      if (s.mode === 'subscription') subId = providerId(s.subscription);
    } else if (['customer.subscription.updated','customer.subscription.deleted'].includes(event.type)) subId = object?.id;
    const changes = []; let uid;
    if (subId) {
      const sub = await stripe(env, '/subscriptions/' + encodeURIComponent(subId));
      const items = sub.items?.data || [];
      const item = items.length === 1 && items[0].quantity === 1 && items[0].price?.id === env.PRODJ_STRIPE_PRICE_ID && validMembershipPrice(items[0].price, false) ? items[0] : null;
      uid = sub.metadata?.app === 'PRODJ3000' && item && sub.livemode === true ? sub.metadata?.m3ds_user_id : null;
      if (uid && /^[A-Za-z0-9_-]{1,100}$/.test(uid)) {
        const customer = providerId(sub.customer);
        const a = await env.DB.prepare('SELECT * FROM app_subscriptions WHERE user_id = ? AND stripe_customer = ?').bind(uid, customer).first();
        // The customer must have been associated by our own authenticated checkout.
        if (a && (!a.stripe_subscription || a.stripe_subscription === sub.id || ['canceled','incomplete_expired','none'].includes(a.status))) {
          const latestId = providerId(sub.latest_invoice);
          const latest = latestId ? await stripe(env, '/invoices/' + encodeURIComponent(latestId)) : null;
          let paidUntil = Number(a.paid_until) || 0;
          if (latest?.status === 'paid' && latest.livemode === true && latest.currency === 'usd' && latest.amount_paid >= 300 && providerId(latest.customer) === customer && providerId(latest.subscription || latest.parent?.subscription_details?.subscription) === sub.id) {
            const periods = (latest.lines?.data || []).filter(v => providerId(v.pricing?.price_details?.price || v.price) === env.PRODJ_STRIPE_PRICE_ID && v.amount >= 300).map(v => v.period?.end).filter(Number.isSafeInteger);
            if (periods.length) paidUntil = Math.max(paidUntil, ...periods);
          }
          if (sub.status === 'canceled') paidUntil = Math.min(paidUntil, now());
          const cancelAt = Number(sub.cancel_at) || (sub.cancel_at_period_end ? Number(item.current_period_end || sub.current_period_end) || paidUntil : 0);
          const renewsAt = sub.status === 'active' && !cancelAt ? Number(item.current_period_end || sub.current_period_end) || paidUntil : 0;
          changes.push(env.DB.prepare('UPDATE app_subscriptions SET stripe_subscription = ?, status = ?, paid_until = ?, renews_at = ?, cancel_at = ?, updated_at = ? WHERE user_id = ? AND stripe_customer = ?').bind(sub.id, sub.status, paidUntil, renewsAt, cancelAt, now(), uid, customer));
          changes.push(env.DB.prepare('UPDATE users SET crm_sync_version = crm_sync_version + 1, crm_sync_pending = 1 WHERE id = ?').bind(uid));
        } else uid = null;
      } else uid = null;
    }
    changes.push(env.DB.prepare('INSERT INTO app_subscription_events(id,event_type,processed_at) VALUES (?,?,?) ON CONFLICT(id) DO NOTHING').bind(event.id, String(event.type || '').slice(0,120), now()));
    await env.DB.batch(changes);
    if (uid) ctx.waitUntil(pushToCrm(env, { id: uid }));
    return json({ received: true });
  } catch { return json({ error: 'Webhook processing must be retried' }, 503); }
}
