import assert from 'node:assert/strict';
import test from 'node:test';
import { checkRateLimit, extractClientIp } from '../lib/rateLimit.ts';

function resetRateLimitStores(): void {
  globalThis.__scrollyRateLimitStore?.clear();
  globalThis.__scrollyCriticalRateLimitStore?.clear();
  globalThis.__scrollyGlobalRateLimitStore?.clear();
}

function withEnv(
  overrides: Record<string, string | undefined>,
  fn: () => void
): void {
  const previous = new Map<string, string | undefined>();
  for (const [key, value] of Object.entries(overrides)) {
    previous.set(key, process.env[key]);
    if (value === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = value;
    }
  }
  try {
    fn();
  } finally {
    for (const [key, value] of previous.entries()) {
      if (value === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = value;
      }
    }
  }
}

test('extractClientIp ignores cf-connecting-ip when TRUST_CF_CONNECTING_IP is unset or not true', () => {
  const req = new Request('https://scrolly.live/api/db-status', {
    headers: {
      'x-forwarded-for': '198.51.100.5, 203.0.113.10',
      'cf-ray': '0123456789abcdef-IAD',
      'cf-connecting-ip': '198.51.100.42',
    },
  });

  withEnv({ TRUST_CF_CONNECTING_IP: undefined, TRUST_X_REAL_IP: undefined }, () => {
    assert.equal(extractClientIp(req), '203.0.113.10');
  });

  withEnv({ TRUST_CF_CONNECTING_IP: 'false' }, () => {
    assert.equal(extractClientIp(req), '203.0.113.10');
  });

  withEnv({ TRUST_CF_CONNECTING_IP: '1' }, () => {
    assert.equal(extractClientIp(req), '203.0.113.10');
  });
});

test('extractClientIp trusts cf-connecting-ip only when TRUST_CF_CONNECTING_IP=true and cf-ray is valid', () => {
  const validCfReq = new Request('https://scrolly.live/api/db-status', {
    headers: {
      'x-forwarded-for': '203.0.113.10',
      'cf-ray': '0123456789abcdef-IAD',
      'cf-connecting-ip': '198.51.100.42',
    },
  });

  const invalidRayReq = new Request('https://scrolly.live/api/db-status', {
    headers: {
      'x-forwarded-for': '203.0.113.10',
      'cf-ray': 'not-a-valid-ray',
      'cf-connecting-ip': '198.51.100.42',
    },
  });

  withEnv({ TRUST_CF_CONNECTING_IP: 'true' }, () => {
    assert.equal(extractClientIp(validCfReq), '198.51.100.42');
    assert.equal(extractClientIp(invalidRayReq), '203.0.113.10');
  });
});

test('extractClientIp ignores x-real-ip unless TRUST_X_REAL_IP=true', () => {
  const req = new Request('https://scrolly.live/api/db-status', {
    headers: {
      'x-real-ip': '198.51.100.99',
    },
  });

  withEnv({ TRUST_CF_CONNECTING_IP: undefined, TRUST_X_REAL_IP: undefined }, () => {
    assert.equal(extractClientIp(req), 'unknown');
  });

  withEnv({ TRUST_X_REAL_IP: 'false' }, () => {
    assert.equal(extractClientIp(req), 'unknown');
  });

  withEnv({ TRUST_X_REAL_IP: 'true' }, () => {
    assert.equal(extractClientIp(req), '198.51.100.99');
  });
});

test('extractClientIp prefers rightmost x-forwarded-for over x-real-ip even when TRUST_X_REAL_IP=true', () => {
  const req = new Request('https://scrolly.live/api/db-status', {
    headers: {
      'x-forwarded-for': '192.0.2.1, 203.0.113.77',
      'x-real-ip': '198.51.100.99',
    },
  });

  withEnv({ TRUST_CF_CONNECTING_IP: undefined, TRUST_X_REAL_IP: 'true' }, () => {
    assert.equal(extractClientIp(req), '203.0.113.77');
  });
});

test('checkRateLimit isolates global, email, and burst buckets from 20,000+ per-IP keys', () => {
  resetRateLimitStores();

  const windowMs = 60 * 60_000;
  // Exhaust a global bucket, a per-email bucket, and a burst bucket.
  assert.equal(checkRateLimit('auth_request_otp_global', 1, windowMs).allowed, true);
  assert.equal(checkRateLimit('auth_request_otp_global', 1, windowMs).allowed, false);

  assert.equal(checkRateLimit('contact_global', 1, windowMs).allowed, true);
  assert.equal(checkRateLimit('contact_global', 1, windowMs).allowed, false);

  assert.equal(
    checkRateLimit('auth_request_otp_email:victim@example.com', 1, windowMs).allowed,
    true
  );
  assert.equal(
    checkRateLimit('auth_request_otp_email:victim@example.com', 1, windowMs).allowed,
    false
  );

  assert.equal(
    checkRateLimit('auth_request_otp_burst:victim@example.com', 1, windowMs).allowed,
    true
  );
  assert.equal(
    checkRateLimit('auth_request_otp_burst:victim@example.com', 1, windowMs).allowed,
    false
  );

  // Flood the default IP store past MAX_STORE_ENTRIES (20,000).
  for (let i = 0; i < 20_500; i += 1) {
    const res = checkRateLimit(`db_status:198.51.${Math.floor(i / 256)}.${i % 256}`, 20, windowMs);
    assert.equal(res.allowed, true);
  }

  // Active global, per-email, and burst buckets must NOT have been evicted.
  assert.equal(checkRateLimit('auth_request_otp_global', 1, windowMs).allowed, false);
  assert.equal(checkRateLimit('contact_global', 1, windowMs).allowed, false);
  assert.equal(
    checkRateLimit('auth_request_otp_email:victim@example.com', 1, windowMs).allowed,
    false
  );
  assert.equal(
    checkRateLimit('auth_request_otp_burst:victim@example.com', 1, windowMs).allowed,
    false
  );

  resetRateLimitStores();
});

test('checkRateLimit does not let user-controlled suffixes route IP/pair keys into global or critical partitions', () => {
  resetRateLimitStores();

  const windowMs = 60_000;
  checkRateLimit('auth_request_otp_pair:203.0.113.10:user_global@example.com', 3, windowMs);
  checkRateLimit('db_status:198.51.100.1_email', 20, windowMs);

  assert.equal(globalThis.__scrollyGlobalRateLimitStore?.size ?? 0, 0);
  assert.equal(globalThis.__scrollyCriticalRateLimitStore?.size ?? 0, 0);
  assert.equal(globalThis.__scrollyRateLimitStore?.size, 2);

  resetRateLimitStores();
});
