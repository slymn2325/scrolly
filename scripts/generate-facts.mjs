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
 *   --dry-run   Offline/DB-aware prompt, category/format selector, engagement, dedup & row-guard check
 *   --count=N   Explicit card cap override for this run
 */
import { registerTsAliasLoader } from './ts-alias-loader.mjs';

registerTsAliasLoader();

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
  const startedAt = new Date().toISOString();
  const dryRun = argv.includes('--dry-run');
  const explicitCount = parseExplicitCountArg(argv);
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

  console.log(`[generate-facts] start at ${startedAt}`);
  console.log(
    `[generate-facts] Unified pipeline wired to lib/herokuCardScheduler.ts + lib/aiCardGenerator.ts; cronTriggered=${cronTriggered}`
  );
  console.log(
    `[generate-facts] mode=${dryRun ? 'dry-run' : 'production'} source=${limits.source} HOURLY_FACTS_LIMIT=${limits.factsLimit} HOURLY_VOCAB_LIMIT=${limits.vocabLimit} resolvedCap=${limits.totalLimit} MAX_DB_ROWS=${process.env.MAX_DB_ROWS || scheduler.MAX_DB_ROWS_DEFAULT}`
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
  if (!geminiKeySet) {
    throw new Error(
      'GEMINI_API_KEY (or AI_API_KEY) is required to generate cards in production mode.'
    );
  }

  const dbCore = await import('@/lib/dbCore');
  try {
    const result = await scheduler.runCardGenerationJob({
      force: true,
      skipBackgroundGifTrigger: true,
      ...(explicitCount ? { targetTotal: explicitCount } : {}),
    });

    console.log(
      `[generate-facts] Hourly run result: started=${result.started} insertedFacts=${result.insertedFacts} insertedVocab=${result.insertedVocab} model=${result.modelUsed || 'n/a'} skippedReason=${result.skippedReason || 'none'}${result.error ? ` error=${result.error}` : ''}`
    );
    if (result.error) {
      throw new Error(result.error);
    }
    console.log(`[generate-facts] finish ok at ${new Date().toISOString()}`);
    return result;
  } finally {
    await dbCore.closePool();
  }
}

const isDirectExecution =
  process.argv[1] &&
  import.meta.url === new URL(`file://${process.argv[1]}`).href;

if (isDirectExecution) {
  runCli()
    .then(() => {
      process.exit(0);
    })
    .catch((err) => {
      const raw = err instanceof Error ? err.stack || err.message : String(err);
      const safe = raw.replace(/([?&](?:api_key|key|token)=)[^&\s]+/gi, '$1[REDACTED]');
      console.error('[generate-facts] Fatal error:', safe);
      process.exit(1);
    });
}
