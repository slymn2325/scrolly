import assert from 'node:assert/strict';
import fs from 'node:fs';
import { register } from 'node:module';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const loaderSource = `
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const root = ${JSON.stringify(root)};
const require = createRequire(${JSON.stringify(path.join(root, 'package.json'))});
const ts = require('typescript');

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
  if (url.endsWith('.tsx') && url.startsWith('file:')) {
    const filePath = new URL(url).pathname.replace(/^\\/([A-Za-z]:)/, '$1');
    const source = fs.readFileSync(filePath, 'utf8');
    const transpiled = ts.transpileModule(source, {
      fileName: filePath,
      compilerOptions: {
        module: ts.ModuleKind.ESNext,
        target: ts.ScriptTarget.ES2022,
        jsx: ts.JsxEmit.ReactJSX,
      },
    });
    return {
      format: 'module',
      shortCircuit: true,
      source: transpiled.outputText,
    };
  }
  return nextLoad(url, context);
}
`;

register(`data:text/javascript,${encodeURIComponent(loaderSource)}`);

test('buildHomeNotes returns an empty array for en and tr with zero default unread items and no hardcoded timestamps', async () => {
  const { buildHomeNotes } = await import(
    pathToFileURL(path.join(root, 'components/NotificationsBell.tsx')).href
  );

  for (const lang of ['en', 'tr'] as const) {
    const notes = buildHomeNotes(lang);
    assert.ok(Array.isArray(notes), `buildHomeNotes('${lang}') should return an array`);
    assert.deepEqual(notes, [], `buildHomeNotes('${lang}') should default to an empty list`);
    assert.equal(
      notes.length,
      0,
      `buildHomeNotes('${lang}') should have zero default unread items`
    );
    assert.equal(
      notes.some(
        (note: { when?: string }) => typeof note.when === 'string' && note.when.length > 0
      ),
      false,
      `buildHomeNotes('${lang}') should not contain hardcoded timestamps`
    );
  }
});

test('NotificationsBell and NotificationsSheet guard Mark all read and render localized empty states', () => {
  const bellSource = fs.readFileSync(path.join(root, 'components/NotificationsBell.tsx'), 'utf8');
  const sheetSource = fs.readFileSync(path.join(root, 'components/NotificationsSheet.tsx'), 'utf8');

  assert.doesNotMatch(bellSource, /2h ago|2 sa önce|2w ago|2 hf önce/);
  assert.match(bellSource, /unread > 0 \?/);
  assert.match(bellSource, /notes\.length === 0 \?/);
  assert.match(bellSource, /Nothing new/);
  assert.match(bellSource, /Bildirim yok/);
  assert.match(sheetSource, /notes\.length > 0 && !allRead \?/);
});
