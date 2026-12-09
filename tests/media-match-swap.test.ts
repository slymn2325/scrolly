import assert from 'node:assert/strict';
import { register } from 'node:module';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

interface QueryCall {
  sql: string;
  params: unknown[];
}

interface MockState {
  authResult:
    | { ok: true; mode: 'secret'; user: null }
    | { ok: true; mode: 'session'; user: { id: string } };
  hasDb: boolean;
  ensureSchemaCalls: number;
  queries: QueryCall[];
  queryHandler: (sql: string, params: unknown[]) => Promise<{ rows: unknown[] }>;
}

const mockState: MockState = {
  authResult: { ok: true, mode: 'session', user: { id: 'user-regular' } },
  hasDb: true,
  ensureSchemaCalls: 0,
  queries: [],
  queryHandler: async () => ({ rows: [] }),
};

(globalThis as Record<string, unknown>).__MEDIA_SWAP_TEST_STATE__ = mockState;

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
  if (specifier === '@/lib/aiCardGenerator') {
    return { url: 'mock://aiCardGenerator', shortCircuit: true };
  }
  if (specifier === '@/lib/db' || specifier === '@/lib/db/pool' || specifier === '@/lib/db/schema') {
    return { url: 'mock://db', shortCircuit: true };
  }
  if (specifier === '@/lib/mediaMatcher') {
    return { url: 'mock://mediaMatcher', shortCircuit: true };
  }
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
  if (url === 'mock://aiCardGenerator') {
    return {
      format: 'module',
      shortCircuit: true,
      source: \`
        export async function resolveStudioOrSecretAuth() {
          return globalThis.__MEDIA_SWAP_TEST_STATE__.authResult;
        }
      \`,
    };
  }
  if (url === 'mock://db') {
    return {
      format: 'module',
      shortCircuit: true,
      source: \`
        export function hasDatabaseUrl() {
          return globalThis.__MEDIA_SWAP_TEST_STATE__.hasDb;
        }
        export function resolveSslConfig() {
          return undefined;
        }
        export async function ensureSchema() {
          globalThis.__MEDIA_SWAP_TEST_STATE__.ensureSchemaCalls += 1;
        }
        export function getPool() {
          return {
            async query(sql, params = []) {
              globalThis.__MEDIA_SWAP_TEST_STATE__.queries.push({ sql, params });
              return globalThis.__MEDIA_SWAP_TEST_STATE__.queryHandler(sql, params);
            },
          };
        }
      \`,
    };
  }
  if (url === 'mock://mediaMatcher') {
    return {
      format: 'module',
      shortCircuit: true,
      source: \`
        export async function matchMedia3Layer() {
          return { primary: null, alternatives: [], queries: [], providerDiagnostics: {} };
        }
      \`,
    };
  }
  return nextLoad(url, context);
}
`;

register(`data:text/javascript,${encodeURIComponent(loaderSource)}`);

function resetMocks(overrides?: Partial<MockState>) {
  mockState.authResult = { ok: true, mode: 'session', user: { id: 'user-regular' } };
  mockState.hasDb = true;
  mockState.ensureSchemaCalls = 0;
  mockState.queries = [];
  mockState.queryHandler = async () => ({ rows: [] });
  if (overrides) {
    Object.assign(mockState, overrides);
  }
  if (mockState.hasDb) {
    process.env.DATABASE_URL = 'postgresql://mock:mock@localhost:5432/scrolly';
  } else {
    delete process.env.DATABASE_URL;
  }
}

let ipCounter = 1;
function makeSwapRequest(body: Record<string, unknown>): Request {
  const ip = `198.51.100.${(ipCounter++ % 250) + 1}`;
  return new Request('https://scrolly.live/api/media/match', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Origin: 'https://scrolly.live',
      'x-forwarded-for': ip,
    },
    body: JSON.stringify({ action: 'swap', ...body }),
  });
}

async function importRoute() {
  return import(pathToFileURL(path.join(root, 'app/api/media/match/route.ts')).href);
}

