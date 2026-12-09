import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { Linter, type ESLint } from 'eslint';
import tseslint from 'typescript-eslint';
import { cikTokenPlugin, LEGACY_PALETTE_FILES } from '../eslint.config.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const linter = new Linter({ configType: 'flat' });

function lintWithPaletteRule(code: string, filename = 'components/TestComponent.tsx') {
  return linter.verify(
    code,
    [
      {
        files: ['**/*.{ts,tsx}'],
        languageOptions: {
          parser: tseslint.parser,
          parserOptions: {
            ecmaFeatures: { jsx: true },
          },
        },
        plugins: {
          cik: cikTokenPlugin as unknown as ESLint.Plugin,
        },
        rules: {
          'cik/no-raw-palette': 'error',
        },
      },
    ],
    { filename },
  );
}

test('cik/no-raw-palette rejects raw hex literals and template strings', () => {
  const cases = [
    `const a = '#fff';`,
    `const b = '#abcd';`,
    `const c = '#123456';`,
    `const d = '#12345678';`,
    'const e = `border: 1px solid #0f172a`;',
    `export const Box = () => <div style={{ color: '#F8FAFC' }} />;`,
  ];

  for (const code of cases) {
    const messages = lintWithPaletteRule(code);
    assert.ok(
      messages.some((m) => m.ruleId === 'cik/no-raw-palette'),
      `Expected cik/no-raw-palette violation for: ${code}`,
    );
  }
});

test('cik/no-raw-palette rejects banned Tailwind palette classes', () => {
  const cases = [
    `export const A = () => <div className="bg-white p-4" />;`,
    `export const B = () => <div className="text-slate-600" />;`,
    `export const C = () => <div className="dark:text-white" />;`,
    'export const D = ({ active }: { active: boolean }) => <div className={`p-2 ${active ? "bg-white" : ""}`} />;',
    'export const E = () => <div className={`text-slate-900`} />;',
  ];

  for (const code of cases) {
    const messages = lintWithPaletteRule(code);
    assert.ok(
      messages.some((m) => m.ruleId === 'cik/no-raw-palette'),
      `Expected cik/no-raw-palette violation for: ${code}`,
    );
  }
});

test('cik/no-raw-palette allows anchor-hash links and semantic cik tokens', () => {
  const cases = [
    `export const Skip = () => <a href="#feed-stage">Skip to feed</a>;`,
    `export const Anchor = () => <a href="#dead-link">Anchor</a>;`,
    `export const Underscore = () => <a href="#abc_section">Section</a>;`,
    `export const Tokens = () => <div className="bg-cik-bg text-cik-text border-cik-line" />;`,
    'export const Template = () => <a href={`#feed-stage`} className={`bg-cik-surface text-cik-text-2`} />;',
  ];

  for (const code of cases) {
    const messages = lintWithPaletteRule(code);
    assert.equal(
      messages.length,
      0,
      `Expected no cik/no-raw-palette violations for: ${code}, got: ${JSON.stringify(messages)}`,
    );
  }
});

test('every file in LEGACY_PALETTE_FILES exists and still has at least one violation', () => {
  assert.ok(LEGACY_PALETTE_FILES.length > 0, 'LEGACY_PALETTE_FILES should not be empty');

  for (const relPath of LEGACY_PALETTE_FILES) {
    const absPath = path.join(root, relPath);
    assert.ok(fs.existsSync(absPath), `Exempted file does not exist: ${relPath}`);
    const source = fs.readFileSync(absPath, 'utf8');
    const messages = lintWithPaletteRule(source, relPath);
    const paletteViolations = messages.filter((m) => m.ruleId === 'cik/no-raw-palette');
    assert.ok(
      paletteViolations.length > 0,
      `Stale exemption in LEGACY_PALETTE_FILES (0 violations): ${relPath}`,
    );
  }
});
