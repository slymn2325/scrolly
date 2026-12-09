import assert from 'node:assert/strict';
import type { LookupAddress } from 'node:dns';
import dnsPromises from 'node:dns/promises';
import EventEmitter from 'node:events';
import http from 'node:http';
import https from 'node:https';
import { register } from 'node:module';
import path from 'node:path';
import { PassThrough } from 'node:stream';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';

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

const { createPinnedLookup, fetchPublicText, resolvePublicHttpTarget } = await import(
  '../lib/safePublicFetch.ts'
);
const { fetchCleanTextFromPublicUrl } = await import('../lib/storyGenerator.ts');
const { fetchAndSanitizeSourceUrl } = await import('../lib/aiCardGenerator.ts');

function invokeLookup(
  lookup: NonNullable<http.RequestOptions['lookup']>,
  hostname: string,
  options: { all?: boolean; family?: number }
): Promise<{ addresses?: LookupAddress[]; address?: string; family?: number }> {
  return new Promise((resolve, reject) => {
    (lookup as (...args: unknown[]) => void)(
      hostname,
      options,
      (err: Error | null, addr: string | LookupAddress[], family?: number) => {
        if (err) {
          reject(err);
          return;
        }
        if (Array.isArray(addr)) {
          resolve({ addresses: addr });
        } else {
          resolve({ address: addr, family });
        }
      }
    );
  });
}

function createFakeHttpRequest(
  handler: (
    options: https.RequestOptions,
    resolvedIp: string
  ) => { statusCode: number; headers: http.IncomingHttpHeaders; body?: Buffer | string }
) {
  return (
    options: https.RequestOptions,
    callback?: (res: http.IncomingMessage) => void
  ): http.ClientRequest => {
    const req = new EventEmitter() as http.ClientRequest;
    req.destroy = () => req;
    req.end = () => {
      const lookup = options.lookup;
      const hostname = String(options.hostname || '');
      if (!lookup) {
        process.nextTick(() => req.emit('error', new Error('missing_pinned_lookup')));
        return req;
      }

      invokeLookup(lookup, hostname, { all: true })
        .then((result) => {
          const resolvedIp = result.addresses?.[0]?.address ?? '';
          const spec = handler(options, resolvedIp);
          const stream = new PassThrough();
          const res = stream as unknown as http.IncomingMessage;
          res.statusCode = spec.statusCode;
          res.headers = spec.headers;
          callback?.(res);
          if (spec.body !== undefined) {
            stream.end(spec.body);
          } else {
            stream.end();
          }
        })
        .catch((err) => {
          req.emit('error', err);
        });
      return req;
    };
    return req;
  };
}

test('resolvePublicHttpTarget enforces protocol, credentials, port, host, and DNS IP rules', async () => {
  await assert.rejects(
    () => resolvePublicHttpTarget('not-a-url', { invalidUrlErrorCode: 'invalid_url' }),
    /invalid_url/
  );
  await assert.rejects(
    () => resolvePublicHttpTarget('not-a-url', { invalidUrlErrorCode: 'invalid_source_url' }),
    /invalid_source_url/
  );
  await assert.rejects(() => resolvePublicHttpTarget('file:///etc/passwd'), /unsupported_protocol/);
  await assert.rejects(
    () => resolvePublicHttpTarget('https://user:pass@example.com/article'),
    /credentials_not_allowed/
  );
  await assert.rejects(
    () => resolvePublicHttpTarget('http://example.com:8080/article'),
    /port_not_allowed/
  );
  await assert.rejects(
    () => resolvePublicHttpTarget('http://localhost/admin'),
    /blocked_private_host/
  );
  await assert.rejects(
    () => resolvePublicHttpTarget('http://127.0.0.1/admin'),
    /blocked_private_host/
  );
  await assert.rejects(
    () => resolvePublicHttpTarget('http://169.254.169.254/latest/meta-data/'),
    /blocked_private_host/
  );
  await assert.rejects(
    () => resolvePublicHttpTarget('http://[::1]/admin'),
    /blocked_private_host/
  );
  await assert.rejects(
    () =>
      resolvePublicHttpTarget('https://empty.example.invalid/article', {
        dnsLookup: async () => [],
      }),
    /dns_resolution_failed/
  );
  await assert.rejects(
    () =>
      resolvePublicHttpTarget('https://mixed.example.invalid/article', {
        dnsLookup: async () => [
          { address: '93.184.216.34', family: 4 },
          { address: '127.0.0.1', family: 4 },
        ],
      }),
    /blocked_private_ip/
  );

  let calls = 0;
  const ok = await resolvePublicHttpTarget('https://example.com/article', {
    dnsLookup: async () => {
      calls += 1;
      return [{ address: '93.184.216.34', family: 4 }];
    },
  });
  assert.equal(calls, 1);
  assert.equal(ok.hostname, 'example.com');
  assert.deepEqual(ok.addresses, [{ address: '93.184.216.34', family: 4 }]);
});