test('regular user session is forbidden from swapping global fact media and performs zero DB queries', async () => {
  const { POST } = await importRoute();
  resetMocks({
    authResult: { ok: true, mode: 'session', user: { id: 'user-1' } },
  });

  const res = await POST(
    makeSwapRequest({
      targetType: 'fact',
      slug: 'example-fact',
      selectedUrl: 'https://media.giphy.com/media/example/giphy.gif',
      candidate: {
        posterUrl: 'https://images.pexels.com/photos/1/poster.jpg',
        credit: 'Giphy',
      },
    })
  );

  assert.equal(res.status, 403);
  assert.equal(res.headers.get('cache-control'), 'no-store, max-age=0');
  const json = await res.json();
  assert.deepEqual(json, { ok: false, error: 'forbidden' });
  assert.equal(mockState.ensureSchemaCalls, 0);
  assert.equal(mockState.queries.length, 0);
});

test('regular user session is forbidden from swapping global vocab media (by vocabId or word) with zero DB queries', async () => {
  const { POST } = await importRoute();

  for (const payload of [
    { targetType: 'vocab', vocabId: 'vocab-example' },
    { targetType: 'vocab', word: 'ephemeral' },
    { targetType: 'fact', cardId: 'fact-card-1' },
  ]) {
    resetMocks({
      authResult: { ok: true, mode: 'session', user: { id: 'user-1' } },
    });

    const res = await POST(
      makeSwapRequest({
        ...payload,
        selectedUrl: 'https://media.giphy.com/media/example/giphy.gif',
      })
    );

    assert.equal(res.status, 403);
    assert.equal(res.headers.get('cache-control'), 'no-store, max-age=0');
    const json = await res.json();
    assert.deepEqual(json, { ok: false, error: 'forbidden' });
    assert.equal(mockState.ensureSchemaCalls, 0);
    assert.equal(mockState.queries.length, 0);
  }
});

test('regular user session is still forbidden for global fact swap even when DB is unconfigured', async () => {
  const { POST } = await importRoute();
  resetMocks({
    authResult: { ok: true, mode: 'session', user: { id: 'user-1' } },
    hasDb: false,
  });

  const res = await POST(
    makeSwapRequest({
      targetType: 'fact',
      slug: 'example-fact',
      selectedUrl: 'https://media.giphy.com/media/example/giphy.gif',
    })
  );

  assert.equal(res.status, 403);
  const json = await res.json();
  assert.deepEqual(json, { ok: false, error: 'forbidden' });
});

test('story owner can swap their own story slide media, while non-owners receive 403', async () => {
  const { POST } = await importRoute();

  resetMocks({
    authResult: { ok: true, mode: 'session', user: { id: 'owner-123' } },
    queryHandler: async (sql) => {
      if (sql.includes('FROM stories')) {
        return {
          rows: [
            {
              owner_user_id: 'owner-123',
              cards: [{ id: 'slide-1', headline: 'Hello', mediaUrl: 'https://media.giphy.com/old.gif' }],
            },
          ],
        };
      }
      return { rows: [] };
    },
  });

  const okRes = await POST(
    makeSwapRequest({
      targetType: 'story',
      storyId: 'story-1',
      slideId: 'slide-1',
      selectedUrl: 'https://media.giphy.com/media/new/giphy.gif',
    })
  );

  assert.equal(okRes.status, 200);
  const okJson = await okRes.json();
  assert.equal(okJson.ok, true);
  assert.equal(okJson.persisted, true);
  assert.equal(okJson.targetType, 'story');
  assert.equal(okJson.active.url, 'https://media.giphy.com/media/new/giphy.gif');
  assert.ok(mockState.queries.some((q) => q.sql.includes('UPDATE stories')));

  resetMocks({
    authResult: { ok: true, mode: 'session', user: { id: 'other-user' } },
    queryHandler: async (sql) => {
      if (sql.includes('FROM stories')) {
        return {
          rows: [
            {
              owner_user_id: 'owner-123',
              cards: [{ id: 'slide-1', headline: 'Hello', mediaUrl: 'https://media.giphy.com/old.gif' }],
            },
          ],
        };
      }
      return { rows: [] };
    },
  });

  const forbidRes = await POST(
    makeSwapRequest({
      targetType: 'story',
      storyId: 'story-1',
      slideId: 'slide-1',
      selectedUrl: 'https://media.giphy.com/media/new/giphy.gif',
    })
  );

  assert.equal(forbidRes.status, 403);
  assert.equal(
    mockState.queries.some((q) => q.sql.includes('UPDATE stories')),
    false
  );
});

