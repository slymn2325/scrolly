import assert from 'node:assert/strict';
import net from 'node:net';
import { after, before, beforeEach, describe, it } from 'node:test';
import {
  checkRateLimit,
  consumeXpBudget,
  createRateLimitRedisClient,
  extractClientIp,
  isIpInCidr,
  resetRateLimitStoresForTesting,
} from '../lib/rateLimit.ts';

interface StoredEntry {
  value: number;
  expiresAt: number;
}

/**
 * Lightweight in-process TCP RESP2 Redis server for deterministic integration tests
 * using real ioredis sockets, concurrent commands, multi-dyno clients, and outages.
 */
class LocalRespRedisServer {
  private server: net.Server;
  private sockets = new Set<net.Socket>();
  public store = new Map<string, StoredEntry>();
  public hangDelayMs = 0;
  public port = 0;

  constructor() {
    this.server = net.createServer((socket) => {
      this.sockets.add(socket);
      socket.on('close', () => this.sockets.delete(socket));

      let buf = Buffer.alloc(0);
      socket.on('data', (chunk) => {
        buf = Buffer.concat([buf, chunk]);
        while (true) {
          const parsed = this.tryParseRespArray(buf);
          if (!parsed) break;
          buf = buf.subarray(parsed.bytesConsumed);
          this.handleCommand(socket, parsed.args);
        }
      });
    });
  }

  async start(): Promise<string> {
    await new Promise<void>((resolve, reject) => {
      this.server.once('error', reject);
      this.server.listen(0, '127.0.0.1', () => {
        const addr = this.server.address();
        if (addr && typeof addr === 'object') {
          this.port = addr.port;
        }
        resolve();
      });
    });
    return `redis://127.0.0.1:${this.port}`;
  }

  async stop(): Promise<void> {
    for (const s of this.sockets) {
      s.destroy();
    }
    this.sockets.clear();
    await new Promise<void>((resolve) => {
      this.server.close(() => resolve());
    });
  }

  private tryParseRespArray(buf: Buffer): { args: string[]; bytesConsumed: number } | null {
    if (buf.length === 0) return null;
    if (buf[0] !== 0x2a) {
      // Inline command fallback
      const eol = buf.indexOf('\r\n');
      if (eol === -1) return null;
      const line = buf.subarray(0, eol).toString('utf8').trim();
      return { args: line ? line.split(/\s+/) : [], bytesConsumed: eol + 2 };
    }

    const firstEol = buf.indexOf('\r\n');
    if (firstEol === -1) return null;
    const count = Number(buf.subarray(1, firstEol).toString('utf8'));
    if (!Number.isInteger(count) || count < 0) return null;

    let offset = firstEol + 2;
    const args: string[] = [];
    for (let i = 0; i < count; i += 1) {
      if (offset >= buf.length || buf[offset] !== 0x24) return null;
      const lenEol = buf.indexOf('\r\n', offset);
      if (lenEol === -1) return null;
      const strLen = Number(buf.subarray(offset + 1, lenEol).toString('utf8'));
      const dataStart = lenEol + 2;
      const dataEnd = dataStart + strLen;
      if (dataEnd + 2 > buf.length) return null;
      args.push(buf.subarray(dataStart, dataEnd).toString('utf8'));
      offset = dataEnd + 2;
    }

    return { args, bytesConsumed: offset };
  }

  private getEntry(key: string, now: number): StoredEntry | null {
    const entry = this.store.get(key);
    if (!entry) return null;
    if (now >= entry.expiresAt) {
      this.store.delete(key);
      return null;
    }
    return entry;
  }

