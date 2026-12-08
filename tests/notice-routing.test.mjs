import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
// Only the unavailable Durable Object runtime base is stubbed; route code executes intact.
const hooks = registerHooks({ resolve(specifier, context, next) {
  return specifier === 'cloudflare:workers' ? { url: 'data:text/javascript,export%20class%20DurableObject%20%7B%7D', shortCircuit: true } : next(specifier, context);
} });
const { default: worker } = await import('../worker/index.js');
hooks.deregister();

test('public licence assets use UTF-8 without changing their bytes or other asset responses', async () => {
  const licencePaths = [
    '/LICENSE', '/LICENSE.txt', '/NOTICE', '/THIRD-PARTY-NOTICES.md',
    '/vendor/audiobox/LICENSE', '/vendor/flac-decoder-0.2.11/LICENSES.txt',
    '/vendor/mediabunny-1.56.2/LICENSE', '/vendor/mpg123-decoder-1.0.3/LICENSES.txt',
  ];
  const legalFiles = new Map(licencePaths.map(path => [path, readFileSync(new URL('../public' + path, import.meta.url), 'utf8')]));
  const requests = [];
  const env = { ASSETS: { fetch: async request => {
    requests.push([new URL(request.url).pathname, request.method]);
    return new Response(request.method === 'HEAD' ? null : (legalFiles.get(new URL(request.url).pathname) ?? 'ordinary asset'), { headers: { 'content-type': 'text/markdown', 'cache-control': 'public, max-age=0, must-revalidate' } });
  } } };
  for (const [path, text] of legalFiles) for (const method of ['GET', 'HEAD']) {
    const response = await worker.fetch(new Request('https://prodj3000.m3dsai.com' + path, { method }), env, {});
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('content-type'), 'text/plain; charset=utf-8');
    assert.equal(response.headers.get('cache-control'), 'public, max-age=0, must-revalidate');
    assert.equal(await response.text(), method === 'HEAD' ? '' : text);
  }
  const ordinary = await worker.fetch(new Request('https://prodj3000.m3dsai.com/favicon.svg'), env, {});
  assert.equal(ordinary.headers.get('content-type'), 'text/markdown', 'other public assets pass through unchanged');
  assert.equal(await ordinary.text(), 'ordinary asset');
  const login = await worker.fetch(new Request('https://prodj3000.m3dsai.com/auth/login'), env, {});
  assert.equal(login.status, 200);
  const loginPage = await login.text();
  assert.ok(loginPage.includes('Source available for noncommercial use.'));
  assert.ok(loginPage.includes('href="/NOTICE">Attribution</a>'));
  assert.deepEqual(requests, [...legalFiles.keys()].flatMap(path => [[path, 'GET'], [path, 'HEAD']]).concat([['/favicon.svg', 'GET']]));
});