test('preview-only swap works for Studio sessions with allowlisted posterUrl and rejects unlisted posterUrl', async () => {
  const { POST } = await importRoute();
  resetMocks({
    authResult: { ok: true, mode: 'session', user: { id: 'studio-user' } },
  });

  const okRes = await POST(
    makeSwapRequest({
      selectedUrl: 'https://media.giphy.com/media/example/giphy.gif',
      candidate: {
        posterUrl: 'https://images.pexels.com/photos/1/poster.jpg',
        credit: 'Pexels',
      },
    })
  );
  assert.equal(okRes.status, 200);
  const okJson = await okRes.json();
  assert.equal(okJson.ok, true);
  assert.equal(okJson.persisted, false);
  assert.equal(okJson.active.posterUrl, 'https://images.pexels.com/photos/1/poster.jpg');

  const badRes = await POST(
    makeSwapRequest({
      selectedUrl: 'https://media.giphy.com/media/example/giphy.gif',
      candidate: {
        posterUrl: 'https://unlisted.example.invalid/poster.jpg',
      },
    })
  );
  assert.equal(badRes.status, 403);
  const badJson = await badRes.json();
  assert.deepEqual(badJson, { ok: false, error: 'forbidden_media_host' });
});

test('admin secret fact swap rejects unlisted candidate.posterUrl and performs zero DB updates', async () => {
  const { POST } = await importRoute();
  resetMocks({
    authResult: { ok: true, mode: 'secret', user: null },
    queryHandler: async (sql) => {
      if (sql.includes('FROM facts')) {
        return {
          rows: [
            {
              slug: 'example-fact',
              gif_url: 'https://media.giphy.com/media/old/giphy.gif',
              poster_url: 'https://images.pexels.com/photos/old/poster.jpg',
              media_type: 'gif',
              media_source: 'giphy',
              media_credit: 'Giphy',
              media_alternatives: [],
            },
          ],
        };
      }
      return { rows: [] };
    },
  });

  const res = await POST(
    makeSwapRequest({
      targetType: 'fact',
      slug: 'example-fact',
      selectedUrl: 'https://media.giphy.com/media/new/giphy.gif',
      candidate: {
        posterUrl: 'https://unlisted.example.invalid/poster.jpg',
        credit: 'marker-credit',
      },
    })
  );

  assert.equal(res.status, 403);
  const json = await res.json();
  assert.deepEqual(json, { ok: false, error: 'forbidden_media_host' });
  assert.equal(
    mockState.queries.some((q) => q.sql.includes('UPDATE facts')),
    false
  );
});

test('admin secret vocab swap rejects unlisted candidate.posterUrl and performs zero DB updates', async () => {
  const { POST } = await importRoute();
  resetMocks({
    authResult: { ok: true, mode: 'secret', user: null },
    queryHandler: async (sql) => {
      if (sql.includes('FROM vocabulary_cards')) {
        return {
          rows: [
            {
              id: 'vocab-example',
              gif_url: 'https://media.giphy.com/media/old/giphy.gif',
              media_mp4_url: null,
              poster_url: null,
              media_poster_url: null,
              media_type: 'gif',
              media_source: 'giphy',
              media_provider: 'giphy',
              media_credit: 'Giphy',
              media_aspect_ratio: null,
              media_alternatives: [],
            },
          ],
        };
      }
      return { rows: [] };
    },
  });

  const res = await POST(
    makeSwapRequest({
      targetType: 'vocab',
      vocabId: 'vocab-example',
      selectedUrl: 'https://media.giphy.com/media/new/giphy.gif',
      candidate: {
        posterUrl: 'https://unlisted.example.invalid/poster.jpg',
      },
    })
  );

  assert.equal(res.status, 403);
  const json = await res.json();
  assert.deepEqual(json, { ok: false, error: 'forbidden_media_host' });
  assert.equal(
    mockState.queries.some((q) => q.sql.includes('UPDATE vocabulary_cards')),
    false
  );
});

