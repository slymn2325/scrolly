/**
 * Lightweight Node 22 ESM loader hook that resolves Next.js `@/*` path aliases,
 * extensionless `.ts`/`.tsx`/`.json` imports, and `next/server` so CLI scripts
 * can execute TypeScript modules in `lib/` directly with zero extra packages.
 */
import fs from 'node:fs';
import { registerHooks } from 'node:module';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

let registered = false;

function resolveCandidateFile(basePath) {
  const candidates = [
    basePath,
    `${basePath}.ts`,
    `${basePath}.tsx`,
    `${basePath}.mjs`,
    `${basePath}.js`,
    `${basePath}.json`,
    path.join(basePath, 'index.ts'),
    path.join(basePath, 'index.tsx'),
    path.join(basePath, 'index.js'),
  ];
  for (const cand of candidates) {
    try {
      if (fs.existsSync(cand) && fs.statSync(cand).isFile()) {
        return pathToFileURL(cand).href;
      }
    } catch {
      // ignore invalid path checks
    }
  }
  return null;
}

export function registerTsAliasLoader() {
  if (registered) return;
  registered = true;

  registerHooks({
    resolve(specifier, context, nextResolve) {
      if (specifier === 'next/server') {
        return nextResolve('next/server.js', context);
      }

      if (specifier.startsWith('@/')) {
        const found = resolveCandidateFile(path.join(ROOT_DIR, specifier.slice(2)));
        if (found) {
          if (found.endsWith('.json')) {
            return { url: found, shortCircuit: true, importAttributes: { type: 'json' } };
          }
          return { url: found, shortCircuit: true };
        }
      }

      if (
        (specifier.startsWith('./') || specifier.startsWith('../')) &&
        context.parentURL?.startsWith('file:')
      ) {
        const parentDir = path.dirname(fileURLToPath(context.parentURL));
        const found = resolveCandidateFile(path.resolve(parentDir, specifier));
        if (found) {
          if (found.endsWith('.json')) {
            return { url: found, shortCircuit: true, importAttributes: { type: 'json' } };
          }
          return { url: found, shortCircuit: true };
        }
      }

      return nextResolve(specifier, context);
    },
    load(url, context, nextLoad) {
      if (url.endsWith('.json')) {
        const text = fs.readFileSync(fileURLToPath(url), 'utf8');
        return { format: 'json', source: text, shortCircuit: true };
      }
      return nextLoad(url, context);
    },
  });
}
