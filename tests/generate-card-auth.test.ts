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

const BASE_URL = 'http://localhost:3000';
const TEST_ADMIN_SECRET = 'test-admin-secret-generate-card-auth';

async function loadModules() {
  const routeMod = await import(
    pathToFileURL(path.resolve(root, 'app/api/ai/generate-card/route.ts')).href
  );
  const authMod = await import(pathToFileURL(path.resolve(root, 'lib/auth.ts')).href);
  return {
    POST: routeMod.POST as (request: Request) => Promise<Response>,
    requestOtpChallenge: authMod.requestOtpChallenge as (params: {
      email: string;
      clientIp: string;
    }) => Promise<{ ok: boolean; devOtpCode?: string }>,
    verifyOtpAndCreateSession: authMod.verifyOtpAndCreateSession as (params: {
      email: string;
      code: string;
    }) => Promise<{ ok: boolean; sessionToken?: string }>,
    buildSignedSessionCookieValue: authMod.buildSignedSessionCookieValue as (
      rawToken: string
    ) => string,
  };
}

async function createSessionCookieHeader(email: string): Promise<string> {
  const { requestOtpChallenge, verifyOtpAndCreateSession, buildSignedSessionCookieValue } =
    await loadModules();
  const otp = await requestOtpChallenge({
    email,
    clientIp: '127.0.0.1',
  });
  assert.equal(otp.ok, true);
  assert.ok(otp.devOtpCode, 'expected devOtpCode in non-production in-memory OTP flow');

  const verified = await verifyOtpAndCreateSession({
    email,
    code: otp.devOtpCode,
  });
  assert.equal(verified.ok, true);
  assert.ok(verified.sessionToken, 'expected sessionToken');

  const signedValue = buildSignedSessionCookieValue(verified.sessionToken);
  return `scrolly_session=${signedValue}`;
}

function buildMockGeminiLanguageResponse(word: string): Response {
  const payload = {
    cards: [
      {
        word,
        phonetic: '/ɡriːtɪŋ/',
        partOfSpeech: 'noun',
        cefrLevel: 'B1',
        synonyms: ['salutation', 'welcome'],
        meaningNative: 'selamlama',
        definitionTarget: 'A polite word or sign of welcome or recognition.',
        exampleTarget: 'She offered a warm greeting at the door.',
        exampleNative: 'Kapıda sıcak bir selamlama sundu.',
        nuanceNative: 'Resmi ve gündelik konuşmada kullanılır.',
        quizOptions: ['selamlama', 'veda', 'uyarı', 'özür'],
        correctIndex: 0,
        gifQuery: 'friendly wave greeting',
        visualIntentQueries: {
          emotionQuery: 'warm friendly smile',
          actionQuery: 'people waving hello',
          cinematicQuery: 'friends greeting sunlight',
        },
      },
    ],
  };

  return new Response(
    JSON.stringify({
      candidates: [
        {
          content: {
            parts: [{ text: JSON.stringify(payload) }],
          },
        },
      ],
    }),
    {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    }
  );
}

test('POST /api/ai/generate-card rejects saveToDb and save for session callers with 403 before AI provider checks', async () => {
  const { POST } = await loadModules();

  const prevDbUrl = process.env.DATABASE_URL;
  const prevGeminiKey = process.env.GEMINI_API_KEY;
  const prevAiKey = process.env.AI_API_KEY;
  const prevOpenAiKey = process.env.OPENAI_API_KEY;
  const prevAuthSecret = process.env.AUTH_SECRET;
  const prevFetch = globalThis.fetch;

  let fetchCalls = 0;

  try {
    delete process.env.DATABASE_URL;
    delete process.env.GEMINI_API_KEY;
    delete process.env.AI_API_KEY;
    delete process.env.OPENAI_API_KEY;
    process.env.AUTH_SECRET = TEST_ADMIN_SECRET;

    globalThis.fetch = (async () => {
      fetchCalls += 1;
      throw new Error('fetch should not be called for forbidden session saveToDb requests');
    }) as typeof fetch;

    const cookie = await createSessionCookieHeader('save-forbidden@example.com');

    for (const payload of [
      {
        cardType: 'language',
        topic: 'daily greetings',
        count: 1,
        matchMedia: false,
        saveToDb: true,
      },
      { cardType: 'language', topic: 'daily greetings', count: 1, matchMedia: false, save: true },
    ]) {
      const req = new Request(`${BASE_URL}/api/ai/generate-card`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: BASE_URL,
          Cookie: cookie,
          'x-forwarded-for': '198.51.100.10',
        },
        body: JSON.stringify(payload),
      });

      const res = await POST(req);
      const data = (await res.json()) as Record<string, unknown>;

      assert.equal(res.status, 403);
      assert.deepEqual(data, { ok: false, error: 'forbidden' });
      assert.equal(res.headers.get('cache-control'), 'no-store, max-age=0');
    }

    assert.equal(fetchCalls, 0);
  } finally {
    globalThis.fetch = prevFetch;
    if (prevDbUrl === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = prevDbUrl;
    if (prevGeminiKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = prevGeminiKey;
    if (prevAiKey === undefined) delete process.env.AI_API_KEY;
    else process.env.AI_API_KEY = prevAiKey;
    if (prevOpenAiKey === undefined) delete process.env.OPENAI_API_KEY;
    else process.env.OPENAI_API_KEY = prevOpenAiKey;
    if (prevAuthSecret === undefined) delete process.env.AUTH_SECRET;
    else process.env.AUTH_SECRET = prevAuthSecret;
  }
});

