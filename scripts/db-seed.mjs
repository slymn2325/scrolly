#!/usr/bin/env node
/**
 * Explicit, idempotent database seeder for Scrolly (`npm run db:seed`).
 *
 * Decoupled from runtime requests so web dynos never run seed loops on startup.
 * Seeds:
 *   1. `scheduler_state` singleton row (id = 1)
 *   2. Initial facts from `public/data/facts/*.json` and `data/factsGenerated.json`
 *   3. Initial vocabulary cards from `data/vocabularyFacts.ts` and `data/vocabularyGenerated.json`
 */

import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { resolveSslConfig } from './db-migrate.mjs';

const { Pool } = pg;

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

const FACT_SHARD_FILES = [
  'space.json',
  'nature.json',
  'human_body.json',
  'history.json',
  'science.json',
  'records.json',
  'statistics.json',
  'psychology.json',
  'tech_ai.json',
  'economics.json',
  'art_design.json',
  'philosophy.json',
  'food_science.json',
  'geography.json',
  'mythology.json',
  'etymology.json',
  'everyday_physics.json',
];

function loadEnvFiles() {
  if (process.env.DATABASE_URL && process.env.DATABASE_URL.trim().length > 0) {
    return;
  }
  for (const envName of ['.env.local', '.env']) {
    const envPath = path.join(ROOT_DIR, envName);
    if (!fs.existsSync(envPath)) continue;
    const raw = fs.readFileSync(envPath, 'utf8');
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const eqIdx = trimmed.indexOf('=');
      if (eqIdx <= 0) continue;
      const key = trimmed.slice(0, eqIdx).trim();
      let val = trimmed.slice(eqIdx + 1).trim();
      if (
        (val.startsWith('"') && val.endsWith('"')) ||
        (val.startsWith("'") && val.endsWith("'"))
      ) {
        val = val.slice(1, -1);
      }
      if (!(key in process.env)) {
        process.env[key] = val;
      }
    }
  }
}

