import assert from 'node:assert/strict';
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

register(`data:text/javascript;base64,${Buffer.from(loaderSource, 'utf8').toString('base64')}`);

const {
  assertPublicHttpTarget,
  fetchPublicUrlText,
  readResponseTextBounded,
  truncateUtf8ToBytes,
} = await import('../lib/publicUrlFetcher.ts');
const { decodeHtmlEntities, HTML_NAMED_ENTITIES } = await import('../lib/htmlText.ts');
const { extractJsonObjectFromText } = await import('../lib/jsonExtract.ts');
const { fetchCleanTextFromPublicUrl } = await import('../lib/storyGenerator.ts');
const { fetchAndSanitizeSourceUrl } = await import('../lib/aiCardGenerator.ts');

const publicLookup = async () => [{ address: '93.184.216.34' }];

test('assertPublicHttpTarget rejects malformed, credentialed, non-standard port, and private targets', async () => {
  await assert.rejects(
    () => assertPublicHttpTarget('not-a-url', { lookupImpl: publicLookup }),
    /invalid_url/
  );
  await assert.rejects(
    () =>
      assertPublicHttpTarget('not-a-url', {
        invalidUrlError: 'invalid_source_url',
        lookupImpl: publicLookup,
      }),
    /invalid_source_url/
  );
  await assert.rejects(
    () => assertPublicHttpTarget('file:///etc/passwd', { lookupImpl: publicLookup }),
    /unsupported_protocol/
  );
  await assert.rejects(
    () => assertPublicHttpTarget('ftp://example.com/file', { lookupImpl: publicLookup }),
    /unsupported_protocol/
  );
  await assert.rejects(
    () => assertPublicHttpTarget('https://user:pass@example.com/page', { lookupImpl: publicLookup }),
    /credentials_not_allowed/
  );
  await assert.rejects(
    () => assertPublicHttpTarget('https://example.com:8443/page', { lookupImpl: publicLookup }),
    /port_not_allowed/
  );
  await assert.rejects(
    () =>
      assertPublicHttpTarget('http://example.com/page', {
        requireHttps: true,
        lookupImpl: publicLookup,
      }),
    /unsupported_protocol/
  );
  await assert.rejects(
    () =>
      assertPublicHttpTarget('https://example.com:80/page', {
        requireHttps: true,
        lookupImpl: publicLookup,
      }),
    /port_not_allowed/
  );
  const httpsTarget = await assertPublicHttpTarget('https://example.com:443/page', {
    requireHttps: true,
    lookupImpl: publicLookup,
  });
  assert.equal(httpsTarget.hostname, 'example.com');

  for (const blockedUrl of [
    'http://localhost/admin',
    'http://127.0.0.1/secret',
    'http://169.254.169.254/latest/meta-data/',
    'http://[::1]/secret',
    'https://metadata.google.internal/computeMetadata',
    'https://printer.local/status',
  ]) {
    await assert.rejects(
      () => assertPublicHttpTarget(blockedUrl, { lookupImpl: publicLookup }),
      /blocked_private_host/,
      `expected ${blockedUrl} to be blocked`
    );
  }
});

test('assertPublicHttpTarget blocks DNS failures and DNS records resolving to private IPs', async () => {
  await assert.rejects(
    () =>
      assertPublicHttpTarget('https://example.com/article', {
        lookupImpl: async () => {
          throw new Error('ENOTFOUND');
        },
      }),
    /dns_resolution_failed/
  );

  await assert.rejects(
    () =>
      assertPublicHttpTarget('https://example.com/article', {
        lookupImpl: async () => [],
      }),
    /dns_resolution_failed/
  );

  await assert.rejects(
    () =>
      assertPublicHttpTarget('https://rebind.example.com/article', {
        lookupImpl: async () => [{ address: '93.184.216.34' }, { address: '10.0.0.5' }],
      }),
    /blocked_private_ip/
  );

  await assert.rejects(
    () =>
      assertPublicHttpTarget('https://mapped.example.com/article', {
        lookupImpl: async () => [{ address: '::ffff:127.0.0.1' }],
      }),
    /blocked_private_ip/
  );

  const ok = await assertPublicHttpTarget('https://example.com:443/article', {
    lookupImpl: publicLookup,
  });
  assert.equal(ok.hostname, 'example.com');
});

test('readResponseTextBounded enforces byte cap and cancels underlying stream', async () => {
  let canceled = false;
  let pulls = 0;
  const stream = new ReadableStream<Uint8Array>({
    pull(controller) {
      pulls += 1;
      if (pulls <= 10) {
        controller.enqueue(new TextEncoder().encode('abcdefghij')); // 10 bytes per chunk
      } else {
        controller.close();
      }
    },
    cancel() {
      canceled = true;
    },
  });

  const response = new Response(stream, {
    status: 200,
    headers: { 'content-type': 'text/plain; charset=utf-8' },
  });

  const text = await readResponseTextBounded(response, 25);
  assert.equal(text.length, 25);
  assert.equal(text, 'abcdefghijabcdefghijabcde');
  assert.equal(canceled, true);
  assert.ok(pulls <= 4);
});

