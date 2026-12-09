import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ESLint } from 'eslint';
import tseslint from 'typescript-eslint';
import { LEGACY_PALETTE_FILES, cikTokenPlugin } from '../eslint.config.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const repoRoot = path.resolve(__dirname, '..');

async function main() {
  const seen = new Set();
  const duplicateFiles = [];
  const missingFiles = [];
  const existingEntries = [];

  for (const relPath of LEGACY_PALETTE_FILES) {
    const absPath = path.resolve(repoRoot, relPath);
    if (seen.has(absPath)) {
      duplicateFiles.push(relPath);
      continue;
    }
    seen.add(absPath);

    if (!fs.existsSync(absPath) || !fs.statSync(absPath).isFile()) {
      missingFiles.push(relPath);
    } else {
      existingEntries.push({ relPath, absPath });
    }
  }

  const staleFiles = [];
  const parseErrors = [];
  let totalViolations = 0;

  if (existingEntries.length > 0) {
    const eslint = new ESLint({
      cwd: repoRoot,
      overrideConfigFile: true,
      overrideConfig: [
        {
          files: ['components/**/*.{ts,tsx}'],
          languageOptions: {
            parser: tseslint.parser,
            parserOptions: {
              ecmaFeatures: { jsx: true },
            },
          },
          plugins: { cik: cikTokenPlugin },
          rules: {
            'cik/no-raw-palette': 'error',
          },
        },
      ],
    });

    const results = await eslint.lintFiles(existingEntries.map((entry) => entry.absPath));
    const resultByPath = new Map(
      results.map((result) => [path.resolve(result.filePath), result])
    );

    for (const { relPath, absPath } of existingEntries) {
      const result = resultByPath.get(absPath);
      if (!result) {
        staleFiles.push(relPath);
        continue;
      }

      if (result.fatalErrorCount > 0) {
        const fatal = result.messages.find((msg) => msg.fatal);
        parseErrors.push(`${relPath}: ${fatal?.message ?? 'fatal parse error'}`);
        continue;
      }

      const violationCount = result.messages.filter(
        (msg) => msg.ruleId === 'cik/no-raw-palette'
      ).length;

      if (violationCount === 0) {
        staleFiles.push(relPath);
      } else {
        totalViolations += violationCount;
      }
    }
  }

  if (
    duplicateFiles.length > 0 ||
    missingFiles.length > 0 ||
    parseErrors.length > 0 ||
    staleFiles.length > 0
  ) {
    console.error('LEGACY_PALETTE_FILES staleness check failed:\n');

    if (duplicateFiles.length > 0) {
      console.error('Duplicate entries in LEGACY_PALETTE_FILES (remove duplicates):');
      for (const file of duplicateFiles) {
        console.error(`  - ${file}`);
      }
      console.error('');
    }

    if (missingFiles.length > 0) {
      console.error('Missing files listed in LEGACY_PALETTE_FILES (remove from eslint.config.mjs):');
      for (const file of missingFiles) {
        console.error(`  - ${file}`);
      }
      console.error('');
    }

    if (parseErrors.length > 0) {
      console.error('Failed to parse files listed in LEGACY_PALETTE_FILES:');
      for (const err of parseErrors) {
        console.error(`  - ${err}`);
      }
      console.error('');
    }

    if (staleFiles.length > 0) {
      console.error(
        'Files with zero cik/no-raw-palette violations (remove from LEGACY_PALETTE_FILES in eslint.config.mjs):'
      );
      for (const file of staleFiles) {
        console.error(`  - ${file}`);
      }
      console.error('');
    }

    process.exitCode = 1;
    return;
  }

  console.log(
    `Verified ${existingEntries.length} legacy palette exemptions in eslint.config.mjs (${totalViolations} cik/no-raw-palette violations remaining).`
  );
}

main().catch((err) => {
  console.error('Unexpected error running legacy palette exemptions check:', err);
  process.exitCode = 1;
});