  private handleCommand(socket: net.Socket, args: string[]): void {
    const cmd = (args[0] || '').toUpperCase();
    const respond = (payload: string) => {
      if (socket.destroyed) return;
      if (this.hangDelayMs > 0 && cmd === 'EVAL') {
        setTimeout(() => {
          if (!socket.destroyed) socket.write(payload);
        }, this.hangDelayMs);
      } else {
        socket.write(payload);
      }
    };

    if (cmd === 'PING') {
      respond('+PONG\r\n');
      return;
    }
    if (cmd === 'QUIT') {
      respond('+OK\r\n');
      socket.end();
      return;
    }
    if (cmd === 'CLIENT' || cmd === 'SELECT') {
      respond('+OK\r\n');
      return;
    }
    if (cmd === 'INFO') {
      const info = 'redis_version:7.2.0\r\n';
      respond(`$${Buffer.byteLength(info)}\r\n${info}\r\n`);
      return;
    }
    if (cmd === 'EVAL') {
      const script = args[1] || '';
      const numKeys = Number(args[2] || '0');
      const keys = args.slice(3, 3 + numKeys);
      const argv = args.slice(3 + numKeys);
      const now = Date.now();

      if (numKeys === 1 && script.includes('maxReq')) {
        const key = keys[0];
        const maxReq = Number(argv[0]);
        const windowMs = Number(argv[1]);
        const existing = this.getEntry(key, now);
        if (existing && existing.value >= maxReq) {
          const pttl = Math.max(1, existing.expiresAt - now);
          respond(`*2\r\n:0\r\n:${pttl}\r\n`);
          return;
        }
        if (!existing) {
          this.store.set(key, { value: 1, expiresAt: now + windowMs });
        } else {
          existing.value += 1;
        }
        respond('*2\r\n:1\r\n:0\r\n');
        return;
      }

      if (numKeys === 2 && script.includes('cap10m')) {
        const [key10m, key24h] = keys;
        const requested = Number(argv[0]);
        const cap10m = Number(argv[1]);
        const win10m = Number(argv[2]);
        const cap24h = Number(argv[3]);
        const win24h = Number(argv[4]);

        if (requested <= 0) {
          respond(':0\r\n');
          return;
        }

        const e10m = this.getEntry(key10m, now);
        const e24h = this.getEntry(key24h, now);
        const used10m = e10m?.value ?? 0;
        const used24h = e24h?.value ?? 0;
        const rem10m = Math.max(0, cap10m - used10m);
        const rem24h = Math.max(0, cap24h - used24h);
        const granted = Math.min(requested, rem10m, rem24h);

        if (granted > 0) {
          if (!e10m) {
            this.store.set(key10m, { value: granted, expiresAt: now + win10m });
          } else {
            e10m.value += granted;
          }
          if (!e24h) {
            this.store.set(key24h, { value: granted, expiresAt: now + win24h });
          } else {
            e24h.value += granted;
          }
        }
        respond(`:${granted}\r\n`);
        return;
      }

      respond('-ERR unsupported script\r\n');
      return;
    }

    respond(`-ERR unknown command '${cmd}'\r\n`);
  }
}

function makeRequest(headers: Record<string, string>): Request {
  return new Request('https://scrolly.live/api/facts/translate', {
    method: 'POST',
    headers,
  });
}

