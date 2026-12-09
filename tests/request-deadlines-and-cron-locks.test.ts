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

function sleepWithSignal(ms: number, signal?: AbortSignal | null): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(signal.reason ?? new DOMException('Aborted', 'AbortError'));
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(signal?.reason ?? new DOMException('Aborted', 'AbortError'));
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

function isGeminiApiUrl(input: unknown): boolean {
  try {
    const rawUrl = input instanceof Request ? input.url : String(input);
    return new URL(rawUrl).hostname === 'generativelanguage.googleapis.com';
  } catch {
    return false;
  }
}

test('RequestBudget tracks remaining time, clamps attempt signals, and bounds concurrency', async () => {
  const { createRequestBudget, mapWithConcurrency, raceWithTimeout } = await import(
    pathToFileURL(path.join(root, 'lib/requestBudget.ts')).href
  );

  let fakeNow = 1000;
  const budget = createRequestBudget(5000, { now: () => fakeNow });
  assert.equal(budget.remainingMs(), 5000);
  assert.equal(budget.clampTimeoutMs(10_000), 5000);
  assert.equal(budget.clampTimeoutMs(3000, 1000), 3000);

  fakeNow = 4500;
  assert.equal(budget.remainingMs(), 1500);
  assert.equal(budget.clampTimeoutMs(3000, 1000), 500);
  assert.equal(budget.isExpired(1500), true);
  assert.equal(budget.hasAtLeast(1000), true);

  // Expired budget produces an already-aborted signal immediately
  fakeNow = 7000;
  const expiredHandle = budget.createAttemptSignal(1000);
  assert.equal(expiredHandle.signal.aborted, true);
  assert.equal(expiredHandle.timeoutMs, 0);
  expiredHandle.cleanup();

  // Bounded concurrency preserves order and respects concurrency cap
  let active = 0;
  let maxActive = 0;
  const outputs = await mapWithConcurrency([1, 2, 3, 4, 5, 6], 2, async (item: number) => {
    active += 1;
    maxActive = Math.max(maxActive, active);
    await new Promise((r) => setTimeout(r, 25));
    active -= 1;
    return item * 10;
  });
  assert.deepEqual(outputs, [10, 20, 30, 40, 50, 60]);
  assert.ok(maxActive <= 2, `Expected max concurrency <= 2, got ${maxActive}`);

  // raceWithTimeout times out cleanly
  const slowRace = await raceWithTimeout(new Promise(() => {}), 30);
  assert.equal(slowRace.timedOut, true);
});

