import assert from 'node:assert/strict';
import { register } from 'node:module';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const loaderSource = `
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const root = ${JSON.stringify(root)};

function tryResolveTsFile(basePath) {
  const candidates = [
    basePath,
    basePath + '.ts',
    basePath + '.tsx',
    path.join(basePath, 'index.ts'),
    path.join(basePath, 'index.tsx'),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
      return pathToFileURL(candidate).href;
    }
  }
  return null;
}

export async function resolve(specifier, context, nextResolve) {
  if (specifier.startsWith('@/')) {
    const target = path.resolve(root, specifier.slice(2));
    const resolved = tryResolveTsFile(target);
    if (resolved) return { url: resolved, shortCircuit: true };
  }
  if ((specifier.startsWith('./') || specifier.startsWith('../')) && context.parentURL?.startsWith('file:')) {
    const parentDir = path.dirname(new URL(context.parentURL).pathname.replace(/^\\/([A-Za-z]:)/, '$1'));
    const target = path.resolve(parentDir, specifier);
    const resolved = tryResolveTsFile(target);
    if (resolved) return { url: resolved, shortCircuit: true };
  }
  if (specifier === 'next/server') {
    const nextServerPath = path.resolve(root, 'node_modules/next/server.js');
    if (fs.existsSync(nextServerPath)) {
      return { url: pathToFileURL(nextServerPath).href, shortCircuit: true };
    }
  }
  return nextResolve(specifier, context);
}

export async function load(url, context, nextLoad) {
  if (url.endsWith('.json') && url.startsWith('file:')) {
    const filePath = new URL(url).pathname.replace(/^\\/([A-Za-z]:)/, '$1');
    return {
      format: 'module',
      shortCircuit: true,
      source: 'export default ' + fs.readFileSync(filePath, 'utf8') + ';',
    };
  }
  return nextLoad(url, context);
}
`;

register(`data:text/javascript,${encodeURIComponent(loaderSource)}`);

function withEnv<T>(
  overrides: Record<string, string | undefined>,
  fn: () => T | Promise<T>
): Promise<T> {
  const env = process.env as Record<string, string | undefined>;
  const previous: Record<string, string | undefined> = {};
  for (const key of Object.keys(overrides)) {
    previous[key] = env[key];
    if (overrides[key] === undefined) {
      delete env[key];
    } else {
      env[key] = overrides[key];
    }
  }
  return Promise.resolve()
    .then(fn)
    .finally(() => {
      for (const key of Object.keys(overrides)) {
        if (previous[key] === undefined) {
          delete env[key];
        } else {
          env[key] = previous[key];
        }
      }
    });
}

test('production without signing secrets fails closed on verification while signing and getSigningSecret still throw', async () => {
  const security = await import(
    pathToFileURL(path.join(root, 'lib/requestSecurity.ts')).href
  );

  const errorCalls: unknown[][] = [];
  const originalConsoleError = console.error;
  console.error = (...args: unknown[]) => {
    errorCalls.push(args);
  };

  try {
    await withEnv(
      {
        NODE_ENV: 'production',
        AUTH_SECRET: undefined,
        SESSION_SECRET: undefined,
      },
      () => {
        assert.equal(security.isSigningSecretConfigured(), false);

        assert.throws(() => security.getSigningSecret(), /AUTH_SECRET/);
        assert.throws(() => security.signScopedToken('device', 'device-1234'), /AUTH_SECRET/);
        assert.throws(() => security.computeOpaquePublicLeaderboardId('device-1234'), /AUTH_SECRET/);

        assert.equal(security.verifyScopedToken('device', 'device-1234.fakesignature'), null);
        assert.equal(security.verifyScopedToken('actor', 'actor-12345678.fakesignature'), null);

        const deviceRequest = new Request('https://scrolly.live/api/leaderboard', {
          headers: {
            cookie: `${security.DEVICE_COOKIE_NAME}=device-1234.fakesignature`,
          },
        });
        assert.equal(security.readSignedDeviceIdFromRequest(deviceRequest), null);

        const actorRequest = new Request('https://scrolly.live/api/duels/ABC123', {
          headers: {
            cookie: `${security.DUEL_ACTOR_COOKIE_NAME}=actor-12345678.fakesignature`,
          },
        });
        assert.equal(security.readSignedDuelActorFromRequest(actorRequest), null);

        assert.equal(
          errorCalls.length,
          1,
          'missing signing secret warning should be logged once and deduplicated'
        );
      }
    );
  } finally {
    console.error = originalConsoleError;
  }
});

