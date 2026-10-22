// Copyright (c) 2026 M3DS AI. App access uses the shared PRODJ3000 membership record.
import { readSubscription, subscriptionReady, subscriptionRoutes, subscriptionWebhook, validMembershipPrice } from './subscription.js';
export const appBillingEnabled = env => env.APP_BILLING_ENABLED === '1';
export const appBillingReady = subscriptionReady;
export const validAppPrice = (price, env) => price?.id === env.PRODJ_STRIPE_PRICE_ID && validMembershipPrice(price);
const json = (body, status) => Response.json(body, { status, headers: { 'cache-control': 'no-store' } });
export async function appAccess(env, uid) {
  if (!appBillingEnabled(env)) return { allowed: true, enabled: false };
  const grandfathered = !!await env.DB.prepare('SELECT user_id FROM app_free_accounts WHERE user_id=?').bind(uid).first();
  const subscription = await readSubscription(env, uid);
  return { allowed: grandfathered || subscription.paid, enabled: true, grandfathered, paidUntil: subscription.paidUntil, hasSubscription: subscription.canManage };
}
export async function appCheckout(req, env, user, url) {
  if (!user) return json({ error: 'Sign in required.' }, 401);
  if (req.method !== 'POST') return json({ error: 'Method not allowed.' }, 405);
  if (req.headers.get('origin') !== url.origin) return json({ error: 'Bad origin.' }, 403);
  if (!appBillingEnabled(env) || !appBillingReady(env)) return json({ error: 'App checkout is not available yet. No payment was taken.' }, 503);
  const target = new URL(url); target.pathname = '/api/subscription/' + (url.pathname.endsWith('/portal') ? 'portal' : 'checkout');
  const response = await subscriptionRoutes(req, env, user, target);
  if (!response.ok) return response;
  const data = await response.json();
  if (data.grandfathered) return new Response(null, { status: 303, headers: { location: '/', 'cache-control': 'no-store' } });
  return new Response(null, { status: 303, headers: { location: data.url, 'cache-control': 'no-store' } });
}
export const appStripeWebhook = (req, env, ctx = { waitUntil() {} }) => subscriptionWebhook(req, env, ctx);