test('lib/aiCardGenerator.ts aborts slow LLM within budget and verifies URLs in parallel', async () => {
  const { generateUnifiedCards } = await import(
    pathToFileURL(path.join(root, 'lib/aiCardGenerator.ts')).href
  );
  const { createRequestBudget } = await import(
    pathToFileURL(path.join(root, 'lib/requestBudget.ts')).href
  );

  const originalFetch = globalThis.fetch;
  const originalGeminiKey = process.env.GEMINI_API_KEY;
  process.env.GEMINI_API_KEY = 'test-gemini-key';

  try {
    // 1. Slow LLM under tight budget aborts cleanly with request_timeout
    let llmCallCount = 0;
    globalThis.fetch = (async (_input: unknown, init?: RequestInit) => {
      llmCallCount += 1;
      await sleepWithSignal(10_000, init?.signal);
      return new Response('{}', { status: 200 });
    }) as typeof fetch;

    const startSlow = Date.now();
    const slowRes = await generateUnifiedCards({
      cardType: 'fact',
      topic: 'deep sea',
      count: 1,
      skipUrlVerify: true,
      budget: createRequestBudget(2_400),
    });
    const slowElapsed = Date.now() - startSlow;
    assert.equal(slowRes.ok, false);
    assert.equal(slowRes.error, 'request_timeout');
    assert.ok(slowElapsed < 3_500, `Slow LLM should abort promptly, took ${slowElapsed}ms`);
    assert.equal(llmCallCount, 1, 'Should not retry after timeout consumes budget');

    // 2. Parallel URL verification runs concurrently (4 URLs x 180ms should complete in ~360ms, not 720ms)
    let activeVerifies = 0;
    let maxActiveVerifies = 0;
    globalThis.fetch = (async (input: unknown, init?: RequestInit) => {
      if (isGeminiApiUrl(input)) {
        const distinctFixtures = [
          {
            slug: 'magnetar-crust-fracture',
            title_tr: 'Magnetar kabuğu kırıldığında gama patlaması oluşur',
            title_en: 'Magnetar Crust Fractures Trigger Giant Gamma Flares',
            summary_tr: 'Ultra yoğun nötron yıldızları saniyenin onda birinde güneşin yüz bin yıllık enerjisini yayar.',
            summary_en: 'Ultra-dense neutron stars release a hundred thousand years of solar energy in a tenth of a second.',
            detail_tr: 'Manyetik alan gerilimi katı demir kabuğu büktüğünde yıldız depremi meydana gelir ve yüksek enerjili fotonlar uzaya saçılır.',
            detail_en: 'Magnetic stress twists the iron crust until a starquake snaps the field lines and launches high-energy photons across the galaxy.',
            source_url: 'https://example.org/articles/magnetar-flares',
          },
          {
            slug: 'tardigrade-anhydrobiosis-glass',
            title_tr: 'Tardigradlar kuruyunca hücresel biyocam oluşturur',
            title_en: 'Tardigrades Form Cellular Bioglass During Dehydration',
            summary_tr: 'Su ayıları özel proteinlerle hücrelerini camsı bir matrise dönüştürerek vakuma dayanır.',
            summary_en: 'Water bears replace lost water with disordered proteins that vitrify into protective glass.',
            detail_tr: 'Düzensiz proteinler kuruma sırasında zarları sabitleyerek DNA kırılmalarını önler ve yıllar sonra yeniden canlanmayı mümkün kılar.',
            detail_en: 'Intrinsically disordered proteins stabilize membranes during desiccation, preventing molecular collapse until water returns decades later.',
            source_url: 'https://example.org/articles/tardigrade-bioglass',
          },
          {
            slug: 'superfluid-helium-zero-viscosity',
            title_tr: 'Süperakışkan helyum kap duvarlarına tırmanır',
            title_en: 'Superfluid Helium Climbs Vertically Up Container Walls',
            summary_tr: 'Mutlak sıfıra yakın sıcaklıkta sıvı helyum sürtünmesini tamamen yitirerek ince film halinde yükselir.',
            summary_en: 'Near absolute zero liquid helium loses all viscosity and creeps upward as a microscopic Rollin film.',
            detail_tr: 'Kuantum yoğunlaşması sayesinde atomlar tek bir dalga fonksiyonu gibi davranır ve mikroskobik çatlaklardan dirençsiz akar.',
            detail_en: 'Quantum condensation aligns atoms into a single macroscopic wavefunction capable of flowing through atomic pores without friction.',
            source_url: 'https://example.org/articles/superfluid-helium',
          },
          {
            slug: 'gobeklitepe-limestone-pillars',
            title_tr: 'Göbeklitepe sütunları tarımdan önce dikildi',
            title_en: 'Gobekli Tepe Pillars Predate Settled Agriculture',
            summary_tr: 'On bir bin yıl önce avcı toplayıcı topluluklar yirmi tonluk T biçimli kireçtaşı anıtlar oydu.',
            summary_en: 'Eleven thousand years ago hunter-gatherers carved twenty-ton T-shaped limestone megaliths in Anatolia.',
            detail_tr: 'Arkeolojik kazılar karmaşık ritüel mimarisinin yerleşik tarım köylerinden daha önce gelişmiş olabileceğini gösteriyor.',
            detail_en: 'Excavations reveal monumental ceremonial enclosures built by mobile foraging bands centuries before domesticated grain farming.',
            source_url: 'https://example.org/articles/gobeklitepe-pillars',
          },
        ];
        const cards = distinctFixtures.map((f, i) => ({
          ...f,
          category: 'science',
          question_tr: `Soru ${i + 1} nedir?`,
          question_en: `What is measurement ${i + 1}?`,
          unit_tr: 'm',
          unit_en: 'm',
          min_val: 1,
          max_val: 100,
          answer_val: 10 * (i + 1),
          sketch_type: 'atom',
          visual_query: `science lab ${i + 1}`,
          source_name: `Journal ${i + 1}`,
        }));
        return new Response(
          JSON.stringify({
            candidates: [{ content: { parts: [{ text: JSON.stringify({ cards }) }] } }],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }

      activeVerifies += 1;
      maxActiveVerifies = Math.max(maxActiveVerifies, activeVerifies);
      await sleepWithSignal(180, init?.signal);
      activeVerifies -= 1;
      return new Response('', { status: 200 });
    }) as typeof fetch;

    const startVerify = Date.now();
    const okRes = await generateUnifiedCards({
      cardType: 'fact',
      topic: 'physics',
      count: 4,
      useSearchGrounding: false,
      budget: createRequestBudget(8_000),
    });
    const verifyElapsed = Date.now() - startVerify;
    assert.equal(okRes.ok, true);
    assert.equal(okRes.facts.length, 4);
    assert.ok(maxActiveVerifies >= 2, `Expected parallel URL verification, max concurrent was ${maxActiveVerifies}`);
    assert.ok(verifyElapsed < 650, `Expected parallel URL checks under 650ms, took ${verifyElapsed}ms`);
  } finally {
    globalThis.fetch = originalFetch;
    if (originalGeminiKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = originalGeminiKey;
  }
});

test('lib/storyGenerator.ts enforces shared redirect budget and early deterministic fallback', async () => {
  const { fetchCleanTextFromPublicUrl, generateStoryDraft } = await import(
    pathToFileURL(path.join(root, 'lib/storyGenerator.ts')).href
  );
  const { createRequestBudget } = await import(
    pathToFileURL(path.join(root, 'lib/requestBudget.ts')).href
  );

  const originalFetch = globalThis.fetch;
  const originalGeminiKey = process.env.GEMINI_API_KEY;
  process.env.GEMINI_API_KEY = 'test-gemini-key';

  try {
    // 1. 3-hop slow redirects abort once shared redirect budget expires (rather than resetting per hop)
    let hopCalls = 0;
    globalThis.fetch = (async (_input: unknown, init?: RequestInit) => {
      hopCalls += 1;
      await sleepWithSignal(350, init?.signal);
      return new Response(null, {
        status: 302,
        headers: { location: `https://media.giphy.com/hop-${hopCalls}` },
      });
    }) as typeof fetch;

    const startRedirect = Date.now();
    await assert.rejects(
      () => fetchCleanTextFromPublicUrl('https://media.giphy.com/start', { timeoutMs: 600 }),
      /request_timeout/
    );
    const redirectElapsed = Date.now() - startRedirect;
    assert.ok(
      redirectElapsed < 1_000,
      `3-hop redirect should abort at shared 600ms budget, took ${redirectElapsed}ms`
    );
    assert.ok(hopCalls <= 2, `Expected redirect loop to stop before 3+ hops, saw ${hopCalls}`);

    // 2. Slow LLM triggers early deterministic fallback within budget
    globalThis.fetch = (async (input: unknown, init?: RequestInit) => {
      if (isGeminiApiUrl(input)) {
        await sleepWithSignal(10_000, init?.signal);
        return new Response('{}', { status: 200 });
      }
      // Fast mock for any GIF search
      return new Response(JSON.stringify({ data: [] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }) as typeof fetch;

    const startDraft = Date.now();
    const draftRes = await generateStoryDraft({
      inputType: 'text',
      language: 'en',
      cardCount: 5,
      content:
        'Deep ocean hydrothermal vents support ecosystems thriving at 380 degrees Celsius without sunlight. ' +
        'Giant tube worms host chemosynthetic bacteria that convert hydrogen sulfide into organic nutrients. ' +
        'Scientists first discovered these vents near the Galapagos Rift in 1977 using the submersible Alvin. ' +
        'Mineral chimneys called black smokers can grow more than 45 meters tall on the seafloor. ' +
        'Astrobiologists study hydrothermal vents to understand how life might emerge on Europa and Enceladus.',
      budget: createRequestBudget(5_500), // leaves < 2.5s for LLM after 4s media reserve -> immediate fallback!
    });
    const draftElapsed = Date.now() - startDraft;
    assert.equal(draftRes.mode, 'structured_fallback');
    assert.equal(draftRes.draft.cards.length, 5);
    assert.ok(draftElapsed < 3_500, `Deterministic fallback should finish quickly, took ${draftElapsed}ms`);
  } finally {
    globalThis.fetch = originalFetch;
    if (originalGeminiKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = originalGeminiKey;
  }
});

test('app/api/facts/translate/route.ts enforces 18s shared budget with 9s cap per model and returns 504', async () => {
  const { POST } = await import(
    pathToFileURL(path.join(root, 'app/api/facts/translate/route.ts')).href
  );
  const { loadSeedFactsFromDisk } = await import(
    pathToFileURL(path.join(root, 'lib/db.ts')).href
  );
  const seedFact = loadSeedFactsFromDisk()[0];
  assert.ok(seedFact, 'Expected at least one seed fact on disk');
  const testSlug = seedFact.slug || seedFact.en.slug || seedFact.id;

  const originalFetch = globalThis.fetch;
  const originalGeminiKey = process.env.GEMINI_API_KEY;
  const originalDbUrl = process.env.DATABASE_URL;
  process.env.GEMINI_API_KEY = 'test-gemini-key';
  delete process.env.DATABASE_URL;

  const modelAttempts: number[] = [];
  globalThis.fetch = (async (_input: unknown, init?: RequestInit) => {
    const attemptStart = Date.now();
    try {
      await sleepWithSignal(25_000, init?.signal);
      return new Response('{}', { status: 200 });
    } finally {
      modelAttempts.push(Date.now() - attemptStart);
    }
  }) as typeof fetch;

  try {
    const req = new Request('http://localhost:3000/api/facts/translate', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        origin: 'http://localhost:3000',
        'x-forwarded-for': '203.0.113.10',
      },
      body: JSON.stringify({
        slug: testSlug,
        targetLang: 'fr',
      }),
    });

    const start = Date.now();
    const res = await POST(req);
    const elapsed = Date.now() - start;
    const body = (await res.json()) as { ok: boolean; error: string; fallback?: unknown };

    assert.equal(res.status, 504);
    assert.equal(body.ok, false);
    assert.equal(body.error, 'translation_timeout');
    assert.ok(body.fallback, 'Timeout response should include English fallback');
    assert.ok(elapsed >= 16_500 && elapsed < 22_000, `Expected ~18s shared budget, took ${elapsed}ms`);
    assert.equal(modelAttempts.length, 2, `Expected 2 x 9s model attempts within 18s, got ${modelAttempts.length}`);
    for (const attemptMs of modelAttempts) {
      assert.ok(attemptMs < 10_500, `Each model attempt should be capped at ~9s, took ${attemptMs}ms`);
    }
  } finally {
    globalThis.fetch = originalFetch;
    if (originalGeminiKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = originalGeminiKey;
    if (originalDbUrl !== undefined) process.env.DATABASE_URL = originalDbUrl;
  }
});

test('app/api/media-proxy/route.ts shares 8s header budget across redirects, completes 12s stream, and aborts stalled stream', async () => {
  const { GET } = await import(
    pathToFileURL(path.join(root, 'app/api/media-proxy/route.ts')).href
  );

  const originalFetch = globalThis.fetch;

  try {
    // 1. 3-hop slow redirects (3.5s per hop) abort once shared 8s header budget expires
    let redirectHops = 0;
    globalThis.fetch = (async (_input: unknown, init?: RequestInit) => {
      redirectHops += 1;
      await sleepWithSignal(3_500, init?.signal);
      return new Response(null, {
        status: 302,
        headers: { location: `https://media.giphy.com/media/hop-${redirectHops}/giphy.gif` },
      });
    }) as typeof fetch;

    const redirectStart = Date.now();
    const redirectRes = await GET(
      new Request(
        'http://localhost:3000/api/media-proxy?url=' +
          encodeURIComponent('https://media.giphy.com/media/start/giphy.gif'),
        { headers: { 'x-forwarded-for': '203.0.113.21' } }
      )
    );
    const redirectElapsed = Date.now() - redirectStart;
    const redirectBody = (await redirectRes.json()) as { ok: boolean; error: string };
    assert.equal(redirectRes.status, 504);
    assert.equal(redirectBody.error, 'upstream_timeout');
    assert.ok(
      redirectElapsed >= 7_500 && redirectElapsed < 10_000,
      `Shared 8s redirect budget should abort around 8s, took ${redirectElapsed}ms`
    );
    assert.ok(redirectHops <= 3, `Should abort before completing all slow hops, saw ${redirectHops}`);

    // 2. 12-second steady media stream under 15 MB completes without aborting at 8s header timeout
    globalThis.fetch = (async (_input: unknown, init?: RequestInit) => {
      let aborted = false;
      init?.signal?.addEventListener('abort', () => {
        aborted = true;
      });
      const stream = new ReadableStream<Uint8Array>({
        async start(controller) {
          // 8 chunks x 1.5s = 12 seconds total (> 8s header timeout)
          for (let i = 0; i < 8; i += 1) {
            await new Promise((r) => setTimeout(r, 1_500));
            if (aborted) {
              controller.error(new Error('header_signal_leaked_into_stream'));
              return;
            }
            controller.enqueue(new Uint8Array(1024).fill(i + 1));
          }
          controller.close();
        },
      });
      return new Response(stream, {
        status: 200,
        headers: { 'content-type': 'video/mp4' },
      });
    }) as typeof fetch;

    const streamStart = Date.now();
    const streamRes = await GET(
      new Request(
        'http://localhost:3000/api/media-proxy?url=' +
          encodeURIComponent('https://media.giphy.com/media/long/video.mp4'),
        { headers: { 'x-forwarded-for': '203.0.113.22' } }
      )
    );
    assert.equal(streamRes.status, 200);
    const buf = new Uint8Array(await streamRes.arrayBuffer());
    const streamElapsed = Date.now() - streamStart;
    assert.equal(buf.byteLength, 8 * 1024);
    assert.ok(streamElapsed >= 11_500, `12s stream should run full 12s without 8s abort, took ${streamElapsed}ms`);

    // 3. Stalled stream aborts after per-chunk idle timeout (~8s)
    globalThis.fetch = (async () => {
      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(new Uint8Array(512).fill(7));
          // Never enqueues another chunk and never closes
        },
      });
      return new Response(stream, {
        status: 200,
        headers: { 'content-type': 'image/gif' },
      });
    }) as typeof fetch;

    const stallStart = Date.now();
    const stallRes = await GET(
      new Request(
        'http://localhost:3000/api/media-proxy?url=' +
          encodeURIComponent('https://media.giphy.com/media/stalled/giphy.gif'),
        { headers: { 'x-forwarded-for': '203.0.113.23' } }
      )
    );
    assert.equal(stallRes.status, 200);
    await assert.rejects(() => stallRes.arrayBuffer(), /stream_idle_timeout|request_timeout/i);
    const stallElapsed = Date.now() - stallStart;
    assert.ok(
      stallElapsed >= 7_500 && stallElapsed < 10_500,
      `Stalled stream should abort around 8s idle timeout, took ${stallElapsed}ms`
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('app/api/cron/weekly-digest/route.ts enforces advisory lock, checkpoints per recipient, and prevents duplicates on retry', async () => {
  const { POST } = await import(
    pathToFileURL(path.join(root, 'app/api/cron/weekly-digest/route.ts')).href
  );

  const originalFetch = globalThis.fetch;
  const originalAuthSecret = process.env.AUTH_SECRET;
  const originalDbUrl = process.env.DATABASE_URL;
  const originalResendKey = process.env.RESEND_API_KEY;
  const originalPool = globalThis.__scrollyPgPool;
  const originalSchemaPromise = globalThis.__scrollySchemaReadyPromise;

  process.env.AUTH_SECRET = 'test-cron-secret-1234567890';
  process.env.DATABASE_URL = 'postgres://localhost/test';
  process.env.RESEND_API_KEY = 're_test_key';

  // Simulated Postgres state
  const heldLocks = new Set<number>();
  const profiles = [
    { device_id: 'dev-1', email: 'u1@example.com', ui_lang: 'en', native_lang: 'en', active_target_lang: 'es', weekly_digest_last_sent_at: null as Date | null },
    { device_id: 'dev-2', email: 'u2@example.com', ui_lang: 'en', native_lang: 'en', active_target_lang: 'es', weekly_digest_last_sent_at: null as Date | null },
    { device_id: 'dev-3', email: 'u3@example.com', ui_lang: 'en', native_lang: 'en', active_target_lang: 'es', weekly_digest_last_sent_at: null as Date | null },
    { device_id: 'dev-4', email: 'u4@example.com', ui_lang: 'en', native_lang: 'en', active_target_lang: 'es', weekly_digest_last_sent_at: null as Date | null },
  ];
  const checkpointedBatches: string[][] = [];

  const mockQuery = async (sql: string, params?: unknown[]) => {
    if (sql.includes('pg_try_advisory_lock')) {
      const key = Number(params?.[0]);
      if (heldLocks.has(key)) return { rows: [{ locked: false }], rowCount: 1 };
      heldLocks.add(key);
      return { rows: [{ locked: true }], rowCount: 1 };
    }
    if (sql.includes('pg_advisory_unlock')) {
      const key = Number(params?.[0]);
      heldLocks.delete(key);
      return { rows: [{ pg_advisory_unlock: true }], rowCount: 1 };
    }
    if (sql.includes('FROM profiles p')) {
      const eligible = profiles.filter((p) => p.weekly_digest_last_sent_at === null);
      return { rows: eligible, rowCount: eligible.length };
    }
    if (sql.includes('UPDATE profiles') && sql.includes('weekly_digest_last_sent_at')) {
      const ids = (params?.[0] as string[]) ?? [];
      checkpointedBatches.push([...ids]);
      for (const p of profiles) {
        if (ids.includes(p.device_id)) {
          p.weekly_digest_last_sent_at = new Date();
        }
      }
      return { rows: [], rowCount: ids.length };
    }
    return { rows: [], rowCount: 0 };
  };

  const fakePool = {
    query: mockQuery,
    connect: async () => ({
      query: mockQuery,
      release: () => {},
    }),
  };

  globalThis.__scrollyPgPool = fakePool as unknown as typeof globalThis.__scrollyPgPool;
  globalThis.__scrollySchemaReadyPromise = Promise.resolve();

  const sentEmails: string[] = [];
  let failEmails = new Set<string>(['u3@example.com', 'u4@example.com']);

  globalThis.fetch = (async (_input: unknown, init?: RequestInit) => {
    const parsed = JSON.parse(String(init?.body || '{}')) as { to?: string[] };
    const to = parsed.to?.[0] || '';
    await sleepWithSignal(120, init?.signal);
    if (failEmails.has(to)) {
      return new Response('simulated mid-run failure', { status: 500 });
    }
    sentEmails.push(to);
    return new Response(JSON.stringify({ id: `msg-${to}` }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  }) as typeof fetch;

  try {
    const makeReq = () =>
      new Request('http://localhost:3000/api/cron/weekly-digest', {
        method: 'POST',
        headers: {
          authorization: 'Bearer test-cron-secret-1234567890',
        },
      });

    // 1. Concurrent invocations: only one runs, the second gets 409 weekly_digest_locked
    const [res1, res2] = await Promise.all([POST(makeReq()), POST(makeReq())]);
    const statuses = [res1.status, res2.status].sort((a, b) => a - b);
    assert.deepEqual(statuses, [200, 409], `Expected [200, 409], got ${JSON.stringify(statuses)}`);

    const lockedRes = res1.status === 409 ? res1 : res2;
    const okRes = res1.status === 200 ? res1 : res2;
    const lockedJson = (await lockedRes.json()) as { ok: boolean; skipped?: boolean; error: string };
    const okJson = (await okRes.json()) as { ok: boolean; sentCount: number; failedCount: number };

    assert.equal(lockedJson.ok, false);
    assert.equal(lockedJson.skipped, true);
    assert.equal(lockedJson.error, 'weekly_digest_locked');

    assert.equal(okJson.ok, true);
    assert.equal(okJson.sentCount, 2);
    assert.equal(okJson.failedCount, 2);
    // Per-recipient checkpointing: 2 individual UPDATE calls, one per successful recipient
    assert.equal(checkpointedBatches.length, 2);
    assert.equal(heldLocks.size, 0, 'Advisory lock should be released after run');

    // 2. Retry after mid-run failure sends ONLY to u3 & u4 -> zero duplicate emails!
    failEmails = new Set<string>();
    const retryRes = await POST(makeReq());
    assert.equal(retryRes.status, 200);
    const retryJson = (await retryRes.json()) as {
      ok: boolean;
      eligibleCount: number;
      sentCount: number;
      failedCount: number;
    };
    assert.equal(retryJson.ok, true);
    assert.equal(retryJson.eligibleCount, 2);
    assert.equal(retryJson.sentCount, 2);
    assert.equal(retryJson.failedCount, 0);

    // Verify zero duplicates across both runs
    assert.equal(sentEmails.length, 4);
    assert.equal(new Set(sentEmails).size, 4, `Duplicate emails detected: ${JSON.stringify(sentEmails)}`);
  } finally {
    globalThis.fetch = originalFetch;
    globalThis.__scrollyPgPool = originalPool;
    globalThis.__scrollySchemaReadyPromise = originalSchemaPromise;
    if (originalAuthSecret === undefined) delete process.env.AUTH_SECRET;
    else process.env.AUTH_SECRET = originalAuthSecret;
    if (originalDbUrl === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = originalDbUrl;
    if (originalResendKey === undefined) delete process.env.RESEND_API_KEY;
    else process.env.RESEND_API_KEY = originalResendKey;
  }
});
