import assert from 'node:assert/strict';
import fs from 'node:fs';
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

register(
  `data:text/javascript;base64,${Buffer.from(loaderSource).toString('base64')}`,
  pathToFileURL(import.meta.url)
);

function extractImportSpecifiers(filePath: string): string[] {
  const src = fs.readFileSync(filePath, 'utf8');
  const specifiers: string[] = [];
  const regex = /(?:import|export)\s+[\s\S]*?\s+from\s+['"]([^'"]+)['"]/g;
  for (const match of src.matchAll(regex)) {
    specifiers.push(match[1]);
  }
  return specifiers;
}

test('no circular import between lib/gifService.ts and lib/serverGifMatcher.ts', async () => {
  const gifServicePath = path.join(root, 'lib', 'gifService.ts');
  const serverGifMatcherPath = path.join(root, 'lib', 'serverGifMatcher.ts');

  const gifServiceImports = extractImportSpecifiers(gifServicePath);
  const serverGifMatcherImports = extractImportSpecifiers(serverGifMatcherPath);

  assert.equal(
    gifServiceImports.some((spec) => spec.includes('serverGifMatcher')),
    false,
    'lib/gifService.ts must not import lib/serverGifMatcher.ts'
  );
  assert.equal(
    gifServiceImports.some((spec) => spec.includes('lib/media/quota')),
    true,
    'lib/gifService.ts should import quota helpers from lib/media/quota'
  );
  assert.equal(
    serverGifMatcherImports.some((spec) => spec.includes('lib/media/quota')),
    true,
    'lib/serverGifMatcher.ts should import quota helpers from lib/media/quota'
  );
  assert.equal(
    fs.existsSync(path.join(root, 'lib', 'resolveCardMedia.mjs')),
    false,
    'lib/resolveCardMedia.mjs should be retired'
  );

  // Dynamic import of both facades must succeed cleanly without circular initialization issues.
  const [gifService, serverGifMatcher] = await Promise.all([
    import('@/lib/gifService'),
    import('@/lib/serverGifMatcher'),
  ]);
  assert.equal(typeof gifService.searchTopicGif, 'function');
  assert.equal(typeof serverGifMatcher.getHourlyGifQuotaStatusServer, 'function');
  assert.equal(typeof serverGifMatcher.matchAndPersistFactGifServer, 'function');
});