test('createPinnedLookup returns pinned IPs and rejects mismatched or private targets', async () => {
  const pinned = createPinnedLookup('example.com', [{ address: '93.184.216.34', family: 4 }]);

  const allRes = await invokeLookup(pinned, 'example.com', { all: true });
  assert.deepEqual(allRes.addresses, [{ address: '93.184.216.34', family: 4 }]);

  const singleRes = await invokeLookup(pinned, 'example.com', {});
  assert.equal(singleRes.address, '93.184.216.34');
  assert.equal(singleRes.family, 4);

  await assert.rejects(() => invokeLookup(pinned, 'other.example.com', {}), /blocked_private_ip/);

  const badPinned = createPinnedLookup('example.com', [{ address: '127.0.0.1', family: 4 }]);
  await assert.rejects(() => invokeLookup(badPinned, 'example.com', {}), /blocked_private_ip/);
});

test('DNS rebinding (call 1 public IP -> call 2 loopback) never connects to 127.0.0.1 in storyGenerator and aiCardGenerator', async () => {
  const originalDnsLookup = dnsPromises.lookup;
  const originalHttpRequest = http.request;

  const sampleHtml = `<!doctype html><html><head><title>Ocean Currents</title></head><body><article>${'Deep ocean currents regulate global climate by transporting warm water across hemispheres. '.repeat(3)}</article></body></html>`;

  try {
    for (const runner of [
      { name: 'fetchCleanTextFromPublicUrl', fn: fetchCleanTextFromPublicUrl },
      { name: 'fetchAndSanitizeSourceUrl', fn: fetchAndSanitizeSourceUrl },
    ]) {
      let lookupCount = 0;
      const connectedIps: string[] = [];
      let capturedHostHeader = '';
      let capturedAgent: unknown = undefined;

      dnsPromises.lookup = (async () => {
        lookupCount += 1;
        const ip = lookupCount === 1 ? '93.184.216.34' : '127.0.0.1';
        return [{ address: ip, family: 4 }];
      }) as unknown as typeof dnsPromises.lookup;

      http.request = createFakeHttpRequest((options, resolvedIp) => {
        connectedIps.push(resolvedIp);
        capturedHostHeader = String(
          (options.headers as Record<string, string> | undefined)?.Host || ''
        );
        capturedAgent = options.agent;
        return {
          statusCode: 200,
          headers: { 'content-type': 'text/html; charset=utf-8' },
          body: sampleHtml,
        };
      }) as typeof http.request;

      const result = await runner.fn('http://rebind.scrolly-test.invalid/article');

      assert.equal(lookupCount, 1, `${runner.name} must perform only 1 DNS lookup`);
      assert.deepEqual(
        connectedIps,
        ['93.184.216.34'],
        `${runner.name} must connect strictly to the validated public IP`
      );
      assert.equal(capturedHostHeader, 'rebind.scrolly-test.invalid');
      assert.equal(capturedAgent, false);
      assert.equal(result.pageTitle, 'Ocean Currents');
      assert.match(result.text, /Deep ocean currents regulate global climate/);
    }
  } finally {
    dnsPromises.lookup = originalDnsLookup;
    http.request = originalHttpRequest;
  }
});

test('HTTPS preserves original hostname for Host header and TLS SNI servername', async () => {
  const originalHttpsRequest = https.request;
  let capturedServername: string | undefined;
  let capturedHost: string | undefined;
  let capturedIp: string | undefined;

  try {
    https.request = createFakeHttpRequest((options, resolvedIp) => {
      capturedServername = options.servername;
      capturedHost = String((options.headers as Record<string, string> | undefined)?.Host || '');
      capturedIp = resolvedIp;
      return {
        statusCode: 200,
        headers: { 'content-type': 'text/plain; charset=utf-8' },
        body: 'Valid public article body content with enough text.',
      };
    }) as typeof https.request;

    const result = await fetchPublicText('https://articles.example.com/post?id=42', {
      maxBytes: 1024,
      timeoutMs: 3000,
      userAgent: 'TestAgent/1.0',
      dnsLookup: async () => [{ address: '93.184.216.34', family: 4 }],
    });

    assert.equal(capturedIp, '93.184.216.34');
    assert.equal(capturedHost, 'articles.example.com');
    assert.equal(capturedServername, 'articles.example.com');
    assert.equal(result.finalUrl, 'https://articles.example.com/post?id=42');
    assert.equal(result.body, 'Valid public article body content with enough text.');
  } finally {
    https.request = originalHttpsRequest;
  }
});