test('truncateUtf8ToBytes truncates multi-byte UTF-8 safely without dangling replacement chars', () => {
  const input = 'Merhaba dünya 🌍🚀 test';
  const truncated = truncateUtf8ToBytes(input, 17);
  assert.ok(Buffer.byteLength(truncated, 'utf8') <= 17);
  assert.ok(!truncated.includes('\uFFFD'));
  assert.equal(truncateUtf8ToBytes('short', 100), 'short');
});

test('fetchPublicUrlText follows valid redirects and blocks redirect SSRF or hop overflow', async () => {
  const bodyHtml =
    '<html><head><title>Space &amp; Science &#8212; News</title></head><body><p>' +
    'This is a sufficiently long public article body with &quot;quoted&quot; content for testing extraction.' +
    '</p></body></html>';

  const calls: Array<{ url: string; userAgent: string | null }> = [];
  const mockFetch: typeof fetch = async (input, init) => {
    const url = String(input);
    const headers = new Headers(init?.headers);
    calls.push({ url, userAgent: headers.get('user-agent') });

    if (url === 'https://www.example.com/start') {
      return new Response(null, { status: 302, headers: { location: '/step-2' } });
    }
    if (url === 'https://www.example.com/step-2') {
      return new Response(bodyHtml, {
        status: 200,
        headers: { 'content-type': 'text/html; charset=utf-8' },
      });
    }
    return new Response('not found', { status: 404 });
  };

  const result = await fetchPublicUrlText('https://www.example.com/start', {
    timeoutMode: 'per_hop',
    timeoutMs: 10_000,
    maxRedirectHops: 3,
    maxDownloadBytes: 512 * 1024,
    maxTextChars: 12_000,
    minTextLength: 80,
    userAgent: 'TestBot/1.0',
    errors: {
      invalidUrl: 'invalid_url',
      httpPrefix: 'upstream_http_',
      insufficientText: 'insufficient_extracted_text',
      fetchFailed: 'fetch_failed',
    },
    fetchImpl: mockFetch,
    lookupImpl: publicLookup,
  });

  assert.equal(result.finalUrl, 'https://www.example.com/step-2');
  assert.equal(result.hostLabel, 'example.com');
  assert.equal(result.pageTitle, 'Space & Science — News');
  assert.ok(result.text.includes('"quoted"'));
  assert.equal(calls.length, 2);
  assert.equal(calls[0]?.userAgent, 'TestBot/1.0');

  // Redirect to private host must be blocked before fetching target
  const fetchedUrls: string[] = [];
  await assert.rejects(
    () =>
      fetchPublicUrlText('https://example.com/redirect-ssrf', {
        timeoutMode: 'total_deadline',
        timeoutMs: 6_000,
        maxRedirectHops: 3,
        maxDownloadBytes: 256 * 1024,
        maxTextBytes: 16 * 1024,
        minTextLength: 60,
        userAgent: 'TestBot/1.0',
        errors: {
          invalidUrl: 'invalid_source_url',
          httpPrefix: 'source_http_',
          insufficientText: 'insufficient_source_text',
          fetchFailed: 'source_fetch_failed',
        },
        fetchImpl: async (input) => {
          fetchedUrls.push(String(input));
          return new Response(null, {
            status: 302,
            headers: { location: 'http://169.254.169.254/latest/meta-data/' },
          });
        },
        lookupImpl: publicLookup,
      }),
    /blocked_private_host/
  );
  assert.deepEqual(fetchedUrls, ['https://example.com/redirect-ssrf']);

  // Exceeding maxRedirectHops throws too_many_redirects
  let hopCount = 0;
  await assert.rejects(
    () =>
      fetchPublicUrlText('https://example.com/loop', {
        timeoutMode: 'per_hop',
        timeoutMs: 10_000,
        maxRedirectHops: 2,
        maxDownloadBytes: 64 * 1024,
        minTextLength: 20,
        userAgent: 'TestBot/1.0',
        errors: {
          invalidUrl: 'invalid_url',
          httpPrefix: 'upstream_http_',
          insufficientText: 'insufficient_extracted_text',
          fetchFailed: 'fetch_failed',
        },
        fetchImpl: async () => {
          hopCount += 1;
          return new Response(null, {
            status: 301,
            headers: { location: `https://example.com/hop-${hopCount}` },
          });
        },
        lookupImpl: publicLookup,
      }),
    /too_many_redirects/
  );
  assert.equal(hopCount, 3); // initial hop 0 + 2 redirects
});