describe('extractClientIp proxy verification', () => {
  const envKeys = [
    'TRUST_CF_CONNECTING_IP',
    'CF_ORIGIN_SECRET',
    'CF_ORIGIN_SECRET_HEADER',
    'TRUSTED_PROXY_CIDRS',
  ] as const;
  const savedEnv: Record<string, string | undefined> = {};

  beforeEach(() => {
    for (const k of envKeys) {
      savedEnv[k] = process.env[k];
      delete process.env[k];
    }
  });

  after(() => {
    for (const k of envKeys) {
      if (savedEnv[k] === undefined) delete process.env[k];
      else process.env[k] = savedEnv[k];
    }
  });

  it('ignores forged CF-Ray and CF-Connecting-IP headers by default and uses rightmost X-Forwarded-For', () => {
    const req = makeRequest({
      'cf-ray': '8a1b2c3d4e5f6789-IST',
      'cf-connecting-ip': '198.51.100.42',
      'x-forwarded-for': '203.0.113.10, 198.51.100.99',
    });
    assert.equal(extractClientIp(req), '198.51.100.99');
  });

  it('never trusts unverified X-Real-IP headers', () => {
    const reqOnlyRealIp = makeRequest({
      'x-real-ip': '203.0.113.77',
    });
    assert.equal(extractClientIp(reqOnlyRealIp), 'unknown');

    const reqBoth = makeRequest({
      'x-real-ip': '203.0.113.77',
      'x-forwarded-for': '198.51.100.5',
    });
    assert.equal(extractClientIp(reqBoth), '198.51.100.5');
  });

  it('ignores CF-Connecting-IP even when TRUST_CF_CONNECTING_IP=true if no origin verification is configured', () => {
    process.env.TRUST_CF_CONNECTING_IP = 'true';
    const req = makeRequest({
      'cf-ray': '8a1b2c3d4e5f6789-IST',
      'cf-connecting-ip': '198.51.100.42',
      'x-forwarded-for': '203.0.113.55',
    });
    assert.equal(extractClientIp(req), '203.0.113.55');
  });

  it('accepts CF-Connecting-IP when TRUST_CF_CONNECTING_IP=true and CF_ORIGIN_SECRET matches', () => {
    process.env.TRUST_CF_CONNECTING_IP = 'true';
    process.env.CF_ORIGIN_SECRET = 'super-secret-origin-token-123';

    const validReq = makeRequest({
      'cf-connecting-ip': '198.51.100.42',
      'x-cf-origin-secret': 'super-secret-origin-token-123',
      'x-forwarded-for': '173.245.48.10',
    });
    assert.equal(extractClientIp(validReq), '198.51.100.42');

    const wrongSecretReq = makeRequest({
      'cf-connecting-ip': '198.51.100.42',
      'x-cf-origin-secret': 'wrong-secret',
      'x-forwarded-for': '203.0.113.88',
    });
    assert.equal(extractClientIp(wrongSecretReq), '203.0.113.88');
  });

  it('accepts CF-Connecting-IP when TRUST_CF_CONNECTING_IP=true and rightmost XFF matches TRUSTED_PROXY_CIDRS (IPv4 & IPv6)', () => {
    process.env.TRUST_CF_CONNECTING_IP = 'true';
    process.env.TRUSTED_PROXY_CIDRS = '173.245.48.0/20, 2400:cb00::/32';

    const ipv4ProxyReq = makeRequest({
      'cf-connecting-ip': '198.51.100.7',
      'x-forwarded-for': '198.51.100.7, 173.245.48.12',
    });
    assert.equal(extractClientIp(ipv4ProxyReq), '198.51.100.7');

    const ipv6ProxyReq = makeRequest({
      'cf-connecting-ip': '2001:db8::1',
      'x-forwarded-for': '2001:db8::1, 2400:cb00:2048:1::c629:d7a2',
    });
    assert.equal(extractClientIp(ipv6ProxyReq), '2001:db8::1');

    // Attacker spoofs a Cloudflare IP on the left, but rightmost Heroku hop is untrusted
    const spoofedLeftXff = makeRequest({
      'cf-connecting-ip': '198.51.100.99',
      'x-forwarded-for': '173.245.48.12, 203.0.113.200',
    });
    assert.equal(extractClientIp(spoofedLeftXff), '203.0.113.200');
  });

  it('evaluates IPv4 and IPv6 CIDR ranges accurately', () => {
    assert.equal(isIpInCidr('173.245.48.1', '173.245.48.0/20'), true);
    assert.equal(isIpInCidr('173.245.63.254', '173.245.48.0/20'), true);
    assert.equal(isIpInCidr('173.245.64.1', '173.245.48.0/20'), false);
    assert.equal(isIpInCidr('::ffff:173.245.48.5', '173.245.48.0/20'), true);
    assert.equal(isIpInCidr('2400:cb00::1', '2400:cb00::/32'), true);
    assert.equal(isIpInCidr('2400:cb01::1', '2400:cb00::/32'), false);
  });
});

