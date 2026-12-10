import assert from 'node:assert/strict';
import dns from 'node:dns/promises';
import { register } from 'node:module';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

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

const { verifySourceUrlLive, generateUnifiedCards } = await import('../lib/aiCardGenerator.ts');

const PUBLIC_IP = '93.184.216.34';

function makeFactCandidate(sourceUrl: string) {
  return {
    slug: 'hydrothermal-vents-380c',
    category: 'science',
    title_tr: 'Hidrotermal Bacalar 380 Dereceye Ulaşır',
    title_en: 'Hydrothermal Vents Reach 380 Degrees Celsius',
    summary_tr:
      'Derin okyanus tabanındaki hidrotermal bacalar mineral zengini sıvıları 380 dereceye kadar ısıtır.',
    summary_en:
      'Deep ocean hydrothermal vents discharge mineral-rich fluids heated up to 380 degrees Celsius.',
    detail_tr:
      'Yüksek basınç suyun kaynamasını engeller ve ekstrem ekosistemlere enerji sağlayan kimyasal tepkimeleri besler.',
    detail_en:
      'Intense seafloor pressure prevents boiling while fueling chemosynthetic ecosystems in complete darkness.',
    question_tr: 'Hidrotermal bacalardan çıkan sıvı kaç dereceye ulaşabilir?',
    question_en: 'How hot can hydrothermal vent fluids reach in degrees Celsius?',
    unit_tr: '°C',
    unit_en: '°C',
    min_val: 100,
    max_val: 500,
    answer_val: 380,
    sketch_type: 'water',
    source_name: 'NOAA Ocean Exploration',
    source_url: sourceUrl,
    visual_query: 'deep ocean hydrothermal vent',
  };
}

test('verifySourceUrlLive rejects loopback, private IP literals, non-443 ports, credentials, and HTTP before any fetch', async (t) => {
  let fetchCalls = 0;
  t.mock.method(globalThis, 'fetch', async () => {
    fetchCalls += 1;
    return new Response(null, { status: 200 });
  });
  t.mock.method(dns, 'lookup', async () => [{ address: PUBLIC_IP, family: 4 }]);

  const cases: Array<{ url: string; expectedReason: string }> = [
    { url: 'https://127.0.0.1/article', expectedReason: 'blocked_private_host' },
    { url: 'https://localhost/article', expectedReason: 'blocked_private_host' },
    { url: 'https://api.localhost/article', expectedReason: 'blocked_private_host' },
    { url: 'https://[::1]/article', expectedReason: 'blocked_private_host' },
    { url: 'https://10.0.0.1/article', expectedReason: 'blocked_private_host' },
    { url: 'https://169.254.169.254/latest/meta-data', expectedReason: 'blocked_private_host' },
    { url: 'https://192.168.1.10/article', expectedReason: 'blocked_private_host' },
    { url: 'https://127.0.0.1:8443/article', expectedReason: 'port_not_allowed' },
    { url: 'https://example.com:8443/article', expectedReason: 'port_not_allowed' },
    { url: 'https://example.com:80/article', expectedReason: 'port_not_allowed' },
    { url: 'https://user:pass@example.com/article', expectedReason: 'credentials_not_allowed' },
    { url: 'http://example.com/article', expectedReason: 'unsupported_protocol' },
  ];

  for (const { url, expectedReason } of cases) {
    const res = await verifySourceUrlLive(url, 2000);
    assert.equal(res.ok, false, `Expected ${url} to fail`);
    assert.equal(res.status, 0, `Expected status 0 for ${url}`);
    assert.equal(res.reason, expectedReason, `Unexpected reason for ${url}`);
  }

  assert.equal(fetchCalls, 0, 'No outbound fetch calls should occur for blocked targets');
});

test('verifySourceUrlLive rejects hostnames resolving to private IPs or failing DNS before fetch', async (t) => {
  let fetchCalls = 0;
  t.mock.method(globalThis, 'fetch', async () => {
    fetchCalls += 1;
    return new Response(null, { status: 200 });
  });
  t.mock.method(dns, 'lookup', async (hostname: string) => {
    if (hostname === 'rebind.example') {
      return [{ address: '127.0.0.1', family: 4 }];
    }
    throw new Error('ENOTFOUND internal.corp');
  });

  const rebindRes = await verifySourceUrlLive('https://rebind.example/article', 2000);
  assert.equal(rebindRes.ok, false);
  assert.equal(rebindRes.reason, 'blocked_private_ip');

  const dnsFailRes = await verifySourceUrlLive('https://missing.example/article', 2000);
  assert.equal(dnsFailRes.ok, false);
  assert.equal(dnsFailRes.reason, 'dns_resolution_failed');
  assert.ok(!dnsFailRes.reason?.includes('internal.corp'));

  assert.equal(fetchCalls, 0);
});

