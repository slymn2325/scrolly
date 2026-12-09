<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

## Local Verification

- Run `npm run lint` before committing to match the `Run ESLint` step in `.github/workflows/ci.yml`.
- The lint script runs `eslint . --max-warnings=0`, so any ESLint warning (including `@typescript-eslint/no-unused-vars`) fails the check with a non-zero exit code.

## Local SEO & Sitemap Audits

Keep local verification aligned with `.github/workflows/ci.yml` and `.github/workflows/post-deploy-audit.yml`:

- **Local CI smoke audit (matches PR CI):** Build the app, start a local production server on `127.0.0.1:3199` with an ephemeral `AUTH_SECRET` (required by `instrumentation.ts` in production mode), and run `seo:audit` against it (`scripts/seoAudit.mjs` rewrites canonical `https://scrolly.live` URLs to `--base-url` automatically):
  ```bash
  npm run build
  AUTH_SECRET="$(node -e "import('node:crypto').then(({ randomBytes }) => console.log(randomBytes(32).toString('hex')))")" npx next start -H 127.0.0.1 -p 3199
  # In another shell:
  npm run seo:audit -- --base-url=http://127.0.0.1:3199
  ```
- **Live SEO & GEO audit:** Run against production (`https://scrolly.live` by default) or pass `--base-url=https://<origin>`:
  ```bash
  npm run seo:audit
  ```
- **Live sitemap URL check:** Probe every `<loc>` entry in a live sitemap (do **not** run against `127.0.0.1`, because `scripts/check-sitemap.mjs` requests canonical `<loc>` URLs directly):
  ```bash
  npm run sitemap:check
  # Or target a staging sitemap:
  npm run sitemap:check -- https://staging.example.com/sitemap.xml
  ```
