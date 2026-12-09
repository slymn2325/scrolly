import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { configDefaults, defineConfig } from 'vitest/config';

const rootDir = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  resolve: {
    alias: {
      '@': rootDir,
    },
  },
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    exclude: [
      ...configDefaults.exclude,
      // Standalone node:test suites added on main (run via `node --experimental-strip-types --test`)
      'tests/accessible-names.test.ts',
      'tests/auth-guest-merge.test.ts',
      'tests/gif-route-readonly.test.ts',
      'tests/locale-lang-headers.test.ts',
      'tests/sentry-and-api-503.test.ts',
      'tests/studio-entitlements.test.ts',
      'tests/unify-pipeline-and-catalog.test.ts',
      'tests/verify-source-url-ssrf.test.ts',
    ],
  },
});
