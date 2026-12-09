/**
 * Heroku Scheduler hourly entry for Scrolly fact/language/media generation.
 *
 * Usage (Heroku Scheduler — Every hour):
 *   npm run generate-facts
 *
 * Unified pipeline:
 *   Delegates directly to `lib/herokuCardScheduler.ts` and `lib/aiCardGenerator.ts`
 *   so CLI runs and web/API runs share a single prompt builder, validator,
 *   quota-aware format selector, engagement-context injector, and graph linker.
 *
 * Designed for 384MB dynos & < 75s execution via micro-batches:
 *   - HOURLY_FACTS_LIMIT (default 1, max 4)
 *   - HOURLY_VOCAB_LIMIT (default 2, max 5)
 *   - MAX_DB_ROWS (default 8500; pauses cleanly at >= 85% + sends 1x Resend alert)
 *
 * Flags:
 *   --dry-run    Offline/DB-aware prompt, category/format selector, engagement, dedup & row-guard check
 *   --count=N    Explicit card cap override for this run
 *   --force      Bypass the 50-minute hourly interval guard (still respects locks & failure cooldown)
 *   --gifs-only  Run owned-lock GIF backfill without generating new cards
 */
import { randomUUID } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { registerTsAliasLoader } from './ts-alias-loader.mjs';

registerTsAliasLoader();

const CLI_GIF_BUDGET_MS = 65_000;

function createSchedulerOwnerToken() {
  const dyno = String(process.env.DYNO || 'scheduler').trim();
  return `${dyno}:${process.pid}:cards:${randomUUID()}`;
}

function parseExplicitCountArg(argv) {
  for (const arg of argv) {
    if (arg.startsWith('--count=')) {
      const parsed = Number.parseInt(arg.slice('--count='.length), 10);
      if (Number.isFinite(parsed) && parsed > 0) return parsed;
    }
  }
  const envTarget = Number.parseInt(process.env.TARGET_CARDS_PER_RUN || '', 10);
  if (Number.isFinite(envTarget) && envTarget > 0) return envTarget;
  return undefined;
}