test('verifySourceUrlLive follows up to 3 public HTTPS redirects including relative Location headers', async (t) => {
  const seenRequests: Array<{ url: string; method?: string; redirect?: RequestRedirect }> = [];
  t.mock.method(dns, 'lookup', async () => [{ address: PUBLIC_IP, family: 4 }]);
  t.mock.method(globalThis, 'fetch', async (input: string | URL | Request, init?: RequestInit) => {
    const url =
      typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    seenRequests.push({ url, method: init?.method, redirect: init?.redirect });
    if (url === 'https://science.example/start') {
      return new Response(null, { status: 301, headers: { location: '/step-2' } });
    }
    if (url === 'https://science.example/step-2') {
      return new Response(null, {
        status: 302,
        headers: { location: 'https://cdn.science.example/final-article' },
      });
    }
    if (url === 'https://cdn.science.example/final-article') {
      return new Response(null, { status: 200 });
    }
    return new Response(null, { status: 404 });
  });

  const res = await verifySourceUrlLive('https://science.example/start', 2000);
  assert.equal(res.ok, true);
  assert.equal(res.status, 200);
  assert.equal(res.finalUrl, 'https://cdn.science.example/final-article');
  assert.equal(seenRequests.length, 3);
  assert.ok(seenRequests.every((req) => req.redirect === 'manual'));
  assert.ok(seenRequests.every((req) => req.method === 'HEAD'));
});

test('verifySourceUrlLive blocks redirects to HTTP, private hosts, private DNS, root homepages, and >3 hops', async (t) => {
  t.mock.method(dns, 'lookup', async (hostname: string) => {
    if (hostname === 'internal-dns.example') {
      return [{ address: '10.0.0.42', family: 4 }];
    }
    return [{ address: PUBLIC_IP, family: 4 }];
  });

  const fetchedUrls = new Set<string>();
  t.mock.method(globalThis, 'fetch', async (input: string | URL | Request) => {
    const url =
      typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    fetchedUrls.add(url);
    if (url === 'https://public.example/to-http') {
      return new Response(null, {
        status: 302,
        headers: { location: 'http://public.example/article' },
      });
    }
    if (url === 'https://public.example/to-loopback') {
      return new Response(null, { status: 302, headers: { location: 'https://127.0.0.1/secret' } });
    }
    if (url === 'https://public.example/to-private-dns') {
      return new Response(null, {
        status: 302,
        headers: { location: 'https://internal-dns.example/secret' },
      });
    }
    if (url === 'https://public.example/to-root') {
      return new Response(null, { status: 302, headers: { location: 'https://public.example/' } });
    }
    if (url === 'https://public.example/') {
      return new Response(null, { status: 200 });
    }
    if (url.startsWith('https://public.example/hop-')) {
      const hopNum = Number(url.split('hop-')[1]);
      return new Response(null, { status: 302, headers: { location: `/hop-${hopNum + 1}` } });
    }
    return new Response(null, { status: 200 });
  });

  const httpRedirect = await verifySourceUrlLive('https://public.example/to-http', 2000);
  assert.equal(httpRedirect.ok, false);
  assert.equal(httpRedirect.reason, 'unsupported_protocol');
  assert.equal(fetchedUrls.has('http://public.example/article'), false);

  const loopbackRedirect = await verifySourceUrlLive('https://public.example/to-loopback', 2000);
  assert.equal(loopbackRedirect.ok, false);
  assert.equal(loopbackRedirect.reason, 'blocked_private_host');
  assert.equal(fetchedUrls.has('https://127.0.0.1/secret'), false);

  const privateDnsRedirect = await verifySourceUrlLive(
    'https://public.example/to-private-dns',
    2000
  );
  assert.equal(privateDnsRedirect.ok, false);
  assert.equal(privateDnsRedirect.reason, 'blocked_private_ip');
  assert.equal(fetchedUrls.has('https://internal-dns.example/secret'), false);

  const rootRedirect = await verifySourceUrlLive('https://public.example/to-root', 2000);
  assert.equal(rootRedirect.ok, false);
  assert.equal(rootRedirect.reason, 'redirected-to-root-homepage');

  const tooManyRedirects = await verifySourceUrlLive('https://public.example/hop-0', 2000);
  assert.equal(tooManyRedirects.ok, false);
  assert.equal(tooManyRedirects.reason, 'too_many_redirects');
});

