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

async function loadProxyModule() {
  return import(pathToFileURL(path.join(root, 'proxy.ts')).href);
}

test('extractEmbedStoryId returns valid story IDs as-is', async () => {
  const { extractEmbedStoryId } = await loadProxyModule();

  assert.equal(extractEmbedStoryId('/embed/story-123'), 'story-123');
  assert.equal(extractEmbedStoryId('/embed/abc_XYZ_99'), 'abc_XYZ_99');
});

test('extractEmbedStoryId decodes valid percent-encoded story IDs', async () => {
  const { extractEmbedStoryId } = await loadProxyModule();

  assert.equal(extractEmbedStoryId('/embed/story%2D123'), 'story-123');
  assert.equal(extractEmbedStoryId('/embed/hello%20world'), 'hello world');
  assert.equal(extractEmbedStoryId('/embed/%C3%BCber-story'), 'über-story');
});

test('extractEmbedStoryId returns empty string for malformed percent-encoding', async () => {
  const { extractEmbedStoryId } = await loadProxyModule();

  assert.equal(extractEmbedStoryId('/embed/%E0%A4%A'), '');
  assert.equal(extractEmbedStoryId('/embed/%'), '');
  assert.equal(extractEmbedStoryId('/embed/bad%ZZid'), '');
});

test('extractEmbedStoryId returns empty string for non-embed and nested embed paths', async () => {
  const { extractEmbedStoryId } = await loadProxyModule();

  assert.equal(extractEmbedStoryId('/'), '');
  assert.equal(extractEmbedStoryId('/embed'), '');
  assert.equal(extractEmbedStoryId('/embed/'), '');
  assert.equal(extractEmbedStoryId('/embed/a/b'), '');
  assert.equal(extractEmbedStoryId('/fact/story-123'), '');
});

test('proxy applies restrictive embed headers instead of throwing on malformed /embed/%E0%A4%A', async () => {
  const { proxy } = await loadProxyModule();
  const { NextRequest } = await import('next/server');

  const request = new NextRequest('https://scrolly.live/embed/%E0%A4%A', {
    headers: { 'accept-language': 'en-US,en;q=0.9' },
  });
  const response = await proxy(request);

  assert.equal(response.headers.get('X-Frame-Options'), 'SAMEORIGIN');
  assert.match(response.headers.get('Content-Security-Policy') ?? '', /frame-ancestors 'self'/);
});
