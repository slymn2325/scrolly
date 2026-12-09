import fs from 'node:fs';
import path from 'node:path';
import { Pool } from 'pg';
import { getVocabularyFacts } from '@/data/vocabularyFacts';
import type { FactCard } from '@/types/fact';
import { enrichFactWithGuessChallenge, getFactPrimarySlug } from '@/utils/factsData';
import { getAllFacts } from '@/utils/factsServerData';

export interface SeedFactsCache {
  facts: FactCard[];
  byKey: ReadonlyMap<string, FactCard>;
  byId: ReadonlyMap<string, FactCard>;
}

declare global {
  var __scrollyPgPool: Pool | undefined;
  var __scrollySchemaReadyPromise: Promise<void> | undefined;
  var __scrollySeedFactsCache: SeedFactsCache | undefined;
}

export async function closePool(): Promise<void> {
  if (globalThis.__scrollyPgPool) {
    const pool = globalThis.__scrollyPgPool;
    globalThis.__scrollyPgPool = undefined;
    globalThis.__scrollySchemaReadyPromise = undefined;
    await pool.end().catch(() => {});
  }
}

export function invalidateFactsSnapshotCache(): void {
  const cache = (globalThis as { __scrollyFactsSnapshotCache?: { invalidate?: () => void } })
    .__scrollyFactsSnapshotCache;
  cache?.invalidate?.();
}

export function invalidateVocabularySnapshotCache(): void {
  const cache = (globalThis as { __scrollyVocabularySnapshotCache?: { invalidate?: () => void } })
    .__scrollyVocabularySnapshotCache;
  cache?.invalidate?.();
}

export function invalidateFeedSnapshotCaches(): void {
  invalidateFactsSnapshotCache();
  invalidateVocabularySnapshotCache();
}

/** Stable Postgres advisory-lock key for one-time schema/index migrations (not per-request). */
const SCHEMA_MIGRATION_LOCK_KEY = 87201401;

async function indexExists(pool: Pool, indexName: string): Promise<boolean> {
  const res = await pool.query<{ exists: boolean }>(
    `SELECT EXISTS (
       SELECT 1 FROM pg_indexes WHERE schemaname = 'public' AND indexname = $1
     ) AS exists`,
    [indexName]
  );
  return Boolean(res.rows[0]?.exists);
}

async function ensureFactEventsXpOnceIndex(pool: Pool): Promise<void> {
  if (await indexExists(pool, 'idx_fact_events_xp_once')) return;

  // Deduplicate before unique index — duplicates previously aborted CREATE and
  // reset __scrollySchemaReadyPromise, re-locking Heroku on every request.
  await pool.query(`
    DELETE FROM fact_events a
    USING fact_events b
    WHERE a.ctid > b.ctid
      AND a.device_id = b.device_id
      AND a.fact_slug = b.fact_slug
      AND a.event_type = b.event_type;
  `);

  await pool.query(`
    CREATE UNIQUE INDEX IF NOT EXISTS idx_fact_events_xp_once
      ON fact_events (device_id, fact_slug, event_type)
      WHERE event_type IN ('quick_guess', 'detail_open', 'share', 'card_dwell', 'duel')
        AND device_id IS NOT NULL
        AND TRIM(device_id) <> ''
        AND fact_slug IS NOT NULL
        AND TRIM(fact_slug) <> '';
  `);
}

async function ensureQuizSubmissionsDailyOnceIndex(pool: Pool): Promise<void> {
  if (await indexExists(pool, 'idx_quiz_submissions_daily_once')) return;

  await pool.query(`
    DELETE FROM quiz_submissions a
    USING quiz_submissions b
    WHERE a.ctid > b.ctid
      AND a.device_id = b.device_id
      AND a.mode = b.mode
      AND a.quiz_date = b.quiz_date
      AND a.mode = 'daily';
  `);

  await pool.query(`
    CREATE UNIQUE INDEX IF NOT EXISTS idx_quiz_submissions_daily_once
      ON quiz_submissions (device_id, mode, quiz_date)
      WHERE mode = 'daily' AND quiz_date IS NOT NULL AND TRIM(quiz_date) <> '';
  `);
}

export function hasDatabaseUrl(): boolean {
  return Boolean(process.env.DATABASE_URL && process.env.DATABASE_URL.trim().length > 0);
}

export function resolveSslConfig(connectionString: string) {
  if (process.env.DATABASE_CA_CERT) {
    return { rejectUnauthorized: true, ca: process.env.DATABASE_CA_CERT };
  }
  const lower = connectionString.toLowerCase();
  const isLocalHost =
    lower.includes('@localhost:') ||
    lower.includes('@localhost/') ||
    lower.includes('@127.0.0.1:') ||
    lower.includes('@127.0.0.1/');
  if (lower.includes('sslmode=disable') || (isLocalHost && !lower.includes('sslmode=require'))) {
    return false;
  }
  return { rejectUnauthorized: false };
}

export function getPool(): Pool {
  if (!hasDatabaseUrl()) {
    throw new Error('DATABASE_URL environment variable is not configured.');
  }

  if (!globalThis.__scrollyPgPool) {
    const connectionString = process.env.DATABASE_URL!.trim();
    const isBuildPhase = process.env.NEXT_PHASE === 'phase-production-build';
    const pool = new Pool({
      connectionString,
      ssl: resolveSslConfig(connectionString),
      max: isBuildPhase ? 2 : 6,
      idleTimeoutMillis: 15_000,
      connectionTimeoutMillis: 10_000,
      allowExitOnIdle: true,
    });
    pool.on('error', (err) => {
      console.error('[lib/db] Unexpected pg pool error:', err);
    });
    globalThis.__scrollyPgPool = pool;
  }

  return globalThis.__scrollyPgPool;
}

export const FACT_SHARD_FILES = [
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
    console.warn('[lib/db] Failed to read seed facts from %s:', filePath, err);
    return [];
  }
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

