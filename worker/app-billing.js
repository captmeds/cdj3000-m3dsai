// Copyright (c) 2026 M3DS AI. All rights reserved. See LICENSE.
// App access is separate from the disabled optional storage upgrade.
import { readLimited, verifyStripeSignature } from './music-billing.js';
const now = () => Math.floor(Date.now() / 1000);
const json = (body, status = 200) => Response.json(body, { status, headers: { 'cache-control': 'no-store' } });
const idOf = value => typeof value === 'string' ? value : value?.id;
export const appBillingEnabled = env => env.APP_BILLING_ENABLED === '1';
export const appBillingReady = env => !!(env.STRIPE_SECRET_KEY && env.STRIPE_APP_WEBHOOK_SECRET && env.STRIPE_APP_PRICE_ID);
export function validAppPrice(price, env, requireActive = true) {
  return price?.id === env.STRIPE_APP_PRICE_ID && (!requireActive || price.active === true) && price.livemode === true && price.currency === 'usd' && price.unit_amount === 300 && price.billing_scheme === 'per_unit' && price.recurring?.interval === 'month' && price.recurring.interval_count === 1 && price.recurring.usage_type === 'licensed';
}
async function stripe(env, path, { params, key } = {}) {
  const headers = { authorization: 'Bearer ' + env.STRIPE_SECRET_KEY, 'stripe-version': '2025-06-30.basil' };
  if (params) headers['content-type'] = 'application/x-www-form-urlencoded';
  if (key) headers['idempotency-key'] = key;
  const response = await fetch('https://api.stripe.com/v1' + path, { method: params ? 'POST' : 'GET', headers, body: params ? new URLSearchParams(params) : undefined, signal: AbortSignal.timeout(15000) });
  if (!response.ok) throw new Error('Billing provider unavailable');
  return response.json();
}
async function account(env, uid) {
  await env.DB.prepare('INSERT INTO app_accounts(user_id) VALUES (?) ON CONFLICT(user_id) DO NOTHING').bind(uid).run();
  return env.DB.prepare('SELECT * FROM app_accounts WHERE user_id=?').bind(uid).first();
}
export async function appAccess(env, uid) {
  if (!appBillingEnabled(env)) return { allowed: true, enabled: false };
  const a = await account(env, uid);
  return { allowed: a.grandfathered === 1 || a.paid_until > now(), enabled: true, grandfathered: a.grandfathered === 1, paidUntil: a.paid_until, hasSubscription: !!a.stripe_subscription };
}
function checkoutUrl(value) {
  const url = new URL(value);
  if (url.protocol !== 'https:' || url.hostname !== 'checkout.stripe.com') throw new Error('Invalid checkout');
  return url.href;
}
export async function appCheckout(req, env, user, url) {
  if (!user) return json({ error: 'Sign in required.' }, 401);
  if (req.method !== 'POST') return json({ error: 'Method not allowed.' }, 405);
  if (req.headers.get('origin') !== url.origin) return json({ error: 'Bad origin.' }, 403);
  if (!appBillingEnabled(env) || !appBillingReady(env)) return json({ error: 'App checkout is not available yet. No payment was taken.' }, 503);
  try {
    let a = await account(env, user.id);
    if (url.pathname.endsWith('/portal')) {
      if (!a.stripe_customer) return json({ error: 'No subscription to manage.' }, 409);
      const portal = await stripe(env, '/billing_portal/sessions', { params: { customer: a.stripe_customer, return_url: url.origin + '/auth/subscribe' } });
      const target = new URL(portal.url);
      if (target.protocol !== 'https:' || target.hostname !== 'billing.stripe.com') throw new Error('Invalid portal');
      return new Response(null, { status: 303, headers: { location: target.href, 'cache-control': 'no-store' } });
    }
    if (a.grandfathered || a.paid_until > now()) return new Response(null, { status: 303, headers: { location: '/', 'cache-control': 'no-store' } });
    if (!validAppPrice(await stripe(env, '/prices/' + encodeURIComponent(env.STRIPE_APP_PRICE_ID)), env)) throw new Error('App price must be USD 3 monthly');
    let endedSubscription = false;
    if (a.stripe_subscription) {
      const sub = await stripe(env, '/subscriptions/' + encodeURIComponent(a.stripe_subscription));
      endedSubscription = ['canceled', 'incomplete_expired'].includes(sub.status);
      if (!endedSubscription) return json({ error: 'A subscription already exists. Manage it or wait for payment confirmation.' }, 409);
    }
    if (a.checkout_session) {
      const previous = await stripe(env, '/checkout/sessions/' + encodeURIComponent(a.checkout_session));
      if (previous.status === 'open' && previous.url) return new Response(null, { status: 303, headers: { location: checkoutUrl(previous.url), 'cache-control': 'no-store' } });
      if (previous.status === 'complete' && !endedSubscription) return json({ error: 'Payment is processing. Return to your subscription page shortly.' }, 409);
    }
    if (!a.stripe_customer) {
      const customer = await stripe(env, '/customers', { key: 'djpro-app-customer:' + user.id, params: { email: user.email, 'metadata[m3ds_user_id]': user.id, 'metadata[purpose]': 'djpro-app' } });
      await env.DB.prepare('UPDATE app_accounts SET stripe_customer=? WHERE user_id=? AND stripe_customer IS NULL').bind(customer.id, user.id).run();
      a = await account(env, user.id);
    }
    const session = await stripe(env, '/checkout/sessions', { key: `djpro-app-checkout:${user.id}:${a.checkout_session || 'initial'}`, params: {
      mode: 'subscription', customer: a.stripe_customer, 'line_items[0][price]': env.STRIPE_APP_PRICE_ID, 'line_items[0][quantity]': '1', client_reference_id: user.id,
      'subscription_data[metadata][m3ds_user_id]': user.id, 'subscription_data[metadata][purpose]': 'djpro-app',
      success_url: url.origin + '/auth/subscribe?payment=processing', cancel_url: url.origin + '/auth/subscribe?payment=cancelled'
    } });
    await env.DB.prepare('UPDATE app_accounts SET checkout_session=? WHERE user_id=?').bind(session.id, user.id).run();
    return new Response(null, { status: 303, headers: { location: checkoutUrl(session.url), 'cache-control': 'no-store' } });
  } catch { return json({ error: 'Checkout is temporarily unavailable. Please retry. No app access was changed.' }, 503); }
}
// Always refetch current state: a redirect, stale event or forged client id grants nothing.
export async function appStripeWebhook(req, env) {
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
  if (!appBillingReady(env)) return json({ error: 'App billing unavailable' }, 503);
  let event;
  try {
    const body = await readLimited(req);
    if (!await verifyStripeSignature(body, req.headers.get('stripe-signature'), env.STRIPE_APP_WEBHOOK_SECRET)) return json({ error: 'Invalid signature' }, 400);
    event = JSON.parse(body);
  } catch { return json({ error: 'Invalid webhook' }, 400); }
  if (event.livemode !== true) return json({ received: true });
  if (!/^evt_[a-zA-Z0-9]+$/.test(event.id || '')) return json({ error: 'Invalid event' }, 400);
  try {
    if (await env.DB.prepare('SELECT id FROM app_billing_events WHERE id=?').bind(event.id).first()) return json({ received: true });
    let subId;
    const object = event.data?.object;
    if (event.type === 'checkout.session.completed' && object?.id) {
      const session = await stripe(env, '/checkout/sessions/' + encodeURIComponent(object.id));
      if (session.mode === 'subscription') subId = idOf(session.subscription);
    } else if (event.type.startsWith('customer.subscription.') && object?.id) subId = object.id;
    else if (event.type.startsWith('invoice.') && object?.id) {
      const invoice = await stripe(env, '/invoices/' + encodeURIComponent(object.id));
      subId = idOf(invoice.subscription || invoice.parent?.subscription_details?.subscription);
    }
    let change;
    if (subId) {
      const sub = await stripe(env, '/subscriptions/' + encodeURIComponent(subId));
      const uid = sub.metadata?.m3ds_user_id, customer = idOf(sub.customer);
      const items = sub.items?.data || [];
      if (sub.livemode === true && sub.metadata?.purpose === 'djpro-app' && uid && customer && items.length === 1 && items[0].quantity === 1 && validAppPrice(items[0].price, env, false)) {
        const a = await env.DB.prepare('SELECT * FROM app_accounts WHERE user_id=? AND stripe_customer=?').bind(uid, customer).first();
        if (a && (!a.stripe_subscription || a.stripe_subscription === sub.id || a.paid_until <= now())) {
          let end = 0;
          if (['active', 'past_due'].includes(sub.status) && idOf(sub.latest_invoice)) {
            const invoice = await stripe(env, '/invoices/' + encodeURIComponent(idOf(sub.latest_invoice)));
            if (invoice.status === 'paid' && invoice.livemode === true && idOf(invoice.customer) === customer && idOf(invoice.parent?.subscription_details?.subscription || invoice.subscription) === sub.id && invoice.currency === 'usd' && invoice.amount_paid >= 300) {
              const periods = (invoice.lines?.data || []).filter(line => (line.pricing?.price_details?.price || line.price?.id) === env.STRIPE_APP_PRICE_ID && line.amount >= 300).map(line => line.period?.end).filter(Number.isSafeInteger);
              end = periods.length ? Math.max(...periods) : 0;
            } else if (sub.status === 'past_due') end = a.paid_until;
          }
          if (!Number.isSafeInteger(end)) end = 0;
          change = env.DB.prepare('UPDATE app_accounts SET stripe_subscription=?,paid_until=?,updated_at=? WHERE user_id=? AND stripe_customer=?').bind(sub.id, end, now(), uid, customer);
        }
      }
    }
    const record = env.DB.prepare('INSERT INTO app_billing_events(id,event_type,processed_at) VALUES (?,?,?) ON CONFLICT(id) DO NOTHING').bind(event.id, String(event.type || '').slice(0, 120), now());
    await env.DB.batch(change ? [change, record] : [record]);
    return json({ received: true });
  } catch { return json({ error: 'Webhook processing must be retried' }, 503); }
}