describe('Redis-backed checkRateLimit and consumeXpBudget integration', () => {
  let redisServer: LocalRespRedisServer;
  let redisUrl: string;
  let savedRedisUrl: string | undefined;

  before(async () => {
    savedRedisUrl = process.env.REDIS_URL;
    redisServer = new LocalRespRedisServer();
    redisUrl = await redisServer.start();
  });

  beforeEach(async () => {
    redisServer.store.clear();
    redisServer.hangDelayMs = 0;
    process.env.REDIS_URL = redisUrl;
    await resetRateLimitStoresForTesting();
  });

  after(async () => {
    await resetRateLimitStoresForTesting();
    if (savedRedisUrl === undefined) delete process.env.REDIS_URL;
    else process.env.REDIS_URL = savedRedisUrl;
    await redisServer.stop();
  });

  it('enforces checkRateLimit atomically under concurrent requests', async () => {
    const client = createRateLimitRedisClient(redisUrl);
    try {
      const results = await Promise.all(
        Array.from({ length: 25 }, () =>
          checkRateLimit('facts_translate:203.0.113.5', 10, 60_000, { client })
        )
      );
      const allowedCount = results.filter((r) => r.allowed).length;
      const blocked = results.filter((r) => !r.allowed);
      assert.equal(allowedCount, 10);
      assert.equal(blocked.length, 15);
      for (const b of blocked) {
        assert.ok(b.retryAfterSec >= 1);
      }
    } finally {
      client.disconnect();
    }
  });

  it('shares rate-limit state across independent dyno clients and resets after windowMs', async () => {
    const dynoA = createRateLimitRedisClient(redisUrl);
    const dynoB = createRateLimitRedisClient(redisUrl);
    try {
      const r1 = await checkRateLimit('auth_request_otp_ip:198.51.100.1', 3, 250, {
        client: dynoA,
      });
      const r2 = await checkRateLimit('auth_request_otp_ip:198.51.100.1', 3, 250, {
        client: dynoB,
      });
      const r3 = await checkRateLimit('auth_request_otp_ip:198.51.100.1', 3, 250, {
        client: dynoA,
      });
      const r4 = await checkRateLimit('auth_request_otp_ip:198.51.100.1', 3, 250, {
        client: dynoB,
      });

      assert.equal(r1.allowed, true);
      assert.equal(r2.allowed, true);
      assert.equal(r3.allowed, true);
      assert.equal(r4.allowed, false);
      assert.ok(r4.retryAfterSec >= 1);

      await new Promise((resolve) => setTimeout(resolve, 280));

      const r5 = await checkRateLimit('auth_request_otp_ip:198.51.100.1', 3, 250, {
        client: dynoB,
      });
      assert.equal(r5.allowed, true);
    } finally {
      dynoA.disconnect();
      dynoB.disconnect();
    }
  });

  it('hashes sensitive identifiers so raw emails and device IDs never appear in Redis keys', async () => {
    const client = createRateLimitRedisClient(redisUrl);
    try {
      await checkRateLimit('auth_request_otp_email:alice.secret@example.com', 3, 60_000, {
        client,
      });
      await consumeXpBudget('device-private-uuid-987654', 100, { client });

      const keys = Array.from(redisServer.store.keys());
      assert.ok(keys.length >= 3);
      for (const k of keys) {
        assert.ok(k.startsWith('scrolly:'));
        assert.equal(k.includes('alice.secret@example.com'), false);
        assert.equal(k.includes('device-private-uuid-987654'), false);
      }
    } finally {
      client.disconnect();
    }
  });

  it('enforces 600 XP / 10m and 2,500 XP / 24h caps atomically across concurrent multi-dyno writes', async () => {
    const dynoA = createRateLimitRedisClient(redisUrl);
    const dynoB = createRateLimitRedisClient(redisUrl);
    try {
      // 20 concurrent requests of 50 XP (1,000 requested) split across two dynos -> must grant exactly 600
      const grants = await Promise.all(
        Array.from({ length: 20 }, (_, i) =>
          consumeXpBudget('player-multi-dyno', 50, {
            client: i % 2 === 0 ? dynoA : dynoB,
          })
        )
      );
      const total10m = grants.reduce((acc, v) => acc + v, 0);
      assert.equal(total10m, 600);

      // Simulate 10m window expiring 4 more times within the same 24h window
      let total24h = total10m;
      for (let round = 0; round < 5; round += 1) {
        for (const key of redisServer.store.keys()) {
          if (key.startsWith('scrolly:xp_10m:')) {
            redisServer.store.delete(key);
          }
        }
        const granted = await consumeXpBudget('player-multi-dyno', 600, {
          client: round % 2 === 0 ? dynoB : dynoA,
        });
        total24h += granted;
      }

      assert.equal(total24h, 2_500);

      // Additional request after 24h cap is exhausted returns 0
      for (const key of redisServer.store.keys()) {
        if (key.startsWith('scrolly:xp_10m:')) {
          redisServer.store.delete(key);
        }
      }
      const afterCap = await consumeXpBudget('player-multi-dyno', 100, { client: dynoA });
      assert.equal(afterCap, 0);
    } finally {
      dynoA.disconnect();
      dynoB.disconnect();
    }
  });

  it('applies fallback-memory on read routes and fail-closed on paid routes during a Redis outage', async () => {
    const unreachableClient = createRateLimitRedisClient('redis://127.0.0.1:1', {
      connectTimeout: 200,
      commandTimeout: 200,
      retryStrategy: () => null,
    });
    try {
      const readRes = await checkRateLimit('facts_get:203.0.113.10', 5, 60_000, {
        client: unreachableClient,
        onRedisError: 'fallback-memory',
      });
      assert.equal(readRes.allowed, true);

      const paidRes = await checkRateLimit('facts_translate:203.0.113.10', 30, 60_000, {
        client: unreachableClient,
        onRedisError: 'fail-closed',
      });
      assert.equal(paidRes.allowed, false);
      assert.ok(paidRes.retryAfterSec >= 5);

      const strictRes1 = await checkRateLimit('strict_route:203.0.113.10', 4, 60_000, {
        client: unreachableClient,
        onRedisError: 'strict-local',
      });
      const strictRes2 = await checkRateLimit('strict_route:203.0.113.10', 4, 60_000, {
        client: unreachableClient,
        onRedisError: 'strict-local',
      });
      assert.equal(strictRes1.allowed, true);
      assert.equal(strictRes2.allowed, false);
    } finally {
      unreachableClient.disconnect();
    }
  });

  it('enforces short command timeouts when Redis stalls instead of blocking handlers', async () => {
    const client = createRateLimitRedisClient(redisUrl, {
      commandTimeout: 200,
    });
    try {
      // Prime connection first
      const ok = await checkRateLimit('timeout_test:1', 5, 60_000, { client });
      assert.equal(ok.allowed, true);

      // Stall subsequent EVAL commands beyond commandTimeout
      redisServer.hangDelayMs = 1_500;
      const start = Date.now();
      const paidBlocked = await checkRateLimit('timeout_test:2', 5, 60_000, {
        client,
        onRedisError: 'fail-closed',
      });
      const elapsed = Date.now() - start;

      assert.equal(paidBlocked.allowed, false);
      assert.ok(elapsed < 1_000, `Expected command timeout < 1000ms, took ${elapsed}ms`);
    } finally {
      client.disconnect();
    }
  });

  it('falls back cleanly to bounded in-memory stores in local dev when REDIS_URL is unset', async () => {
    delete process.env.REDIS_URL;
    await resetRateLimitStoresForTesting();

    const r1 = await checkRateLimit('dev_route:127.0.0.1', 2, 60_000);
    const r2 = await checkRateLimit('dev_route:127.0.0.1', 2, 60_000);
    const r3 = await checkRateLimit('dev_route:127.0.0.1', 2, 60_000);
    assert.equal(r1.allowed, true);
    assert.equal(r2.allowed, true);
    assert.equal(r3.allowed, false);

    const xp1 = await consumeXpBudget('dev-device', 500);
    const xp2 = await consumeXpBudget('dev-device', 500);
    assert.equal(xp1, 500);
    assert.equal(xp2, 100);
  });
});
