import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { appAccess, appCheckout, appStripeWebhook, validAppPrice } from '../worker/app-billing.js';

const migration = readFileSync(new URL('../migrate-009.sql', import.meta.url), 'utf8');
const now = () => Math.floor(Date.now() / 1000);
function fixture() {
  const sql = new DatabaseSync(':memory:');
  sql.exec("CREATE TABLE users(id TEXT PRIMARY KEY,crm_sync_version INTEGER DEFAULT 0,crm_sync_pending INTEGER DEFAULT 0); INSERT INTO users(id) VALUES('old');" + readFileSync(new URL('../migrate-008.sql', import.meta.url), 'utf8') + migration);
  const DB = {
    prepare(query) { return { values: [], bind(...values) { this.values = values; return this; }, async first() { return sql.prepare(query).get(...this.values) || null; }, async run() { return { meta: sql.prepare(query).run(...this.values) }; } }; },
    async batch(statements) { sql.exec('BEGIN'); try { const results = []; for (const statement of statements) results.push(await statement.run()); sql.exec('COMMIT'); return results; } catch (error) { sql.exec('ROLLBACK'); throw error; } }
  };
  return { sql, env: { DB, APP_BILLING_ENABLED: '1', PRODJ_STRIPE_SECRET_KEY: 'local-test-fixture', PRODJ_STRIPE_WEBHOOK_SECRET: 'local-webhook-fixture', PRODJ_STRIPE_PRICE_ID: 'price_app' } };
}
const price = { id: 'price_app', type:'recurring', active: true, livemode: true, currency: 'usd', unit_amount: 300, billing_scheme: 'per_unit', recurring: { interval: 'month', interval_count: 1, usage_type: 'licensed' } };
const url = new URL('https://example.com/api/app-billing/checkout');
const post = (origin = url.origin) => new Request(url, { method: 'POST', headers: { origin } });
async function signed(env, event, stale = 0) {
  const body = JSON.stringify({ livemode: true, ...event, id:'evt_'+event.id.slice(4).replaceAll('_','') }), at = now() - stale;
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(env.PRODJ_STRIPE_WEBHOOK_SECRET), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = Buffer.from(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(at + '.' + body))).toString('hex');
  return new Request('https://example.com/api/app-billing/webhook', { method: 'POST', body, headers: { 'stripe-signature': `t=${at},v1=${sig}` } });
}
test('launch migration grandfathers existing users exactly once, never later registrations', async () => {
  const { sql, env } = fixture();
  assert.equal((await appAccess(env, 'old')).grandfathered, true);
  sql.exec("INSERT INTO users(id) VALUES('new');" + migration);
  assert.equal((await appAccess(env, 'new')).allowed, false);
  sql.close();
});
test('billing off needs no migration; paid access expires and legacy access remains free', async () => {
  assert.deepEqual(await appAccess({}, 'anything'), { allowed: true, enabled: false });
  const { sql, env } = fixture(); sql.exec("INSERT INTO users(id) VALUES('new'); INSERT INTO app_subscriptions(user_id) VALUES('new');");
  sql.prepare("UPDATE app_subscriptions SET status='active',paid_until=? WHERE user_id=?").run(now() + 30, 'new');
  assert.equal((await appAccess(env, 'new')).allowed, true);
  sql.prepare("UPDATE app_subscriptions SET status='active',paid_until=? WHERE user_id=?").run(now() - 1, 'new');
  assert.equal((await appAccess(env, 'new')).allowed, false);
  assert.equal((await appAccess(env, 'old')).allowed, true); sql.close();
});
test('only exact live USD 3 monthly licensed price is accepted', () => {
  const { env, sql } = fixture(); assert.equal(validAppPrice(price, env), true);
  for (const change of [{ unit_amount: 500 }, { currency: 'eur' }, { livemode: false }, { active: false }, { id: 'price_other' }, { recurring: { ...price.recurring, interval: 'year' } }]) assert.equal(validAppPrice({ ...price, ...change }, env), false);
  sql.close();
});
test('checkout requires authenticated same-origin POST and configured provider', async () => {
  const { env, sql } = fixture();
  assert.equal((await appCheckout(post(), env, null, url)).status, 401);
  assert.equal((await appCheckout(post('https://evil.example'), env, { id: 'new' }, url)).status, 403);
  assert.equal((await appCheckout(new Request(url), env, { id: 'new' }, url)).status, 405);
  assert.equal((await appCheckout(post(), { ...env, PRODJ_STRIPE_WEBHOOK_SECRET: '' }, { id: 'new' }, url)).status, 503); sql.close();
});
test('checkout binds identity server-side, reuses open session and never grants access', async () => {
  const { env, sql } = fixture(), saved = globalThis.fetch, calls = []; sql.exec("INSERT INTO users(id) VALUES('new');");
  globalThis.fetch = async (input, init) => {
    const path = new URL(input).pathname, params = new URLSearchParams(init.body); calls.push({ path, params, headers: init.headers });
    if (path.endsWith('/prices/price_app')) return Response.json(price);
    if (path.endsWith('/customers')) return Response.json({ id: 'cus_app' });
    if (path.endsWith('/checkout/sessions')) { assert.equal(params.get('adaptive_pricing[enabled]'), 'false'); assert.equal(params.get('automatic_tax[enabled]'), 'true'); assert.equal(params.get('client_reference_id'), 'new'); assert.equal(params.get('line_items[0][price]'), 'price_app'); assert.equal(params.get('subscription_data[metadata][app]'), 'PRODJ3000'); return Response.json({ id: 'cs_app', url: 'https://checkout.stripe.com/c/pay/cs_app' }); }
    if (path.endsWith('/checkout/sessions/cs_app')) return Response.json({ id: 'cs_app', status: 'open', currency:'usd',amount_subtotal:300,adaptive_pricing:{enabled:false},automatic_tax:{enabled:true}, url: 'https://checkout.stripe.com/c/pay/cs_app' });
    throw new Error(path);
  };
  try {
    for (let i = 0; i < 2; i++) assert.equal((await appCheckout(post(), env, { id: 'new', email: 'fixture@example.com' }, url)).status, 303);
    assert.equal(calls.filter(c => c.path.endsWith('/checkout/sessions')).length, 1);
    assert.equal((await appAccess(env, 'new')).allowed, false);
    assert.ok(calls.find(c => c.path.endsWith('/checkout/sessions')).headers['idempotency-key']);
  } finally { globalThis.fetch = saved; sql.close(); }
});
test('forged/stale signatures are rejected before querying billing state', async () => {
  const { env, sql } = fixture(), event = { id: 'evtFixture', type: 'invoice.paid', data: { object: { id: 'in_app' } } };
  assert.equal((await appStripeWebhook(new Request(url, { method: 'POST', body: '{}' }), env)).status, 400);
  assert.equal((await appStripeWebhook(await signed(env, event, 301), env)).status, 400); sql.close();
});
test('grandfathered accounts do not create subscriptions or call Stripe', async () => {
  const { env, sql } = fixture(), saved = globalThis.fetch;
  globalThis.fetch = () => { throw new Error('Legacy account must not contact Stripe'); };
  try { const response = await appCheckout(post(), env, { id: 'old' }, url); assert.equal(response.status, 303); assert.equal(response.headers.get('location'), '/'); }
  finally { globalThis.fetch = saved; sql.close(); }
});
test('ended subscriptions can resubscribe after the previous checkout completed', async () => {
  const { env, sql } = fixture(), saved = globalThis.fetch;
  sql.exec("INSERT INTO users(id) VALUES('new'); INSERT INTO app_subscriptions(user_id) VALUES('new');");
  sql.exec("UPDATE app_subscriptions SET stripe_customer='cus_app',stripe_subscription='sub_old',checkout_session='cs_old' WHERE user_id='new'");
  globalThis.fetch = async (input, init) => {
    const path = new URL(input).pathname;
    if (path.endsWith('/prices/price_app')) return Response.json(price);
    if (path.endsWith('/subscriptions/sub_old')) return Response.json({ status: 'canceled' });
    if (path.endsWith('/checkout/sessions/cs_old')) return Response.json({ status: 'complete' });
    if (path.endsWith('/checkout/sessions')) { assert.match(init.headers['idempotency-key'], /cs_old$/); return Response.json({ id: 'cs_new', url: 'https://checkout.stripe.com/c/pay/cs_new' }); }
    throw new Error(path);
  };
  try { assert.equal((await appCheckout(post(), env, { id: 'new' }, url)).status, 303); assert.equal(sql.prepare("SELECT checkout_session FROM app_subscriptions WHERE user_id='new'").get().checkout_session, 'cs_new'); }
  finally { globalThis.fetch = saved; sql.close(); }
});
test('provider errors remain retryable and test-mode events cannot grant live access', async () => {
  const { env, sql } = fixture(), saved = globalThis.fetch;
  const event = { id: 'evtFailure', type: 'invoice.paid', data: { object: { id: 'in_app' } } };
  globalThis.fetch = async () => { throw new Error('Provider offline'); };
  try {
    assert.equal((await appStripeWebhook(await signed(env, event), env)).status, 503);
    assert.equal(sql.prepare('SELECT COUNT(*) AS n FROM app_subscription_events').get().n, 0);
    assert.equal((await appStripeWebhook(await signed(env, { ...event, livemode: false }), env)).status, 200);
    assert.equal(sql.prepare('SELECT COUNT(*) AS n FROM app_subscription_events').get().n, 0);
  } finally { globalThis.fetch = saved; sql.close(); }
});
test('authoritative paid invoice grants access; replay, unpaid, wrong customer, price and cancellation are safe', async () => {
  const { env, sql } = fixture(), saved = globalThis.fetch;
  sql.exec("INSERT INTO users(id) VALUES('new'); INSERT INTO app_subscriptions(user_id) VALUES('new');"); sql.exec("UPDATE app_subscriptions SET stripe_customer='cus_app' WHERE user_id='new'");
  let paid = true, customer = 'cus_app', status = 'active', matchingPrice = true, fetches = 0;
  globalThis.fetch = async input => {
    fetches++;
    if (String(input).includes('/subscriptions/')) return Response.json({ id: 'sub_app', livemode: true, customer, status, latest_invoice: 'in_app', metadata: { app: 'PRODJ3000', m3ds_user_id: 'new' }, items: { data: [{ quantity: 1, price: { ...price, id: matchingPrice ? 'price_app' : 'price_storage' } }] } });
    if (String(input).includes('/invoices/')) return Response.json({ id: 'in_app', subscription: 'sub_app', livemode: true, customer: 'cus_app', currency: 'usd', amount_paid: 300, status: paid ? 'paid' : 'open', lines: { data: [{ price: { id: 'price_app' }, amount: 300, period: { end: now() + 3600 } }] } });
    throw new Error('Unexpected provider request');
  };
  const event = id => ({ id, type: 'invoice.paid', data: { object: { id: 'in_app' } } });
  try {
    assert.equal((await appStripeWebhook(await signed(env, event('evt_paid')), env)).status, 200);
    assert.equal((await appAccess(env, 'new')).allowed, true);
    const before = fetches; await appStripeWebhook(await signed(env, event('evt_paid')), env); assert.equal(fetches, before);
    status = 'canceled'; await appStripeWebhook(await signed(env, event('evt_cancel')), env); assert.equal((await appAccess(env, 'new')).allowed, false);
    status = 'active'; paid = false; await appStripeWebhook(await signed(env, event('evt_unpaid')), env); assert.equal((await appAccess(env, 'new')).allowed, false);
    paid = true; customer = 'cus_other'; await appStripeWebhook(await signed(env, event('evt_wrongcustomer')), env); assert.equal((await appAccess(env, 'new')).allowed, false);
    customer = 'cus_app'; matchingPrice = false; await appStripeWebhook(await signed(env, event('evt_wrongprice')), env); assert.equal((await appAccess(env, 'new')).allowed, false);
  } finally { globalThis.fetch = saved; sql.close(); }
});
