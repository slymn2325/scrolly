/**
 * Thin CLI entrypoint & offline dry-run harness for the shared Scrolly card
 * generation pipeline (`lib/herokuCardScheduler.ts`, `lib/aiCardGenerator.ts`,
 * `lib/mediaMatcher.ts`, `lib/dbCore.ts`).
 *
 * Run via Node 22:
 *   node --experimental-strip-types --import ./scripts/ts-alias-loader.mjs scripts/generateFacts.mjs [--dry-run] [--count=N] [--force]
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  ALL_CATEGORY_IDS,
  computeTrigramSimilarity,
  getAiGenerationToken,
  getDefaultGeminiModel,
  isNearDuplicateFactText,
  redactSecrets,
  validateLanguageCandidate,
} from '@/lib/aiCardGenerator';
import { closePool, hasDatabaseUrl, loadSeedFactsFromDisk } from '@/lib/dbCore';
import {
  DB_ROW_GUARD_THRESHOLD,
  MAX_DB_ROWS_DEFAULT,
  resolveHourlyMicroBatchLimits,
  runCardGenerationJob,
  validateGeneratedFact,
  validateVocabularyCard,
} from '@/lib/herokuCardScheduler';

const __filename = fileURLToPath(import.meta.url);

function readCliCountArg(argv = process.argv) {
  for (let i = 0; i < argv.length; i += 1) {
    const arg = String(argv[i] || '');
    if (arg.startsWith('--count=')) {
      return arg.slice('--count='.length).trim();
    }
    if (arg === '--count' && argv[i + 1]) {
      return String(argv[i + 1]).trim();
    }
  }
  return '';
}

export function resolveHourlyLimits(argv = process.argv, env = process.env) {
  const cliCountRaw = readCliCountArg(argv);
  const parsedCliCount = cliCountRaw ? Number.parseInt(cliCountRaw, 10) : Number.NaN;
  if (Number.isFinite(parsedCliCount) && parsedCliCount > 0) {
    const resolved = resolveHourlyMicroBatchLimits({ targetTotal: parsedCliCount });
    return {
      ...resolved,
      source: 'cli_count',
    };
  }

  const envFactsRaw = String(env?.HOURLY_FACTS_LIMIT || '').trim();
  const envVocabRaw = String(env?.HOURLY_VOCAB_LIMIT || '').trim();
  const envTargetRaw = String(env?.TARGET_CARDS_PER_RUN || '').trim();
  const parsedEnvFacts = envFactsRaw ? Number.parseInt(envFactsRaw, 10) : undefined;
  const parsedEnvVocab = envVocabRaw ? Number.parseInt(envVocabRaw, 10) : undefined;
  const parsedEnvTarget = envTargetRaw ? Number.parseInt(envTargetRaw, 10) : undefined;

  const resolved = resolveHourlyMicroBatchLimits({
    ...(Number.isFinite(parsedEnvFacts) ? { factsLimit: parsedEnvFacts } : {}),
    ...(Number.isFinite(parsedEnvVocab) ? { vocabLimit: parsedEnvVocab } : {}),
    ...(!Number.isFinite(parsedEnvFacts) &&
    !Number.isFinite(parsedEnvVocab) &&
    Number.isFinite(parsedEnvTarget) &&
    parsedEnvTarget > 0
      ? { targetTotal: parsedEnvTarget }
      : {}),
  });

  return {
    ...resolved,
    source: resolved.source === 'explicit_count' ? 'target_cards_env' : 'hourly_env',
  };
}

export function resolveTargetCardsPerRun(argv = process.argv, env = process.env) {
  return resolveHourlyLimits(argv, env).totalLimit;
}

async function runDryRun() {
  const seedFacts = loadSeedFactsFromDisk();
  if (seedFacts.length === 0) {
    throw new Error('Dry-run failed: no seed facts loaded from public/data/facts/*.json');
  }

  const shardCats = new Set(seedFacts.map((f) => f.category));
  if (shardCats.size < ALL_CATEGORY_IDS.length) {
    throw new Error(
      `Dry-run failed: expected ${ALL_CATEGORY_IDS.length} seed categories, got ${shardCats.size}`
    );
  }

  const { VERIFIED_FACT_RESERVOIR, selectAutonomousSixFacts } = await import(
    './scientificFactReservoir.mjs'
  );
  const reservoirSample = selectAutonomousSixFacts(new Set(), new Set(), []);
  if (reservoirSample.length === 0) {
    throw new Error('Dry-run failed: empty reservoir sample');
  }

  const tempSlugs = new Set();
  const tempTitles = new Set();
  const validatedSampleCards = [];
  for (const candidate of reservoirSample) {
    const clean = await validateGeneratedFact(candidate, tempSlugs, tempTitles, {
      skipUrlFetch: true,
    });
    if (!clean) {
      throw new Error(`Dry-run failed: reservoir item failed schema validation (${candidate.slug})`);
    }
    tempSlugs.add(clean.slug);
    tempTitles.add(clean.title_en.toLowerCase());
    validatedSampleCards.push(clean);
  }

  // Verify shared trigram similarity & near-duplicate detection from lib/aiCardGenerator.ts
  const simSame = computeTrigramSimilarity(
    'Olympus Mons on Mars Towers Nearly Three Times Higher Than Everest',
    'Olympus Mons on Mars Rises Almost Three Times Higher Than Everest'
  );
  const simDiff = computeTrigramSimilarity(
    'Olympus Mons on Mars Towers Nearly Three Times Higher Than Everest',
    'Quantum Entanglement Across Kilometers of Optical Fiber'
  );
  if (simSame < 0.58 || simDiff >= 0.58) {
    throw new Error(
      `Dry-run failed: trigram dedup calibration unexpected (same=${simSame}, diff=${simDiff})`
    );
  }

  const dupCheck = isNearDuplicateFactText(
    {
      titleEn: 'Olympus Mons on Mars Rises Almost Three Times Higher Than Everest',
      summaryEn: 'The giant Martian shield volcano towers nearly three times higher than Everest.',
    },
    {
      titles: ['Olympus Mons on Mars Towers Nearly Three Times Higher Than Everest'],
      summaries: ['Olympus Mons is a giant Martian volcano nearly three times the height of Everest.'],
    }
  );
  if (!dupCheck.duplicate) {
    throw new Error('Dry-run failed: isNearDuplicateFactText failed to catch near-duplicate');
  }

  // Verify multilingual language card validation (non-Latin romanization + examTags) via lib/aiCardGenerator.ts
  const vocabJa = validateLanguageCandidate(
    {
      word: '木漏れ日',
      phonetic: '/komorebi/',
      romanization: 'komorebi',
      partOfSpeech: 'isim',
      cefrLevel: 'B2',
      synonyms: ['陽光'],
      examTags: ['JLPT N2'],
      nuanceNative: 'Describe la luz del sol filtrándose entre las hojas.',
      meaningNative: 'luz del sol entre las hojas',
      definitionTarget: '太陽光が木々の葉の間から差し込む様子。',
      exampleTarget: '森の中で美しい木漏れ日を見た。',
      exampleNative: 'Vi una hermosa luz filtrada entre los árboles del bosque.',
      quizOptions: ['luz del sol entre las hojas', 'lluvia nocturna', 'niebla marina', 'viento frío'],
      correctIndex: 0,
    },
    'es',
    'ja',
    'B2',
    new Set()
  );
  if (
    !vocabJa ||
    vocabJa.romanization !== 'komorebi' ||
    vocabJa.targetLang !== 'ja' ||
    vocabJa.nativeLang !== 'es'
  ) {
    throw new Error(
      'Dry-run failed: multilingual language card validation rejected valid es->ja sample'
    );
  }

  // Verify scheduler vocabulary card validator from lib/herokuCardScheduler.ts
  const vocabEn = validateVocabularyCard(
    {
      word: 'ephemeral',
      phonetic: '/ɪˈfɛm.ər.əl/',
      partOfSpeech: 'sıfat',
      cefrLevel: 'C1',
      synonyms: ['fleeting', 'transient'],
      meaningTr: 'kısa ömürlü, geçici',
      definitionEn: 'Lasting for a very short time.',
      exampleEn: 'Autumn foliage is beautiful precisely because it is ephemeral.',
      exampleTr: 'Sonbahar yaprakları tam da geçici olduğu için güzeldir.',
      quizOptions: ['kısa ömürlü', 'kalıcı', 'gürültülü', 'ağır'],
      correctIndex: 0,
      gifQuery: 'falling autumn leaves wind',
    },
    new Set()
  );
  if (!vocabEn || vocabEn.word !== 'ephemeral') {
    throw new Error('Dry-run failed: validateVocabularyCard rejected valid sample');
  }

  const limits = resolveHourlyLimits();
  const rowGuardThreshold = Math.floor(MAX_DB_ROWS_DEFAULT * DB_ROW_GUARD_THRESHOLD);
  console.log(
    `[generateFacts] Dry-run OK: categories=${shardCats.size}/${ALL_CATEGORY_IDS.length}, seedFacts=${seedFacts.length}, reservoirTotal=${VERIFIED_FACT_RESERVOIR.length}, validatedSample=${validatedSampleCards.length}, hourlyLimits=${limits.factsLimit}f+${limits.vocabLimit}v, rowGuard85%=${rowGuardThreshold}/${MAX_DB_ROWS_DEFAULT}, trigramSim=${simSame.toFixed(2)}`
  );
}

export async function main() {
  const runStartedAt = Date.now();
  const dryRun = process.argv.includes('--dry-run');
  const force = process.argv.includes('--force');
  const geminiKeySet = Boolean(getAiGenerationToken());

  console.log(
    `[generateFacts] start at ${new Date().toISOString()} dryRun=${dryRun} model=${getDefaultGeminiModel()}`
  );

  if (dryRun) {
    await runDryRun();
    console.log(`[generateFacts] finish dry-run ok at ${new Date().toISOString()}`);
    return;
  }

  if (!hasDatabaseUrl()) {
    console.error('[generateFacts] Fatal: DATABASE_URL is required in production mode.');
    process.exit(1);
  }
  if (!geminiKeySet) {
    console.error('[generateFacts] Fatal: missing GEMINI_API_KEY/AI_API_KEY.');
    process.exit(1);
  }

  const limits = resolveHourlyLimits();
  try {
    const result = await runCardGenerationJob({
      force,
      factsLimit: limits.factsLimit,
      vocabLimit: limits.vocabLimit,
      skipBackgroundGifTrigger: true,
    });

    if (result.rowGuard) {
      console.log(
        `[generateFacts] Postgres row guard: liveRows=${result.rowGuard.totalLiveRows}/${result.rowGuard.maxDbRows} (${(result.rowGuard.ratio * 100).toFixed(1)}%) paused=${result.rowGuard.paused}`
      );
    }

    if (!result.started) {
      console.log(
        `[generateFacts] Skipped run cleanly: reason=${result.skippedReason || 'unknown'}`
      );
      return;
    }

    if (result.error) {
      throw new Error(redactSecrets(result.error));
    }

    console.log(
      `[generateFacts] Hourly run complete in ${Date.now() - runStartedAt}ms: model=${result.modelUsed || getDefaultGeminiModel()}, insertedFacts=${result.insertedFacts}, insertedVocab=${result.insertedVocab}, slugs=${(result.insertedFactSlugs || []).join(',') || 'none'}`
    );
  } finally {
    await closePool();
  }
}

const isDirectExecution =
  typeof process !== 'undefined' &&
  Array.isArray(process.argv) &&
  process.argv[1] &&
  path.resolve(process.argv[1]) === __filename;

if (isDirectExecution) {
  main()
    .then(() => {
      process.exit(0);
    })
    .catch((err) => {
      console.error(
        '[generateFacts] Fatal error:',
        redactSecrets(err instanceof Error ? err.stack || err.message : String(err))
      );
      process.exit(1);
    });
}
