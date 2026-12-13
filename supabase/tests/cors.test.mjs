import test from 'node:test';
import assert from 'node:assert/strict';
import { createHandler, exactOrigins } from '../functions/memory-media/protocol.mjs';

test('CORS permits only exact release and loopback origins, including error responses', async () => {
  const origins = ['https://memory-map.example.org', 'http://127.0.0.1:8766'];
  const handler = createHandler({ authenticate() { throw new Error('invalid JWT'); } }, origins);
  for (const origin of [...origins, 'https://evil.example', 'https://memory-map.example.org.evil.example', 'https://preview.memory-map.example.org', 'null']) {
    const allowed = origins.includes(origin);
    const preflight = await handler(new Request('https://backend.example/recover', { method: 'OPTIONS', headers: { Origin: origin } }));
    assert.equal(preflight.status, allowed ? 204 : 403);
    assert.equal(preflight.headers.get('access-control-allow-origin'), allowed ? origin : null);
    assert.equal(preflight.headers.get('vary'), 'Origin');
    const post = await handler(new Request('https://backend.example/recover', { method: 'POST', headers: { Origin: origin, Authorization: 'Bearer invalid' } }));
    assert.equal(post.headers.get('access-control-allow-origin'), allowed ? origin : null);
    assert.equal(post.status, allowed ? 503 : 403);
  }
});

test('CORS configuration rejects wildcard, paths, credentials, malformed or insecure remote origins', () => {
  for (const value of [undefined, [], ['*'], ['null'], ['https://example.org/'], ['https://example.org/path'], ['https://user:pass@example.org'], ['http://example.org'], ['https://*.example.org'], ['https://example.org', undefined]]) {
    assert.throws(() => exactOrigins(value), /MMP_ENV/);
  }
  assert.equal(exactOrigins('https://example.org').size, 1);
});
