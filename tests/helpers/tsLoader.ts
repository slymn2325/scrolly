import { register } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

let registered = false;

export function registerTsAliasLoader(): void {
  if (registered) return;
  registered = true;

  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
  const loaderSource = `
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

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
    const parentDir = path.dirname(new URL(context.parentURL).pathname);
    const target = path.resolve(parentDir, specifier);
    const resolved = tryResolveTsFile(target);
    if (resolved) return { url: resolved, shortCircuit: true };
  }
  return nextResolve(specifier, context);
}

export async function load(url, context, nextLoad) {
  if (url.endsWith('.json') && url.startsWith('file:')) {
    const raw = fs.readFileSync(fileURLToPath(url), 'utf8');
    return {
      format: 'module',
      source: 'export default ' + raw + ';',
      shortCircuit: true,
    };
  }
  return nextLoad(url, context);
}
`;

  register(`data:text/javascript,${encodeURIComponent(loaderSource)}`);
}
