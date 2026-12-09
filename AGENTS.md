<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

## Local Verification

Run these commands locally before pushing to match the `verify` job in `.github/workflows/ci.yml`:

- **Check formatting (CI)**: `npm run format:check`
- **Auto-format files**: `npm run format`
- **Validate fact scripts & JSON shards**:
  ```bash
  node --check scripts/generateFacts.mjs
  node --check scripts/scientificFactReservoir.mjs
  node --check scripts/seedVocabularyFacts.mjs
  node scripts/generateFacts.mjs --dry-run
  node --input-type=module -e "import fs from 'node:fs'; for (const f of ['space.json','nature.json','human_body.json','history.json','science.json','records.json','statistics.json','facts.json']) { const d = JSON.parse(fs.readFileSync('public/data/facts/' + f, 'utf8')); if (!Array.isArray(d) || d.length === 0) throw new Error(f); } for (const g of ['data/factsGenerated.json','data/vocabularyGenerated.json']) { const d = JSON.parse(fs.readFileSync(g, 'utf8')); if (!Array.isArray(d)) throw new Error(g); }"
  ```
- **TypeScript type check**: `npx tsc --noEmit`
- **Lint**: `npm run lint`
- **Contrast and theme checks**: `npm run test:contrast`
- **Production build**: `npm run build`

### Pre-commit Hooks

Running `npm install` or `npm ci` automatically initializes Husky via the `prepare` script. On `git commit`, `.husky/pre-commit` runs `npx lint-staged` to format staged files with Prettier and lint staged JavaScript/TypeScript files with ESLint.