test('redirects are re-validated per hop up to 3 hops and block private targets', async () => {
  const originalHttpRequest = http.request;

  try {
    // 3 valid redirects succeed
    http.request = createFakeHttpRequest((options) => {
      if (options.path === '/hop-0') {
        return { statusCode: 302, headers: { location: '/hop-1' } };
      }
      if (options.path === '/hop-1') {
        return { statusCode: 301, headers: { location: 'http://cdn.example.com/hop-2' } };
      }
      if (options.path === '/hop-2') {
        return { statusCode: 307, headers: { location: '/hop-3' } };
      }
      return {
        statusCode: 200,
        headers: { 'content-type': 'text/plain' },
        body: 'Reached final hop safely.',
      };
    }) as typeof http.request;

    const ok = await fetchPublicText('http://start.example.com/hop-0', {
      maxBytes: 1024,
      maxRedirects: 3,
      timeoutMs: 3000,
      userAgent: 'TestAgent/1.0',
      dnsLookup: async () => [{ address: '93.184.216.34', family: 4 }],
    });
    assert.equal(ok.finalUrl, 'http://cdn.example.com/hop-3');
    assert.equal(ok.body, 'Reached final hop safely.');

    // 4th redirect fails with too_many_redirects
    http.request = createFakeHttpRequest((options) => ({
      statusCode: 302,
      headers: { location: `${options.path}x` },
    })) as typeof http.request;

    await assert.rejects(
      () =>
        fetchPublicText('http://loop.example.com/a', {
          maxBytes: 1024,
          maxRedirects: 3,
          timeoutMs: 3000,
          userAgent: 'TestAgent/1.0',
          dnsLookup: async () => [{ address: '93.184.216.34', family: 4 }],
        }),
      /too_many_redirects/
    );

    // Redirect to private IP fails with blocked_private_host
    http.request = createFakeHttpRequest(() => ({
      statusCode: 302,
      headers: { location: 'http://127.0.0.1/internal' },
    })) as typeof http.request;

    await assert.rejects(
      () =>
        fetchPublicText('http://start.example.com/bounce', {
          maxBytes: 1024,
          maxRedirects: 3,
          timeoutMs: 3000,
          userAgent: 'TestAgent/1.0',
          dnsLookup: async () => [{ address: '93.184.216.34', family: 4 }],
        }),
      /blocked_private_host/
    );
  } finally {
    http.request = originalHttpRequest;
  }
});

test('enforces content-type, gzip decompression, bounded body size, and caller-specific HTTP error prefixes', async () => {
  const originalHttpRequest = http.request;
  const originalDnsLookup = dnsPromises.lookup;

  try {
    dnsPromises.lookup = (async () => [
      { address: '93.184.216.34', family: 4 },
    ]) as unknown as typeof dnsPromises.lookup;

    // Unsupported content-type
    http.request = createFakeHttpRequest(() => ({
      statusCode: 200,
      headers: { 'content-type': 'application/json' },
      body: '{"secret":true}',
    })) as typeof http.request;

    await assert.rejects(
      () => fetchCleanTextFromPublicUrl('http://example.com/api.json'),
      /unsupported_content_type/
    );

    // Caller-specific non-2xx HTTP status errors
    http.request = createFakeHttpRequest(() => ({
      statusCode: 404,
      headers: { 'content-type': 'text/html' },
      body: 'Not found',
    })) as typeof http.request;

    await assert.rejects(
      () => fetchCleanTextFromPublicUrl('http://example.com/missing'),
      /upstream_http_404/
    );
    await assert.rejects(
      () => fetchAndSanitizeSourceUrl('http://example.com/missing'),
      /source_http_404/
    );

    // Gzip + bounded size truncation
    const largeText = 'A'.repeat(2000);
    const gzipped = zlib.gzipSync(Buffer.from(largeText, 'utf8'));
    http.request = createFakeHttpRequest(() => ({
      statusCode: 200,
      headers: {
        'content-type': 'text/plain; charset=utf-8',
        'content-encoding': 'gzip',
      },
      body: gzipped,
    })) as typeof http.request;

    const bounded = await fetchPublicText('http://example.com/large.txt', {
      maxBytes: 256,
      timeoutMs: 3000,
      userAgent: 'TestAgent/1.0',
      dnsLookup: async () => [{ address: '93.184.216.34', family: 4 }],
    });
    assert.equal(bounded.body.length, 256);
    assert.equal(bounded.body, 'A'.repeat(256));
  } finally {
    http.request = originalHttpRequest;
    dnsPromises.lookup = originalDnsLookup;
  }
});