test('isSigningSecretConfigured and token signing/verification work with configured production secret and outside production', async () => {
  const security = await import(
    pathToFileURL(path.join(root, 'lib/requestSecurity.ts')).href
  );

  await withEnv(
    {
      NODE_ENV: 'development',
      AUTH_SECRET: undefined,
      SESSION_SECRET: undefined,
    },
    () => {
      assert.equal(security.isSigningSecretConfigured(), true);
      const token = security.signScopedToken('device', 'dev-device-001');
      assert.equal(security.verifyScopedToken('device', token), 'dev-device-001');
    }
  );

  await withEnv(
    {
      NODE_ENV: 'production',
      AUTH_SECRET: 'a-very-strong-production-secret-at-least-32-chars',
      SESSION_SECRET: undefined,
    },
    () => {
      assert.equal(security.isSigningSecretConfigured(), true);
      const token = security.signScopedToken('device', 'prod-device-001');
      assert.equal(security.verifyScopedToken('device', token), 'prod-device-001');

      const req = new Request('https://scrolly.live/api/leaderboard', {
        headers: {
          cookie: `${security.DEVICE_COOKIE_NAME}=${encodeURIComponent(token)}`,
        },
      });
      assert.equal(security.readSignedDeviceIdFromRequest(req), 'prod-device-001');
    }
  );

  await withEnv(
    {
      NODE_ENV: 'production',
      AUTH_SECRET: '   ',
      SESSION_SECRET: 'another-strong-session-secret-with-32-plus-chars',
    },
    () => {
      assert.equal(security.isSigningSecretConfigured(), true);
    }
  );
});

test('instrumentation register aborts misconfigured production startup but skips phase-production-build', async () => {
  const instrumentation = await import(
    pathToFileURL(path.join(root, 'instrumentation.ts')).href
  );

  await withEnv(
    {
      NODE_ENV: 'production',
      NEXT_RUNTIME: 'nodejs',
      NEXT_PHASE: 'phase-production-build',
      AUTH_SECRET: undefined,
      SESSION_SECRET: undefined,
    },
    async () => {
      await assert.doesNotReject(() => instrumentation.register());
    }
  );

  await withEnv(
    {
      NODE_ENV: 'production',
      NEXT_RUNTIME: 'nodejs',
      NEXT_PHASE: undefined,
      AUTH_SECRET: undefined,
      SESSION_SECRET: undefined,
    },
    async () => {
      await assert.rejects(() => instrumentation.register(), /AUTH_SECRET/);
    }
  );
});

test('GET /api/db-status returns 503 degraded when signing secret is missing in production and limits signingSecretConfigured to admins', async () => {
  const route = await import(
    pathToFileURL(path.join(root, 'app/api/db-status/route.ts')).href
  );

  await withEnv(
    {
      NODE_ENV: 'production',
      AUTH_SECRET: undefined,
      SESSION_SECRET: undefined,
      DATABASE_URL: undefined,
      ADMIN_API_SECRET: 'test-admin-secret-123456',
    },
    async () => {
      const publicReq = new Request('https://scrolly.live/api/db-status', {
        headers: { 'x-forwarded-for': '203.0.113.10' },
      });
      const publicRes = await route.GET(publicReq);
      assert.equal(publicRes.status, 503);
      const publicBody = (await publicRes.json()) as Record<string, unknown>;
      assert.equal(publicBody.ok, false);
      assert.equal(publicBody.status, 'degraded');
      assert.equal('signingSecretConfigured' in publicBody, false);

      const adminReq = new Request('https://scrolly.live/api/db-status', {
        headers: {
          'x-forwarded-for': '203.0.113.11',
          authorization: 'Bearer test-admin-secret-123456',
        },
      });
      const adminRes = await route.GET(adminReq);
      assert.equal(adminRes.status, 503);
      const adminBody = (await adminRes.json()) as Record<string, unknown>;
      assert.equal(adminBody.ok, false);
      assert.equal(adminBody.status, 'degraded');
      assert.equal(adminBody.signingSecretConfigured, false);
    }
  );
});
