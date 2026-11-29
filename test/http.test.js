import test from 'node:test';
import assert from 'node:assert/strict';
import { json, readJson, SECURITY_HEADERS, withSecurityHeaders } from '../src/lib/http.js';

test('json responses are uncached and carry security headers', async () => {
  const response = json({ ok: true }, 201, { 'Retry-After': 30 });
  assert.equal(response.status, 201);
  assert.equal(response.headers.get('Content-Type'), 'application/json; charset=utf-8');
  assert.equal(response.headers.get('Cache-Control'), 'no-store');
  assert.equal(response.headers.get('Retry-After'), '30');
  for (const [name, value] of Object.entries(SECURITY_HEADERS)) {
    assert.equal(response.headers.get(name), value);
  }
  assert.deepEqual(await response.json(), { ok: true });
});

test('readJson parses object bodies and permits an empty body', async () => {
  const post = (body) => new Request('https://example.com', { method: 'POST', body });
  assert.deepEqual(await readJson(post('{"name":"Party"}')), { name: 'Party' });
  assert.deepEqual(await readJson(post('')), {});
});

test('readJson rejects invalid, non-object, and oversized bodies', async () => {
  const post = (body, headers = {}) => new Request('https://example.com', { method: 'POST', body, headers });
  await assert.rejects(() => readJson(post('{broken')), /valid JSON/);
  await assert.rejects(() => readJson(post('null')), /JSON object/);
  await assert.rejects(() => readJson(post('[]')), /JSON object/);
  await assert.rejects(() => readJson(post('"text"')), /JSON object/);
  await assert.rejects(() => readJson(post('x'.repeat(40)), 16), /too large/);
  await assert.rejects(
    () => readJson(post('é'.repeat(20)), 30),
    /too large/,
    'limits are measured in bytes, not JavaScript characters'
  );
  await assert.rejects(
    () => readJson(post('{}', { 'Content-Length': '1000' }), 16),
    /too large/
  );
});

test('withSecurityHeaders preserves status and body while adding headers', async () => {
  const original = new Response('asset', {
    status: 200,
    headers: { 'Content-Type': 'text/html', 'Cache-Control': 'public, max-age=60' },
  });
  const secured = withSecurityHeaders(original);
  assert.equal(secured.status, 200);
  assert.equal(secured.headers.get('Content-Type'), 'text/html');
  assert.equal(secured.headers.get('Cache-Control'), 'public, max-age=60');
  assert.equal(secured.headers.get('X-Content-Type-Options'), 'nosniff');
  assert.equal(await secured.text(), 'asset');
});
