import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { Pool, PoolClient, QueryResult, QueryResultRow } from 'pg';
import { getVocabularyFacts } from '@/data/vocabularyFacts';
import type { FactCard } from '@/types/fact';
import { enrichFactWithGuessChallenge, getFactPrimarySlug } from '@/utils/factsData';
import { getAllFacts } from '@/utils/factsServerData';

/** Stable Postgres advisory-lock key for release-phase schema/seed migrations. */
export const SCHEMA_MIGRATION_LOCK_KEY = 87201401;

export const DEFAULT_MIGRATION_LOCK_TIMEOUT_MS = 30_000;
export const DEFAULT_MIGRATION_STATEMENT_TIMEOUT_MS = 120_000;

export interface QueryExecutor {
  query<R extends QueryResultRow = QueryResultRow>(
    text: string,
    values?: unknown[]
  ): Promise<QueryResult<R>>;
}

export interface MigrationRunOptions {
  migrationsDir?: string;
  lockTimeoutMs?: number;
  statementTimeoutMs?: number;
  skipSeed?: boolean;
}

export interface MigrationRunResult {
  appliedVersions: string[];
  skippedVersions: string[];
  factsSeeded: boolean;
  vocabularySeeded: boolean;
}

export interface SchemaReadinessResult {
  ready: boolean;
  hasMigrationsTable: boolean;
  appliedCount: number;
  pendingVersions: string[];
}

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
] as const;

export function parsePositiveTimeoutMs(
  rawValue: string | undefined,
  fallbackMs: number,
  minMs = 1_000,
  maxMs = 300_000
): number {
  if (!rawValue) return fallbackMs;
  const parsed = Number.parseInt(rawValue.trim(), 10);
  if (!Number.isFinite(parsed) || parsed <= 0) return fallbackMs;
  return Math.min(maxMs, Math.max(minMs, parsed));
}

export function resolveMigrationLockTimeoutMs(overrideMs?: number): number {
  if (typeof overrideMs === 'number' && Number.isFinite(overrideMs) && overrideMs > 0) {
    return Math.min(300_000, Math.max(1_000, Math.floor(overrideMs)));
  }
  return parsePositiveTimeoutMs(
    process.env.DB_MIGRATION_LOCK_TIMEOUT_MS,
    DEFAULT_MIGRATION_LOCK_TIMEOUT_MS,
    1_000,
    120_000
  );
}

export function resolveMigrationStatementTimeoutMs(overrideMs?: number): number {
  if (typeof overrideMs === 'number' && Number.isFinite(overrideMs) && overrideMs > 0) {
    return Math.min(600_000, Math.max(5_000, Math.floor(overrideMs)));
  }
  return parsePositiveTimeoutMs(
    process.env.DB_MIGRATION_STATEMENT_TIMEOUT_MS,
    DEFAULT_MIGRATION_STATEMENT_TIMEOUT_MS,
    5_000,
    600_000
  );
}

export function listMigrationFiles(migrationsDir?: string): string[] {
  const dir = migrationsDir ?? path.join(process.cwd(), 'migrations');
  if (!fs.existsSync(/*turbopackIgnore: true*/ dir)) {
    return [];
  }
  return fs
    .readdirSync(/*turbopackIgnore: true*/ dir)
    .filter((entry) => entry.endsWith('.sql'))
    .sort((a, b) => a.localeCompare(b, 'en'));
}

function readFactJsonArraySafe(filePath: string): FactCard[] {
  try {
    if (!fs.existsSync(filePath)) return [];
    const raw = fs.readFileSync(filePath, 'utf8').trim();
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is FactCard =>
        Boolean(item) &&
        typeof item === 'object' &&
        typeof (item as FactCard).id === 'string' &&
        Boolean((item as FactCard).tr) &&
        Boolean((item as FactCard).en)
    );
  } catch (err) {
    console.warn('[lib/dbMigrations] Failed to read seed facts from %s:', filePath, err);
    return [];
  }
}

export interface SeedFactsCache {
  facts: FactCard[];
  byKey: ReadonlyMap<string, FactCard>;
  byId: ReadonlyMap<string, FactCard>;
}

