import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { finishGoogle, startGoogle } from '../worker/google-auth.js';

test('Google callback checks state and creates one verified, CRM-pending account without a phone', async t => {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  for (const file of ['schema.sql', 'migrate-004.sql', 'migrate-006.sql', 'migrate-011.sql']) {
    db.exec(readFileSync(new URL('../' + file, import.meta.url), 'utf8'));
  }
  const env = {
    GOOGLE_CLIENT_ID: 'fixture',
    GOOGLE_CLIENT_SECRET: 'fixture',
    DB: { prepare(sql) {
      return { bind(...args) {
        return { first: () => db.prepare(sql).get(...args), run: () => db.prepare(sql).run(...args) };
      } };
    } },
  };
  const start = await startGoogle(new URL('https://prodj3000.m3dsai.com/auth/google?next=%2Fauth%2Faccount'), env, {});
  const cookie = start.headers.get('set-cookie').split(';')[0];
  const authorization = new URL(start.headers.get('location'));
  assert.equal(authorization.searchParams.get('code_challenge_method'), 'S256');
  const callback = new URL('https://prodj3000.m3dsai.com/auth/google/callback?code=fixture&state=invalid');
  const request = () => new Request(callback, { headers: { cookie } });
  let profile = { sub: 'google-subject', email: 'dj@example.com', email_verified: true, name: 'Test DJ' };
  let redirectedEndpoint;
  const fetchMock = t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(options.redirect, 'manual');
    if (url === redirectedEndpoint) return Response.redirect('https://example.invalid/');
    return url.endsWith('/token') ? Response.json({ access_token: 'fixture' }) : Response.json(profile);
  });
  await assert.rejects(finishGoogle(request(), callback, env, null, true), /google_state_mismatch/);
  assert.equal(fetchMock.mock.callCount(), 0);
  callback.searchParams.set('state', authorization.searchParams.get('state'));

  redirectedEndpoint = 'https://oauth2.googleapis.com/token';
  await assert.rejects(finishGoogle(request(), callback, env, null, true), /google_token_rejected/);
  assert.equal(fetchMock.mock.callCount(), 1);
  redirectedEndpoint = 'https://openidconnect.googleapis.com/v1/userinfo';
  await assert.rejects(finishGoogle(request(), callback, env, null, true), /google_userinfo_rejected/);
  assert.equal(fetchMock.mock.callCount(), 3);
  assert.equal(db.prepare('SELECT count(*) AS count FROM users').get().count, 0);
  redirectedEndpoint = undefined;

  const first = await finishGoogle(request(), callback, env, null, true);
  const second = await finishGoogle(request(), callback, env, null, true);
  assert.equal(first.next, '/auth/account');
  assert.equal(first.account.id, second.account.id);
  const user = db.prepare('SELECT * FROM users').get();
  assert.equal(db.prepare('SELECT count(*) AS count FROM users').get().count, 1);
  assert.ok(user.email_verified_at);
  assert.equal(user.phone, null);
  assert.equal(user.marketing_opt_in, 0);
  assert.equal(user.crm_sync_pending, 1);
  assert.deepEqual(await finishGoogle(request(), callback, env, null, false), { needsLink: true });

  const optedInStart = await startGoogle(new URL('https://prodj3000.m3dsai.com/auth/google'), env, {}, true);
  callback.searchParams.set('state', new URL(optedInStart.headers.get('location')).searchParams.get('state'));
  const optedInRequest = new Request(callback, { headers: { cookie: optedInStart.headers.get('set-cookie').split(';')[0] } });
  await finishGoogle(optedInRequest, callback, env, null, true);
  assert.equal(db.prepare('SELECT marketing_opt_in FROM users WHERE id = ?').get(first.account.id).marketing_opt_in, 0);
  profile = { ...profile, sub: 'other-google-subject', email: 'other@example.com' };
  const optedIn = await finishGoogle(optedInRequest, callback, env, null, true);
  const subscribed = db.prepare('SELECT marketing_opt_in, opt_in_at, crm_sync_pending FROM users WHERE id = ?').get(optedIn.account.id);
  assert.equal(subscribed.marketing_opt_in, 1);
  assert.ok(subscribed.opt_in_at);
  assert.equal(subscribed.crm_sync_pending, 1);
});