function readJsonArraySafe(filePath) {
  try {
    if (!fs.existsSync(filePath)) return [];
    const raw = fs.readFileSync(filePath, 'utf8').trim();
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch (err) {
    console.warn(`[db:seed] Failed to read ${filePath}:`, err instanceof Error ? err.message : err);
    return [];
  }
}

function getFactPrimarySlug(fact) {
  return String(fact.slug || fact.en?.slug || fact.tr?.slug || fact.id || '').trim();
}

function loadSeedFactsFromDisk() {
  const shardCards = [];
  for (const shardFile of FACT_SHARD_FILES) {
    const publicPath = path.join(ROOT_DIR, 'public', 'data', 'facts', shardFile);
    const items = readJsonArraySafe(publicPath).filter(
      (item) => item && typeof item === 'object' && typeof item.id === 'string' && item.tr && item.en
    );
    shardCards.push(...items);
  }

  const generatedPath = path.join(ROOT_DIR, 'data', 'factsGenerated.json');
  const generatedFacts = readJsonArraySafe(generatedPath).filter(
    (item) => item && typeof item === 'object' && typeof item.id === 'string' && item.tr && item.en
  );

  const merged = [];
  const seenKeys = new Set();
  for (const rawCard of [...shardCards, ...generatedFacts]) {
    const primarySlug = getFactPrimarySlug(rawCard);
    if (!primarySlug) continue;
    const keys = [
      rawCard.id,
      primarySlug,
      rawCard.slug,
      rawCard.tr?.slug,
      rawCard.en?.slug,
    ].filter((k) => typeof k === 'string' && k.trim().length > 0);

    if (keys.some((k) => seenKeys.has(k))) continue;
    keys.forEach((k) => seenKeys.add(k));

    merged.push({
      ...rawCard,
      slug: primarySlug,
      sketchType: rawCard.sketchType || rawCard.id,
    });
  }

  return merged;
}

function loadStaticVocabularyFromDisk() {
  const vocabTsPath = path.join(ROOT_DIR, 'data', 'vocabularyFacts.ts');
  let staticCards = [];

  if (fs.existsSync(vocabTsPath)) {
    const source = fs.readFileSync(vocabTsPath, 'utf8');
    const marker = 'export const VOCABULARY_FACTS: VocabularyCard[] =';
    const startIdx = source.indexOf(marker);
    if (startIdx >= 0) {
      const arrayStart = source.indexOf('[', startIdx + marker.length);
      const endMarker = '\n];';
      const arrayEnd = source.indexOf(endMarker, arrayStart);
      if (arrayStart >= 0 && arrayEnd > arrayStart) {
        const arrayLiteral = source.slice(arrayStart, arrayEnd + 2);
        const parsed = vm.runInNewContext(`(${arrayLiteral})`);
        if (Array.isArray(parsed)) {
          staticCards = parsed;
        }
      }
    }
  }

  const generatedVocab = readJsonArraySafe(path.join(ROOT_DIR, 'data', 'vocabularyGenerated.json'));
  const seen = new Set(staticCards.map((item) => String(item.word || '').toLowerCase()));
  const merged = [...staticCards];
  for (const rawItem of generatedVocab) {
    const word = String(rawItem?.word || '').trim();
    if (!word || seen.has(word.toLowerCase())) continue;
    seen.add(word.toLowerCase());
    merged.push(rawItem);
  }
  return merged;
}

async function seedSchedulerState(pool) {
  await pool.query(`
    INSERT INTO public.scheduler_state (
      id,
      gif_hour_window_start,
      gif_requests_in_window,
      is_generating_cards,
      is_matching_gifs
    ) VALUES (1, NOW(), 0, FALSE, FALSE)
    ON CONFLICT (id) DO NOTHING;
  `);
}

async function seedFacts(pool) {
  const initialFacts = loadSeedFactsFromDisk();
  if (initialFacts.length === 0) {
    console.log('[db:seed] No static facts found on disk.');
    return 0;
  }

  const initialSlugs = initialFacts.map((fact) => getFactPrimarySlug(fact));
  const mythSlugs = initialFacts
    .filter((fact) => fact.cardType === 'myth_fact' || fact.cardType === 'myth_buster' || Boolean(fact.mythFact))
    .map((fact) => getFactPrimarySlug(fact));
  const timelineSlugs = initialFacts
    .filter((fact) => fact.cardType === 'timeline' || (Array.isArray(fact.timelineEvents) && fact.timelineEvents.length >= 3))
    .map((fact) => getFactPrimarySlug(fact));
  const seriesSlugs = initialFacts
    .filter((fact) => typeof fact.seriesSlug === 'string' && fact.seriesSlug.trim().length > 0)
    .map((fact) => getFactPrimarySlug(fact));
  const relatedLinkSlugs = initialFacts
    .filter((fact) => Array.isArray(fact.relatedSlugs) && fact.relatedSlugs.length > 0)
    .map((fact) => getFactPrimarySlug(fact));

  const checkRes = await pool.query(
    `SELECT
       COUNT(*)::INT AS total,
       COUNT(*) FILTER (WHERE category = 'statistics')::INT AS stats_count,
       COUNT(*) FILTER (WHERE slug = ANY($1::text[]))::INT AS seeded_static_count,
       COUNT(*) FILTER (
         WHERE slug = ANY($1::text[])
           AND (
             visual_query IS NULL
             OR quiz_tr IS NULL
             OR quiz_en IS NULL
             OR (slug = ANY($2::text[]) AND (myth_fact_payload IS NULL OR card_type IS DISTINCT FROM 'myth_fact'))
             OR (slug = ANY($3::text[]) AND (timeline_payload IS NULL OR card_type IS DISTINCT FROM 'timeline'))
             OR (slug = ANY($4::text[]) AND (series_slug IS NULL OR TRIM(series_slug) = ''))
             OR (slug = ANY($5::text[]) AND (related_slugs IS NULL OR COALESCE(array_length(related_slugs, 1), 0) = 0))
           )
       )::INT AS missing_static_fields
     FROM public.facts`,
    [initialSlugs, mythSlugs, timelineSlugs, seriesSlugs, relatedLinkSlugs]
  );

  const {
    total = 0,
    stats_count = 0,
    seeded_static_count = 0,
    missing_static_fields = 0,
  } = checkRes.rows[0] ?? {};

  if (
    total > 0 &&
    stats_count > 0 &&
    seeded_static_count >= initialSlugs.length &&
    missing_static_fields === 0
  ) {
    console.log(`[db:seed] Facts already seeded (${total} total, ${seeded_static_count} static).`);
    return 0;
  }

  for (let idx = 0; idx < initialFacts.length; idx += 1) {
    const fact = initialFacts[idx];
    const slug = getFactPrimarySlug(fact);
    const guessTr = fact.tr?.guessChallenge;
    const guessEn = fact.en?.guessChallenge;
    const minVal = typeof guessEn?.min === 'number' ? guessEn.min : 0;
    const maxVal = typeof guessEn?.max === 'number' ? guessEn.max : 100;
    const answerVal =
      typeof guessEn?.correctValue === 'number'
        ? guessEn.correctValue
        : guessEn?.type === 'binary'
          ? 1
          : 50;
    const createdIso =
      typeof fact.createdAt === 'string' && !Number.isNaN(Date.parse(fact.createdAt))
        ? new Date(fact.createdAt).toISOString()
        : null;

    await pool.query(
      `INSERT INTO public.facts (
        slug, category, title_tr, title_en, summary_tr, summary_en,
        detail_tr, detail_en, question_tr, question_en,
        unit_tr, unit_en, min_val, max_val, answer_val,
        sketch_type, visual_query, gif_url, gif_query, quiz_tr, quiz_en,
        source_name, source_url, likes_count, created_at,
        translations, card_type, verification_status, related_slugs,
        media_alternatives, visual_intent_queries, series_slug, myth_fact_payload, timeline_payload
      ) VALUES (
        $1, $2, $3, $4, $5, $6,
        $7, $8, $9, $10,
        $11, $12, $13, $14, $15,
        $16, $17, $18, $19, $20::jsonb, $21::jsonb,
        $22, $23, 0, COALESCE($25::timestamptz, NOW() - ($24 * INTERVAL '1 second')),
        $26::jsonb, $27, $28, $29::text[],
        $30::jsonb, $31::jsonb, $32, $33::jsonb, $34::jsonb
      )
      ON CONFLICT (slug) DO UPDATE SET
        category = EXCLUDED.category,
        visual_query = COALESCE(facts.visual_query, EXCLUDED.visual_query),
        gif_url = COALESCE(facts.gif_url, EXCLUDED.gif_url),
        gif_query = COALESCE(facts.gif_query, EXCLUDED.gif_query),
        quiz_tr = COALESCE(EXCLUDED.quiz_tr, facts.quiz_tr),
        quiz_en = COALESCE(EXCLUDED.quiz_en, facts.quiz_en),
        translations = COALESCE(NULLIF(facts.translations, '{}'::jsonb), EXCLUDED.translations),
        card_type = CASE
          WHEN EXCLUDED.card_type IS NOT NULL AND TRIM(EXCLUDED.card_type) <> '' AND EXCLUDED.card_type <> 'fact'
            THEN EXCLUDED.card_type
          ELSE COALESCE(NULLIF(TRIM(facts.card_type), ''), EXCLUDED.card_type)
        END,
        verification_status = COALESCE(NULLIF(TRIM(facts.verification_status), ''), EXCLUDED.verification_status),
        related_slugs = CASE
          WHEN facts.related_slugs IS NULL OR COALESCE(array_length(facts.related_slugs, 1), 0) = 0
            THEN EXCLUDED.related_slugs
          ELSE facts.related_slugs
        END,
        series_slug = COALESCE(NULLIF(TRIM(facts.series_slug), ''), EXCLUDED.series_slug),
        myth_fact_payload = COALESCE(facts.myth_fact_payload, EXCLUDED.myth_fact_payload),
        timeline_payload = COALESCE(facts.timeline_payload, EXCLUDED.timeline_payload)`,
      [
        slug,
        fact.category,
        fact.tr?.title ?? '',
        fact.en?.title ?? '',
        fact.tr?.factText ?? '',
        fact.en?.factText ?? '',
        fact.tr?.deepDiveDetail ?? '',
        fact.en?.deepDiveDetail ?? '',
        guessTr?.prompt || fact.tr?.quiz?.question || fact.tr?.title || '',
        guessEn?.prompt || fact.en?.quiz?.question || fact.en?.title || '',
        guessTr?.unit || '',
        guessEn?.unit || '',
        minVal,
        maxVal,
        answerVal,
        fact.id,
        fact.visualQuery || null,
        fact.gifUrl || null,
        fact.gifQuery || fact.visualQuery || null,
        fact.tr?.quiz ? JSON.stringify(fact.tr.quiz) : null,
        fact.en?.quiz ? JSON.stringify(fact.en.quiz) : null,
        fact.en?.sourceName || fact.sourceName || fact.en?.sourceHint || '',
        fact.en?.sourceUrl || fact.sourceUrl || '',
        idx + 1,
        createdIso,
        JSON.stringify(fact.translations ?? {}),
        fact.cardType || 'fact',
        fact.verificationStatus || 'verified',
        Array.isArray(fact.relatedSlugs) ? fact.relatedSlugs : [],
        JSON.stringify(Array.isArray(fact.mediaAlternatives) ? fact.mediaAlternatives : []),
        JSON.stringify(fact.visualIntentQueries ?? {}),
        fact.seriesSlug || null,
        fact.mythFact ? JSON.stringify(fact.mythFact) : null,
        fact.timelineEvents ? JSON.stringify(fact.timelineEvents) : null,
      ]
    );
  }

  console.log(`[db:seed] Upserted ${initialFacts.length} facts.`);
  return initialFacts.length;
}

async function seedVocabulary(pool) {
  const staticCards = loadStaticVocabularyFromDisk();
  if (staticCards.length === 0) {
    console.log('[db:seed] No static vocabulary cards found on disk.');
    return 0;
  }

  const words = staticCards.map((c) => String(c.word || '').trim().toLowerCase()).filter(Boolean);
  const checkRes = await pool.query(
    `SELECT
       COUNT(*) FILTER (WHERE LOWER(word) = ANY($1::text[]) AND target_lang = 'en' AND native_lang = 'tr')::INT AS seeded_count,
       COUNT(*) FILTER (
         WHERE LOWER(word) = ANY($1::text[])
           AND target_lang = 'en'
           AND native_lang = 'tr'
           AND (
             cefr_level IS NULL
             OR TRIM(cefr_level) = ''
             OR synonyms IS NULL
             OR synonyms = '[]'::jsonb
             OR gif_query IS NULL
             OR TRIM(gif_query) = ''
           )
       )::INT AS missing_v2_fields
     FROM public.vocabulary_cards`,
    [words]
  );

  const { seeded_count = 0, missing_v2_fields = 0 } = checkRes.rows[0] ?? {};
  if (seeded_count >= words.length && missing_v2_fields === 0) {
    console.log(`[db:seed] Vocabulary already seeded (${seeded_count} cards).`);
    return 0;
  }

  for (const card of staticCards) {
    await pool.query(
      `INSERT INTO public.vocabulary_cards (
        id, word, phonetic, part_of_speech, cefr_level, synonyms,
        meaning_tr, definition_en, example_en, example_tr,
        quiz_options, correct_index, gif_url, gif_query,
        target_lang, native_lang, romanization, exam_tags, nuance_native
      ) VALUES (
        $1, $2, $3, $4, $5, $6::jsonb,
        $7, $8, $9, $10,
        $11::jsonb, $12, $13, $14,
        $15, $16, $17, $18::text[], $19
      )
      ON CONFLICT (word, target_lang, native_lang) DO UPDATE SET
        cefr_level = COALESCE(NULLIF(TRIM(vocabulary_cards.cefr_level), ''), EXCLUDED.cefr_level),
        synonyms = CASE
          WHEN vocabulary_cards.synonyms IS NULL OR vocabulary_cards.synonyms = '[]'::jsonb
            THEN EXCLUDED.synonyms
          ELSE vocabulary_cards.synonyms
        END,
        gif_query = COALESCE(NULLIF(TRIM(vocabulary_cards.gif_query), ''), EXCLUDED.gif_query),
        gif_url = COALESCE(NULLIF(TRIM(vocabulary_cards.gif_url), ''), EXCLUDED.gif_url)`,
      [
        card.id,
        card.word,
        card.phonetic || '',
        card.partOfSpeech || '',
        card.cefrLevel || 'B2',
        JSON.stringify(Array.isArray(card.synonyms) ? card.synonyms.slice(0, 4) : []),
        card.meaningTr || '',
        card.definitionEn || '',
        card.exampleEn || '',
        card.exampleTr || '',
        JSON.stringify(Array.isArray(card.quizOptions) ? card.quizOptions : []),
        Number.isInteger(card.correctIndex) ? card.correctIndex : 0,
        card.gifUrl || null,
        card.gifQuery || null,
        card.targetLang || 'en',
        card.nativeLang || 'tr',
        card.romanization || null,
        Array.isArray(card.examTags) ? card.examTags : [],
        card.nuanceNative || null,
      ]
    );
  }

  console.log(`[db:seed] Upserted ${staticCards.length} vocabulary cards.`);
  return staticCards.length;
}

async function main() {
  if (process.env.NEXT_PHASE === 'phase-production-build') {
    console.log('[db:seed] Skipping seed during Next.js production build phase.');
    return;
  }

  loadEnvFiles();

  const databaseUrl = String(process.env.DATABASE_URL || '').trim();
  if (!databaseUrl) {
    throw new Error('DATABASE_URL environment variable is not configured. Set DATABASE_URL to seed.');
  }

  const pool = new Pool({
    connectionString: databaseUrl,
    ssl: resolveSslConfig(databaseUrl),
    max: 2,
    idleTimeoutMillis: 15_000,
    connectionTimeoutMillis: 10_000,
    allowExitOnIdle: true,
  });

  try {
    await seedSchedulerState(pool);
    await seedFacts(pool);
    await seedVocabulary(pool);
    console.log('[db:seed] Completed successfully.');
  } finally {
    await pool.end();
  }
}

main().catch((err) => {
  console.error('[db:seed] Fatal:', err instanceof Error ? err.message : err);
  process.exit(1);
});