declare global {
  var __scrollySeedFactsCache: SeedFactsCache | undefined;
}

export function getSeedFactsCache(): SeedFactsCache {
  if (globalThis.__scrollySeedFactsCache) {
    return globalThis.__scrollySeedFactsCache;
  }

  const cwd = process.cwd();
  const shardCards: FactCard[] = [];

  for (const shardFile of FACT_SHARD_FILES) {
    const publicPath = path.join(cwd, 'public', 'data', 'facts', shardFile);
    const items = readFactJsonArraySafe(publicPath);
    if (items.length > 0) {
      shardCards.push(...items);
    }
  }

  const baseFacts = shardCards.length > 0 ? shardCards : getAllFacts();
  const generatedPath = path.join(cwd, 'data', 'factsGenerated.json');
  const generatedFacts = readFactJsonArraySafe(generatedPath);

  const merged: FactCard[] = [];
  const seenKeys = new Set<string>();
  const byKey = new Map<string, FactCard>();
  const byId = new Map<string, FactCard>();

  for (const rawCard of [...baseFacts, ...generatedFacts]) {
    const enriched = enrichFactWithGuessChallenge(rawCard);
    const primarySlug = getFactPrimarySlug(enriched);
    const keys = [
      enriched.id,
      primarySlug,
      enriched.slug,
      enriched.tr?.slug,
      enriched.en?.slug,
    ].filter((k): k is string => typeof k === 'string' && k.trim().length > 0);

    if (keys.some((k) => seenKeys.has(k))) continue;
    keys.forEach((k) => seenKeys.add(k));

    const normalized: FactCard = {
      ...enriched,
      slug: primarySlug,
      sketchType: enriched.sketchType || enriched.id,
    };
    merged.push(normalized);

    if (normalized.en?.slug && !byKey.has(normalized.en.slug)) {
      byKey.set(normalized.en.slug, normalized);
    }
    if (normalized.tr?.slug && !byKey.has(normalized.tr.slug)) {
      byKey.set(normalized.tr.slug, normalized);
    }
    if (normalized.id && !byKey.has(normalized.id)) {
      byKey.set(normalized.id, normalized);
    }
    if (normalized.id && !byId.has(normalized.id)) {
      byId.set(normalized.id, normalized);
    }
  }

  Object.freeze(merged);

  const cached: SeedFactsCache = {
    facts: merged,
    byKey,
    byId,
  };
  globalThis.__scrollySeedFactsCache = cached;
  return cached;
}

export function getSeedFactLookupMap(): ReadonlyMap<string, FactCard> {
  return getSeedFactsCache().byKey;
}

export function loadSeedFactsFromDisk(): FactCard[] {
  return getSeedFactsCache().facts;
}

async function indexExists(executor: QueryExecutor, indexName: string): Promise<boolean> {
  const res = await executor.query<{ exists: boolean }>(
    `SELECT EXISTS (
       SELECT 1 FROM pg_indexes WHERE schemaname = 'public' AND indexname = $1
     ) AS exists`,
    [indexName]
  );
  return Boolean(res.rows[0]?.exists);
}

export async function ensureFactEventsXpOnceIndex(executor: QueryExecutor): Promise<void> {
  if (await indexExists(executor, 'idx_fact_events_xp_once')) return;

  await executor.query(`
    DELETE FROM fact_events a
    USING fact_events b
    WHERE a.ctid > b.ctid
      AND a.device_id = b.device_id
      AND a.fact_slug = b.fact_slug
      AND a.event_type = b.event_type;
  `);

  await executor.query(`
    CREATE UNIQUE INDEX IF NOT EXISTS idx_fact_events_xp_once
      ON fact_events (device_id, fact_slug, event_type)
      WHERE event_type IN ('quick_guess', 'detail_open', 'share', 'card_dwell', 'duel')
        AND device_id IS NOT NULL
        AND TRIM(device_id) <> ''
        AND fact_slug IS NOT NULL
        AND TRIM(fact_slug) <> '';
  `);
}

