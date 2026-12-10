import assert from 'node:assert/strict';
import test from 'node:test';
import './helpers/register-loader.mjs';
import { GET, OPTIONS } from '@/app/api/media-proxy/route';

function makeProxyRequest(targetUrl?: string, ip = '198.51.100.80'): Request {
  const qs = targetUrl === undefined ? '' : `?url=${encodeURIComponent(targetUrl)}`;
  return new Request(`https://scrolly.live/api/media-proxy${qs}`, {
    method: 'GET',
    headers: { 'x-forwarded-for': ip },
  });
}

test('OPTIONS /api/media-proxy returns 204 and sets ACAO only for allowed origins', async () => {
  const allowedReq = new Request('https://scrolly.live/api/media-proxy', {
    method: 'OPTIONS',
    headers: { origin: 'https://scrolly.live' },
  });
  const allowedRes = await OPTIONS(allowedReq);
  assert.equal(allowedRes.status, 204);
  assert.equal(allowedRes.headers.get('cross-origin-resource-policy'), 'same-origin');
  assert.equal(allowedRes.headers.get('access-control-allow-origin'), 'https://scrolly.live');
  assert.equal(allowedRes.headers.get('access-control-allow-methods'), 'GET, OPTIONS');

  const blockedReq = new Request('https://scrolly.live/api/media-proxy', {
    method: 'OPTIONS',
    headers: { origin: 'https://evil.example.com' },
  });
  const blockedRes = await OPTIONS(blockedReq);
  assert.equal(blockedRes.status, 204);
  assert.equal(blockedRes.headers.get('access-control-allow-origin'), null);
});

test('GET /api/media-proxy returns 400 for missing, malformed, non-HTTPS, or credentialed URLs', async () => {
  const missing = await GET(makeProxyRequest(undefined, '198.51.100.81'));
  assert.equal(missing.status, 400);
  assert.deepEqual(await missing.json(), { ok: false, error: 'missing_url' });

  const malformed = await GET(makeProxyRequest('not-a-valid-url', '198.51.100.81'));
  assert.equal(malformed.status, 400);
  assert.deepEqual(await malformed.json(), { ok: false, error: 'invalid_url' });

  const httpUrl = await GET(
    makeProxyRequest('http://images.pexels.com/photos/1.jpg', '198.51.100.81')
  );
  assert.equal(httpUrl.status, 400);
  assert.deepEqual(await httpUrl.json(), { ok: false, error: 'invalid_url' });

  const credUrl = await GET(
    makeProxyRequest('https://user:pass@images.pexels.com/photos/1.jpg', '198.51.100.81')
  );
  assert.equal(credUrl.status, 400);
  assert.deepEqual(await credUrl.json(), { ok: false, error: 'invalid_url' });
});

test('GET /api/media-proxy blocks SSRF targets, disallowed hosts, ports, and path traversal with 403', async () => {
  const forbiddenTargets = [
    'https://127.0.0.1/internal',
    'https://169.254.169.254/latest/meta-data/',
    'https://localhost/admin',
    'https://[::1]/secret',
    'https://evil.example.com/image.png',
    'https://images.pexels.com:8443/photos/1.jpg',
    'https://images.pexels.com/photos/a%2fb/secret.jpg',
    'https://images.pexels.com/photos/%00/secret.jpg',
    'https://images.pexels.com/photos//double-slash.jpg',
  ];

  for (const target of forbiddenTargets) {
    const res = await GET(makeProxyRequest(target, '198.51.100.82'));
    assert.equal(res.status, 403, `expected 403 for ${target}`);
    assert.deepEqual(await res.json(), { ok: false, error: 'forbidden_url' });
  }
});

test('GET /api/media-proxy enforces per-IP rate limiting with 429 and Retry-After', async () => {
  const ip = '198.51.100.89';
  globalThis.__scrollyRateLimitStore?.set(`media_proxy:${ip}`, {
    count: 60,
    resetAt: Date.now() + 30_000,
  });

  const res = await GET(makeProxyRequest('https://images.pexels.com/photos/1.jpg', ip));
  assert.equal(res.status, 429);
  assert.ok(Number(res.headers.get('retry-after')) >= 1);
  assert.deepEqual(await res.json(), { ok: false, error: 'rate_limited' });
});
