<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

## Local Verification

Run these commands locally before pushing to match the `verify` job in `.github/workflows/ci.yml`:

- **Check formatting (CI)**: `npm run format:check`
- **Auto-format files**: `npm run format`
- **Validate scripts & fact JSON shards**: `node scripts/validate-ci.mjs`
- **TypeScript type check**: `npx tsc --noEmit`
- **Lint**: `npm run lint` (runs `eslint . --max-warnings=0`, so any ESLint warning — including `@typescript-eslint/no-unused-vars` — fails the check with a non-zero exit code)
- **Validate i18n dictionaries**: `npm run i18n:check`
- **Run test suite**: `npm test` (and targeted suites: `npm run test:contrast`, `npm run test:eslint`, `npm run test:media`, `npm run test:sentry-api`)
- **Production build**: `npm run build`

### Pre-commit Hooks

Running `npm install` or `npm ci` automatically initializes Husky via the `prepare` script. On `git commit`, `.husky/pre-commit` runs `npx lint-staged` to format staged files with Prettier and lint staged JavaScript/TypeScript files with ESLint.