test('POST /api/ai/generate-card allows secret callers with saveToDb/save and enforces AI quota for session callers', async () => {
  const { POST } = await loadModules();

  const prevDbUrl = process.env.DATABASE_URL;
  const prevGeminiKey = process.env.GEMINI_API_KEY;
  const prevAuthSecret = process.env.AUTH_SECRET;
  const prevNoRetryDelay = process.env.SCROLLY_NO_RETRY_DELAY;
  const prevFetch = globalThis.fetch;

  let fetchCalls = 0;

  try {
    delete process.env.DATABASE_URL;
    process.env.GEMINI_API_KEY = 'test-gemini-key';
    process.env.AUTH_SECRET = TEST_ADMIN_SECRET;
    process.env.SCROLLY_NO_RETRY_DELAY = '1';

    globalThis.fetch = (async () => {
      fetchCalls += 1;
      return buildMockGeminiLanguageResponse(`greeting${fetchCalls}`);
    }) as typeof fetch;

    // 1. Secret caller with saveToDb: true and save: true succeeds and reaches saveToDb path
    for (const payload of [
      {
        cardType: 'language',
        topic: 'daily greetings',
        count: 1,
        matchMedia: false,
        saveToDb: true,
      },
      { cardType: 'language', topic: 'daily greetings', count: 1, matchMedia: false, save: true },
    ]) {
      const secretReq = new Request(`${BASE_URL}/api/ai/generate-card`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${TEST_ADMIN_SECRET}`,
          'x-forwarded-for': '198.51.100.20',
        },
        body: JSON.stringify(payload),
      });

      const secretRes = await POST(secretReq);
      const secretData = (await secretRes.json()) as Record<string, unknown>;

      assert.equal(secretRes.status, 200);
      assert.equal(secretData.ok, true);
      assert.equal(secretData.saveSkippedReason, 'no_database');
      assert.equal(secretData.quota, undefined);
    }

    // 2. Session caller without saveToDb consumes AI quota (Starter limit = 2) and is blocked on 3rd call
    const cookie = await createSessionCookieHeader('quota-user@example.com');
    const fetchCallsBeforeSession = fetchCalls;

    for (let attempt = 1; attempt <= 2; attempt += 1) {
      const sessionReq = new Request(`${BASE_URL}/api/ai/generate-card`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: BASE_URL,
          Cookie: cookie,
          'x-forwarded-for': '198.51.100.30',
        },
        body: JSON.stringify({
          cardType: 'language',
          topic: 'daily greetings',
          count: 1,
          matchMedia: false,
        }),
      });

      const res = await POST(sessionReq);
      const data = (await res.json()) as {
        ok: boolean;
        quota?: { aiMonthlyUsed: number; aiMonthlyRemaining: number };
      };

      assert.equal(res.status, 200);
      assert.equal(data.ok, true);
      assert.equal(data.quota?.aiMonthlyUsed, attempt);
      assert.equal(data.quota?.aiMonthlyRemaining, 2 - attempt);
    }

    assert.equal(fetchCalls, fetchCallsBeforeSession + 2);

    // 3rd call for the same session user should return 429 monthly_ai_quota_exceeded without calling AI
    const overQuotaReq = new Request(`${BASE_URL}/api/ai/generate-card`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: BASE_URL,
        Cookie: cookie,
        'x-forwarded-for': '198.51.100.30',
      },
      body: JSON.stringify({
        cardType: 'language',
        topic: 'daily greetings',
        count: 1,
        matchMedia: false,
      }),
    });

    const overQuotaRes = await POST(overQuotaReq);
    const overQuotaData = (await overQuotaRes.json()) as Record<string, unknown>;

    assert.equal(overQuotaRes.status, 429);
    assert.equal(overQuotaData.ok, false);
    assert.equal(overQuotaData.error, 'monthly_ai_quota_exceeded');
    assert.equal(fetchCalls, fetchCallsBeforeSession + 2);
  } finally {
    globalThis.fetch = prevFetch;
    if (prevDbUrl === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = prevDbUrl;
    if (prevGeminiKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = prevGeminiKey;
    if (prevAuthSecret === undefined) delete process.env.AUTH_SECRET;
    else process.env.AUTH_SECRET = prevAuthSecret;
    if (prevNoRetryDelay === undefined) delete process.env.SCROLLY_NO_RETRY_DELAY;
    else process.env.SCROLLY_NO_RETRY_DELAY = prevNoRetryDelay;
  }
});