export async function ensureQuizSubmissionsDailyOnceIndex(executor: QueryExecutor): Promise<void> {
  if (await indexExists(executor, 'idx_quiz_submissions_daily_once')) return;

  await executor.query(`
    DELETE FROM quiz_submissions a
    USING quiz_submissions b
    WHERE a.ctid > b.ctid
      AND a.device_id = b.device_id
      AND a.mode = b.mode
      AND a.quiz_date = b.quiz_date
      AND a.mode = 'daily';
  `);

  await executor.query(`
    CREATE UNIQUE INDEX IF NOT EXISTS idx_quiz_submissions_daily_once
      ON quiz_submissions (device_id, mode, quiz_date)
      WHERE mode = 'daily' AND quiz_date IS NOT NULL AND TRIM(quiz_date) <> '';
  `);
}

export async function recoverStaleSchedulerLocks(executor: QueryExecutor): Promise<void> {
  await executor.query(`
    UPDATE scheduler_state
    SET
      is_generating_cards = CASE
        WHEN is_generating_cards = TRUE
          AND (card_lock_started_at IS NULL OR card_lock_started_at <= NOW() - INTERVAL '30 minutes')
        THEN FALSE
        ELSE is_generating_cards
      END,
      card_lock_started_at = CASE
        WHEN is_generating_cards = TRUE
          AND (card_lock_started_at IS NULL OR card_lock_started_at <= NOW() - INTERVAL '30 minutes')
        THEN NULL
        ELSE card_lock_started_at
      END,
      is_matching_gifs = CASE
        WHEN is_matching_gifs = TRUE
          AND (gif_lock_started_at IS NULL OR gif_lock_started_at <= NOW() - INTERVAL '10 minutes')
        THEN FALSE
        ELSE is_matching_gifs
      END,
      gif_lock_started_at = CASE
        WHEN is_matching_gifs = TRUE
          AND (gif_lock_started_at IS NULL OR gif_lock_started_at <= NOW() - INTERVAL '10 minutes')
        THEN NULL
        ELSE gif_lock_started_at
      END,
      updated_at = NOW()
    WHERE id = 1
      AND (
        (is_generating_cards = TRUE AND (card_lock_started_at IS NULL OR card_lock_started_at <= NOW() - INTERVAL '30 minutes'))
        OR (is_matching_gifs = TRUE AND (gif_lock_started_at IS NULL OR gif_lock_started_at <= NOW() - INTERVAL '10 minutes'))
      );
  `);
}