export async function runCli(argv = process.argv.slice(2)) {
  const runStartedMs = Date.now();
  const startedAt = new Date(runStartedMs).toISOString();
  const dryRun = argv.includes('--dry-run');
  const force = argv.includes('--force');
  const gifsOnly = argv.includes('--gifs-only');
  const explicitCount = parseExplicitCountArg(argv);
  const ownerToken = createSchedulerOwnerToken();
  const cronTriggered = Boolean(
    process.env.DYNO || process.env.HEROKU_APP_NAME || process.env.SCHEDULER_JOB
  );
  const geminiKeySet = Boolean(
    process.env.GEMINI_API_KEY?.trim() ||
      process.env.AI_API_KEY?.trim() ||
      process.env.OPENAI_API_KEY?.trim()
  );

  const scheduler = await import('@/lib/herokuCardScheduler');
  const limits = scheduler.resolveHourlyMicroBatchLimits(
    explicitCount ? { targetTotal: explicitCount } : undefined
  );

  console.log(`[generate-facts] start at ${startedAt} owner=${ownerToken}`);
  console.log(
    `[generate-facts] Unified pipeline wired to lib/herokuCardScheduler.ts + lib/aiCardGenerator.ts; cronTriggered=${cronTriggered}`
  );
  console.log(
    `[generate-facts] mode=${dryRun ? 'dry-run' : gifsOnly ? 'gifs-only' : 'production'} force=${force} source=${limits.source} HOURLY_FACTS_LIMIT=${limits.factsLimit} HOURLY_VOCAB_LIMIT=${limits.vocabLimit} resolvedCap=${limits.totalLimit} MAX_DB_ROWS=${process.env.MAX_DB_ROWS || scheduler.MAX_DB_ROWS_DEFAULT}`
  );
  console.log(
    `[generate-facts] env check: DATABASE_URL=${process.env.DATABASE_URL ? 'set' : 'MISSING'} GEMINI/AI key=${
      geminiKeySet ? 'set' : 'MISSING'
    } GIPHY_API_KEY=${process.env.GIPHY_API_KEY ? 'set' : 'MISSING'} PEXELS_API_KEY=${process.env.PEXELS_API_KEY ? 'set' : 'MISSING'} PIXABAY_API_KEY=${process.env.PIXABAY_API_KEY ? 'set' : 'MISSING'} RESEND_API_KEY=${process.env.RESEND_API_KEY ? 'set' : 'MISSING'}`
  );

  if (dryRun) {
    const dryResult = await scheduler.runCardGenerationDryRun(
      explicitCount ? { targetTotal: explicitCount } : undefined
    );
    console.log(
      `[generate-facts] Dry-run OK: seedFacts=${dryResult.seedFactCount}, categories=${dryResult.categoryCount}/17, selectedCategory=${dryResult.selectedCategories.join(',')}, selectedFormat=${dryResult.selectedCardTypes.join(',')}, topEngaged=${dryResult.engagementContextCount}, promptHasEngagement=${dryResult.promptIncludesEngagement}, hourlyLimits=${dryResult.limits.factsLimit}f+${dryResult.limits.vocabLimit}v, rowGuard85%=${dryResult.rowGuardThresholdRows}/${dryResult.maxDbRows}, trigramDedup=${dryResult.trigramDedupWorking}, antiCliche=${dryResult.antiClicheWorking}`
    );
    console.log(`[generate-facts] finish dry-run ok at ${new Date().toISOString()}`);
    return dryResult;
  }

  if (!process.env.DATABASE_URL?.trim()) {
    throw new Error('DATABASE_URL is required in production mode.');
  }

  if (gifsOnly) {
    const gifResult = await scheduler.runGifQueueJob({ force, maxPerRun: 4 });
    console.log(
      `[generate-facts] GIF-only run result: updated=${gifResult.updated} processed=${gifResult.processed} skippedReason=${gifResult.skippedReason || 'none'}`
    );
    console.log(`[generate-facts] finish gifs-only ok at ${new Date().toISOString()}`);
    return gifResult;
  }

  if (!geminiKeySet) {
    throw new Error(
      'GEMINI_API_KEY (or AI_API_KEY) is required to generate cards in production mode.'
    );
  }

  const result = await scheduler.runCardGenerationJob({
    force,
    ownerToken,
    ...(explicitCount ? { targetTotal: explicitCount } : {}),
  });

  console.log(
    `[generate-facts] Hourly run result: started=${result.started} insertedFacts=${result.insertedFacts} insertedVocab=${result.insertedVocab} model=${result.modelUsed || 'n/a'} skippedReason=${result.skippedReason || 'none'}${result.error ? ` error=${result.error}` : ''}`
  );
  if (result.error) {
    throw new Error(result.error);
  }

  if (
    Date.now() - runStartedMs < CLI_GIF_BUDGET_MS &&
    (process.env.GIPHY_API_KEY?.trim() || process.env.TENOR_API_KEY?.trim())
  ) {
    try {
      const gifResult = await scheduler.runGifQueueJob({ force: false, maxPerRun: 4 });
      console.log(
        `[generate-facts] Post-run GIF backfill: updated=${gifResult.updated} processed=${gifResult.processed} skippedReason=${gifResult.skippedReason || 'none'}`
      );
    } catch (gifErr) {
      console.warn(
        '[generate-facts] Post-run GIF backfill warning:',
        gifErr instanceof Error ? gifErr.message : gifErr
      );
    }
  }

  console.log(`[generate-facts] finish ok at ${new Date().toISOString()}`);
  return result;
}

const isDirectExecution =
  Boolean(process.argv[1]) &&
  import.meta.url === pathToFileURL(process.argv[1]).href;

if (isDirectExecution) {
  runCli()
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
}
