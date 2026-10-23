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

test('public notice uses UTF-8 without changing its bytes or other asset responses', async () => {
  const notice = readFileSync(new URL('../public/THIRD-PARTY-NOTICES.md', import.meta.url), 'utf8');
  const requests = [];
  const env = { ASSETS: { fetch: async request => {
    requests.push([new URL(request.url).pathname, request.method]);
    return new Response(request.method === 'HEAD' ? null : notice, { headers: { 'content-type': 'text/markdown', 'cache-control': 'public, max-age=0, must-revalidate' } });
  } } };
  for (const method of ['GET', 'HEAD']) {
    const response = await worker.fetch(new Request('https://prodj3000.m3dsai.com/THIRD-PARTY-NOTICES.md', { method }), env, {});
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('content-type'), 'text/plain; charset=utf-8');
    assert.equal(response.headers.get('cache-control'), 'public, max-age=0, must-revalidate');
    assert.equal(await response.text(), method === 'HEAD' ? '' : notice);
  }
  const ordinary = await worker.fetch(new Request('https://prodj3000.m3dsai.com/favicon.svg'), env, {});
  assert.equal(ordinary.headers.get('content-type'), 'text/markdown', 'other public assets pass through unchanged');
  assert.deepEqual(requests, [['/THIRD-PARTY-NOTICES.md', 'GET'], ['/THIRD-PARTY-NOTICES.md', 'HEAD'], ['/favicon.svg', 'GET']]);
});
