import assert from 'node:assert/strict';
import test from 'node:test';
import './helpers/register-loader.mjs';
import {
  ALLOWED_MEDIA_HOSTS,
  buildSafeMediaUrlString,
  isBadMediaUrlRequest,
  isBlockedMediaHost,
} from '@/lib/mediaProxyPolicy';

test('isBlockedMediaHost blocks loopback, private, link-local, internal, and non-public IPv6 hosts', () => {
  const blockedHosts = [
    '',
    'localhost',
    'api.localhost',
    'service.local',
    'metadata.google.internal',
    '127.0.0.1',
    '10.0.0.1',
    '172.16.0.1',
    '172.31.255.254',
    '192.168.1.10',
    '169.254.169.254',
    '100.64.0.1',
    '0.0.0.0',
    '224.0.0.1',
    '::1',
    '[::1]',
    'fc00::1',
    'fe80::1',
    '::ffff:127.0.0.1',
    '::ffff:10.0.0.5',
    '::ffff:7f00:1',
    '2001:db8::1',
    '2002:7f00:1::1',
  ];

  for (const host of blockedHosts) {
    assert.equal(isBlockedMediaHost(host), true, `expected ${host || '<empty>'} to be blocked`);
  }
});

test('isBlockedMediaHost allows public IPv4, public IPv6, and public domain names', () => {
  const allowedHosts = [
    '8.8.8.8',
    '1.1.1.1',
    '2606:4700:4700::1111',
    'images.pexels.com',
    'media.giphy.com',
  ];

  for (const host of allowedHosts) {
    assert.equal(isBlockedMediaHost(host), false, `expected ${host} to be allowed`);
  }
});

test('isBadMediaUrlRequest rejects non-https URLs and embedded credentials', () => {
  assert.equal(isBadMediaUrlRequest(new URL('http://images.pexels.com/photos/1.jpg')), true);
  assert.equal(
    isBadMediaUrlRequest(new URL('https://user:pass@images.pexels.com/photos/1.jpg')),
    true
  );
  assert.equal(isBadMediaUrlRequest(new URL('https://user@images.pexels.com/photos/1.jpg')), true);
  assert.equal(isBadMediaUrlRequest(new URL('https://images.pexels.com/photos/1.jpg')), false);
});

test('buildSafeMediaUrlString accepts allowlisted HTTPS hosts and encodes path and query safely', () => {
  assert.ok(ALLOWED_MEDIA_HOSTS.has('images.pexels.com'));
  assert.ok(ALLOWED_MEDIA_HOSTS.has('media.giphy.com'));
  assert.ok(ALLOWED_MEDIA_HOSTS.has('apod.nasa.gov'));

  const pexels = buildSafeMediaUrlString(
    new URL('https://images.pexels.com/photos/12345/space%20nebula.jpeg?auto=compress&w=800')
  );
  assert.equal(
    pexels,
    'https://images.pexels.com/photos/12345/space%20nebula.jpeg?auto=compress&w=800'
  );

  const giphy = buildSafeMediaUrlString(new URL('https://media.giphy.com/media/abc123/giphy.gif'));
  assert.equal(giphy, 'https://media.giphy.com/media/abc123/giphy.gif');
});

test('buildSafeMediaUrlString rejects non-allowlisted hosts, custom ports, and traversal attempts', () => {
  const rejectedUrls = [
    'http://images.pexels.com/photos/1.jpg',
    'https://evil.example.com/photos/1.jpg',
    'https://images.pexels.com.evil.example/photos/1.jpg',
    'https://images.pexels.com:8443/photos/1.jpg',
    'https://127.0.0.1/photos/1.jpg',
    'https://169.254.169.254/latest/meta-data/',
    'https://user:pass@images.pexels.com/photos/1.jpg',
    'https://images.pexels.com/photos/a%2fb/secret.jpg',
    'https://images.pexels.com/photos/%00/secret.jpg',
    'https://images.pexels.com/photos//double-slash.jpg',
  ];

  for (const raw of rejectedUrls) {
    assert.equal(buildSafeMediaUrlString(new URL(raw)), null, `expected ${raw} to be rejected`);
  }
});
