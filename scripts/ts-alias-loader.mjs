/**
 * Lightweight Node 22 ESM loader hook for running TypeScript pipeline modules
 * directly from CLI scripts with either `--import ./scripts/ts-alias-loader.mjs`
 * or `registerTsAliasLoader()`.
 *
 * Resolves:
 *   - `next/server` -> `next/server.js`
 *   - `@/*` path aliases from tsconfig.json (`./*`)
 *   - Extensionless TS/JS/JSON imports and directory index files
 *   - Unattributed `.json` module imports (converted to ESM default export)
 */
import fs from 'node:fs';
import moduleApi from 'node:module';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { isMainThread } from 'node:worker_threads';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

const RESOLVE_EXTENSIONS = ['.ts', '.tsx', '.mts', '.mjs', '.js', '.json'];

let registered = false;

function tryResolveFile(basePath) {
  try {
    if (fs.existsSync(basePath) && fs.statSync(basePath).isFile()) {
      return pathToFileURL(basePath).href;
    }
  } catch {
    // ignore stat errors
  }

  for (const ext of RESOLVE_EXTENSIONS) {
    const candidate = `${basePath}${ext}`;
    try {
      if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
        return pathToFileURL(candidate).href;
      }
    } catch {
      // ignore stat errors
    }
  }

  for (const ext of RESOLVE_EXTENSIONS) {
    const indexCandidate = path.join(basePath, `index${ext}`);
    try {
      if (fs.existsSync(indexCandidate) && fs.statSync(indexCandidate).isFile()) {
        return pathToFileURL(indexCandidate).href;
      }
    } catch {
      // ignore stat errors
    }
  }

  return null;
}

export function resolve(specifier, context, nextResolve) {
  if (specifier === 'next/server') {
    return nextResolve('next/server.js', context);
  }

  if (specifier.startsWith('@/')) {
    const targetPath = path.join(ROOT_DIR, specifier.slice(2));
    const resolvedUrl = tryResolveFile(targetPath);
    if (resolvedUrl) {
      return { url: resolvedUrl, shortCircuit: true };
    }
  }

  if (
    (specifier.startsWith('./') || specifier.startsWith('../')) &&
    context.parentURL &&
    context.parentURL.startsWith('file:')
  ) {
    const parentDir = path.dirname(fileURLToPath(context.parentURL));
    const targetPath = path.resolve(parentDir, specifier);
    const resolvedUrl = tryResolveFile(targetPath);
    if (resolvedUrl) {
      return { url: resolvedUrl, shortCircuit: true };
    }
  }

  return nextResolve(specifier, context);
}

export function load(url, context, nextLoad) {
  if (url.startsWith('file:') && url.endsWith('.json')) {
    const raw = fs.readFileSync(fileURLToPath(url), 'utf8');
    return {
      format: 'module',
      source: `export default ${raw};\n`,
      shortCircuit: true,
    };
  }
  return nextLoad(url, context);
}

export function registerTsAliasLoader() {
  if (registered) return;
  registered = true;

  if (typeof moduleApi.registerHooks === 'function') {
    moduleApi.registerHooks({ resolve, load });
  } else if (isMainThread && typeof moduleApi.register === 'function') {
    moduleApi.register(import.meta.url);
  }
}

registerTsAliasLoader();