test('fetchPublicUrlText enforces content-type, HTTP error prefixes, and min/max text limits', async () => {
  await assert.rejects(
    () =>
      fetchPublicUrlText('https://example.com/pdf', {
        timeoutMode: 'per_hop',
        timeoutMs: 5_000,
        maxDownloadBytes: 1024,
        minTextLength: 10,
        userAgent: 'TestBot/1.0',
        errors: {
          invalidUrl: 'invalid_url',
          httpPrefix: 'upstream_http_',
          insufficientText: 'insufficient_extracted_text',
          fetchFailed: 'fetch_failed',
        },
        fetchImpl: async () =>
          new Response('%PDF-1.7', { status: 200, headers: { 'content-type': 'application/pdf' } }),
        lookupImpl: publicLookup,
      }),
    /unsupported_content_type/
  );

  await assert.rejects(
    () =>
      fetchPublicUrlText('https://example.com/missing', {
        timeoutMode: 'total_deadline',
        timeoutMs: 5_000,
        maxDownloadBytes: 1024,
        minTextLength: 10,
        userAgent: 'TestBot/1.0',
        errors: {
          invalidUrl: 'invalid_source_url',
          httpPrefix: 'source_http_',
          insufficientText: 'insufficient_source_text',
          fetchFailed: 'source_fetch_failed',
        },
        fetchImpl: async () => new Response('missing', { status: 502 }),
        lookupImpl: publicLookup,
      }),
    /source_http_502/
  );

  await assert.rejects(
    () =>
      fetchPublicUrlText('https://example.com/short', {
        timeoutMode: 'per_hop',
        timeoutMs: 5_000,
        maxDownloadBytes: 1024,
        minTextLength: 80,
        userAgent: 'TestBot/1.0',
        errors: {
          invalidUrl: 'invalid_url',
          httpPrefix: 'upstream_http_',
          insufficientText: 'insufficient_extracted_text',
          fetchFailed: 'fetch_failed',
        },
        fetchImpl: async () =>
          new Response('Too short', { status: 200, headers: { 'content-type': 'text/plain' } }),
        lookupImpl: publicLookup,
      }),
    /insufficient_extracted_text/
  );

  const capped = await fetchPublicUrlText('https://example.com/long-plain', {
    timeoutMode: 'per_hop',
    timeoutMs: 5_000,
    maxDownloadBytes: 1024,
    maxTextChars: 100,
    minTextLength: 20,
    userAgent: 'TestBot/1.0',
    errors: {
      invalidUrl: 'invalid_url',
      httpPrefix: 'upstream_http_',
      insufficientText: 'insufficient_extracted_text',
      fetchFailed: 'fetch_failed',
    },
    fetchImpl: async () =>
      new Response('word '.repeat(60), { status: 200, headers: { 'content-type': 'text/plain' } }),
    lookupImpl: publicLookup,
  });
  assert.equal(capped.pageTitle, '');
  assert.equal(capped.text.length, 100);
});

test('decodeHtmlEntities decodes named, decimal, and hex entities and preserves out-of-range codes', () => {
  assert.equal(HTML_NAMED_ENTITIES.amp, '&');
  assert.equal(
    decodeHtmlEntities('A &amp; B &lt;tag&gt; &quot;hi&quot; &apos;ok&apos; a&nbsp;b'),
    'A & B <tag> "hi" \'ok\' a b'
  );
  assert.equal(decodeHtmlEntities('&#65; &#x42; &#x1F680;'), 'A B 🚀');
  assert.equal(decodeHtmlEntities('&#99999999; &#x999999; &unknown;'), '&#99999999; &#x999999; &unknown;');
});

test('extractJsonObjectFromText parses raw, fenced, and prose-wrapped JSON objects only', () => {
  assert.deepEqual(extractJsonObjectFromText('{"title":"Hi","count":3}'), {
    title: 'Hi',
    count: 3,
  });
  assert.deepEqual(extractJsonObjectFromText('```json\n{"ok":true}\n```'), { ok: true });
  assert.deepEqual(extractJsonObjectFromText('```\n{"nested":{"a":1}}\n```'), {
    nested: { a: 1 },
  });
  assert.deepEqual(
    extractJsonObjectFromText('Here is the JSON result:\n{"cards":[1,2]}\nHope that helps!'),
    { cards: [1, 2] }
  );
  assert.equal(extractJsonObjectFromText('[1, 2, 3]'), null);
  assert.equal(extractJsonObjectFromText('"just a string"'), null);
  assert.equal(extractJsonObjectFromText('not json at all'), null);
  assert.equal(extractJsonObjectFromText(''), null);
});

test('generator wrapper functions preserve their distinct error contracts', async () => {
  await assert.rejects(() => fetchCleanTextFromPublicUrl('not-a-url'), /^Error: invalid_url$/);
  await assert.rejects(
    () => fetchAndSanitizeSourceUrl('not-a-url'),
    /^Error: invalid_source_url$/
  );
  await assert.rejects(
    () => fetchCleanTextFromPublicUrl('http://127.0.0.1/private'),
    /^Error: blocked_private_host$/
  );
  await assert.rejects(
    () => fetchAndSanitizeSourceUrl('http://127.0.0.1/private'),
    /^Error: blocked_private_host$/
  );
});
