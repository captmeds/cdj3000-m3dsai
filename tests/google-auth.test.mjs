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
  const fetchMock = t.mock.method(globalThis, 'fetch', async url => url.endsWith('/token')
    ? Response.json({ access_token: 'fixture' })
    : Response.json({ sub: 'google-subject', email: 'dj@example.com', email_verified: true, name: 'Test DJ' }));
  assert.equal(await finishGoogle(request(), callback, env, null, true), null);
  assert.equal(fetchMock.mock.callCount(), 0);
  callback.searchParams.set('state', authorization.searchParams.get('state'));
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
});