export async function seedInitialFactsIfEmpty(executor: QueryExecutor): Promise<boolean> {
  const initialFacts = loadSeedFactsFromDisk();
  if (initialFacts.length === 0) return false;

  const initialSlugs = initialFacts.map((fact) => getFactPrimarySlug(fact));
  const mythSlugs = initialFacts
    .filter(
      (fact) =>
        fact.cardType === 'myth_fact' || fact.cardType === 'myth_buster' || Boolean(fact.mythFact)
    )
    .map((fact) => getFactPrimarySlug(fact));
  const timelineSlugs = initialFacts
    .filter(
      (fact) =>
        fact.cardType === 'timeline' ||
        (Array.isArray(fact.timelineEvents) && fact.timelineEvents.length >= 3)
    )
    .map((fact) => getFactPrimarySlug(fact));
  const seriesSlugs = initialFacts
    .filter((fact) => typeof fact.seriesSlug === 'string' && fact.seriesSlug.trim().length > 0)
    .map((fact) => getFactPrimarySlug(fact));
  const relatedLinkSlugs = initialFacts
    .filter((fact) => Array.isArray(fact.relatedSlugs) && fact.relatedSlugs.length > 0)
    .map((fact) => getFactPrimarySlug(fact));

  const checkRes = await executor.query<{
    total: number;
    stats_count: number;
    seeded_static_count: number;
    missing_static_fields: number;
  }>(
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
     FROM facts`,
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
    return false;
  }

  for (let idx = 0; idx < initialFacts.length; idx += 1) {
    const fact = initialFacts[idx];
    const slug = getFactPrimarySlug(fact);
    const guessTr = fact.tr.guessChallenge;
    const guessEn = fact.en.guessChallenge;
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

    await executor.query(
      `INSERT INTO facts (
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
        fact.tr.title,
        fact.en.title,
        fact.tr.factText,
        fact.en.factText,
        fact.tr.deepDiveDetail,
        fact.en.deepDiveDetail,
        guessTr?.prompt || fact.tr.quiz?.question || fact.tr.title,
        guessEn?.prompt || fact.en.quiz?.question || fact.en.title,
        guessTr?.unit || '',
        guessEn?.unit || '',
        minVal,
        maxVal,
        answerVal,
        fact.id,
        fact.visualQuery || null,
        fact.gifUrl || null,
        fact.gifQuery || fact.visualQuery || null,
        fact.tr.quiz ? JSON.stringify(fact.tr.quiz) : null,
        fact.en.quiz ? JSON.stringify(fact.en.quiz) : null,
        fact.en.sourceName || fact.sourceName || fact.en.sourceHint || '',
        fact.en.sourceUrl || fact.sourceUrl || '',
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

  return true;
}

export async function seedInitialVocabularyIfMissing(executor: QueryExecutor): Promise<boolean> {
  const staticCards = getVocabularyFacts();
  if (staticCards.length === 0) return false;

  const words = staticCards.map((c) => c.word.trim().toLowerCase()).filter(Boolean);
  const checkRes = await executor.query<{
    seeded_count: number;
    missing_v2_fields: number;
  }>(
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
     FROM vocabulary_cards`,
    [words]
  );

  const { seeded_count = 0, missing_v2_fields = 0 } = checkRes.rows[0] ?? {};
  if (seeded_count >= words.length && missing_v2_fields === 0) {
    return false;
  }

  for (const card of staticCards) {
    await executor.query(
      `INSERT INTO vocabulary_cards (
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
        card.partOfSpeech,
        card.cefrLevel || 'B2',
        JSON.stringify(Array.isArray(card.synonyms) ? card.synonyms.slice(0, 4) : []),
        card.meaningTr,
        card.definitionEn,
        card.exampleEn,
        card.exampleTr,
        JSON.stringify(card.quizOptions),
        card.correctIndex,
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

  return true;
}

export async function runDatabaseMigrations(
  pool: Pick<Pool, 'connect'>,
  options: MigrationRunOptions = {}
): Promise<MigrationRunResult> {
  const migrationsDir = options.migrationsDir ?? path.join(process.cwd(), 'migrations');
  const lockTimeoutMs = resolveMigrationLockTimeoutMs(options.lockTimeoutMs);
  const statementTimeoutMs = resolveMigrationStatementTimeoutMs(options.statementTimeoutMs);

  const migrationFiles = listMigrationFiles(migrationsDir);
  const client: PoolClient = await pool.connect();
  let lockAcquired = false;

  try {
    await client.query(`SELECT set_config('lock_timeout', $1, false)`, [`${lockTimeoutMs}ms`]);
    await client.query(`SELECT set_config('statement_timeout', $1, false)`, [
      `${statementTimeoutMs}ms`,
    ]);

    await client.query('SELECT pg_advisory_lock($1)', [SCHEMA_MIGRATION_LOCK_KEY]);
    lockAcquired = true;

    await client.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        version TEXT PRIMARY KEY,
        checksum TEXT NOT NULL DEFAULT '',
        applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);

    const appliedRes = await client.query<{ version: string }>(
      `SELECT version FROM schema_migrations ORDER BY version ASC`
    );
    const appliedSet = new Set(appliedRes.rows.map((row) => row.version));

    const appliedVersions: string[] = [];
    const skippedVersions: string[] = [];

    for (const fileName of migrationFiles) {
      if (appliedSet.has(fileName)) {
        skippedVersions.push(fileName);
        continue;
      }

      const fullPath = path.join(/*turbopackIgnore: true*/ migrationsDir, fileName);
      const sql = fs.readFileSync(/*turbopackIgnore: true*/ fullPath, 'utf8');
      const checksum = crypto.createHash('sha256').update(sql).digest('hex');

      await client.query('BEGIN');
      try {
        await client.query(sql);
        await client.query(
          `INSERT INTO schema_migrations (version, checksum)
           VALUES ($1, $2)
           ON CONFLICT (version) DO NOTHING`,
          [fileName, checksum]
        );
        await client.query('COMMIT');
        appliedVersions.push(fileName);
      } catch (err) {
        await client.query('ROLLBACK').catch(() => {});
        throw new Error(
          `Migration ${fileName} failed: ${err instanceof Error ? err.message : String(err)}`,
          { cause: err }
        );
      }
    }

    await ensureFactEventsXpOnceIndex(client);
    await ensureQuizSubmissionsDailyOnceIndex(client);
    await recoverStaleSchedulerLocks(client);

    const factsSeeded = options.skipSeed ? false : await seedInitialFactsIfEmpty(client);
    const vocabularySeeded = options.skipSeed
      ? false
      : await seedInitialVocabularyIfMissing(client);

    return {
      appliedVersions,
      skippedVersions,
      factsSeeded,
      vocabularySeeded,
    };
  } finally {
    if (lockAcquired) {
      await client
        .query('SELECT pg_advisory_unlock($1)', [SCHEMA_MIGRATION_LOCK_KEY])
        .catch(() => {});
    }
    client.release();
  }
}

/**
 * Fast, read-only schema readiness check for web dynos.
 * Executes zero DDL and acquires zero advisory locks.
 */
export async function checkSchemaReadiness(
  executor: QueryExecutor,
  options: { migrationsDir?: string } = {}
): Promise<SchemaReadinessResult> {
  const migrationsDir = options.migrationsDir ?? path.join(process.cwd(), 'migrations');
  const expectedFiles = listMigrationFiles(migrationsDir);

  const probeRes = await executor.query<{
    has_migrations_table: boolean;
    has_facts: boolean;
    has_profiles: boolean;
    has_vocabulary_cards: boolean;
    has_scheduler_state: boolean;
    has_stories: boolean;
  }>(`
    SELECT
      to_regclass('public.schema_migrations') IS NOT NULL AS has_migrations_table,
      to_regclass('public.facts') IS NOT NULL AS has_facts,
      to_regclass('public.profiles') IS NOT NULL AS has_profiles,
      to_regclass('public.vocabulary_cards') IS NOT NULL AS has_vocabulary_cards,
      to_regclass('public.scheduler_state') IS NOT NULL AS has_scheduler_state,
      to_regclass('public.stories') IS NOT NULL AS has_stories
  `);

  const row = probeRes.rows[0];
  const coreTablesReady = Boolean(
    row?.has_facts &&
      row?.has_profiles &&
      row?.has_vocabulary_cards &&
      row?.has_scheduler_state &&
      row?.has_stories
  );

  if (!coreTablesReady) {
    throw new Error(
      'Database schema is not initialized. Run "npm run db:migrate" (or set DB_AUTO_MIGRATE_ON_BOOT=1 in local development).'
    );
  }

  if (!row?.has_migrations_table) {
    console.warn(
      '[lib/db] schema_migrations table not found, but core tables exist. Run "npm run db:migrate" to record tracked migrations.'
    );
    return {
      ready: true,
      hasMigrationsTable: false,
      appliedCount: 0,
      pendingVersions: expectedFiles,
    };
  }

  const appliedRes = await executor.query<{ version: string }>(
    `SELECT version FROM schema_migrations`
  );
  const appliedSet = new Set(appliedRes.rows.map((item) => item.version));
  const pendingVersions = expectedFiles.filter((file) => !appliedSet.has(file));

  if (pendingVersions.length > 0) {
    throw new Error(
      `Database schema has pending migrations (${pendingVersions.join(', ')}). Run "npm run db:migrate".`
    );
  }

  return {
    ready: true,
    hasMigrationsTable: true,
    appliedCount: appliedSet.size,
    pendingVersions: [],
  };
}
