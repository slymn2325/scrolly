import assert from 'node:assert/strict';
import fs from 'node:fs';
import { register } from 'node:module';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

interface MockState {
  factUrls: Record<string, string | null>;
  vocabUrls: Record<string, string | null>;
  updateFactCalls: unknown[][];
  updateVocabCalls: unknown[][];
  searchTopicCalls: unknown[][];
}

const mockState: MockState = {
  factUrls: {
    'cached-fact-slug': 'https://media.giphy.com/media/cached-fact/giphy.gif',
    'insecure-fact-slug': 'http://insecure.example/fact.gif',
  },
  vocabUrls: {
    'cached-vocab-id': 'https://media.giphy.com/media/cached-vocab/giphy.gif',
  },
  updateFactCalls: [],
  updateVocabCalls: [],
  searchTopicCalls: [],
};

(globalThis as Record<string, unknown>).__SCROLLY_GIF_TEST_MOCK__ = mockState;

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
  if (specifier === '@/lib/dbActions') {
    return { url: 'mock://dbActions', shortCircuit: true };
  }
  if (specifier === '@/lib/gifService') {
    return { url: 'mock://gifService', shortCircuit: true };
  }
  if (specifier === '@/lib/auth') {
    return { url: 'mock://auth', shortCircuit: true };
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
  if (url === 'mock://dbActions') {
    return {
      format: 'module',
      shortCircuit: true,
      source: \`
        const state = () => globalThis.__SCROLLY_GIF_TEST_MOCK__;
        export async function getFactGifUrlDb(slug) {
          return state().factUrls[slug] ?? null;
        }
        export async function getVocabularyGifUrlDb(idOrWord, word) {
          return state().vocabUrls[idOrWord] ?? state().vocabUrls[word] ?? null;
        }
        export async function updateFactGifUrlDb(...args) {
          state().updateFactCalls.push(args);
        }
        export async function updateVocabularyGifUrlDb(...args) {
          state().updateVocabCalls.push(args);
        }
      \`,
    };
  }
  if (url === 'mock://gifService') {
    return {
      format: 'module',
      shortCircuit: true,
      source: \`
        const state = () => globalThis.__SCROLLY_GIF_TEST_MOCK__;
        export function sanitizeReactionQuery(q) { return String(q || '').trim(); }
        export function sanitizeVisualQuery(q) { return String(q || '').trim().toLowerCase(); }
        export async function searchReactionGifs() {
          return { gifs: [], provider: 'none', cached: false, quotaExhausted: false, rateLimited: false };
        }
        export async function searchStudioGifs() {
          return { gifs: [], provider: 'none', cached: false, quotaExhausted: false };
        }
        export async function searchTopicGif(...args) {
          state().searchTopicCalls.push(args);
          return {
            gifUrl: 'https://media.giphy.com/media/should-never-be-called/giphy.gif',
            provider: 'giphy',
            cached: false,
          };
        }
      \`,
    };
  }
  if (url === 'mock://auth') {
    return {
      format: 'module',
      shortCircuit: true,
      source: \`
        export async function getSessionUserFromRequest() { return null; }
      \`,
    };
  }
  return nextLoad(url, context);
}
`;

register(`data:text/javascript,${encodeURIComponent(loaderSource)}`);

function resetCallTrackers() {
  mockState.updateFactCalls.length = 0;
  mockState.updateVocabCalls.length = 0;
  mockState.searchTopicCalls.length = 0;
}

test('unauthenticated cross-origin GET /api/gif for unmatched fact never writes DB or triggers external lookup', async () => {
  resetCallTrackers();
  const { GET } = await import(pathToFileURL(path.join(root, 'app/api/gif/route.ts')).href);

  const req = new Request(
    'http://127.0.0.1:3000/api/gif?slug=example-unmatched-fact&query=blue+ocean+waves',
    {
      method: 'GET',
      headers: { Origin: 'https://untrusted.example' },
    }
  );
  const res = await GET(req);
  const body = await res.json();

  assert.equal(res.status, 200);
  assert.equal(res.headers.get('cache-control'), 'no-store, max-age=0');
  assert.deepEqual(body, {
    ok: true,
    gifUrl: null,
    provider: 'none',
    fallback: 'motion_canvas',
  });
  assert.equal(mockState.updateFactCalls.length, 0);
  assert.equal(mockState.updateVocabCalls.length, 0);
  assert.equal(mockState.searchTopicCalls.length, 0);
});

test('unauthenticated cross-origin GET /api/gif for unmatched vocab never writes DB or triggers external lookup', async () => {
  resetCallTrackers();
  const { GET } = await import(pathToFileURL(path.join(root, 'app/api/gif/route.ts')).href);

  const req = new Request(
    'http://127.0.0.1:3000/api/gif?vocabId=example-unmatched-vocab&query=blue+ocean+waves',
    {
      method: 'GET',
      headers: { Origin: 'https://untrusted.example' },
    }
  );
  const res = await GET(req);
  const body = await res.json();

  assert.equal(res.status, 200);
  assert.equal(res.headers.get('cache-control'), 'no-store, max-age=0');
  assert.deepEqual(body, {
    ok: true,
    gifUrl: null,
    provider: 'none',
    fallback: 'motion_canvas',
  });
  assert.equal(mockState.updateFactCalls.length, 0);
  assert.equal(mockState.updateVocabCalls.length, 0);
  assert.equal(mockState.searchTopicCalls.length, 0);
});

test('unauthenticated GET /api/gif with query only never triggers external lookup', async () => {
  resetCallTrackers();
  const { GET } = await import(pathToFileURL(path.join(root, 'app/api/gif/route.ts')).href);

  const req = new Request('http://127.0.0.1:3000/api/gif?query=blue+ocean+waves', {
    method: 'GET',
  });
  const res = await GET(req);
  const body = await res.json();

  assert.equal(res.status, 200);
  assert.equal(res.headers.get('cache-control'), 'no-store, max-age=0');
  assert.deepEqual(body, {
    ok: true,
    gifUrl: null,
    provider: 'none',
    fallback: 'motion_canvas',
  });
  assert.equal(mockState.searchTopicCalls.length, 0);
});

test('GET /api/gif returns cached PostgreSQL https:// URLs for facts and vocabulary cards', async () => {
  resetCallTrackers();
  const { GET } = await import(pathToFileURL(path.join(root, 'app/api/gif/route.ts')).href);

  const factRes = await GET(
    new Request('http://127.0.0.1:3000/api/gif?slug=cached-fact-slug&query=space+nebula')
  );
  const factBody = await factRes.json();
  assert.equal(factRes.status, 200);
  assert.equal(factRes.headers.get('cache-control'), 'public, max-age=3600, s-maxage=3600');
  assert.equal(factBody.ok, true);
  assert.equal(factBody.gifUrl, 'https://media.giphy.com/media/cached-fact/giphy.gif');
  assert.equal(factBody.provider, 'postgres');
  assert.equal(factBody.cached, true);
  assert.equal(factBody.fallback, 'gif');

  const vocabRes = await GET(
    new Request('http://127.0.0.1:3000/api/gif?vocabId=cached-vocab-id&query=ocean+waves')
  );
  const vocabBody = await vocabRes.json();
  assert.equal(vocabRes.status, 200);
  assert.equal(vocabRes.headers.get('cache-control'), 'public, max-age=3600, s-maxage=3600');
  assert.equal(vocabBody.ok, true);
  assert.equal(vocabBody.gifUrl, 'https://media.giphy.com/media/cached-vocab/giphy.gif');
  assert.equal(vocabBody.provider, 'postgres');
  assert.equal(vocabBody.cached, true);
  assert.equal(vocabBody.fallback, 'gif');

  const insecureRes = await GET(
    new Request('http://127.0.0.1:3000/api/gif?slug=insecure-fact-slug&query=space')
  );
  const insecureBody = await insecureRes.json();
  assert.equal(insecureRes.status, 200);
  assert.equal(insecureRes.headers.get('cache-control'), 'no-store, max-age=0');
  assert.equal(insecureBody.gifUrl, null);
  assert.equal(insecureBody.provider, 'none');
  assert.equal(insecureBody.fallback, 'motion_canvas');

  assert.equal(mockState.updateFactCalls.length, 0);
  assert.equal(mockState.updateVocabCalls.length, 0);
  assert.equal(mockState.searchTopicCalls.length, 0);
});

test('app/api/gif/route.ts does not reference DB write helpers or searchTopicGif', () => {
  const source = fs.readFileSync(path.join(root, 'app/api/gif/route.ts'), 'utf8');
  assert.doesNotMatch(source, /\bupdateFactGifUrlDb\b/);
  assert.doesNotMatch(source, /\bupdateVocabularyGifUrlDb\b/);
  assert.doesNotMatch(source, /\bsearchTopicGif\b/);
});