export async function seedInitialFactsIfEmpty(pool: Pool): Promise<void> {
  const initialFacts = loadSeedFactsFromDisk();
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

  const checkRes = await pool.query<{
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
    return;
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

    await pool.query(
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
}

export async function ensureSchema(): Promise<void> {
  if (!hasDatabaseUrl()) return;

  if (!globalThis.__scrollySchemaReadyPromise) {
    globalThis.__scrollySchemaReadyPromise = (async () => {
      const pool = getPool();

      // One migration lock across dynos — never re-run heavy unique-index builds on
      // fetchFacts / profile / events / scheduler once indexes exist.
      const lockClient = await pool.connect();
      let lockAcquired = false;
      try {
        await lockClient.query('SELECT pg_advisory_lock($1)', [SCHEMA_MIGRATION_LOCK_KEY]);
        lockAcquired = true;

      await pool.query(`
        CREATE TABLE IF NOT EXISTS ui_translations (
          lang TEXT PRIMARY KEY,
          strings JSONB NOT NULL,
          updated_at TIMESTAMPTZ DEFAULT NOW()
        );
      `);

      await pool.query(`
        CREATE TABLE IF NOT EXISTS facts (
          id SERIAL PRIMARY KEY,
          slug TEXT UNIQUE NOT NULL,
          category TEXT NOT NULL,
          title_tr TEXT,
          title_en TEXT,
          summary_tr TEXT,
          summary_en TEXT,
          detail_tr TEXT,
          detail_en TEXT,
          question_tr TEXT,
          question_en TEXT,
          unit_tr TEXT,
          unit_en TEXT,
          min_val NUMERIC,
          max_val NUMERIC,
          answer_val NUMERIC,
          sketch_type TEXT,
          visual_query TEXT,
          gif_url TEXT,
          gif_query TEXT,
          quiz_tr JSONB,
          quiz_en JSONB,
          source_name TEXT,
          source_url TEXT,
          likes_count INT DEFAULT 0,
          created_at TIMESTAMPTZ DEFAULT NOW()
        );
      `);

      await pool.query(`ALTER TABLE facts ADD COLUMN IF NOT EXISTS visual_query TEXT;`);
      await pool.query(
        `ALTER TABLE facts ADD COLUMN IF NOT EXISTS gif_url TEXT, ADD COLUMN IF NOT EXISTS gif_query TEXT;`
      );
      await pool.query(`ALTER TABLE facts ADD COLUMN IF NOT EXISTS quiz_tr JSONB;`);
      await pool.query(`ALTER TABLE facts ADD COLUMN IF NOT EXISTS quiz_en JSONB;`);
      await pool.query(`ALTER TABLE facts ADD COLUMN IF NOT EXISTS media_type TEXT DEFAULT 'gif';`);
      await pool.query(`ALTER TABLE facts ADD COLUMN IF NOT EXISTS media_source TEXT;`);
      await pool.query(`ALTER TABLE facts ADD COLUMN IF NOT EXISTS media_credit TEXT;`);
      await pool.query(`ALTER TABLE facts ADD COLUMN IF NOT EXISTS poster_url TEXT;`);
      await pool.query(`ALTER TABLE facts ADD COLUMN IF NOT EXISTS translations JSONB NOT NULL DEFAULT '{}'::jsonb;`);
      await pool.query(`ALTER TABLE facts ADD COLUMN IF NOT EXISTS card_type TEXT NOT NULL DEFAULT 'fact';`);
      await pool.query(`ALTER TABLE facts ADD COLUMN IF NOT EXISTS verification_status TEXT NOT NULL DEFAULT 'verified';`);
      await pool.query(`ALTER TABLE facts ADD COLUMN IF NOT EXISTS related_slugs TEXT[] DEFAULT '{}'::text[];`);
      await pool.query(`ALTER TABLE facts ADD COLUMN IF NOT EXISTS media_alternatives JSONB DEFAULT '[]'::jsonb;`);
      await pool.query(`ALTER TABLE facts ADD COLUMN IF NOT EXISTS visual_intent_queries JSONB DEFAULT '{}'::jsonb;`);
      await pool.query(`ALTER TABLE facts ADD COLUMN IF NOT EXISTS guess_histogram JSONB DEFAULT '{}'::jsonb;`);
      await pool.query(`ALTER TABLE facts ADD COLUMN IF NOT EXISTS myth_fact_payload JSONB;`);
      await pool.query(`ALTER TABLE facts ADD COLUMN IF NOT EXISTS timeline_payload JSONB;`);
      await pool.query(`ALTER TABLE facts ADD COLUMN IF NOT EXISTS series_slug TEXT;`);

      await pool.query(`
        CREATE TABLE IF NOT EXISTS fact_guess_buckets (
          fact_slug TEXT NOT NULL,
          bucket_index INT NOT NULL,
          bucket_min NUMERIC,
          bucket_max NUMERIC,
          count INT NOT NULL DEFAULT 0,
          updated_at TIMESTAMPTZ DEFAULT NOW(),
          PRIMARY KEY (fact_slug, bucket_index)
        );
      `);

      await pool.query(`
        CREATE TABLE IF NOT EXISTS fact_events (
          id BIGSERIAL PRIMARY KEY,
          device_id TEXT NOT NULL,
          user_id TEXT,
          fact_slug TEXT NOT NULL,
          category TEXT NOT NULL,
          event_type TEXT NOT NULL,
          meta JSONB DEFAULT '{}'::jsonb,
          created_at TIMESTAMPTZ DEFAULT NOW()
        );
      `);

      await pool.query(`ALTER TABLE fact_events ADD COLUMN IF NOT EXISTS user_id TEXT;`);

      await pool.query(`
        CREATE INDEX IF NOT EXISTS idx_fact_events_user_id
          ON fact_events (user_id, created_at DESC)
          WHERE user_id IS NOT NULL;
      `);

      await pool.query(`
        CREATE INDEX IF NOT EXISTS idx_fact_events_slug_type
          ON fact_events (fact_slug, event_type);
      `);

      await pool.query(`
        CREATE INDEX IF NOT EXISTS idx_fact_events_device
          ON fact_events (device_id, created_at DESC);
      `);

      await pool.query(`
        CREATE INDEX IF NOT EXISTS idx_fact_events_device_slug_type
          ON fact_events (device_id, fact_slug, event_type);
      `);

      await pool.query(`
        CREATE TABLE IF NOT EXISTS growth_events (
          id BIGSERIAL PRIMARY KEY,
          device_id TEXT NOT NULL,
          user_id TEXT,
          event_slug TEXT NOT NULL,
          category TEXT NOT NULL DEFAULT 'general',
          event_type TEXT NOT NULL,
          meta JSONB DEFAULT '{}'::jsonb,
          acquisition_source TEXT,
          acquisition_medium TEXT,
          acquisition_campaign TEXT,
          created_at TIMESTAMPTZ DEFAULT NOW()
        );
      `);

      await pool.query(`
        CREATE INDEX IF NOT EXISTS idx_growth_events_created_type
          ON growth_events (created_at DESC, event_type);
      `);

      await pool.query(`
        CREATE INDEX IF NOT EXISTS idx_growth_events_device_slug_type
          ON growth_events (device_id, event_slug, event_type);
      `);

      await pool.query(`
        CREATE INDEX IF NOT EXISTS idx_growth_events_user_id
          ON growth_events (user_id, created_at DESC)
          WHERE user_id IS NOT NULL;
      `);

      await pool.query(`
        CREATE TABLE IF NOT EXISTS users (
          id TEXT PRIMARY KEY,
          email TEXT UNIQUE NOT NULL,
          plan TEXT NOT NULL DEFAULT 'starter',
          nickname TEXT DEFAULT '',
          xp INT DEFAULT 0,
          weekly_xp INT DEFAULT 0,
          daily_best_score INT DEFAULT 0,
          last_daily_quiz_date TEXT DEFAULT '',
          streak INT DEFAULT 0,
          last_visit_date TEXT DEFAULT '',
          last_active_date DATE,
          seen_ids JSONB DEFAULT '[]'::jsonb,
          favorite_ids JSONB DEFAULT '[]'::jsonb,
          liked_ids JSONB DEFAULT '[]'::jsonb,
          vocab_notebook JSONB DEFAULT '[]'::jsonb,
          category_weights JSONB DEFAULT '{}'::jsonb,
          category_accuracy JSONB DEFAULT '{}'::jsonb,
          badges JSONB DEFAULT '[]'::jsonb,
          linked_device_ids JSONB DEFAULT '[]'::jsonb,
          acquisition_source TEXT,
          acquisition_medium TEXT,
          acquisition_campaign TEXT,
          acquisition_ref TEXT,
          landing_path TEXT,
          referrer_host TEXT,
          first_touch_attribution JSONB,
          created_at TIMESTAMPTZ DEFAULT NOW(),
          updated_at TIMESTAMPTZ DEFAULT NOW()
        );
      `);

      await pool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS plan TEXT NOT NULL DEFAULT 'starter';`);
      await pool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS nickname TEXT DEFAULT '';`);
      await pool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS xp INT DEFAULT 0;`);
      await pool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS weekly_xp INT DEFAULT 0;`);
      await pool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS daily_best_score INT DEFAULT 0;`);
      await pool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS last_daily_quiz_date TEXT DEFAULT '';`);
      await pool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS streak INT DEFAULT 0;`);
      await pool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS last_visit_date TEXT DEFAULT '';`);
      await pool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS last_active_date DATE;`);
      await pool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS seen_ids JSONB DEFAULT '[]'::jsonb;`);
      await pool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS favorite_ids JSONB DEFAULT '[]'::jsonb;`);
      await pool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS liked_ids JSONB DEFAULT '[]'::jsonb;`);
      await pool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS vocab_notebook JSONB DEFAULT '[]'::jsonb;`);
      await pool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS category_weights JSONB DEFAULT '{}'::jsonb;`);
      await pool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS category_accuracy JSONB DEFAULT '{}'::jsonb;`);
      await pool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS badges JSONB DEFAULT '[]'::jsonb;`);
      await pool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS linked_device_ids JSONB DEFAULT '[]'::jsonb;`);
      await pool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ DEFAULT NOW();`);
      await pool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT NOW();`);
      await pool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS canonical_email TEXT;`);
      await pool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS guest_merged_at TIMESTAMPTZ;`);
      await pool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS acquisition_source TEXT;`);
      await pool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS acquisition_medium TEXT;`);
      await pool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS acquisition_campaign TEXT;`);
      await pool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS acquisition_ref TEXT;`);
      await pool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS landing_path TEXT;`);
      await pool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS referrer_host TEXT;`);
      await pool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS first_touch_attribution JSONB;`);
      await pool.query(`
        CREATE INDEX IF NOT EXISTS idx_users_created_source
          ON users (created_at DESC, acquisition_source);
      `);
      await pool.query(`
        UPDATE users
        SET canonical_email = LOWER(TRIM(email))
        WHERE canonical_email IS NULL OR TRIM(canonical_email) = '';
      `);
      await pool.query(`
        CREATE UNIQUE INDEX IF NOT EXISTS idx_users_canonical_email
          ON users (canonical_email)
          WHERE canonical_email IS NOT NULL AND TRIM(canonical_email) <> '';
      `);

      await pool.query(`
        CREATE TABLE IF NOT EXISTS user_sessions (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          token_hash TEXT UNIQUE NOT NULL,
          expires_at TIMESTAMPTZ NOT NULL,
          last_seen_at TIMESTAMPTZ DEFAULT NOW(),
          created_at TIMESTAMPTZ DEFAULT NOW(),
          pending_merge_guest_id TEXT,
          pending_merge_meta JSONB
        );
      `);

      await pool.query(`ALTER TABLE user_sessions ADD COLUMN IF NOT EXISTS pending_merge_guest_id TEXT;`);
      await pool.query(`ALTER TABLE user_sessions ADD COLUMN IF NOT EXISTS pending_merge_meta JSONB;`);

      await pool.query(`
        CREATE INDEX IF NOT EXISTS idx_user_sessions_token_hash
          ON user_sessions (token_hash);
      `);

      await pool.query(`
        CREATE INDEX IF NOT EXISTS idx_user_sessions_user_id
          ON user_sessions (user_id);
      `);

      await pool.query(`
        CREATE TABLE IF NOT EXISTS guest_merges (
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          guest_device_id TEXT NOT NULL,
          mode TEXT NOT NULL,
          completed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          PRIMARY KEY (user_id, guest_device_id)
        );
      `);

      await pool.query(`
        CREATE TABLE IF NOT EXISTS auth_otps (
          id TEXT PRIMARY KEY,
          email TEXT NOT NULL,
          canonical_email TEXT,
          code_hash TEXT NOT NULL,
          expires_at TIMESTAMPTZ NOT NULL,
          attempts INT NOT NULL DEFAULT 0,
          consumed_at TIMESTAMPTZ,
          ip_hash TEXT NOT NULL DEFAULT '',
          created_at TIMESTAMPTZ DEFAULT NOW()
        );
      `);

      await pool.query(`ALTER TABLE auth_otps ADD COLUMN IF NOT EXISTS canonical_email TEXT;`);

      await pool.query(`
        CREATE INDEX IF NOT EXISTS idx_auth_otps_email_created
          ON auth_otps (email, created_at DESC);
      `);

      await pool.query(`
        CREATE INDEX IF NOT EXISTS idx_auth_otps_canonical_created
          ON auth_otps (canonical_email, created_at DESC);
      `);

      await pool.query(`
        CREATE INDEX IF NOT EXISTS idx_auth_otps_ip_created
          ON auth_otps (ip_hash, created_at DESC);
      `);

      await pool.query(`
        CREATE TABLE IF NOT EXISTS profiles (
          device_id TEXT PRIMARY KEY,
          user_id TEXT,
          username TEXT DEFAULT '',
          handle TEXT DEFAULT '',
          xp INT DEFAULT 0,
          weekly_xp INT DEFAULT 0,
          daily_best_score INT DEFAULT 0,
          last_daily_quiz_date TEXT DEFAULT '',
          last_visit_date TEXT DEFAULT '',
          streak INT DEFAULT 0,
          last_active_date DATE,
          seen_ids JSONB DEFAULT '[]'::jsonb,
          favorite_ids JSONB DEFAULT '[]'::jsonb,
          liked_ids JSONB DEFAULT '[]'::jsonb,
          vocab_notebook JSONB DEFAULT '[]'::jsonb,
          category_weights JSONB DEFAULT '{}'::jsonb,
          category_accuracy JSONB DEFAULT '{}'::jsonb,
          badges JSONB DEFAULT '[]'::jsonb,
          acquisition_source TEXT,
          acquisition_medium TEXT,
          acquisition_campaign TEXT,
          acquisition_ref TEXT,
          landing_path TEXT,
          referrer_host TEXT,
          first_touch_attribution JSONB,
          created_at TIMESTAMPTZ DEFAULT NOW(),
          updated_at TIMESTAMPTZ DEFAULT NOW()
        );
      `);

      await pool.query(`ALTER TABLE profiles ADD COLUMN IF NOT EXISTS user_id TEXT;`);
      await pool.query(`ALTER TABLE profiles ADD COLUMN IF NOT EXISTS handle TEXT DEFAULT '';`);
      await pool.query(`ALTER TABLE profiles ADD COLUMN IF NOT EXISTS weekly_xp INT DEFAULT 0;`);
      await pool.query(`ALTER TABLE profiles ADD COLUMN IF NOT EXISTS daily_best_score INT DEFAULT 0;`);
      await pool.query(`ALTER TABLE profiles ADD COLUMN IF NOT EXISTS last_daily_quiz_date TEXT DEFAULT '';`);
      await pool.query(`ALTER TABLE profiles ADD COLUMN IF NOT EXISTS last_visit_date TEXT DEFAULT '';`);
      await pool.query(`ALTER TABLE profiles ADD COLUMN IF NOT EXISTS seen_ids JSONB DEFAULT '[]'::jsonb;`);
      await pool.query(`ALTER TABLE profiles ADD COLUMN IF NOT EXISTS favorite_ids JSONB DEFAULT '[]'::jsonb;`);
      await pool.query(`ALTER TABLE profiles ADD COLUMN IF NOT EXISTS liked_ids JSONB DEFAULT '[]'::jsonb;`);
      await pool.query(`ALTER TABLE profiles ADD COLUMN IF NOT EXISTS vocab_notebook JSONB DEFAULT '[]'::jsonb;`);
      await pool.query(`ALTER TABLE profiles ADD COLUMN IF NOT EXISTS category_weights JSONB DEFAULT '{}'::jsonb;`);
      await pool.query(`ALTER TABLE profiles ADD COLUMN IF NOT EXISTS category_accuracy JSONB DEFAULT '{}'::jsonb;`);
      await pool.query(`ALTER TABLE profiles ADD COLUMN IF NOT EXISTS badges JSONB DEFAULT '[]'::jsonb;`);
      await pool.query(`ALTER TABLE profiles ADD COLUMN IF NOT EXISTS ui_lang TEXT;`);
      await pool.query(`ALTER TABLE profiles ADD COLUMN IF NOT EXISTS native_lang TEXT;`);
      await pool.query(`ALTER TABLE profiles ADD COLUMN IF NOT EXISTS learning_langs TEXT[] DEFAULT '{"en"}';`);
      await pool.query(`ALTER TABLE profiles ADD COLUMN IF NOT EXISTS active_target_lang TEXT DEFAULT 'en';`);
      await pool.query(`ALTER TABLE profiles ADD COLUMN IF NOT EXISTS weekly_digest_opt_in BOOLEAN DEFAULT FALSE;`);
      await pool.query(`ALTER TABLE profiles ADD COLUMN IF NOT EXISTS weekly_digest_last_sent_at TIMESTAMPTZ;`);
      await pool.query(`ALTER TABLE profiles ADD COLUMN IF NOT EXISTS acquisition_source TEXT;`);
      await pool.query(`ALTER TABLE profiles ADD COLUMN IF NOT EXISTS acquisition_medium TEXT;`);
      await pool.query(`ALTER TABLE profiles ADD COLUMN IF NOT EXISTS acquisition_campaign TEXT;`);
      await pool.query(`ALTER TABLE profiles ADD COLUMN IF NOT EXISTS acquisition_ref TEXT;`);
      await pool.query(`ALTER TABLE profiles ADD COLUMN IF NOT EXISTS landing_path TEXT;`);
      await pool.query(`ALTER TABLE profiles ADD COLUMN IF NOT EXISTS referrer_host TEXT;`);
      await pool.query(`ALTER TABLE profiles ADD COLUMN IF NOT EXISTS first_touch_attribution JSONB;`);
      await pool.query(`ALTER TABLE profiles ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ DEFAULT NOW();`);
      await pool.query(`ALTER TABLE profiles ALTER COLUMN streak SET DEFAULT 0;`);
      await pool.query(`ALTER TABLE profiles ALTER COLUMN username SET DEFAULT '';`);
      await pool.query(`
        CREATE INDEX IF NOT EXISTS idx_profiles_created_source
          ON profiles (created_at DESC, acquisition_source);
      `);

      await pool.query(`
        CREATE TABLE IF NOT EXISTS user_srs_queue (
          id BIGSERIAL PRIMARY KEY,
          device_id TEXT NOT NULL,
          item_type TEXT NOT NULL,
          item_id TEXT NOT NULL,
          ease_factor NUMERIC NOT NULL DEFAULT 2.5,
          interval_days INT NOT NULL DEFAULT 1,
          repetitions INT NOT NULL DEFAULT 0,
          next_review_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          last_reviewed_at TIMESTAMPTZ,
          created_at TIMESTAMPTZ DEFAULT NOW(),
          UNIQUE (device_id, item_type, item_id)
        );
      `);
      await pool.query(`
        CREATE INDEX IF NOT EXISTS idx_user_srs_queue_due
          ON user_srs_queue (device_id, next_review_at);
      `);

      await pool.query(`
        CREATE INDEX IF NOT EXISTS idx_facts_category
          ON facts (category);
      `);
      await pool.query(`
        CREATE INDEX IF NOT EXISTS idx_profiles_xp
          ON profiles (xp DESC);
      `);
      await pool.query(`
        CREATE INDEX IF NOT EXISTS idx_profiles_weekly_xp
          ON profiles (weekly_xp DESC);
      `);
      await pool.query(`
        CREATE INDEX IF NOT EXISTS idx_profiles_user_id
          ON profiles (user_id)
          WHERE user_id IS NOT NULL;
      `);

      await ensureFactEventsXpOnceIndex(pool);

      await pool.query(`
        CREATE TABLE IF NOT EXISTS quiz_submissions (
          id BIGSERIAL PRIMARY KEY,
          device_id TEXT NOT NULL,
          username TEXT NOT NULL,
          mode TEXT NOT NULL DEFAULT 'daily',
          score INT NOT NULL DEFAULT 0,
          correct_count INT NOT NULL DEFAULT 0,
          total_questions INT NOT NULL DEFAULT 0,
          quiz_date TEXT NOT NULL DEFAULT '',
          created_at TIMESTAMPTZ DEFAULT NOW()
        );
      `);

      await pool.query(`ALTER TABLE quiz_submissions ADD COLUMN IF NOT EXISTS device_id TEXT DEFAULT '';`);
      await pool.query(`ALTER TABLE quiz_submissions ADD COLUMN IF NOT EXISTS user_id TEXT;`);
      await pool.query(`ALTER TABLE quiz_submissions ADD COLUMN IF NOT EXISTS username TEXT DEFAULT '';`);
      await pool.query(`ALTER TABLE quiz_submissions ADD COLUMN IF NOT EXISTS mode TEXT DEFAULT 'daily';`);
      await pool.query(`ALTER TABLE quiz_submissions ADD COLUMN IF NOT EXISTS correct_count INT DEFAULT 0;`);
      await pool.query(`ALTER TABLE quiz_submissions ADD COLUMN IF NOT EXISTS total_questions INT DEFAULT 1;`);
      await pool.query(`ALTER TABLE quiz_submissions ADD COLUMN IF NOT EXISTS quiz_date TEXT DEFAULT '';`);
      await pool.query(`
        DO $$
        BEGIN
          ALTER TABLE quiz_submissions ALTER COLUMN player_id DROP NOT NULL;
        EXCEPTION
          WHEN undefined_column THEN NULL;
          WHEN others THEN NULL;
        END $$;
      `);
      await pool.query(`
        DO $$
        BEGIN
          ALTER TABLE quiz_submissions ALTER COLUMN quiz_mode DROP NOT NULL;
        EXCEPTION
          WHEN undefined_column THEN NULL;
          WHEN others THEN NULL;
        END $$;
      `);
      await pool.query(`
        DO $$
        BEGIN
          ALTER TABLE quiz_submissions ALTER COLUMN duration_sec DROP NOT NULL;
        EXCEPTION
          WHEN undefined_column THEN NULL;
          WHEN others THEN NULL;
        END $$;
      `);
      await pool.query(`
        DO $$
        BEGIN
          ALTER TABLE quiz_submissions ALTER COLUMN question_count DROP NOT NULL;
        EXCEPTION
          WHEN undefined_column THEN NULL;
          WHEN others THEN NULL;
        END $$;
      `);

      await pool.query(`
        CREATE INDEX IF NOT EXISTS idx_quiz_submissions_mode_date
          ON quiz_submissions (mode, quiz_date, score DESC);
      `);

      await ensureQuizSubmissionsDailyOnceIndex(pool);

      await pool.query(`
        CREATE TABLE IF NOT EXISTS duel_rooms (
          code TEXT PRIMARY KEY,
          mode TEXT NOT NULL DEFAULT 'duel',
          category TEXT NOT NULL DEFAULT 'all',
          question_count INT NOT NULL DEFAULT 5,
          card_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
          host_id TEXT NOT NULL,
          players JSONB NOT NULL DEFAULT '[]'::jsonb,
          kicked_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
          kicked_actor_keys JSONB NOT NULL DEFAULT '[]'::jsonb,
          status TEXT NOT NULL DEFAULT 'lobby',
          starts_at TIMESTAMPTZ,
          created_at TIMESTAMPTZ DEFAULT NOW(),
          updated_at TIMESTAMPTZ DEFAULT NOW()
        );
      `);

      await pool.query(`ALTER TABLE duel_rooms ADD COLUMN IF NOT EXISTS kicked_ids JSONB DEFAULT '[]'::jsonb;`);
      await pool.query(`ALTER TABLE duel_rooms ADD COLUMN IF NOT EXISTS kicked_actor_keys JSONB DEFAULT '[]'::jsonb;`);
      await pool.query(`ALTER TABLE duel_rooms ADD COLUMN IF NOT EXISTS starts_at TIMESTAMPTZ;`);
      await pool.query(`ALTER TABLE duel_rooms ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT NOW();`);
      await pool.query(`ALTER TABLE duel_rooms ADD COLUMN IF NOT EXISTS round_seconds INT DEFAULT 20;`);
      await pool.query(`ALTER TABLE duel_rooms ADD COLUMN IF NOT EXISTS current_round INT DEFAULT 0;`);
      await pool.query(`ALTER TABLE duel_rooms ADD COLUMN IF NOT EXISTS max_players INT DEFAULT 40;`);
      await pool.query(`ALTER TABLE duel_rooms ADD COLUMN IF NOT EXISTS answer_key JSONB NOT NULL DEFAULT '{}'::jsonb;`);
      await pool.query(`ALTER TABLE duel_rooms ADD COLUMN IF NOT EXISTS is_public BOOLEAN NOT NULL DEFAULT FALSE;`);
      await pool.query(`
        CREATE INDEX IF NOT EXISTS idx_duel_rooms_public_lobby
          ON duel_rooms (is_public, status, updated_at DESC)
          WHERE is_public = TRUE;
      `);

      await pool.query(`
        CREATE TABLE IF NOT EXISTS duel_match_history (
          id BIGSERIAL PRIMARY KEY,
          room_code TEXT NOT NULL UNIQUE,
          mode TEXT NOT NULL DEFAULT '1v1',
          category TEXT NOT NULL DEFAULT 'all',
          question_count INT NOT NULL DEFAULT 5,
          host_id TEXT NOT NULL,
          winner_id TEXT,
          winner_name TEXT,
          participants JSONB NOT NULL DEFAULT '[]'::jsonb,
          participant_ids TEXT[] NOT NULL DEFAULT '{}'::text[],
          participant_actor_keys TEXT[] NOT NULL DEFAULT '{}'::text[],
          started_at TIMESTAMPTZ,
          finished_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
      `);
      await pool.query(`
        CREATE INDEX IF NOT EXISTS idx_duel_match_history_finished_at
          ON duel_match_history (finished_at DESC);
      `);
      await pool.query(`
        CREATE INDEX IF NOT EXISTS idx_duel_match_history_participant_ids
          ON duel_match_history USING GIN (participant_ids);
      `);
      await pool.query(`
        CREATE INDEX IF NOT EXISTS idx_duel_match_history_actor_keys
          ON duel_match_history USING GIN (participant_actor_keys);
      `);

      await pool.query(`
        CREATE TABLE IF NOT EXISTS vocabulary_cards (
          id TEXT PRIMARY KEY,
          word TEXT NOT NULL,
          phonetic TEXT DEFAULT '',
          part_of_speech TEXT DEFAULT '',
          cefr_level TEXT DEFAULT 'B2',
          synonyms JSONB DEFAULT '[]'::jsonb,
          meaning_tr TEXT NOT NULL,
          definition_en TEXT NOT NULL,
          example_en TEXT NOT NULL,
          example_tr TEXT NOT NULL,
          quiz_options JSONB NOT NULL,
          correct_index INT NOT NULL DEFAULT 0,
          gif_url TEXT,
          gif_query TEXT,
          target_lang TEXT NOT NULL DEFAULT 'en',
          native_lang TEXT NOT NULL DEFAULT 'tr',
          romanization TEXT,
          exam_tags TEXT[] DEFAULT '{}'::text[],
          nuance_native TEXT,
          media_provider TEXT,
          media_mp4_url TEXT,
          media_poster_url TEXT,
          media_aspect_ratio TEXT,
          media_alternatives JSONB DEFAULT '[]'::jsonb,
          visual_intent_queries JSONB DEFAULT '{}'::jsonb,
          created_at TIMESTAMPTZ DEFAULT NOW()
        );
      `);

      await pool.query(`ALTER TABLE vocabulary_cards ADD COLUMN IF NOT EXISTS cefr_level TEXT DEFAULT 'B2';`);
      await pool.query(`ALTER TABLE vocabulary_cards ADD COLUMN IF NOT EXISTS synonyms JSONB DEFAULT '[]'::jsonb;`);
      await pool.query(`ALTER TABLE vocabulary_cards ADD COLUMN IF NOT EXISTS gif_url TEXT;`);
      await pool.query(`ALTER TABLE vocabulary_cards ADD COLUMN IF NOT EXISTS gif_query TEXT;`);
      await pool.query(`ALTER TABLE vocabulary_cards ADD COLUMN IF NOT EXISTS media_type TEXT DEFAULT 'gif';`);
      await pool.query(`ALTER TABLE vocabulary_cards ADD COLUMN IF NOT EXISTS media_source TEXT;`);
      await pool.query(`ALTER TABLE vocabulary_cards ADD COLUMN IF NOT EXISTS media_credit TEXT;`);
      await pool.query(`ALTER TABLE vocabulary_cards ADD COLUMN IF NOT EXISTS poster_url TEXT;`);
      await pool.query(`ALTER TABLE vocabulary_cards ADD COLUMN IF NOT EXISTS target_lang TEXT NOT NULL DEFAULT 'en';`);
      await pool.query(`ALTER TABLE vocabulary_cards ADD COLUMN IF NOT EXISTS native_lang TEXT NOT NULL DEFAULT 'tr';`);
      await pool.query(`ALTER TABLE vocabulary_cards ADD COLUMN IF NOT EXISTS romanization TEXT;`);
      await pool.query(`ALTER TABLE vocabulary_cards ADD COLUMN IF NOT EXISTS exam_tags TEXT[] DEFAULT '{}'::text[];`);
      await pool.query(`ALTER TABLE vocabulary_cards ADD COLUMN IF NOT EXISTS nuance_native TEXT;`);
      await pool.query(`ALTER TABLE vocabulary_cards ADD COLUMN IF NOT EXISTS media_provider TEXT;`);
      await pool.query(`ALTER TABLE vocabulary_cards ADD COLUMN IF NOT EXISTS media_mp4_url TEXT;`);
      await pool.query(`ALTER TABLE vocabulary_cards ADD COLUMN IF NOT EXISTS media_poster_url TEXT;`);
      await pool.query(`ALTER TABLE vocabulary_cards ADD COLUMN IF NOT EXISTS media_aspect_ratio TEXT;`);
      await pool.query(`ALTER TABLE vocabulary_cards ADD COLUMN IF NOT EXISTS media_alternatives JSONB DEFAULT '[]'::jsonb;`);
      await pool.query(`ALTER TABLE vocabulary_cards ADD COLUMN IF NOT EXISTS visual_intent_queries JSONB DEFAULT '{}'::jsonb;`);

      await pool.query(`
        DO $$
        DECLARE
          con_name TEXT;
          idx_name TEXT;
        BEGIN
          FOR con_name IN
            SELECT c.conname
            FROM pg_constraint c
            JOIN pg_class t ON t.oid = c.conrelid
            JOIN pg_namespace n ON n.oid = t.relnamespace
            WHERE n.nspname = 'public'
              AND t.relname = 'vocabulary_cards'
              AND c.contype = 'u'
              AND array_length(c.conkey, 1) = 1
              AND EXISTS (
                SELECT 1
                FROM pg_attribute a
                WHERE a.attrelid = t.oid
                  AND a.attnum = c.conkey[1]
                  AND a.attname = 'word'
              )
          LOOP
            EXECUTE format('ALTER TABLE public.vocabulary_cards DROP CONSTRAINT IF EXISTS %I', con_name);
          END LOOP;

          FOR idx_name IN
            SELECT i.relname
            FROM pg_index ix
            JOIN pg_class i ON i.oid = ix.indexrelid
            JOIN pg_class t ON t.oid = ix.indrelid
            JOIN pg_namespace n ON n.oid = t.relnamespace
            WHERE n.nspname = 'public'
              AND t.relname = 'vocabulary_cards'
              AND ix.indisunique = TRUE
              AND ix.indisprimary = FALSE
              AND ix.indnatts = 1
              AND EXISTS (
                SELECT 1
                FROM pg_attribute a
                WHERE a.attrelid = t.oid
                  AND a.attnum = ix.indkey[0]
                  AND a.attname = 'word'
              )
              AND NOT EXISTS (
                SELECT 1
                FROM pg_constraint c
                WHERE c.conindid = i.oid
              )
          LOOP
            EXECUTE format('DROP INDEX IF EXISTS public.%I', idx_name);
          END LOOP;
        END $$;
      `);

      await pool.query(`
        CREATE UNIQUE INDEX IF NOT EXISTS idx_vocabulary_cards_word_pair
          ON vocabulary_cards (word, target_lang, native_lang);
      `);
      await pool.query(`
        CREATE INDEX IF NOT EXISTS idx_vocabulary_cards_lang_pair_cefr
          ON vocabulary_cards (target_lang, native_lang, cefr_level, created_at DESC);
      `);

      await pool.query(`
        CREATE INDEX IF NOT EXISTS idx_vocabulary_cards_created
          ON vocabulary_cards (created_at DESC);
      `);

      await pool.query(`
        CREATE INDEX IF NOT EXISTS idx_vocabulary_cards_missing_gif
          ON vocabulary_cards (created_at DESC)
          WHERE gif_url IS NULL OR TRIM(gif_url) = '';
      `);

      await pool.query(`
        CREATE TABLE IF NOT EXISTS contact_messages (
          id BIGSERIAL PRIMARY KEY,
          name TEXT NOT NULL,
          email TEXT NOT NULL,
          subject TEXT NOT NULL,
          message TEXT NOT NULL,
          lang TEXT DEFAULT 'tr',
          created_at TIMESTAMPTZ DEFAULT NOW()
        );
      `);

      await pool.query(`
        CREATE TABLE IF NOT EXISTS fact_likes (
          id BIGSERIAL PRIMARY KEY,
          fact_slug TEXT NOT NULL,
          device_id TEXT NOT NULL,
          created_at TIMESTAMPTZ DEFAULT NOW(),
          UNIQUE (fact_slug, device_id)
        );
      `);

      await pool.query(`
        CREATE TABLE IF NOT EXISTS scheduler_state (
          id INTEGER PRIMARY KEY DEFAULT 1 CHECK (id = 1),
          last_card_generation_at TIMESTAMPTZ,
          gif_hour_window_start TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          gif_requests_in_window INTEGER NOT NULL DEFAULT 0,
          is_generating_cards BOOLEAN NOT NULL DEFAULT FALSE,
          is_matching_gifs BOOLEAN NOT NULL DEFAULT FALSE,
          card_lock_started_at TIMESTAMPTZ,
          gif_lock_started_at TIMESTAMPTZ,
          provider_state JSONB DEFAULT '{}'::jsonb,
          db_row_guard_paused BOOLEAN NOT NULL DEFAULT FALSE,
          db_row_guard_notified_at TIMESTAMPTZ,
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
      `);
      await pool.query(`ALTER TABLE scheduler_state ADD COLUMN IF NOT EXISTS provider_state JSONB DEFAULT '{}'::jsonb;`);
      await pool.query(`ALTER TABLE scheduler_state ADD COLUMN IF NOT EXISTS db_row_guard_paused BOOLEAN NOT NULL DEFAULT FALSE;`);
      await pool.query(`ALTER TABLE scheduler_state ADD COLUMN IF NOT EXISTS db_row_guard_notified_at TIMESTAMPTZ;`);

      await pool.query(`
        INSERT INTO scheduler_state (
          id,
          gif_hour_window_start,
          gif_requests_in_window,
          is_generating_cards,
          is_matching_gifs
        ) VALUES (1, NOW(), 0, FALSE, FALSE)
        ON CONFLICT (id) DO NOTHING;
      `);

      await pool.query(`
        CREATE TABLE IF NOT EXISTS challenges (
          code TEXT PRIMARY KEY,
          creator_nickname TEXT NOT NULL,
          creator_score INT NOT NULL DEFAULT 0,
          creator_correct INT NOT NULL DEFAULT 0,
          total_questions INT NOT NULL DEFAULT 5,
          question_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
          questions_snapshot JSONB NOT NULL DEFAULT '[]'::jsonb,
          category TEXT NOT NULL DEFAULT 'all',
          lang TEXT NOT NULL DEFAULT 'tr',
          created_at TIMESTAMPTZ DEFAULT NOW()
        );
      `);
      await pool.query(
        `ALTER TABLE challenges ADD COLUMN IF NOT EXISTS questions_snapshot JSONB NOT NULL DEFAULT '[]'::jsonb;`
      );
      await pool.query(`
        CREATE INDEX IF NOT EXISTS idx_challenges_created_at
          ON challenges (created_at DESC);
      `);

      await pool.query(`
        CREATE TABLE IF NOT EXISTS challenge_attempts (
          id BIGSERIAL PRIMARY KEY,
          challenge_code TEXT NOT NULL REFERENCES challenges(code) ON DELETE CASCADE,
          challenger_nickname TEXT NOT NULL,
          actor_key TEXT,
          score INT NOT NULL DEFAULT 0,
          correct_count INT NOT NULL DEFAULT 0,
          total_questions INT NOT NULL DEFAULT 5,
          elapsed_sec INT NOT NULL DEFAULT 0,
          selected_option_indices JSONB NOT NULL DEFAULT '[]'::jsonb,
          answers JSONB NOT NULL DEFAULT '[]'::jsonb,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
      `);
      await pool.query(`
        CREATE INDEX IF NOT EXISTS idx_challenge_attempts_code_score
          ON challenge_attempts (challenge_code, score DESC, elapsed_sec ASC, created_at ASC);
      `);

      await pool.query(`
        CREATE TABLE IF NOT EXISTS daily_guess_attempts (
          id BIGSERIAL PRIMARY KEY,
          guess_date TEXT NOT NULL,
          fact_id TEXT NOT NULL,
          device_id TEXT NOT NULL,
          accuracy_pct INT NOT NULL DEFAULT 0,
          created_at TIMESTAMPTZ DEFAULT NOW(),
          UNIQUE (guess_date, device_id)
        );
      `);
      await pool.query(`
        CREATE INDEX IF NOT EXISTS idx_daily_guess_date_acc
          ON daily_guess_attempts (guess_date, accuracy_pct DESC);
      `);

      await pool.query(`
        CREATE TABLE IF NOT EXISTS friend_leagues (
          code TEXT PRIMARY KEY,
          name TEXT NOT NULL,
          creator_device_id TEXT NOT NULL,
          creator_user_id TEXT,
          created_at TIMESTAMPTZ DEFAULT NOW()
        );
      `);
      await pool.query(
        `ALTER TABLE friend_leagues ADD COLUMN IF NOT EXISTS creator_user_id TEXT;`
      );
      await pool.query(`
        CREATE INDEX IF NOT EXISTS idx_friend_leagues_created_at
          ON friend_leagues (created_at DESC);
      `);

      await pool.query(`
        CREATE TABLE IF NOT EXISTS friend_league_members (
          league_code TEXT NOT NULL REFERENCES friend_leagues(code) ON DELETE CASCADE,
          device_id TEXT NOT NULL,
          user_id TEXT,
          joined_at TIMESTAMPTZ DEFAULT NOW(),
          PRIMARY KEY (league_code, device_id)
        );
      `);
      await pool.query(`
        CREATE INDEX IF NOT EXISTS idx_friend_league_members_user_id
          ON friend_league_members (user_id)
          WHERE user_id IS NOT NULL;
      `);
      await pool.query(`
        CREATE INDEX IF NOT EXISTS idx_friend_league_members_device_id
          ON friend_league_members (device_id);
      `);

      await pool.query(`
        CREATE TABLE IF NOT EXISTS stories (
          id TEXT PRIMARY KEY,
          owner_user_id TEXT,
          title TEXT NOT NULL,
          source_url TEXT,
          language TEXT NOT NULL DEFAULT 'tr' CHECK (language IN ('tr', 'en')),
          theme JSONB NOT NULL DEFAULT '{"mode":"dark","accent":"#7C3AED"}'::jsonb,
          cards JSONB NOT NULL DEFAULT '[]'::jsonb,
          is_public BOOLEAN NOT NULL DEFAULT TRUE,
          allow_embed BOOLEAN NOT NULL DEFAULT TRUE,
          allowed_embed_domains JSONB NOT NULL DEFAULT '[]'::jsonb,
          views_count INT NOT NULL DEFAULT 0,
          completions_count INT NOT NULL DEFAULT 0,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
      `);
      await pool.query(`ALTER TABLE stories ADD COLUMN IF NOT EXISTS owner_user_id TEXT;`);
      await pool.query(
        `ALTER TABLE stories ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();`
      );
      await pool.query(
        `ALTER TABLE stories ADD COLUMN IF NOT EXISTS is_public BOOLEAN NOT NULL DEFAULT TRUE;`
      );
      await pool.query(
        `ALTER TABLE stories ADD COLUMN IF NOT EXISTS allow_embed BOOLEAN NOT NULL DEFAULT TRUE;`
      );
      await pool.query(
        `ALTER TABLE stories ADD COLUMN IF NOT EXISTS allowed_embed_domains JSONB NOT NULL DEFAULT '[]'::jsonb;`
      );
      await pool.query(`ALTER TABLE stories ADD COLUMN IF NOT EXISTS cta_config JSONB DEFAULT '{}'::jsonb;`);
      await pool.query(`ALTER TABLE stories ADD COLUMN IF NOT EXISTS brand_theme JSONB DEFAULT '{}'::jsonb;`);
      await pool.query(`ALTER TABLE stories ADD COLUMN IF NOT EXISTS source_url TEXT;`);
      await pool.query(`
        CREATE INDEX IF NOT EXISTS idx_stories_created_at
          ON stories (created_at DESC);
      `);
      await pool.query(`
        CREATE INDEX IF NOT EXISTS idx_stories_owner_user_id
          ON stories (owner_user_id, created_at DESC)
          WHERE owner_user_id IS NOT NULL;
      `);
      await pool.query(`
        CREATE TABLE IF NOT EXISTS story_usage (
          bucket_key TEXT PRIMARY KEY,
          count INT NOT NULL DEFAULT 0,
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
      `);
      await pool.query(`
        CREATE TABLE IF NOT EXISTS ai_daily_usage (
          bucket_key TEXT PRIMARY KEY,
          count INT NOT NULL DEFAULT 0,
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
      `);
      await pool.query(`
        CREATE TABLE IF NOT EXISTS story_events (
          id BIGSERIAL PRIMARY KEY,
          story_id TEXT NOT NULL,
          device_id TEXT,
          slide_index INT DEFAULT 0,
          event_type TEXT NOT NULL,
          meta JSONB DEFAULT '{}'::jsonb,
          created_at TIMESTAMPTZ DEFAULT NOW()
        );
      `);
      await pool.query(`
        CREATE INDEX IF NOT EXISTS idx_story_events_story_created
          ON story_events (story_id, created_at DESC);
      `);
      await pool.query(`
        CREATE TABLE IF NOT EXISTS studio_pro_waitlist (
          id BIGSERIAL PRIMARY KEY,
          user_id TEXT,
          email TEXT NOT NULL,
          canonical_email TEXT NOT NULL,
          name TEXT DEFAULT '',
          trigger_source TEXT NOT NULL DEFAULT 'unknown',
          currency TEXT NOT NULL DEFAULT 'USD',
          country_code TEXT NOT NULL DEFAULT 'US',
          language TEXT NOT NULL DEFAULT 'tr',
          organization TEXT DEFAULT '',
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
      `);
      await pool.query(`
        CREATE INDEX IF NOT EXISTS idx_studio_pro_waitlist_canonical_email
          ON studio_pro_waitlist (canonical_email, created_at DESC);
      `);
      await pool.query(`
        CREATE INDEX IF NOT EXISTS idx_studio_pro_waitlist_created_at
          ON studio_pro_waitlist (created_at DESC);
      `);

      // Auto-recover crashed dyno locks left behind after unexpected restarts
      await pool.query(`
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

      await pool.query(`
        CREATE OR REPLACE VIEW fact_engagement_summary AS
        SELECT
          f.id,
          f.slug,
          f.category,
          f.title_tr,
          f.title_en,
          COALESCE(f.likes_count, 0) AS likes_count,
          COUNT(e.id) FILTER (WHERE e.event_type = 'detail_open')::INT AS detail_opens,
          COUNT(e.id) FILTER (WHERE e.event_type = 'quick_guess')::INT AS guess_attempts,
          COALESCE(
            ROUND(
              AVG((e.meta->>'accuracy')::NUMERIC) FILTER (
                WHERE e.event_type = 'quick_guess'
                  AND (e.meta ? 'accuracy')
                  AND (e.meta->>'accuracy') ~ '^[0-9]+(\\.[0-9]+)?$'
              ),
              2
            ),
            0
          ) AS avg_accuracy,
          COALESCE(
            ROUND(
              AVG((e.meta->>'dwell_sec')::NUMERIC) FILTER (
                WHERE e.event_type = 'card_dwell'
                  AND (e.meta ? 'dwell_sec')
                  AND (e.meta->>'dwell_sec') ~ '^[0-9]+(\\.[0-9]+)?$'
              ),
              2
            ),
            0
          ) AS avg_dwell_sec,
          COUNT(e.id) FILTER (WHERE e.event_type = 'share')::INT AS shares_count,
          f.created_at
        FROM facts f
        LEFT JOIN fact_events e ON e.fact_slug = f.slug
        GROUP BY
          f.id,
          f.slug,
          f.category,
          f.title_tr,
          f.title_en,
          f.likes_count,
          f.created_at;
      `);

      await seedInitialFactsIfEmpty(pool);
      await seedInitialVocabularyIfMissing(pool);
      } finally {
        if (lockAcquired) {
          await lockClient
            .query('SELECT pg_advisory_unlock($1)', [SCHEMA_MIGRATION_LOCK_KEY])
            .catch(() => {});
        }
        lockClient.release();
      }
    })().catch((err) => {
      globalThis.__scrollySchemaReadyPromise = undefined;
      throw err;
    });
  }

  return globalThis.__scrollySchemaReadyPromise;
}
async function seedInitialVocabularyIfMissing(pool: Pool): Promise<void> {
  const staticCards = getVocabularyFacts();
  if (staticCards.length === 0) return;

  const words = staticCards.map((c) => c.word.trim().toLowerCase()).filter(Boolean);
  const checkRes = await pool.query<{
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
    return;
  }

  for (const card of staticCards) {
    await pool.query(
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
}