test('verifySourceUrlLive falls back from HEAD 405/403/501 to GET with manual redirect validation', async (t) => {
  t.mock.method(dns, 'lookup', async () => [{ address: PUBLIC_IP, family: 4 }]);

  const calls: Array<{ url: string; method?: string; redirect?: RequestRedirect }> = [];
  t.mock.method(globalThis, 'fetch', async (input: string | URL | Request, init?: RequestInit) => {
    const url =
      typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    calls.push({ url, method: init?.method, redirect: init?.redirect });
    if (url === 'https://public.example/head-405' && init?.method === 'HEAD') {
      return new Response(null, { status: 405 });
    }
    if (url === 'https://public.example/head-405' && init?.method === 'GET') {
      return new Response(null, { status: 302, headers: { location: '/canonical-article' } });
    }
    if (url === 'https://public.example/canonical-article' && init?.method === 'GET') {
      return new Response('ok', { status: 200 });
    }
    if (url === 'https://public.example/head-403-bad-get' && init?.method === 'HEAD') {
      return new Response(null, { status: 403 });
    }
    if (url === 'https://public.example/head-403-bad-get' && init?.method === 'GET') {
      return new Response(null, { status: 302, headers: { location: 'http://127.0.0.1/canary' } });
    }
    return new Response(null, { status: 404 });
  });

  const okRes = await verifySourceUrlLive('https://public.example/head-405', 2000);
  assert.equal(okRes.ok, true);
  assert.equal(okRes.finalUrl, 'https://public.example/canonical-article');
  assert.ok(calls.every((c) => c.redirect === 'manual'));

  const blockedGetRedirect = await verifySourceUrlLive(
    'https://public.example/head-403-bad-get',
    2000
  );
  assert.equal(blockedGetRedirect.ok, false);
  assert.equal(blockedGetRedirect.reason, 'unsupported_protocol');
  assert.ok(!calls.some((c) => c.url.includes('127.0.0.1')));
});

test('generateUnifiedCards validates sourceUrl up front even when sourceText is supplied', async (t) => {
  let fetchCalls = 0;
  t.mock.method(globalThis, 'fetch', async () => {
    fetchCalls += 1;
    return new Response(null, { status: 200 });
  });
  t.mock.method(dns, 'lookup', async () => [{ address: PUBLIC_IP, family: 4 }]);

  const blockedInputs: Array<{ sourceUrl: string; expectedError: string }> = [
    { sourceUrl: 'https://127.0.0.1:8443/article', expectedError: 'port_not_allowed' },
    { sourceUrl: 'https://127.0.0.1/article', expectedError: 'blocked_private_host' },
    {
      sourceUrl: 'https://169.254.169.254/latest/meta-data',
      expectedError: 'blocked_private_host',
    },
    {
      sourceUrl: 'https://user:pass@example.com/article',
      expectedError: 'credentials_not_allowed',
    },
    { sourceUrl: 'http://example.com/article', expectedError: 'unsupported_protocol' },
  ];

  for (const { sourceUrl, expectedError } of blockedInputs) {
    await assert.rejects(
      () =>
        generateUnifiedCards({
          cardType: 'fact',
          category: 'science',
          sourceUrl,
          sourceText:
            'Hydrothermal vents discharge mineral-rich fluids reaching 380 degrees Celsius.',
          allowNeedsReview: true,
        }),
      { message: expectedError }
    );
  }

  assert.equal(
    fetchCalls,
    0,
    'No LLM or outbound URL fetch should happen when sourceUrl is invalid'
  );
});

test('validateFactCandidate rejects policy-violating candidate URLs instead of falling back to needs_review', async (t) => {
  const prevKey = process.env.GEMINI_API_KEY;
  const prevEndpoint = process.env.AI_MODELS_ENDPOINT;
  process.env.GEMINI_API_KEY = 'test-key';
  process.env.AI_MODELS_ENDPOINT = 'https://mock-llm.example/v1/chat/completions';

  t.after(() => {
    if (prevKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = prevKey;
    if (prevEndpoint === undefined) delete process.env.AI_MODELS_ENDPOINT;
    else process.env.AI_MODELS_ENDPOINT = prevEndpoint;
  });

  t.mock.method(dns, 'lookup', async () => [{ address: PUBLIC_IP, family: 4 }]);

  const outboundUrls: string[] = [];
  t.mock.method(globalThis, 'fetch', async (input: string | URL | Request) => {
    const url =
      typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    outboundUrls.push(url);
    if (url === 'https://mock-llm.example/v1/chat/completions') {
      const llmPayload = {
        cards: [makeFactCandidate('https://127.0.0.1/internal-article')],
      };
      return new Response(
        JSON.stringify({
          choices: [{ message: { content: JSON.stringify(llmPayload) } }],
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      );
    }
    return new Response(null, { status: 200 });
  });

  const result = await generateUnifiedCards({
    cardType: 'fact',
    category: 'science',
    sourceText: 'Hydrothermal vents discharge mineral-rich fluids reaching 380 degrees Celsius.',
    allowNeedsReview: true,
    useSearchGrounding: false,
  });

  assert.equal(result.ok, false);
  assert.equal(result.facts.length, 0);
  assert.equal(result.rejectedCount, 1);
  assert.ok(!outboundUrls.some((u) => u.includes('127.0.0.1')));
});
