import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, test } from 'vitest';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const BROWSER_SAFE_MODULES = [
  'lib/duelStore.ts',
  'lib/authClient.ts',
  'lib/factTranslationClient.ts',
  'utils/factsData.ts',
];

const SERVER_ONLY_IMPORT_PATTERNS: Array<{ label: string; regex: RegExp }> = [
  { label: 'pg', regex: /^pg(?:\/|$)/ },
  { label: 'node:fs', regex: /^node:fs(?:\/|$)/ },
  { label: 'node:crypto', regex: /^node:crypto$/ },
  { label: 'node:dns', regex: /^node:dns(?:\/|$)/ },
  { label: '@/lib/db', regex: /^@\/lib\/db$/ },
  { label: '@/lib/dbActions', regex: /^@\/lib\/dbActions$/ },
  { label: '@/lib/auth', regex: /^@\/lib\/auth$/ },
  { label: '@/lib/duelServer', regex: /^@\/lib\/duelServer$/ },
  { label: '@/lib/factMultilingual', regex: /^@\/lib\/factMultilingual$/ },
  { label: '@/lib/mailer', regex: /^@\/lib\/mailer$/ },
  { label: '@/utils/factsServerData', regex: /^@\/utils\/factsServerData$/ },
];

function extractRuntimeImportSpecifiers(source: string): string[] {
  const specifiers: string[] = [];
  const importRegex = /^\s*import\s+(?!type\b)[\s\S]*?\s+from\s+['"]([^'"]+)['"]/gm;
  for (const match of source.matchAll(importRegex)) {
    specifiers.push(match[1]);
  }
  const sideEffectImportRegex = /^\s*import\s+['"]([^'"]+)['"]/gm;
  for (const match of source.matchAll(sideEffectImportRegex)) {
    specifiers.push(match[1]);
  }
  return specifiers;
}

function collectClientFiles(dirRel: string): string[] {
  const absDir = path.join(root, dirRel);
  if (!fs.existsSync(absDir)) return [];
  const out: string[] = [];
  const stack = [absDir];

  while (stack.length > 0) {
    const current = stack.pop()!;
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      const fullPath = path.join(current, entry.name);
      if (entry.isDirectory()) {
        stack.push(fullPath);
      } else if (entry.isFile() && /\.(?:ts|tsx)$/.test(entry.name)) {
        const content = fs.readFileSync(fullPath, 'utf8');
        if (/^\s*['"]use client['"];?/m.test(content.slice(0, 200))) {
          out.push(path.relative(root, fullPath));
        }
      }
    }
  }
  return out.sort();
}

function findBoundaryViolations(relPaths: string[]): string[] {
  const violations: string[] = [];
  for (const relPath of relPaths) {
    const source = fs.readFileSync(path.join(root, relPath), 'utf8');
    const imports = extractRuntimeImportSpecifiers(source);
    for (const spec of imports) {
      for (const forbidden of SERVER_ONLY_IMPORT_PATTERNS) {
        if (forbidden.regex.test(spec)) {
          violations.push(`${relPath} imports server-only module "${spec}" (${forbidden.label})`);
        }
      }
    }
  }
  return violations;
}

describe('server-versus-browser module boundaries', () => {
  test('browser-safe shared modules never import server-only database or Node modules', () => {
    const violations = findBoundaryViolations(BROWSER_SAFE_MODULES);
    expect(violations).toEqual([]);
  });

  test('all "use client" modules in components/, lib/, and utils/ avoid server-only imports', () => {
    const clientFiles = [
      ...collectClientFiles('components'),
      ...collectClientFiles('lib'),
      ...collectClientFiles('utils'),
    ];
    expect(clientFiles.length).toBeGreaterThan(0);
    const violations = findBoundaryViolations(clientFiles);
    expect(violations).toEqual([]);
  });
});
