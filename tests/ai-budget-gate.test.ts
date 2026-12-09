import assert from 'node:assert/strict';
import http from 'node:http';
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

async function startLlmStubServer(): Promise<{
  url: string;
  getCount: () => number;
  resetCount: () => void;
  close: () => Promise<void>;
}> {
  let count = 0;
  const server = http.createServer((req, res) => {
    count += 1;
    let body = '';
    req.on('data', (chunk) => {
      body += chunk;
    });
    req.on('end', () => {
      void body;
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  title: '金星の一日は一年より長い',
                  teaserTitle: '金星の一日',
                  factText: '金星は自転が非常に遅いため、1日が1年より長くなります。',
                  deepDiveDetail: '金星の自転周期は約243地球日、公転周期は約225地球日です。',
                  tag: '宇宙科学',
                  sourceName: 'NASA',
                  sourceHint: 'NASA',
                  quiz: {
                    question: '金星ではどちらが長いですか？',
                    options: ['1日', '1年', '同じ'],
                    correctIndex: 0,
                    explanation: '自転が公転より遅いためです。',
                  },
                }),
              },
            },
          ],
        })
      );
    });
  });

  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve());
  });
  const addr = server.address();
  const port = typeof addr === 'object' && addr ? addr.port : 0;

  return {
    url: `http://127.0.0.1:${port}/v1/chat/completions`,
    getCount: () => count,
    resetCount: () => {
      count = 0;
    },
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
      }),
  };
}