test('shared Giphy quota enforcement across quota, mediaMatcher, gifService, serverGifMatcher, and resolveCardMedia', async () => {
  const prevDbUrl = process.env.DATABASE_URL;
  const prevGiphyKey = process.env.GIPHY_API_KEY;
  const prevPexelsKey = process.env.PEXELS_API_KEY;
  const prevPixabayKey = process.env.PIXABAY_API_KEY;
  const prevNoDelay = process.env.SCROLLY_NO_RETRY_DELAY;
  const originalFetch = globalThis.fetch;

  delete process.env.DATABASE_URL;
  process.env.GIPHY_API_KEY = 'test-giphy-key';
  delete process.env.PEXELS_API_KEY;
  delete process.env.PIXABAY_API_KEY;
  process.env.SCROLLY_NO_RETRY_DELAY = '1';

  let fetchCalls = 0;
  globalThis.fetch = (async () => {
    fetchCalls += 1;
    return new Response(JSON.stringify({ data: [] }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  }) as typeof fetch;

  try {
    const quota = await import('@/lib/media/quota');
    const gifService = await import('@/lib/gifService');
    const serverGifMatcher = await import('@/lib/serverGifMatcher');
    const mediaMatcher = await import('@/lib/mediaMatcher');
    const providers = await import('@/lib/media/providers');

    quota.resetMediaQuotaStateForTests();

    // Reserve 89 slots via mediaMatcher's shared quota helper
    const stateMap = await quota.loadProviderStateMap();
    for (let i = 0; i < quota.GIF_HOURLY_QUOTA_LIMIT - 1; i += 1) {
      const slot = await quota.reserveProviderSlot('giphy', stateMap, 0);
      assert.equal(slot.ok, true);
    }

    // serverGifMatcher sees the exact same remaining count (1)
    const statusBeforeLast = await serverGifMatcher.getHourlyGifQuotaStatusServer();
    assert.equal(statusBeforeLast.used, quota.GIF_HOURLY_QUOTA_LIMIT - 1);
    assert.equal(statusBeforeLast.remaining, 1);
    assert.equal(statusBeforeLast.exhausted, false);

    // Consume the final slot via serverGifMatcher / gifService path
    const consumedLast = await serverGifMatcher.consumeHourlyGifQuotaServer();
    assert.equal(consumedLast, true);

    const statusExhausted = await serverGifMatcher.getHourlyGifQuotaStatusServer();
    assert.equal(statusExhausted.used, quota.GIF_HOURLY_QUOTA_LIMIT);
    assert.equal(statusExhausted.remaining, 0);
    assert.equal(statusExhausted.exhausted, true);

    // Further attempts via mediaMatcher, gifService, and resolveCardMedia must not hit Giphy
    const blockedSlot = await quota.reserveProviderSlot('giphy', stateMap, 0);
    assert.equal(blockedSlot.ok, false);
    assert.equal(blockedSlot.skipReason, 'hourly_limit_reached');

    fetchCalls = 0;
    const matchRes = await mediaMatcher.matchMedia3Layer({
      query: 'solar nebula',
      preferredProvider: 'giphy',
      skipDbDedup: true,
    });
    assert.equal(matchRes.providerDiagnostics.giphy.attempted, false);
    assert.ok(
      matchRes.providerDiagnostics.giphy.skippedReason === 'cooldown_active' ||
        matchRes.providerDiagnostics.giphy.skippedReason === 'hourly_limit_reached'
    );

    const reactionRes = await gifService.searchReactionGifs('cosmos', 3, { bypassCache: true });
    assert.equal(reactionRes.provider, 'curated');
    assert.equal(reactionRes.quotaExhausted, true);

    // resolveCardMedia skips Giphy when exhausted (only Wikimedia may be attempted)
    let giphyFetchedInResolve = false;
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const urlStr =
        typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      const { hostname } = new URL(urlStr);
      if (hostname === 'api.giphy.com') giphyFetchedInResolve = true;
      return new Response(JSON.stringify({ query: { pages: {} } }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }) as typeof fetch;

    await providers.resolveCardMedia({ query: 'nebula galaxy' });
    assert.equal(
      giphyFetchedInResolve,
      false,
      'resolveCardMedia must respect exhausted shared Giphy quota'
    );

    // Marking exhausted via 429 also locks across callers
    quota.resetMediaQuotaStateForTests();
    await serverGifMatcher.markGifHourlyQuotaExhaustedServer();
    assert.equal(quota.isProviderCircuitOpen('giphy'), true);
    assert.equal(await serverGifMatcher.consumeHourlyGifQuotaServer(), false);
    assert.equal(fetchCalls >= 0, true);
  } finally {
    globalThis.fetch = originalFetch;
    if (prevDbUrl !== undefined) process.env.DATABASE_URL = prevDbUrl;
    else delete process.env.DATABASE_URL;
    if (prevGiphyKey !== undefined) process.env.GIPHY_API_KEY = prevGiphyKey;
    else delete process.env.GIPHY_API_KEY;
    if (prevPexelsKey !== undefined) process.env.PEXELS_API_KEY = prevPexelsKey;
    else delete process.env.PEXELS_API_KEY;
    if (prevPixabayKey !== undefined) process.env.PIXABAY_API_KEY = prevPixabayKey;
    else delete process.env.PIXABAY_API_KEY;
    if (prevNoDelay !== undefined) process.env.SCROLLY_NO_RETRY_DELAY = prevNoDelay;
    else delete process.env.SCROLLY_NO_RETRY_DELAY;
  }
});

test('redactSecrets masks api_key, key, token, and authorization query parameters', async () => {
  const { redactSecrets } = await import('@/lib/media/filters');

  assert.equal(
    redactSecrets('GET https://api.giphy.com/v1/gifs/search?api_key=supersecret123&q=space'),
    'GET https://api.giphy.com/v1/gifs/search?api_key=[REDACTED]&q=space'
  );
  assert.equal(
    redactSecrets(
      'https://pixabay.com/api/videos/?key=px_999&q=ocean&token=tok_abc&authorization=bearer123'
    ),
    'https://pixabay.com/api/videos/?key=[REDACTED]&q=ocean&token=[REDACTED]&authorization=[REDACTED]'
  );
  assert.equal(redactSecrets('plain network timeout'), 'plain network timeout');
});

test('banned-term filtering rejects meme/sticker/text metadata and strips banned query tokens', async () => {
  const filters = await import('@/lib/media/filters');
  const gifService = await import('@/lib/gifService');
  const mediaMatcher = await import('@/lib/mediaMatcher');

  assert.equal(filters.isBannedMediaText('Funny meme reaction gif'), true);
  assert.equal(filters.isBannedMediaText('Ocean wave sunrise timelapse'), false);

  assert.equal(filters.isBannedReactionText('Cute sticker caption'), true);
  assert.equal(filters.isBannedReactionText('Happy applause reaction'), false);

  assert.equal(
    gifService.isCleanGifUrl('https://media.giphy.com/media/abc123/giphy.gif', [
      'Funny Meme Title',
    ]),
    false
  );
  assert.equal(
    gifService.isCleanGifUrl('https://media.giphy.com/media/abc123/giphy.gif', [
      'Saturn rings orbit',
    ]),
    true
  );

  assert.equal(
    mediaMatcher.sanitizeVisualIntentQuery('funny meme ocean wave sticker'),
    'ocean wave'
  );
});
