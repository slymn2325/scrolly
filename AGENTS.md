<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

## Local Verification

Run the following commands locally to verify changes before opening a pull request:

- `npm test` — Run all unit tests (`tests/**/*.test.ts`)
- `npm run test:contrast` — Run contrast and theme tests (`tests/contrast.test.ts`)
- `npm run test:translation` — Run fact translation sync tests (`tests/fact-translation-sync.test.ts`)
- `npx tsc --noEmit` — Run TypeScript type checking
- `npm run lint` — Run ESLint (`eslint . --max-warnings=0`, matching the `Run ESLint` step in `.github/workflows/ci.yml`; any ESLint warning, including `@typescript-eslint/no-unused-vars`, fails the check with a non-zero exit code)
- `npm run build` — Run the production Next.js build