test('consumeAiDailyBudget enforces per-user and global daily caps atomically', async () => {
  const prevDb = process.env.DATABASE_URL;
  const prevGlobal = process.env.AI_DAILY_GLOBAL_BUDGET;
  const prevUser = process.env.AI_DAILY_USER_BUDGET;

  delete process.env.DATABASE_URL;
  process.env.AI_DAILY_GLOBAL_BUDGET = '3';
  process.env.AI_DAILY_USER_BUDGET = '2';

  try {
    const { consumeAiDailyBudget, resetAiDailyBudgetMemoryForTests } = await import(
      pathToFileURL(path.join(root, 'lib/aiBudget.ts')).href
    );
    resetAiDailyBudgetMemoryForTests();

    const r1 = await consumeAiDailyBudget({ userId: 'user-a' });
    assert.equal(r1.allowed, true);
    assert.equal(r1.globalUsed, 1);
    assert.equal(r1.userUsed, 1);

    const r2 = await consumeAiDailyBudget({ userId: 'user-a' });
    assert.equal(r2.allowed, true);
    assert.equal(r2.globalUsed, 2);
    assert.equal(r2.userUsed, 2);

    // user-a hits per-user cap (2), must NOT consume global cap (remains 2)
    const r3 = await consumeAiDailyBudget({ userId: 'user-a' });
    assert.equal(r3.allowed, false);
    assert.equal(r3.reason, 'user_daily_budget_exhausted');
    assert.equal(r3.globalUsed, 2);
    assert.ok(r3.retryAfterSec >= 1);

    // user-b can still take the 3rd global slot
    const r4 = await consumeAiDailyBudget({ userId: 'user-b' });
    assert.equal(r4.allowed, true);
    assert.equal(r4.globalUsed, 3);
    assert.equal(r4.userUsed, 1);

    // Global cap (3) is now exhausted for everyone including secret/no-user callers
    const r5 = await consumeAiDailyBudget({ userId: 'user-b' });
    assert.equal(r5.allowed, false);
    assert.equal(r5.reason, 'global_daily_budget_exhausted');

    const r6 = await consumeAiDailyBudget({ userId: null });
    assert.equal(r6.allowed, false);
    assert.equal(r6.reason, 'global_daily_budget_exhausted');

    // Cap of 0 blocks immediately
    process.env.AI_DAILY_GLOBAL_BUDGET = '0';
    resetAiDailyBudgetMemoryForTests();
    const r0 = await consumeAiDailyBudget({ userId: null });
    assert.equal(r0.allowed, false);
    assert.equal(r0.reason, 'global_daily_budget_exhausted');
  } finally {
    if (prevDb === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = prevDb;
    if (prevGlobal === undefined) delete process.env.AI_DAILY_GLOBAL_BUDGET;
    else process.env.AI_DAILY_GLOBAL_BUDGET = prevGlobal;
    if (prevUser === undefined) delete process.env.AI_DAILY_USER_BUDGET;
    else process.env.AI_DAILY_USER_BUDGET = prevUser;
  }
});

test('GET /api/vocab is read-only and POST /api/vocab enforces auth and shared daily budget', async () => {
  const stub = await startLlmStubServer();
  const prevDb = process.env.DATABASE_URL;
  const prevEndpoint = process.env.AI_MODELS_ENDPOINT;
  const prevKey = process.env.GEMINI_API_KEY;
  const prevSecret = process.env.ADMIN_API_SECRET;
  const prevGlobal = process.env.AI_DAILY_GLOBAL_BUDGET;

  delete process.env.DATABASE_URL;
  process.env.AI_MODELS_ENDPOINT = stub.url;
  process.env.GEMINI_API_KEY = 'test-gemini-key';
  process.env.ADMIN_API_SECRET = 'test-admin-secret-value-1234567890';
  process.env.AI_DAILY_GLOBAL_BUDGET = '0';

  try {
    const { resetAiDailyBudgetMemoryForTests } = await import(
      pathToFileURL(path.join(root, 'lib/aiBudget.ts')).href
    );
    resetAiDailyBudgetMemoryForTests();

    const vocabRoute = await import(
      pathToFileURL(path.join(root, 'app/api/vocab/route.ts')).href
    );

    // Unauthenticated cross-origin GET must return 200 with generating: false and 0 LLM calls
    const getReq = new Request(
      'http://127.0.0.1:3000/api/vocab?nativeLang=de&targetLang=ja&cefr=C2',
      {
        method: 'GET',
        headers: {
          'User-Agent': 'Mozilla/5.0',
          Origin: 'https://untrusted.example',
        },
      }
    );
    const getRes = await vocabRoute.GET(getReq);
    assert.equal(getRes.status, 200);
    const getJson = (await getRes.json()) as { ok: boolean; generating: boolean; cards: unknown[] };
    assert.equal(getJson.ok, true);
    assert.equal(getJson.generating, false);
    assert.equal(stub.getCount(), 0);

    // Unauthenticated POST must return 401 and make 0 LLM calls
    const unauthPostReq = new Request('http://127.0.0.1:3000/api/vocab', {
      method: 'POST',
      headers: {
        'User-Agent': 'Mozilla/5.0',
        Origin: 'http://127.0.0.1:3000',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ nativeLang: 'de', targetLang: 'ja', cefr: 'C2' }),
    });
    const unauthPostRes = await vocabRoute.POST(unauthPostReq);
    assert.equal(unauthPostRes.status, 401);
    assert.equal(stub.getCount(), 0);

    // Authorized POST with exhausted daily budget returns 429 ai_budget_exhausted and 0 LLM calls
    const budgetPostReq = new Request('http://127.0.0.1:3000/api/vocab', {
      method: 'POST',
      headers: {
        'User-Agent': 'Mozilla/5.0',
        Authorization: 'Bearer test-admin-secret-value-1234567890',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ nativeLang: 'de', targetLang: 'ja', cefr: 'C2' }),
    });
    const budgetPostRes = await vocabRoute.POST(budgetPostReq);
    assert.equal(budgetPostRes.status, 429);
    const budgetJson = (await budgetPostRes.json()) as { ok: boolean; error: string };
    assert.equal(budgetJson.ok, false);
    assert.equal(budgetJson.error, 'ai_budget_exhausted');
    assert.ok(Number(budgetPostRes.headers.get('retry-after')) >= 1);
    assert.equal(stub.getCount(), 0);
  } finally {
    await stub.close();
    if (prevDb === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = prevDb;
    if (prevEndpoint === undefined) delete process.env.AI_MODELS_ENDPOINT;
    else process.env.AI_MODELS_ENDPOINT = prevEndpoint;
    if (prevKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = prevKey;
    if (prevSecret === undefined) delete process.env.ADMIN_API_SECRET;
    else process.env.ADMIN_API_SECRET = prevSecret;
    if (prevGlobal === undefined) delete process.env.AI_DAILY_GLOBAL_BUDGET;
    else process.env.AI_DAILY_GLOBAL_BUDGET = prevGlobal;
  }
});

test('POST /api/facts/translate serves cached reads publicly, gates uncached LLM calls on auth and daily budget', async () => {
  const stub = await startLlmStubServer();
  const prevDb = process.env.DATABASE_URL;
  const prevEndpoint = process.env.AI_MODELS_ENDPOINT;
  const prevKey = process.env.GEMINI_API_KEY;
  const prevSecret = process.env.ADMIN_API_SECRET;
  const prevGlobal = process.env.AI_DAILY_GLOBAL_BUDGET;

  delete process.env.DATABASE_URL;
  process.env.AI_MODELS_ENDPOINT = stub.url;
  process.env.GEMINI_API_KEY = 'test-gemini-key';
  process.env.ADMIN_API_SECRET = 'test-admin-secret-value-1234567890';
  process.env.AI_DAILY_GLOBAL_BUDGET = '1';

  try {
    const { resetAiDailyBudgetMemoryForTests } = await import(
      pathToFileURL(path.join(root, 'lib/aiBudget.ts')).href
    );
    resetAiDailyBudgetMemoryForTests();

    const translateRoute = await import(
      pathToFileURL(path.join(root, 'app/api/facts/translate/route.ts')).href
    );

    // 1. Unauthenticated cached language (en) returns 200 with 0 LLM calls
    const cachedReq = new Request('http://127.0.0.1:3000/api/facts/translate', {
      method: 'POST',
      headers: {
        'User-Agent': 'Mozilla/5.0',
        Origin: 'http://127.0.0.1:3000',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        slug: 'venuste-bir-gun-bir-yildan-uzundur',
        targetLang: 'en',
      }),
    });
    const cachedRes = await translateRoute.POST(cachedReq);
    assert.equal(cachedRes.status, 200);
    const cachedJson = (await cachedRes.json()) as { ok: boolean; cached: boolean };
    assert.equal(cachedJson.ok, true);
    assert.equal(cachedJson.cached, true);
    assert.equal(stub.getCount(), 0);

    // 2. Unauthenticated uncached translation returns 401 auth_required with English fallback & 0 LLM calls
    const unauthReq = new Request('http://127.0.0.1:3000/api/facts/translate', {
      method: 'POST',
      headers: {
        'User-Agent': 'Mozilla/5.0',
        Origin: 'http://127.0.0.1:3000',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        slug: 'venuste-bir-gun-bir-yildan-uzundur',
        targetLang: 'ja',
      }),
    });
    const unauthRes = await translateRoute.POST(unauthReq);
    assert.equal(unauthRes.status, 401);
    const unauthJson = (await unauthRes.json()) as {
      ok: boolean;
      error: string;
      fallback?: { title?: string };
    };
    assert.equal(unauthJson.ok, false);
    assert.equal(unauthJson.error, 'auth_required');
    assert.ok(unauthJson.fallback?.title);
    assert.equal(stub.getCount(), 0);

    // 3. Secret-authorized uncached translation succeeds (uses the 1 daily budget slot)
    const authReq1 = new Request('http://127.0.0.1:3000/api/facts/translate', {
      method: 'POST',
      headers: {
        'User-Agent': 'Mozilla/5.0',
        Authorization: 'Bearer test-admin-secret-value-1234567890',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        slug: 'venuste-bir-gun-bir-yildan-uzundur',
        targetLang: 'ja',
      }),
    });
    const authRes1 = await translateRoute.POST(authReq1);
    assert.equal(authRes1.status, 200);
    const authJson1 = (await authRes1.json()) as {
      ok: boolean;
      cached: boolean;
      translation?: { title?: string };
    };
    assert.equal(authJson1.ok, true);
    assert.equal(authJson1.cached, false);
    assert.equal(authJson1.translation?.title, '金星の一日は一年より長い');
    assert.equal(stub.getCount(), 1);

    // 4. Now that (slug, ja) is cached in memory, unauthenticated callers receive 200 cached!
    const nowCachedReq = new Request('http://127.0.0.1:3000/api/facts/translate', {
      method: 'POST',
      headers: {
        'User-Agent': 'Mozilla/5.0',
        Origin: 'http://127.0.0.1:3000',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        slug: 'venuste-bir-gun-bir-yildan-uzundur',
        targetLang: 'ja',
      }),
    });
    const nowCachedRes = await translateRoute.POST(nowCachedReq);
    assert.equal(nowCachedRes.status, 200);
    const nowCachedJson = (await nowCachedRes.json()) as { ok: boolean; cached: boolean };
    assert.equal(nowCachedJson.ok, true);
    assert.equal(nowCachedJson.cached, true);
    assert.equal(stub.getCount(), 1);

    // 5. A second uncached language (ko) by an authorized caller hits the global daily cap (429)
    const authReq2 = new Request('http://127.0.0.1:3000/api/facts/translate', {
      method: 'POST',
      headers: {
        'User-Agent': 'Mozilla/5.0',
        Authorization: 'Bearer test-admin-secret-value-1234567890',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        slug: 'venuste-bir-gun-bir-yildan-uzundur',
        targetLang: 'ko',
      }),
    });
    const authRes2 = await translateRoute.POST(authReq2);
    assert.equal(authRes2.status, 429);
    const authJson2 = (await authRes2.json()) as {
      ok: boolean;
      error: string;
      fallback?: { title?: string };
    };
    assert.equal(authJson2.ok, false);
    assert.equal(authJson2.error, 'ai_budget_exhausted');
    assert.ok(authJson2.fallback?.title);
    assert.ok(Number(authRes2.headers.get('retry-after')) >= 1);
    assert.equal(stub.getCount(), 1);
  } finally {
    await stub.close();
    if (prevDb === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = prevDb;
    if (prevEndpoint === undefined) delete process.env.AI_MODELS_ENDPOINT;
    else process.env.AI_MODELS_ENDPOINT = prevEndpoint;
    if (prevKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = prevKey;
    if (prevSecret === undefined) delete process.env.ADMIN_API_SECRET;
    else process.env.ADMIN_API_SECRET = prevSecret;
    if (prevGlobal === undefined) delete process.env.AI_DAILY_GLOBAL_BUDGET;
    else process.env.AI_DAILY_GLOBAL_BUDGET = prevGlobal;
  }
});
