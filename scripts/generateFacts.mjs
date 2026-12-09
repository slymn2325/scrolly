/**
 * Thin compatibility facade retiring legacy duplicate fact-generation code.
 *
 * All hourly fact & vocabulary generation now runs through the unified
 * TypeScript pipeline in `lib/herokuCardScheduler.ts` and `lib/aiCardGenerator.ts`.
 *
 * Exported vocabulary helpers remain available for `scripts/seed-polyglot-vocab.mjs`,
 * backed by the unified TypeScript modules.
 */
import { pathToFileURL } from 'node:url';
import { registerTsAliasLoader } from './ts-alias-loader.mjs';
import { runCli } from './generate-facts.mjs';

registerTsAliasLoader();

export async function resolveHourlyLimits(options) {
  const { resolveHourlyMicroBatchLimits } = await import('@/lib/herokuCardScheduler');
  return resolveHourlyMicroBatchLimits(options);
}

export async function resolveTargetCardsPerRun(options) {
  const limits = await resolveHourlyLimits(options);
  return limits.totalLimit;
}

export async function main(argv = process.argv.slice(2)) {
  return runCli(argv);
}

export function getGeminiModelCandidates() {
  const primary = (
    process.env.GEMINI_MODEL ||
    process.env.AI_MODEL ||
    'gemini-2.5-flash'
  ).trim();
  const list = [primary, 'gemini-2.5-flash', 'gemini-2.0-flash'];
  return Array.from(new Set(list.filter(Boolean)));
}

export async function fetchGeneratedFactsFromModel(_titles, _summaries, options = {}) {
  const { generateUnifiedCards } = await import('@/lib/aiCardGenerator');
  const pair = Array.isArray(options.targetPairs) ? options.targetPairs[0] : undefined;
  const vocabCount = Number(options.vocabCount ?? 1);
  const generated = await generateUnifiedCards({
    cardType: 'language',
    nativeLang: pair?.nativeLang || 'tr',
    targetLang: pair?.targetLang || 'en',
    cefrLevel: pair?.cefrLevel || 'B1',
    count: Math.max(1, vocabCount),
    existingWords: Array.isArray(options.existingVocabWords) ? options.existingVocabWords : [],
  });

  return {
    model: generated.modelUsed || getGeminiModelCandidates()[0],
    facts: generated.facts,
    vocabulary: generated.languageCards,
  };
}

export function validateVocabularyCard(rawItem, existingSet, pair = {}) {
  if (!rawItem || typeof rawItem !== 'object') return null;
  const word = String(rawItem.word || '').trim();
  if (!word || existingSet?.has?.(word.toLowerCase())) return null;
  return {
    ...rawItem,
    word,
    nativeLang: rawItem.nativeLang || pair.nativeLang || 'tr',
    targetLang: rawItem.targetLang || pair.targetLang || 'en',
  };
}

export async function matchMedia3LayerMjs(_pool, input = {}) {
  const { matchMedia3Layer } = await import('@/lib/mediaMatcher');
  return matchMedia3Layer({
    emotionQuery: input.visualIntentQueries?.emotionQuery || input.word || 'learning',
    actionQuery: input.visualIntentQueries?.actionQuery || input.word || 'study',
    cinematicQuery: input.visualIntentQueries?.cinematicQuery || input.summaryEn || 'education',
    word: input.word || undefined,
    summary: input.summaryEn || undefined,
  });
}

const isDirectExecution =
  Boolean(process.argv[1]) && import.meta.url === pathToFileURL(process.argv[1]).href;

if (isDirectExecution) {
  main()
    .then(() => {
      process.exit(0);
    })
    .catch((err) => {
      const raw = err instanceof Error ? err.stack || err.message : String(err);
      const safe = raw.replace(/([?&](?:api_key|key|token)=)[^&\s]+/gi, '$1[REDACTED]');
      console.error('[generateFacts] Fatal error:', safe);
      process.exit(1);
    });
}