test('admin secret fact and vocab swaps succeed with allowlisted posterUrl or stored alternative posterUrl', async () => {
  const { POST } = await importRoute();

  // Fact swap with allowlisted posterUrl
  resetMocks({
    authResult: { ok: true, mode: 'secret', user: null },
    queryHandler: async (sql) => {
      if (sql.includes('FROM facts')) {
        return {
          rows: [
            {
              slug: 'example-fact',
              gif_url: 'https://media.giphy.com/media/old/giphy.gif',
              poster_url: null,
              media_type: 'gif',
              media_source: 'giphy',
              media_credit: 'Giphy',
              media_alternatives: [],
            },
          ],
        };
      }
      return { rows: [] };
    },
  });

  const factRes = await POST(
    makeSwapRequest({
      targetType: 'fact',
      slug: 'example-fact',
      selectedUrl: 'https://media.giphy.com/media/new/giphy.gif',
      candidate: {
        posterUrl: 'https://images.pexels.com/photos/2/poster.jpg',
        credit: 'Pexels',
      },
    })
  );
  assert.equal(factRes.status, 200);
  const factJson = await factRes.json();
  assert.equal(factJson.ok, true);
  assert.equal(factJson.persisted, true);
  assert.equal(factJson.active.posterUrl, 'https://images.pexels.com/photos/2/poster.jpg');
  const factUpdate = mockState.queries.find((q) => q.sql.includes('UPDATE facts'));
  assert.ok(factUpdate);
  assert.equal(factUpdate.params[2], 'https://images.pexels.com/photos/2/poster.jpg');

  // Vocab swap with previously stored alternative posterUrl
  const legacyPoster = 'https://legacy-cdn.example.org/stored-poster.jpg';
  resetMocks({
    authResult: { ok: true, mode: 'secret', user: null },
    queryHandler: async (sql) => {
      if (sql.includes('FROM vocabulary_cards')) {
        return {
          rows: [
            {
              id: 'vocab-example',
              gif_url: 'https://media.giphy.com/media/old/giphy.gif',
              media_mp4_url: null,
              poster_url: null,
              media_poster_url: null,
              media_type: 'gif',
              media_source: 'giphy',
              media_provider: 'giphy',
              media_credit: 'Giphy',
              media_aspect_ratio: null,
              media_alternatives: [
                {
                  url: 'https://legacy-cdn.example.org/stored.mp4',
                  posterUrl: legacyPoster,
                  type: 'video',
                },
              ],
            },
          ],
        };
      }
      return { rows: [] };
    },
  });

  const vocabRes = await POST(
    makeSwapRequest({
      targetType: 'vocab',
      vocabId: 'vocab-example',
      selectedUrl: 'https://legacy-cdn.example.org/stored.mp4',
      candidate: {
        posterUrl: legacyPoster,
      },
    })
  );
  assert.equal(vocabRes.status, 200);
  const vocabJson = await vocabRes.json();
  assert.equal(vocabJson.ok, true);
  assert.equal(vocabJson.persisted, true);
  assert.equal(vocabJson.active.posterUrl, legacyPoster);
  const vocabUpdate = mockState.queries.find((q) => q.sql.includes('UPDATE vocabulary_cards'));
  assert.ok(vocabUpdate);
  assert.equal(vocabUpdate.params[3], legacyPoster);
});
