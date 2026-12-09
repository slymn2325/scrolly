/**
 * Heroku Scheduler hourly entry for Scrolly fact/language/media generation.
 *
 * Usage (Heroku Scheduler — Every hour):
 *   npm run generate-facts
 *
 * Prompt contract (enforced inside scripts/generateFacts.mjs):
 *   - Mandatory anti-spoiler rule: Hızlı Tahmin kartı başlığı (title_tr / title_en)
 *     kesinlikle answer_val sayısını içeremez; merak uyandıran soru veya etki odaklı yazılır.
 *
 * Designed for 384MB dynos & < 90s execution via micro-batches:
 *   - HOURLY_FACTS_LIMIT (default 1, max 4)
 *   - HOURLY_VOCAB_LIMIT (default 2, max 5)
 *   - MAX_DB_ROWS (default 8500; pauses cleanly at >= 85% + sends 1x Resend alert)
 *
 * Safe fallback:
 *   - Passing `--count=N` or explicit `TARGET_CARDS_PER_RUN` splits the requested
 *     total safely across facts + vocabulary within the 384MB / 90s bounds.
 *
 * Flags:
 *   --dry-run   Offline schema, trigram dedup, row-guard & prompt verification
 *   --count=N   Explicit card cap override for this run
 */
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function createSchedulerOwnerToken() {
  const dyno = String(process.env.DYNO || 'scheduler').trim();
  return `${dyno}:${process.pid}:${randomUUID()}`;
}

async function run() {
  const startedAt = new Date().toISOString();
  const dryRun = process.argv.includes('--dry-run');
  const force = process.argv.includes('--force');
  const gifsOnly = process.argv.includes('--gifs-only');
  const ownerToken = createSchedulerOwnerToken();
  const cronTriggered = Boolean(
    process.env.DYNO || process.env.HEROKU_APP_NAME || process.env.SCHEDULER_JOB
  );
  const geminiKeySet = Boolean(
    process.env.GEMINI_API_KEY?.trim() ||
      process.env.AI_API_KEY?.trim() ||
      process.env.OPENAI_API_KEY?.trim()
  );

  const moduleUrl = pathToFileURL(path.join(__dirname, 'generateFacts.mjs')).href;
  const { main, resolveHourlyLimits, resolveTargetCardsPerRun } = await import(moduleUrl);

  const limits = resolveHourlyLimits();
  const resolvedTarget = resolveTargetCardsPerRun();

  console.log(`[generate-facts] start at ${startedAt} owner=${ownerToken}`);
  console.log(
    `[generate-facts] Heroku Scheduler hourly micro-batch wired to generateFacts.mjs main(); cronTriggered=${cronTriggered}`
  );
  console.log(
    `[generate-facts] mode=${dryRun ? 'dry-run' : gifsOnly ? 'gifs-only' : 'production'} force=${force} source=${limits.source} HOURLY_FACTS_LIMIT=${limits.factsLimit} HOURLY_VOCAB_LIMIT=${limits.vocabLimit} resolvedCap=${resolvedTarget} MAX_DB_ROWS=${process.env.MAX_DB_ROWS || 8500}`
  );
  console.log(
    `[generate-facts] env check: DATABASE_URL=${process.env.DATABASE_URL ? 'set' : 'MISSING'} GEMINI/AI key=${
      geminiKeySet ? 'set' : 'MISSING'
    } GIPHY_API_KEY=${process.env.GIPHY_API_KEY ? 'set' : 'MISSING'} PEXELS_API_KEY=${process.env.PEXELS_API_KEY ? 'set' : 'MISSING'} PIXABAY_API_KEY=${process.env.PIXABAY_API_KEY ? 'set' : 'MISSING'} RESEND_API_KEY=${process.env.RESEND_API_KEY ? 'set' : 'MISSING'} CONTACT_RECEIVER_EMAIL=${process.env.CONTACT_RECEIVER_EMAIL || process.env.CONTACT_RECIPIENT_EMAIL ? 'set' : 'default'}`
  );

  if (!dryRun && !gifsOnly && !geminiKeySet) {
    console.error(
      '[generate-facts] Gemini cannot produce cards until GEMINI_API_KEY (or AI_API_KEY) is set on Heroku config vars.'
    );
  }

  await main({ ownerToken, force, gifsOnly });

  console.log(`[generate-facts] finish ok at ${new Date().toISOString()}`);
}

run()
  .then(() => {
    process.exit(0);
  })
  .catch((err) => {
    console.error(
      '[generate-facts] Fatal error:',
      err instanceof Error ? err.stack || err.message : err
    );
    process.exit(1);
  });
