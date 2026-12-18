import fs from 'node:fs';
import path from 'node:path';
import { cache } from 'react';
import { Pool } from 'pg';
import type { Language } from '@/i18n/translations';
import { getVocabularyFacts } from '@/data/vocabularyFacts';
import { FeedSnapshotCache } from '@/lib/feedSnapshotCache';
import { getIndexableFactLanguages } from '@/lib/factMultilingual';
import { formatValueWithUnit } from '@/lib/formatUnit';
import { ENABLED_LANG_CODES, type EnabledLanguageCode } from '@/lib/languages';
import { computeSm2NextState, normalizeSrsItemType } from '@/lib/srs';
import type {
  CategoryId,
  FactCard,
  FactCardType,
  FactQuizContent,
  FactVerificationStatus,
  GuessChallenge,
  MediaAlternative,
  MythFactPayload,
  TimelineEventItem,
} from '@/types/fact';
import type { VocabPartOfSpeech, VocabularyCard } from '@/types/vocabulary';
import {
  enrichFactWithGuessChallenge,
  getFactPrimarySlug,
  interleaveFactsByCategory,
  isRetiredDuplicateFact,
} from '@/utils/factsData';
import { getAllFacts, LEGACY_SLUG_TO_FACT_ID } from '@/utils/factsServerData';

export interface DbFactRow {
  id: number;
  slug: string;
  category: string;
  title_tr: string | null;
  title_en: string | null;
  summary_tr: string | null;
  summary_en: string | null;
  detail_tr: string | null;
  detail_en: string | null;
  question_tr: string | null;
  question_en: string | null;
  unit_tr: string | null;
  unit_en: string | null;
  min_val: string | number | null;
  max_val: string | number | null;
  answer_val: string | number | null;
  sketch_type: string | null;
  visual_query?: string | null;
  gif_url?: string | null;
  gif_query?: string | null;
  media_type?: string | null;
  media_source?: string | null;
  media_credit?: string | null;
  poster_url?: string | null;
  quiz_tr?: FactQuizContent | null;
  quiz_en?: FactQuizContent | null;
  source_name: string | null;
  source_url: string | null;
  likes_count: number | null;
  created_at: Date | string | null;
  translations?: unknown;
  card_type?: string | null;
  verification_status?: string | null;
  related_slugs?: string[] | null;
  media_alternatives?: unknown;
  visual_intent_queries?: unknown;
  guess_histogram?: unknown;
  myth_fact_payload?: unknown;
  timeline_payload?: unknown;
  series_slug?: string | null;
}

const VALID_CATEGORIES = new Set<CategoryId>([
  'space',
  'nature',
  'human_body',
  'history',
  'science',
  'records',
  'statistics',
  'psychology',
  'tech_ai',
  'economics',
  'art_design',
  'philosophy',
  'food_science',
  'geography',
  'mythology',
  'etymology',
  'everyday_physics',
]);

const CATEGORY_VISUAL_DEFAULTS: Record<
  CategoryId,
  { accentColor: string; iconName: string; emoji: string; tagTr: string; tagEn: string }
> = {
  space: {
    accentColor: '#7C3AED',
    iconName: 'Orbit',
    emoji: '🪐',
    tagTr: 'Kozmik Keşif',
    tagEn: 'Cosmic Discovery',
  },
  nature: {
    accentColor: '#059669',
    iconName: 'Leaf',
    emoji: '🌿',
    tagTr: 'Doğa Harikası',
    tagEn: 'Nature Wonder',
  },
  human_body: {
    accentColor: '#E11D48',
    iconName: 'HeartPulse',
    emoji: '🫀',
    tagTr: 'İnsan Biyolojisi',
    tagEn: 'Human Biology',
  },
  history: {
    accentColor: '#D97706',
    iconName: 'Hourglass',
    emoji: '🏛️',
    tagTr: 'Tarih Arşivi',
    tagEn: 'History Archive',
  },
  science: {
    accentColor: '#0284C7',
    iconName: 'Atom',
    emoji: '⚛️',
    tagTr: 'Bilimsel Bulgu',
    tagEn: 'Scientific Finding',
  },
  records: {
    accentColor: '#DB2777',
    iconName: 'Trophy',
    emoji: '🏆',
    tagTr: 'İlginç Rekor',
    tagEn: 'Odd Record',
  },
  statistics: {
    accentColor: '#6366F1',
    iconName: 'BarChart3',
    emoji: '📊',
    tagTr: 'İstatistik & Olasılık',
    tagEn: 'Statistics & Odds',
  },
  psychology: {
    accentColor: '#8B5CF6',
    iconName: 'Brain',
    emoji: '🧠',
    tagTr: 'Psikoloji & Zihin',
    tagEn: 'Psychology & Mind',
  },
  tech_ai: {
    accentColor: '#0EA5E9',
    iconName: 'Zap',
    emoji: '🤖',
    tagTr: 'Teknoloji & YZ',
    tagEn: 'Tech & AI',
  },
  economics: {
    accentColor: '#16A34A',
    iconName: 'TrendingUp',
    emoji: '📈',
    tagTr: 'Ekonomi & Piyasalar',
    tagEn: 'Economics & Markets',
  },
  art_design: {
    accentColor: '#EC4899',
    iconName: 'Sparkles',
    emoji: '🎨',
    tagTr: 'Sanat & Tasarım',
    tagEn: 'Art & Design',
  },
  philosophy: {
    accentColor: '#7C3AED',
    iconName: 'Scale',
    emoji: '💭',
    tagTr: 'Felsefe & Mantık',
    tagEn: 'Philosophy & Logic',
  },
  food_science: {
    accentColor: '#EA580C',
    iconName: 'Utensils',
    emoji: '🧪',
    tagTr: 'Gıda Bilimi',
    tagEn: 'Food Science',
  },
  geography: {
    accentColor: '#0D9488',
    iconName: 'Globe',
    emoji: '🌍',
    tagTr: 'Coğrafya & Dünya',
    tagEn: 'Geography & Earth',
  },
  mythology: {
    accentColor: '#B45309',
    iconName: 'Scroll',
    emoji: '⚡',
    tagTr: 'Mitoloji & Kültür',
    tagEn: 'Mythology & Lore',
  },
  etymology: {
    accentColor: '#4F46E5',
    iconName: 'Compass',
    emoji: '📜',
    tagTr: 'Etimoloji & Dil',
    tagEn: 'Etymology & Words',
  },
  everyday_physics: {
    accentColor: '#2563EB',
    iconName: 'FlaskConical',
    emoji: '⚙️',
    tagTr: 'Gündelik Fizik',
    tagEn: 'Everyday Physics',
  },
};

interface SeedFactsCache {
  facts: FactCard[];
  byKey: ReadonlyMap<string, FactCard>;
  byId: ReadonlyMap<string, FactCard>;
}

const FEED_SNAPSHOT_TTL_MS = 60_000;

declare global {
  var __scrollyPgPool: Pool | undefined;
  var __scrollySchemaReadyPromise: Promise<void> | undefined;
  var __scrollySeedFactsCache: SeedFactsCache | undefined;
  var __scrollyFactsSnapshotCache: FeedSnapshotCache<ServerFactsFetchResult> | undefined;
  var __scrollyVocabularySnapshotCache: FeedSnapshotCache<ServerVocabularyFetchResult> | undefined;
  var __scrollyActiveFactLangsCache: FeedSnapshotCache<EnabledLanguageCode[]> | undefined;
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

function getSeedFactsCache(): SeedFactsCache {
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
        CREATE INDEX IF NOT EXISTS idx_facts_created_id
          ON facts (created_at DESC, id DESC);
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
        CREATE INDEX IF NOT EXISTS idx_vocabulary_cards_created_word
          ON vocabulary_cards (created_at DESC, word ASC);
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

export const initDb = ensureSchema;

function sanitizeSourceUrl(url?: string | null): string | undefined {
  if (!url) return undefined;
  const trimmed = url.trim();
  // Absolute http(s) only — never promote IPA `/ˈ…/` or other relative paths into hrefs.
  // Inline IPA check (avoid circular import with utils that may pull db types).
  if (
    trimmed.startsWith('/') &&
    /[ˈˌːɑɒæəɜɪʊʌθðʃʒŋɡ]/.test(trimmed)
  ) {
    return undefined;
  }
  if (/^https?:\/\//i.test(trimmed)) {
    return trimmed;
  }
  return undefined;
}

function computeSliderStep(minVal: number, maxVal: number, answerVal: number): number {
  const span = Math.max(1, Math.abs(maxVal - minVal));
  if (!Number.isInteger(answerVal) || span <= 10) {
    return Number((span / 100).toFixed(2)) || 0.1;
  }
  if (span <= 250) return 1;
  if (span <= 2500) return 5;
  return Math.max(1, Math.round(span / 100));
}

function formatNumericValue(value: number, unit: string, lang: Language = 'en'): string {
  return formatValueWithUnit(value, unit, lang);
}

function parseStoredQuiz(raw: unknown): FactQuizContent | null {
  let candidate = raw;
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed.startsWith('{')) return null;
    try {
      candidate = JSON.parse(trimmed);
    } catch {
      return null;
    }
  }
  if (!candidate || typeof candidate !== 'object') return null;
  const obj = candidate as Partial<FactQuizContent>;
  if (
    typeof obj.question === 'string' &&
    obj.question.trim().length > 6 &&
    Array.isArray(obj.options) &&
    obj.options.length === 3 &&
    obj.options.every((opt) => typeof opt === 'string' && opt.trim().length > 0) &&
    (obj.correctIndex === 0 || obj.correctIndex === 1 || obj.correctIndex === 2)
  ) {
    return {
      question: obj.question.trim(),
      options: [obj.options[0].trim(), obj.options[1].trim(), obj.options[2].trim()],
      correctIndex: obj.correctIndex,
      explanation: typeof obj.explanation === 'string' ? obj.explanation.trim() : '',
    };
  }
  return null;
}

const CONCEPT_DECOYS_TR: Record<CategoryId, [string, string, string, string]> = {
  space: [
    'Güneş rüzgârı ve radyasyon basıncı Ay yörüngesinin ötesinde tamamen sıfırlanır.',
    'Karman çizgisinin hemen üzerinde yer çekimi kuvveti tamamen yok olur.',
    'Ötegezegenler yıldızlar gibi çekirdek füzyonuyla kendi görünür ışıklarını üretir.',
    'Derin uzaydaki cisimlerin yörüngesi her yüzyılda kendiliğinden tersine döner.',
  ],
  nature: [
    'Bu olgu yalnızca kutup kışlarında sıfırın altındaki sularda görülen geçici bir durumdur.',
    'Canlılar arasındaki bu özellik sadece tozlaşmayı çekmek için sonradan gelişmiştir.',
    'Bu ekolojik süreç kıyıdan uzaklaştıkça bütün biyomlarda aynı sabit hızda işler.',
    'Söz konusu adaptasyon yalnızca yapay akvaryum koşullarında ortaya çıkar.',
  ],
  human_body: [
    'Bu biyolojik tepki beyin sapı sinyali olmadan yalnızca omurilik tarafından yönetilir.',
    'İlgili doku yalnızca bebeklik döneminde yenilenir ve yetişkinlikte tamamen durur.',
    'Bu işlev yalnızca kemik iliğindeki kırmızı kan hücrelerinin bölünmesiyle sağlanır.',
    'REM uykusu sırasında vücuttaki bu mekanizma birkaç saatliğine tamamen kapanır.',
  ],
  history: [
    'Bu uygulama yalnızca 19. yüzyıl Sanayi Devrimi sonrasında Avrupa saraylarında başlamıştır.',
    'İlgili buluntuların tamamı 1990 sonrası uydu taramalarına kadar tamamen uydurma sanılıyordu.',
    'Bu gelenek yazılı kayıtlar başlamadan önce küresel ölçekte yasaklanarak terk edilmiştir.',
    'Tarihsel kayıtlara göre bu yöntem yalnızca buharlı matbaanın icadından sonra ortaya çıktı.',
  ],
  science: [
    'Bu etki kapalı vakum odalarında enerjinin korunumu yasasını geçici olarak ihlal eder.',
    'Söz konusu olay yalnızca mutlak sıfıra yakın süperiletken bobinlerde gözlemlenebilir.',
    'Bu mekanizma atom yapısından ziyade yalnızca radyoaktif bozunma hızına bağlıdır.',
    'Bu süreç bugüne dek hiçbir deneyde doğrudan ölçülmemiş, yalnızca kâğıt üzerinde kalmıştır.',
  ],
  records: [
    'Bu rekor doğal fiziksel koşullardan değil, laboratuvar katalizörlerinden kaynaklanır.',
    'Söz konusu rekor yalnızca üç saniyeden kısa sürdükten sonra tamamen dağılmıştır.',
    'Bu değer yalnızca deniz seviyesindeki standart atmosfer basıncında elde edilebilir.',
    'Ölçülen bu ekstrem durum on yıl içinde küresel ölçekte tamamen tersine dönmüştür.',
  ],
  statistics: [
    'Bu oran nüfus ağırlıklandırması yapılmadan tek bir şehirdeki örneklemden çıkarılmıştır.',
    'Veriler çok yıllık eğilimleri değil, yalnızca birkaç haftalık mevsimsel dalgalanmayı yansıtır.',
    'Hesaplama tüm alt grupların her yıl birebir aynı doğrusal hızla büyüdüğünü varsayar.',
    'Karşılaştırma 2020 öncesi tüm tarihsel baz ölçümleri bilerek veri setinden çıkarır.',
  ],
  psychology: [
    'Bu bilişsel önyargı yalnızca uyku yoksunluğu altındaki katılımcılarda ortaya çıkar.',
    'İlgili davranışsal etki bireylerin eğitim düzeyi arttıkça tamamen sıfırlanır.',
    'Deneyler karar verme hızı arttıkça insanların istatistiksel hatalarının tamamen yok olduğunu gösterir.',
    'Bu zihinsel mekanizma yalnızca ergenlik öncesinde aktiftir ve yetişkinlikte kaybolur.',
  ],
  tech_ai: [
    'Bu algoritma eğitim verisi olmadan yalnızca donanım saat frekansını artırarak doğruluk kazanır.',
    'Mimari tüm hesaplamaları ağ bağlantısı kesilmeden tek bitlik tam sayılarla yürütür.',
    'Bu yöntem yalnızca klasik vakum tüplü bilgisayarlarda çalışacak biçimde tasarlanmıştır.',
    'Söz konusu sistem verileri sıkıştırırken tüm istatistiksel olasılık dağılımlarını sıfırlar.',
  ],
  economics: [
    'Bu piyasa etkisi yalnızca altın standardının yürürlükte olduğu dönemlerde geçerliydi.',
    'Model tüketicilerin ve üreticilerin fiyat değişikliklerine her koşulda sıfır tepki verdiğini varsayar.',
    'Teşvik yapısı enflasyon oranı ne olursa olsun reel getirinin sabit kaldığını kabul eder.',
    'Bu iktisadi kural yalnızca merkez bankası faizlerinin negatif olduğu yıllarda işler.',
  ],
  art_design: [
    'Bu görsel teknik yalnızca 20. yüzyılda dijital ekranların icadından sonra geliştirildi.',
    'Söz konusu pigmentler doğal minerallerden değil, yalnızca sentetik plastiklerden elde edilirdi.',
    'Oran sistemi perspektif kuralları olmadan yalnızca tek renkli eskizlerde uygulanmıştır.',
    'Bu tasarım ilkesi göz hareketlerini yönlendirmek yerine tüm kontrastı bilerek yok eder.',
  ],
  philosophy: [
    'Bu felsefi argüman gözlemlenebilir deneysel verilerin tamamını mantıksal olarak geçersiz sayar.',
    'İlgili düşünce deneyi yalnızca matematiksel aksiyomların sonsuz tekrarından oluşur.',
    'Bu etik ilke eylemlerin sonuçlarından ziyade yalnızca bireysel servete odaklanır.',
    'Antik metinlerde bu kavram dil bilgisi kurallarını çürütmek için alaycı biçimde kullanılmıştır.',
  ],
  food_science: [
    'Bu kimyasal tepkime yalnızca dondurucu sıcaklıklarda ve oksijensiz vakumda gerçekleşir.',
    'Söz konusu aroma bileşiği ısı uygulanmadan yalnızca tuz kristallerinin erimesiyle oluşur.',
    'Bu süreçte gıdadaki protein yapısı değişmez, yalnızca suyun yoğunluğu iki katına çıkar.',
    'İlgili fermantasyon tepkimesi herhangi bir mikroorganizma veya enzim olmadan kendiliğinden başlar.',
  ],
  geography: [
    'Bu coğrafi oluşum tektonik hareketlerden değil, yalnızca son yüzyıldaki barajlardan kaynaklanır.',
    'İlgili akıntı veya sınır hattı mevsimsel rüzgârlara bağlı olarak her hafta yön değiştirir.',
    'Bu yeryüzü şekli yalnızca ekvator çizgisinin sıfır rakımlı adalarında görülebilir.',
    'Uydu ölçümleri bu bölgenin ortalama yüksekliğinin deniz seviyesinin tam iki katı altında olduğunu gösterir.',
  ],
  mythology: [
    'Bu anlatı yalnızca 18. yüzyıl Avrupa romantik edebiyatında sonradan uydurulmuştur.',
    'Söz konusu figür antik kaynaklarda hiç geçmez, yalnızca modern sinemada ortaya çıkmıştır.',
    'Arkeolojik yazıtlar bu efsanenin yalnızca tek bir adadaki denizcilerce bilindiğini gösterir.',
    'Bu mitolojik motif tarım takvimiyle değil, yalnızca pusula ticaretinin başlamasıyla doğmuştur.',
  ],
  etymology: [
    'Bu sözcük 1950 sonrasında bir marka adından türetilerek sözlüklere girmiştir.',
    'Köken araştırmaları bu kelimenin herhangi bir ses değişimine uğramadan birebir korunduğunu gösterir.',
    'Bu terim yalnızca bilimsel kısaltmaların baş harflerinin birleştirilmesiyle oluşturulmuştur.',
    'Yazılı belgeler bu kelimenin eski dönemlerde tam tersi bir anlam taşıdığını kesinlikle reddeder.',
  ],
  everyday_physics: [
    'Bu gündelik fizik olgusu yalnızca yerçekimsiz uzay istasyonu ortamında gözlemlenebilir.',
    'Söz konusu etki sıcaklık farkından değil, yalnızca ortam ışığının renginden kaynaklanır.',
    'Bu mekanizma sürtünme kuvvetinin tamamen sıfıra düştüğü durumlarda ortaya çıkar.',
    'Olay yalnızca ses hızının üzerindeki akış rejimlerinde ölçülebilen nadir bir sapmadır.',
  ],
};

const CONCEPT_DECOYS_EN: Record<CategoryId, [string, string, string, string]> = {
  space: [
    'Solar radiation pressure drops completely to zero beyond Earth’s orbital path.',
    'Gravity vanishes entirely once an object crosses the Karman boundary.',
    'Rocky exoplanets emit their own visible starlight through internal nuclear fusion.',
    'Deep-space orbits naturally reverse direction roughly once every century.',
  ],
  nature: [
    'This phenomenon occurs exclusively in sub-zero polar waters during winter.',
    'The trait evolved solely for seasonal coloration rather than ecosystem survival.',
    'The same biological pace remains identical across every terrestrial biome.',
    'This adaptation appears only inside controlled artificial enclosures.',
  ],
  human_body: [
    'This response runs solely through conscious cortical planning without reflex pathways.',
    'The tissue stops regenerating completely shortly after early infancy.',
    'This function depends entirely on red blood cell division inside long bones.',
    'The entire mechanism shuts down completely during deep REM sleep cycles.',
  ],
  history: [
    'This practice originated exclusively in 19th-century European industrial courts.',
    'Archaeologists dismissed every surviving trace as fiction until satellite scans in 1995.',
    'The custom was formally abolished worldwide centuries before written alphabets existed.',
    'Historical records confirm it emerged only after steam-powered printing arrived.',
  ],
  science: [
    'This effect briefly violates conservation of energy inside sealed vacuum chambers.',
    'The behavior emerges only inside superconducting coils cooled near absolute zero.',
    'The underlying mechanism relies on nuclear decay rather than molecular bonding.',
    'It remains purely mathematical and has never been observed in physical experiments.',
  ],
  records: [
    'This extreme milestone was produced using synthetic lab catalysts rather than nature.',
    'The recorded peak lasted under three seconds before collapsing back to baseline.',
    'Such measurements are only physically possible at standard sea-level pressure.',
    'Subsequent global shifts permanently erased this benchmark within a single decade.',
  ],
  statistics: [
    'The figure reflects an unweighted sample taken from a single metropolitan district.',
    'This trend captures short-term seasonal noise rather than multi-year measurements.',
    'The model assumes every demographic subgroup shifts at an identical linear rate.',
    'All baseline records prior to 2020 were excluded from the longitudinal series.',
  ],
  psychology: [
    'This cognitive bias only emerges in participants experiencing severe sleep deprivation.',
    'Controlled studies show formal statistical training completely eliminates the effect.',
    'Decision speed reliably improves as people ignore baseline probability estimates.',
    'The mechanism operates solely in childhood and disappears permanently in adulthood.',
  ],
  tech_ai: [
    'The algorithm achieves higher accuracy solely by raising processor clock speeds without data.',
    'The architecture computes all predictions using single-bit integers with zero weights.',
    'This design was originally engineered exclusively for analog vacuum-tube computers.',
    'Compression relies on discarding probability distributions before encoding.',
  ],
  economics: [
    'This market dynamic applied only while currencies were strictly tied to gold reserves.',
    'The model assumes consumers and firms show zero elasticity to price signals.',
    'Real purchasing power stays constant regardless of monetary inflation rates.',
    'This economic relationship holds exclusively during periods of negative interest rates.',
  ],
  art_design: [
    'This visual technique was invented strictly after 20th-century backlit displays arrived.',
    'Historical artisans synthesized these pigments solely from petroleum-based plastics.',
    'The proportional system was used only in monochrome sketches without perspective.',
    'The layout intentionally removes contrast rather than guiding viewer eye tracking.',
  ],
  philosophy: [
    'The philosophical argument rejects all empirical observation as logically impossible.',
    'This thought experiment consists merely of repeating identical mathematical axioms.',
    'The ethical framework evaluates actions solely by material wealth accumulation.',
    'Ancient commentators introduced the paradox only as satire on grammar rules.',
  ],
  food_science: [
    'This culinary reaction occurs strictly below freezing inside oxygen-free vacuum chambers.',
    'The flavor compound forms without heat simply from dissolving pure table salt.',
    'Protein bonds remain untouched while liquid water doubles in density.',
    'Fermentation proceeds spontaneously without any microbes or enzymatic activity.',
  ],
  geography: [
    'This landform resulted solely from 20th-century dam construction rather than tectonics.',
    'The current or boundary reverses direction every week with local wind shifts.',
    'Such geographic features exist exclusively on zero-elevation equatorial atolls.',
    'Satellite altimetry places the region well below mean sea level.',
  ],
  mythology: [
    'This narrative was invented in 18th-century European romantic fiction.',
    'The figure never appears in ancient sources and originated in modern cinema.',
    'Surviving inscriptions restrict the myth strictly to a single isolated island.',
    'The motif emerged only after magnetic compass trade routes opened.',
  ],
  etymology: [
    'The word entered dictionaries after 1950 solely as a commercial trademark.',
    'Linguistic records show the term preserved its exact pronunciation without sound shifts.',
    'The expression formed strictly as an acronym from scientific laboratory labels.',
    'Earliest manuscripts confirm the root never carried any concrete physical meaning.',
  ],
  everyday_physics: [
    'This everyday effect is observable only aboard microgravity orbital stations.',
    'The phenomenon depends solely on ambient light color rather than thermal gradients.',
    'This mechanism only occurs when surface friction drops strictly to zero.',
    'The behavior appears exclusively in rare supersonic wind-tunnel regimes.',
  ],
};

function compactInsightSentence(text: string, maxLen = 112): string {
  const cleaned = text.replace(/\s+/g, ' ').trim();
  if (!cleaned) return '';
  const sentences = cleaned
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 22);
  return sentences.find((s) => s.length <= maxLen) || sentences[0] || cleaned;
}

function deriveFallbackVisualQuery(row: DbFactRow): string | undefined {
  if (row.visual_query && row.visual_query.trim().length >= 2) {
    return row.visual_query.trim();
  }
  const stopWords = new Set([
    'the', 'and', 'for', 'with', 'from', 'that', 'this', 'into', 'over', 'most',
    'more', 'than', 'every', 'about', 'what', 'when', 'where', 'which', 'only',
    'tr', 'en', 'fact', 'record', 'average', 'daily', 'global', 'world',
  ]);
  const baseText = (row.title_en || row.slug || '').toLowerCase();
  const words = baseText
    .replace(/[^a-z0-9\s-]/g, ' ')
    .split(/[\s-]+/)
    .filter((w) => w.length >= 3 && !stopWords.has(w) && !/^\d+$/.test(w));
  const unique = Array.from(new Set(words)).slice(0, 3);
  if (unique.length >= 2) {
    return unique.join(' ');
  }
  const catFallback: Record<string, string> = {
    space: 'deep space galaxy',
    nature: 'wildlife ocean forest',
    human_body: 'human brain heartbeat',
    history: 'ancient monument artifacts',
    science: 'physics laboratory atom',
    records: 'extreme earth lightning',
    statistics: 'global population city',
    psychology: 'human brain mind',
    tech_ai: 'neural network technology',
    economics: 'stock chart economy',
    art_design: 'abstract painting architecture',
    philosophy: 'classical sculpture library',
    food_science: 'cooking chemistry kitchen',
    geography: 'earth mountains ocean',
    mythology: 'ancient temple mythology',
    etymology: 'ancient manuscript dictionary',
    everyday_physics: 'water droplets physics',
  };
  return catFallback[row.category] || 'science discovery';
}

interface SynthesizedQuizInput {
  category: CategoryId;
  question: string;
  minVal: number;
  maxVal: number;
  answerVal: number;
  unit: string;
  summary: string;
  detail: string;
  seedStr: string;
  lang: Language;
  title: string;
  sourceName: string;
}

function buildSynthesizedQuiz(input: SynthesizedQuizInput): FactQuizContent {
  const {
    category,
    question,
    minVal,
    maxVal,
    answerVal,
    unit,
    summary,
    detail,
    seedStr,
    lang,
    title,
    sourceName,
  } = input;

  let hash = 0;
  for (let i = 0; i < seedStr.length; i += 1) {
    hash = (hash * 31 + seedStr.charCodeAt(i)) >>> 0;
  }
  const correctIndex = (hash % 3) as 0 | 1 | 2;

  const insightSource = detail.trim().length >= 28 ? detail : summary;
  const compactRight = compactInsightSentence(insightSource, 112);

  // Always prefer an engaging, topic-relevant conceptual quiz when descriptive text exists
  if (compactRight.length >= 22 && title.trim().length >= 4) {
    const decoyPool = lang === 'tr' ? CONCEPT_DECOYS_TR[category] : CONCEPT_DECOYS_EN[category];
    const idxA = hash % decoyPool.length;
    const idxB = (idxA + 1 + (hash % (decoyPool.length - 1))) % decoyPool.length;
    const decoyA = decoyPool[idxA];
    const decoyB = decoyPool[idxB];

    const shortTitle = title.trim();
    const promptVariant = hash % 3;
    const qPrompt =
      lang === 'tr'
        ? promptVariant === 0
          ? `"${shortTitle}" olgusunu en doğru açıklayan ifade hangisidir?`
          : promptVariant === 1
            ? `"${shortTitle}" hakkında bilimsel veya tarihsel bulgular neyi gösterir?`
            : `Aşağıdakilerden hangisi "${shortTitle}" ile doğrudan açıklanan bir gerçektir?`
        : promptVariant === 0
          ? `Which statement best explains "${shortTitle}"?`
          : promptVariant === 1
            ? `What do verified findings reveal about "${shortTitle}"?`
            : `Which fact directly characterizes "${shortTitle}"?`;

    const options: [string, string, string] =
      correctIndex === 0
        ? [compactRight, decoyA, decoyB]
        : correctIndex === 1
          ? [decoyA, compactRight, decoyB]
          : [decoyA, decoyB, compactRight];

    const fullExplanation = detail.trim() || summary.trim() || compactRight;
    return {
      question: qPrompt,
      options,
      correctIndex,
      explanation: `${fullExplanation}${sourceName ? ` (${sourceName})` : ''}`,
    };
  }

  // Last-resort numeric fallback with non-trivial order-of-magnitude distractors (never +/-30% slider echo)
  const formatDist = (n: number) =>
    formatNumericValue(
      Number.isInteger(answerVal) ? Math.round(n) : Number(n.toFixed(1)),
      unit,
      lang
    );

  const safeBase = Math.abs(answerVal) >= 1 ? answerVal : 10;
  const span = Math.max(4, Math.abs(maxVal - minVal));
  const cand1 =
    answerVal > 0 && answerVal * 3.5 <= maxVal * 2
      ? answerVal * 3.5
      : answerVal - span * 0.45;
  const cand2 =
    answerVal > 4
      ? Math.max(minVal, answerVal / 4)
      : safeBase + span * 0.65;

  const correctStr = formatNumericValue(answerVal, unit, lang);
  let d1 = formatDist(cand1);
  let d2 = formatDist(cand2);
  if (d1 === correctStr) d1 = formatDist(answerVal + Math.max(2, span * 0.5));
  if (d2 === correctStr || d2 === d1) d2 = formatDist(answerVal - Math.max(3, span * 0.6));

  const options: [string, string, string] =
    correctIndex === 0
      ? [correctStr, d1, d2]
      : correctIndex === 1
        ? [d1, correctStr, d2]
        : [d1, d2, correctStr];

  return {
    question,
    options,
    correctIndex,
    explanation: detail || summary || `${correctStr}${sourceName ? ` (${sourceName})` : ''}`,
  };
}

function sanitizeHttpsMediaUrl(url?: string | null): string | undefined {
  if (!url) return undefined;
  const clean = url.trim();
  if (!clean.startsWith('https://') || /[\s"'<>]/.test(clean)) return undefined;
  return clean;
}

function parseJsonValue(raw: unknown): unknown {
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return null;
    try {
      return JSON.parse(trimmed);
    } catch {
      return null;
    }
  }
  return raw ?? null;
}

function parseOptionalRecord(raw: unknown): Record<string, unknown> | undefined {
  const parsed = parseJsonValue(raw);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return undefined;
  const entries = Object.entries(parsed as Record<string, unknown>);
  return entries.length > 0 ? (parsed as Record<string, unknown>) : undefined;
}

function parseStringRecord(raw: unknown): Record<string, string> | undefined {
  const rec = parseOptionalRecord(raw);
  if (!rec) return undefined;
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(rec)) {
    if (typeof v === 'string' && v.trim()) {
      out[k] = v.trim();
    }
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

function parseMediaAlternatives(raw: unknown): MediaAlternative[] | undefined {
  const parsed = parseJsonValue(raw);
  if (!Array.isArray(parsed)) return undefined;
  const out: MediaAlternative[] = [];
  for (const item of parsed) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Partial<MediaAlternative>;
    const url = sanitizeHttpsMediaUrl(obj.url);
    if (!url) continue;
    const posterUrl = sanitizeHttpsMediaUrl(obj.posterUrl);
    out.push({
      url,
      ...(obj.provider ? { provider: String(obj.provider) } : {}),
      ...(obj.type ? { type: String(obj.type) } : {}),
      ...(posterUrl ? { posterUrl } : {}),
      ...(typeof obj.width === 'number' ? { width: obj.width } : {}),
      ...(typeof obj.height === 'number' ? { height: obj.height } : {}),
      ...(obj.aspectRatio ? { aspectRatio: String(obj.aspectRatio) } : {}),
      ...(obj.credit ? { credit: String(obj.credit) } : {}),
    });
  }
  return out.length > 0 ? out : undefined;
}

function parseStringArray(raw: unknown): string[] | undefined {
  const parsed = parseJsonValue(raw);
  if (!Array.isArray(parsed)) return undefined;
  const out = parsed
    .map((item) => (typeof item === 'string' ? item.trim() : ''))
    .filter(Boolean);
  return out.length > 0 ? out : undefined;
}

export function mapDbRowToFactCard(
  row: DbFactRow,
  preloadedSeedFacts?: FactCard[] | ReadonlyMap<string, FactCard>
): FactCard {
  const seedCache = getSeedFactsCache();
  let staticMatch: FactCard | undefined;
  if (!preloadedSeedFacts || preloadedSeedFacts === seedCache.facts) {
    staticMatch =
      (row.slug ? seedCache.byKey.get(row.slug) : undefined) ??
      (row.sketch_type ? seedCache.byId.get(row.sketch_type) : undefined);
  } else if (preloadedSeedFacts instanceof Map) {
    staticMatch =
      (row.slug ? preloadedSeedFacts.get(row.slug) : undefined) ??
      (row.sketch_type ? preloadedSeedFacts.get(row.sketch_type) : undefined);
  } else if (Array.isArray(preloadedSeedFacts)) {
    staticMatch = preloadedSeedFacts.find(
      (item) =>
        item.en.slug === row.slug ||
        item.tr.slug === row.slug ||
        item.id === row.slug ||
        item.id === row.sketch_type
    );
  } else {
    staticMatch =
      (row.slug ? preloadedSeedFacts.get(row.slug) : undefined) ??
      (row.sketch_type ? preloadedSeedFacts.get(row.sketch_type) : undefined);
  }

  const likesCount = Math.max(0, Number(row.likes_count ?? 0));
  const createdAt =
    row.created_at instanceof Date
      ? row.created_at.toISOString()
      : row.created_at
        ? String(row.created_at)
        : undefined;
  const safeSourceUrl = sanitizeSourceUrl(row.source_url);
  const safeSourceName = row.source_name?.trim() || undefined;
  const safeGifUrl = sanitizeHttpsMediaUrl(row.gif_url);
  const safePosterUrl = sanitizeHttpsMediaUrl(row.poster_url);
  const dbTranslations = parseOptionalRecord(row.translations) as
    | FactCard['translations']
    | undefined;
  const dbRelatedSlugs = parseStringArray(row.related_slugs);
  const dbMediaAlts = parseMediaAlternatives(row.media_alternatives);
  const dbVisualIntentQueries = parseStringRecord(row.visual_intent_queries);
  const dbGuessHistogram = parseOptionalRecord(row.guess_histogram) as
    | Record<string, number>
    | undefined;
  const dbMythFact = parseOptionalRecord(row.myth_fact_payload) as
    | MythFactPayload
    | undefined;
  const dbTimeline = parseJsonValue(row.timeline_payload);
  const parsedTimeline = Array.isArray(dbTimeline)
    ? (dbTimeline as TimelineEventItem[])
    : undefined;
  const cardType = row.card_type?.trim() as FactCardType | undefined;
  const verificationStatus = row.verification_status?.trim() as
    | FactVerificationStatus
    | undefined;
  const seriesSlug = row.series_slug?.trim() || undefined;

  if (staticMatch) {
    return {
      ...staticMatch,
      slug: row.slug,
      sketchType: row.sketch_type || staticMatch.id,
      visualQuery: row.visual_query?.trim() || staticMatch.visualQuery,
      gifUrl: safeGifUrl || staticMatch.gifUrl,
      gifQuery: row.gif_query?.trim() || staticMatch.gifQuery,
      mediaType: row.media_type?.trim() || staticMatch.mediaType,
      mediaSource: row.media_source?.trim() || staticMatch.mediaSource,
      mediaCredit: row.media_credit?.trim() || staticMatch.mediaCredit,
      posterUrl: safePosterUrl || staticMatch.posterUrl,
      likesCount,
      createdAt,
      sourceName: safeSourceName || staticMatch.sourceName,
      sourceUrl: safeSourceUrl || staticMatch.sourceUrl,
      ...(dbTranslations || staticMatch.translations
        ? { translations: { ...staticMatch.translations, ...dbTranslations } }
        : {}),
      ...(dbRelatedSlugs || staticMatch.relatedSlugs
        ? { relatedSlugs: dbRelatedSlugs ?? staticMatch.relatedSlugs }
        : {}),
      ...(dbMediaAlts || staticMatch.mediaAlternatives
        ? { mediaAlternatives: dbMediaAlts ?? staticMatch.mediaAlternatives }
        : {}),
      ...(dbVisualIntentQueries || staticMatch.visualIntentQueries
        ? {
            visualIntentQueries: {
              ...staticMatch.visualIntentQueries,
              ...dbVisualIntentQueries,
            },
          }
        : {}),
      ...(dbGuessHistogram || staticMatch.guessHistogram
        ? { guessHistogram: dbGuessHistogram ?? staticMatch.guessHistogram }
        : {}),
      ...(cardType || staticMatch.cardType
        ? { cardType: cardType || staticMatch.cardType }
        : {}),
      ...(verificationStatus || staticMatch.verificationStatus
        ? { verificationStatus: verificationStatus || staticMatch.verificationStatus }
        : {}),
      ...(dbMythFact || staticMatch.mythFact
        ? { mythFact: dbMythFact ?? staticMatch.mythFact }
        : {}),
      ...(parsedTimeline || staticMatch.timelineEvents
        ? { timelineEvents: parsedTimeline ?? staticMatch.timelineEvents }
        : {}),
      ...(seriesSlug || staticMatch.seriesSlug
        ? { seriesSlug: seriesSlug || staticMatch.seriesSlug }
        : {}),
      tr: {
        ...staticMatch.tr,
        quiz: parseStoredQuiz(row.quiz_tr) || staticMatch.tr.quiz,
        sourceName: safeSourceName || staticMatch.tr.sourceName,
        sourceUrl: safeSourceUrl || staticMatch.tr.sourceUrl,
      },
      en: {
        ...staticMatch.en,
        quiz: parseStoredQuiz(row.quiz_en) || staticMatch.en.quiz,
        sourceName: safeSourceName || staticMatch.en.sourceName,
        sourceUrl: safeSourceUrl || staticMatch.en.sourceUrl,
      },
    };
  }

  const category: CategoryId = VALID_CATEGORIES.has(row.category as CategoryId)
    ? (row.category as CategoryId)
    : 'science';
  const visual = CATEGORY_VISUAL_DEFAULTS[category];

  const minRaw = Number(row.min_val ?? 0);
  const maxRaw = Number(row.max_val ?? 100);
  const answerRaw = Number(row.answer_val ?? (minRaw + maxRaw) / 2);
  const minVal = Math.min(minRaw, maxRaw);
  const maxVal = Math.max(minRaw, maxRaw === minRaw ? minRaw + 10 : maxRaw);
  const answerVal = Math.min(maxVal, Math.max(minVal, answerRaw));
  const step = computeSliderStep(minVal, maxVal, answerVal);

  const unitTr = (row.unit_tr ?? '').trim();
  const unitEn = (row.unit_en ?? '').trim();
  const titleTr = (row.title_tr || row.title_en || 'Bilimsel Keşif').trim();
  const titleEn = (row.title_en || row.title_tr || 'Scientific Discovery').trim();
  const summaryTr = (row.summary_tr || row.summary_en || '').trim();
  const summaryEn = (row.summary_en || row.summary_tr || '').trim();
  const detailTr = (row.detail_tr || summaryTr).trim();
  const detailEn = (row.detail_en || summaryEn).trim();
  const questionTr = (row.question_tr || titleTr).trim();
  const questionEn = (row.question_en || titleEn).trim();
  const resolvedSourceName = safeSourceName || 'Scrolly Research Archive';

  const guessTr: GuessChallenge = {
    type: 'slider',
    prompt: questionTr,
    min: minVal,
    max: maxVal,
    step,
    unit: unitTr,
    correctValue: answerVal,
  };

  const guessEn: GuessChallenge = {
    type: 'slider',
    prompt: questionEn,
    min: minVal,
    max: maxVal,
    step,
    unit: unitEn,
    correctValue: answerVal,
  };

  return {
    id: row.slug,
    slug: row.slug,
    category,
    accentColor: visual.accentColor,
    iconName: visual.iconName,
    emoji: visual.emoji,
    sketchType: row.sketch_type || undefined,
    visualQuery: deriveFallbackVisualQuery(row),
    gifUrl: safeGifUrl,
    gifQuery: row.gif_query?.trim() || undefined,
    mediaType: row.media_type?.trim() || undefined,
    mediaSource: row.media_source?.trim() || undefined,
    mediaCredit: row.media_credit?.trim() || undefined,
    posterUrl: safePosterUrl,
    likesCount,
    createdAt,
    readingTimeSec: 20,
    sourceName: resolvedSourceName,
    sourceUrl: safeSourceUrl,
    ...(dbTranslations ? { translations: dbTranslations } : {}),
    ...(dbRelatedSlugs ? { relatedSlugs: dbRelatedSlugs } : {}),
    ...(dbMediaAlts ? { mediaAlternatives: dbMediaAlts } : {}),
    ...(dbVisualIntentQueries ? { visualIntentQueries: dbVisualIntentQueries } : {}),
    ...(dbGuessHistogram ? { guessHistogram: dbGuessHistogram } : {}),
    ...(cardType ? { cardType } : {}),
    ...(verificationStatus ? { verificationStatus } : {}),
    ...(dbMythFact ? { mythFact: dbMythFact } : {}),
    ...(parsedTimeline ? { timelineEvents: parsedTimeline } : {}),
    ...(seriesSlug ? { seriesSlug } : {}),
    tr: {
      slug: row.slug,
      title: titleTr,
      factText: summaryTr,
      deepDiveDetail: detailTr,
      sourceHint: resolvedSourceName,
      sourceName: resolvedSourceName,
      sourceUrl: safeSourceUrl,
      tag: visual.tagTr,
      quiz:
        parseStoredQuiz(row.quiz_tr) ||
        buildSynthesizedQuiz({
          category,
          question: questionTr,
          minVal,
          maxVal,
          answerVal,
          unit: unitTr,
          summary: summaryTr,
          detail: detailTr,
          seedStr: `${row.slug}-tr`,
          lang: 'tr',
          title: titleTr,
          sourceName: resolvedSourceName,
        }),
      guessChallenge: guessTr,
    },
    en: {
      slug: row.slug,
      title: titleEn,
      factText: summaryEn,
      deepDiveDetail: detailEn,
      sourceHint: resolvedSourceName,
      sourceName: resolvedSourceName,
      sourceUrl: safeSourceUrl,
      tag: visual.tagEn,
      quiz:
        parseStoredQuiz(row.quiz_en) ||
        buildSynthesizedQuiz({
          category,
          question: questionEn,
          minVal,
          maxVal,
          answerVal,
          unit: unitEn,
          summary: summaryEn,
          detail: detailEn,
          seedStr: `${row.slug}-en`,
          lang: 'en',
          title: titleEn,
          sourceName: resolvedSourceName,
        }),
      guessChallenge: guessEn,
    },
  };
}

export interface ServerFactEntry {
  fact: FactCard;
  updatedAt: Date;
}

export interface ServerFactsFetchResult {
  source: 'postgres' | 'local';
  entries: ServerFactEntry[];
}

function parseTimestamp(value?: string | Date | null, fallback = new Date()): Date {
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return value;
  }
  if (typeof value === 'string' && value.trim().length > 0) {
    const parsed = new Date(value);
    if (!Number.isNaN(parsed.getTime())) {
      return parsed;
    }
  }
  return fallback;
}

function buildStaticServerEntries(seedFacts = loadSeedFactsFromDisk()): ServerFactEntry[] {
  const defaultDate = new Date('2026-01-01T00:00:00.000Z');
  return seedFacts.map((fact) => ({
    fact: {
      ...fact,
      slug: getFactPrimarySlug(fact),
      sketchType: fact.sketchType || fact.id,
    },
    updatedAt: parseTimestamp(fact.createdAt, defaultDate),
  }));
}

function getFactsSnapshotCache(): FeedSnapshotCache<ServerFactsFetchResult> {
  if (!globalThis.__scrollyFactsSnapshotCache) {
    globalThis.__scrollyFactsSnapshotCache = new FeedSnapshotCache<ServerFactsFetchResult>({
      ttlMs: FEED_SNAPSHOT_TTL_MS,
      shouldCache: (result) => !hasDatabaseUrl() || result.source === 'postgres',
    });
  }
  return globalThis.__scrollyFactsSnapshotCache;
}

function getVocabularySnapshotCache(): FeedSnapshotCache<ServerVocabularyFetchResult> {
  if (!globalThis.__scrollyVocabularySnapshotCache) {
    globalThis.__scrollyVocabularySnapshotCache = new FeedSnapshotCache<ServerVocabularyFetchResult>({
      ttlMs: FEED_SNAPSHOT_TTL_MS,
      shouldCache: (result) => !hasDatabaseUrl() || result.source === 'postgres',
    });
  }
  return globalThis.__scrollyVocabularySnapshotCache;
}

function getActiveFactLangsCache(): FeedSnapshotCache<EnabledLanguageCode[]> {
  if (!globalThis.__scrollyActiveFactLangsCache) {
    globalThis.__scrollyActiveFactLangsCache = new FeedSnapshotCache<EnabledLanguageCode[]>({
      ttlMs: FEED_SNAPSHOT_TTL_MS,
      shouldCache: (langs) => langs.length > 0,
    });
  }
  return globalThis.__scrollyActiveFactLangsCache;
}

export function invalidateFactsSnapshotCache(): void {
  globalThis.__scrollyFactsSnapshotCache?.invalidate();
  globalThis.__scrollyActiveFactLangsCache?.invalidate();
}

export function invalidateVocabularySnapshotCache(): void {
  globalThis.__scrollyVocabularySnapshotCache?.invalidate();
}

export function invalidateFeedSnapshotCaches(): void {
  invalidateFactsSnapshotCache();
  invalidateVocabularySnapshotCache();
}

async function loadFactsWithSourceUncached(): Promise<ServerFactsFetchResult> {
  const seedCache = getSeedFactsCache();
  const staticEntries = buildStaticServerEntries(seedCache.facts);

  if (!hasDatabaseUrl()) {
    Object.freeze(staticEntries);
    return Object.freeze({ source: 'local' as const, entries: staticEntries });
  }

  try {
    if (process.env.NEXT_PHASE !== 'phase-production-build') {
      await ensureSchema();
    }
    const pool = getPool();
    const result = await pool.query<DbFactRow>(
      'SELECT * FROM facts ORDER BY created_at DESC, id DESC'
    );

    if (result.rows.length === 0) {
      Object.freeze(staticEntries);
      return Object.freeze({ source: 'postgres' as const, entries: staticEntries });
    }

    const seenKeys = new Set<string>();
    const combined: ServerFactEntry[] = [];

    for (const row of result.rows) {
      const card = mapDbRowToFactCard(row, seedCache.facts);
      if (isRetiredDuplicateFact(card)) continue;
      const updatedAt = parseTimestamp(row.created_at ?? card.createdAt);
      const keys = [
        row.slug,
        getFactPrimarySlug(card),
        card.id,
        card.en.slug,
        card.tr.slug,
      ].filter(Boolean);
      keys.forEach((k) => seenKeys.add(k));
      combined.push({ fact: card, updatedAt });
    }

    for (const entry of staticEntries) {
      const f = entry.fact;
      if (isRetiredDuplicateFact(f)) continue;
      const keys = [getFactPrimarySlug(f), f.id, f.en.slug, f.tr.slug].filter(Boolean);
      const alreadyPresent = keys.some((k) => seenKeys.has(k));
      if (!alreadyPresent) {
        keys.forEach((k) => seenKeys.add(k));
        combined.push(entry);
      }
    }

    Object.freeze(combined);
    return Object.freeze({ source: 'postgres' as const, entries: combined });
  } catch (err) {
    console.error('[lib/db] fetchFactsWithSourceServer fallback to static facts:', err);
    Object.freeze(staticEntries);
    return Object.freeze({ source: 'local' as const, entries: staticEntries });
  }
}

export const fetchFactsWithSourceServer = cache(
  async (): Promise<ServerFactsFetchResult> => {
    return getFactsSnapshotCache().getOrLoad(loadFactsWithSourceUncached);
  }
);

export const getAllFactsWithTimestampsServer = cache(
  async (): Promise<ServerFactEntry[]> => {
    const result = await fetchFactsWithSourceServer();
    return result.entries;
  }
);

async function loadActiveFactLanguagesUncached(): Promise<EnabledLanguageCode[]> {
  const seedLangs = getIndexableFactLanguages(getSeedFactsCache().facts);
  if (!hasDatabaseUrl()) {
    return seedLangs;
  }

  try {
    if (process.env.NEXT_PHASE !== 'phase-production-build') {
      await ensureSchema();
    }
    const pool = getPool();
    const activeSet = new Set<EnabledLanguageCode>(seedLangs);
    const [baseRes, transRes] = await Promise.all([
      pool.query<{ has_tr: boolean; has_en: boolean }>(
        `SELECT
           EXISTS (
             SELECT 1 FROM facts
             WHERE title_tr IS NOT NULL AND TRIM(title_tr) <> ''
               AND summary_tr IS NOT NULL AND TRIM(summary_tr) <> ''
           ) AS has_tr,
           EXISTS (
             SELECT 1 FROM facts
             WHERE title_en IS NOT NULL AND TRIM(title_en) <> ''
               AND summary_en IS NOT NULL AND TRIM(summary_en) <> ''
           ) AS has_en`
      ),
      pool.query<{ lang: string }>(
        `SELECT DISTINCT t.key AS lang
         FROM facts, jsonb_each(facts.translations) AS t(key, val)
         WHERE facts.translations IS NOT NULL
           AND jsonb_typeof(facts.translations) = 'object'
           AND jsonb_typeof(t.val) = 'object'
           AND NULLIF(TRIM(COALESCE(t.val->>'title', '')), '') IS NOT NULL
           AND NULLIF(TRIM(COALESCE(t.val->>'factText', '')), '') IS NOT NULL`
      ),
    ]);

    if (baseRes.rows[0]?.has_tr) activeSet.add('tr');
    if (baseRes.rows[0]?.has_en) activeSet.add('en');
    const enabledLookup = new Set<string>(ENABLED_LANG_CODES);
    for (const row of transRes.rows) {
      const code = row.lang?.trim().toLowerCase();
      if (code && enabledLookup.has(code)) {
        activeSet.add(code as EnabledLanguageCode);
      }
    }

    const ordered = ENABLED_LANG_CODES.filter((code) => activeSet.has(code));
    return ordered.length > 0 ? ordered : ['tr', 'en'];
  } catch (err) {
    console.warn('[lib/db] getActiveFactLanguagesServer fallback to seed languages:', err);
    return seedLangs.length > 0 ? seedLangs : ['tr', 'en'];
  }
}

export const getActiveFactLanguagesServer = cache(
  async (): Promise<EnabledLanguageCode[]> => {
    return getActiveFactLangsCache().getOrLoad(loadActiveFactLanguagesUncached);
  }
);

export interface PaginatedFactsQueryOptions {
  offset?: number;
  limit?: number;
  category?: CategoryId | null;
  ids?: string[];
}

export interface PaginatedFactsServerResult {
  source: 'postgres' | 'local';
  facts: FactCard[];
  total: number;
  offset: number;
  limit: number;
  hasMore: boolean;
}

export async function fetchPaginatedFactsWithSourceServer(
  options: PaginatedFactsQueryOptions = {}
): Promise<PaginatedFactsServerResult> {
  const seedFacts = getSeedFactsCache().facts.filter((fact) => !isRetiredDuplicateFact(fact));
  const category = options.category ?? null;
  const requestedIds = Array.isArray(options.ids)
    ? Array.from(
        new Set(
          options.ids
            .map((id) => id.trim())
            .filter((id) => id.length > 0)
        )
      ).slice(0, 50)
    : [];
  const offset =
    typeof options.offset === 'number' && Number.isFinite(options.offset) && options.offset >= 0
      ? Math.floor(options.offset)
      : 0;
  const limit =
    typeof options.limit === 'number' && Number.isFinite(options.limit) && options.limit > 0
      ? Math.min(500, Math.floor(options.limit))
      : 30;

  const buildLocalPage = (source: 'postgres' | 'local'): PaginatedFactsServerResult => {
    if (requestedIds.length > 0) {
      const idSet = new Set(requestedIds);
      const matched = seedFacts.filter(
        (fact) =>
          idSet.has(fact.id) ||
          idSet.has(getFactPrimarySlug(fact)) ||
          (fact.en?.slug ? idSet.has(fact.en.slug) : false) ||
          (fact.tr?.slug ? idSet.has(fact.tr.slug) : false)
      );
      return {
        source,
        facts: matched,
        total: matched.length,
        offset: 0,
        limit: matched.length || limit,
        hasMore: false,
      };
    }

    const ordered =
      category !== null
        ? seedFacts.filter((fact) => fact.category === category)
        : interleaveFactsByCategory(seedFacts);
    const sliced = ordered.slice(offset, offset + limit);
    return {
      source,
      facts: sliced,
      total: ordered.length,
      offset,
      limit,
      hasMore: offset + sliced.length < ordered.length,
    };
  };

  if (!hasDatabaseUrl()) {
    return buildLocalPage('local');
  }

  try {
    if (process.env.NEXT_PHASE !== 'phase-production-build') {
      await ensureSchema();
    }
    const pool = getPool();

    if (requestedIds.length > 0) {
      const numericIds = requestedIds
        .filter((val) => /^\d+$/.test(val))
        .map((val) => Number(val));
      const res = await pool.query<DbFactRow>(
        `SELECT * FROM facts
         WHERE slug = ANY($1::text[])
            OR ($2::int[] IS NOT NULL AND id = ANY($2::int[]))`,
        [requestedIds, numericIds.length > 0 ? numericIds : null]
      );
      const seenIds = new Set<string>();
      const hydrated: FactCard[] = [];
      for (const row of res.rows) {
        const card = mapDbRowToFactCard(row, seedFacts);
        if (isRetiredDuplicateFact(card) || seenIds.has(card.id)) continue;
        seenIds.add(card.id);
        hydrated.push(card);
      }
      // Also match any requested IDs present only in local seed shards
      const idSet = new Set(requestedIds);
      for (const fact of seedFacts) {
        if (seenIds.has(fact.id)) continue;
        if (
          idSet.has(fact.id) ||
          idSet.has(getFactPrimarySlug(fact)) ||
          (fact.en?.slug ? idSet.has(fact.en.slug) : false) ||
          (fact.tr?.slug ? idSet.has(fact.tr.slug) : false)
        ) {
          seenIds.add(fact.id);
          hydrated.push(fact);
        }
      }
      return {
        source: 'postgres',
        facts: hydrated,
        total: hydrated.length,
        offset: 0,
        limit: hydrated.length || limit,
        hasMore: false,
      };
    }

    const whereSql = category !== null ? 'WHERE category = $1' : '';
    const countParams = category !== null ? [category] : [];
    const pageParams = category !== null ? [category, limit, offset] : [limit, offset];
    const limitParamIdx = category !== null ? 2 : 1;
    const offsetParamIdx = category !== null ? 3 : 2;

    const [countRes, rowsRes] = await Promise.all([
      pool.query<{ total: string }>(`SELECT COUNT(*)::text AS total FROM facts ${whereSql}`, countParams),
      pool.query<DbFactRow>(
        `SELECT * FROM facts
         ${whereSql}
         ORDER BY created_at DESC, id DESC
         LIMIT $${limitParamIdx} OFFSET $${offsetParamIdx}`,
        pageParams
      ),
    ]);

    const dbTotal = Number(countRes.rows[0]?.total ?? 0);
    if (dbTotal === 0) {
      return buildLocalPage('postgres');
    }

    const mapped = rowsRes.rows
      .map((row) => mapDbRowToFactCard(row, seedFacts))
      .filter((card) => !isRetiredDuplicateFact(card));
    const orderedPage = category !== null ? mapped : interleaveFactsByCategory(mapped);

    return {
      source: 'postgres',
      facts: orderedPage,
      total: dbTotal,
      offset,
      limit,
      hasMore: offset + rowsRes.rows.length < dbTotal,
    };
  } catch (err) {
    console.error('[lib/db] fetchPaginatedFactsWithSourceServer fallback to static facts:', err);
    return buildLocalPage('local');
  }
}

// =========================================================================
// Live Vocabulary Cards (Postgres `vocabulary_cards` + static fallback)
// =========================================================================

interface DbVocabularyRow {
  id: string;
  word: string;
  phonetic: string | null;
  part_of_speech: string | null;
  cefr_level: string | null;
  synonyms: unknown;
  meaning_tr: string;
  definition_en: string;
  example_en: string;
  example_tr: string;
  quiz_options: unknown;
  correct_index: number | null;
  gif_url: string | null;
  media_type?: string | null;
  media_source?: string | null;
  media_credit?: string | null;
  poster_url?: string | null;
  gif_query: string | null;
  target_lang?: string | null;
  native_lang?: string | null;
  romanization?: string | null;
  exam_tags?: string[] | null;
  nuance_native?: string | null;
  media_provider?: string | null;
  media_mp4_url?: string | null;
  media_poster_url?: string | null;
  media_aspect_ratio?: string | null;
  media_alternatives?: unknown;
  visual_intent_queries?: unknown;
  created_at: Date | string | null;
}

const VALID_PARTS_OF_SPEECH = new Set<VocabPartOfSpeech>(['isim', 'sıfat', 'fiil', 'zarf', 'edat']);

const PART_OF_SPEECH_ALIASES: Record<string, VocabPartOfSpeech> = {
  noun: 'isim',
  adjective: 'sıfat',
  adj: 'sıfat',
  sifat: 'sıfat',
  verb: 'fiil',
  adverb: 'zarf',
  adv: 'zarf',
  preposition: 'edat',
  prep: 'edat',
};

function normalizePartOfSpeech(raw: unknown): VocabPartOfSpeech {
  const clean = String(raw || '').trim().toLowerCase();
  if (VALID_PARTS_OF_SPEECH.has(clean as VocabPartOfSpeech)) {
    return clean as VocabPartOfSpeech;
  }
  return PART_OF_SPEECH_ALIASES[clean] ?? 'isim';
}

function parseVocabQuizOptions(
  raw: unknown
): [string, string, string] | [string, string, string, string] | null {
  let candidate = raw;
  if (typeof raw === 'string') {
    try {
      candidate = JSON.parse(raw);
    } catch {
      return null;
    }
  }
  if (!Array.isArray(candidate) || (candidate.length !== 3 && candidate.length !== 4)) return null;
  const opts = candidate
    .map((opt) => (typeof opt === 'string' ? opt.trim() : ''))
    .filter(Boolean)
    .slice(0, 4);
  if (opts.length === 3) return [opts[0], opts[1], opts[2]];
  if (opts.length === 4) return [opts[0], opts[1], opts[2], opts[3]];
  return null;
}

function parseVocabSynonyms(raw: unknown): string[] {
  let candidate = raw;
  if (typeof raw === 'string') {
    try {
      candidate = JSON.parse(raw);
    } catch {
      return [];
    }
  }
  if (!Array.isArray(candidate)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of candidate) {
    if (typeof item !== 'string') continue;
    const clean = item.trim().slice(0, 48);
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(clean);
    if (out.length >= 4) break;
  }
  return out;
}

function normalizeCefrLevel(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const clean = raw.trim().toUpperCase();
  if (/^(A1|A2|B1|B2|C1|C2|B1\/B2|B2\/C1|C1\/C2)$/.test(clean)) {
    return clean;
  }
  return undefined;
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

export function mapDbVocabularyRow(row: DbVocabularyRow): VocabularyCard | null {
  const word = String(row.word || '').trim();
  const meaningTr = String(row.meaning_tr || '').trim();
  const quizOptions = parseVocabQuizOptions(row.quiz_options);
  if (!word || !meaningTr || !quizOptions) return null;
  const rawIndex = Number(row.correct_index ?? 0);
  const maxIdx = (quizOptions.length - 1) as 0 | 1 | 2 | 3;
  const correctIndex: 0 | 1 | 2 | 3 =
    rawIndex >= 0 && rawIndex <= maxIdx ? (rawIndex as 0 | 1 | 2 | 3) : 0;
  const cefrLevel = normalizeCefrLevel(row.cefr_level) ?? 'B2';
  const synonyms = parseVocabSynonyms(row.synonyms);
  const gifUrl = sanitizeHttpsMediaUrl(row.gif_url);
  const posterUrl = sanitizeHttpsMediaUrl(row.poster_url);
  const gifQuery = typeof row.gif_query === 'string' && row.gif_query.trim() ? row.gif_query.trim() : undefined;
  const mediaMp4Url = sanitizeHttpsMediaUrl(row.media_mp4_url);
  const mediaPosterUrl = sanitizeHttpsMediaUrl(row.media_poster_url);
  const examTags = parseStringArray(row.exam_tags);
  const mediaAlternatives = parseMediaAlternatives(row.media_alternatives);
  const visualIntentQueries = parseStringRecord(row.visual_intent_queries);

  return {
    id: String(row.id || `vocab-db-${word.toLowerCase()}`).trim(),
    category: 'vocabulary',
    word,
    phonetic: String(row.phonetic || '').trim(),
    partOfSpeech: normalizePartOfSpeech(row.part_of_speech),
    cefrLevel,
    ...(synonyms.length > 0 ? { synonyms } : { synonyms: [] }),
    meaningTr,
    definitionEn: String(row.definition_en || '').trim(),
    exampleEn: String(row.example_en || '').trim(),
    exampleTr: String(row.example_tr || '').trim(),
    quizOptions,
    correctIndex,
    ...(gifUrl ? { gifUrl } : {}),
    ...(gifQuery ? { gifQuery } : {}),
    ...(row.media_type?.trim() ? { mediaType: row.media_type.trim() } : {}),
    ...(row.media_source?.trim() ? { mediaSource: row.media_source.trim() } : {}),
    ...(row.media_credit?.trim() ? { mediaCredit: row.media_credit.trim() } : {}),
    ...(posterUrl ? { posterUrl } : {}),
    ...(row.target_lang?.trim() ? { targetLang: row.target_lang.trim() } : {}),
    ...(row.native_lang?.trim() ? { nativeLang: row.native_lang.trim() } : {}),
    ...(row.romanization?.trim() ? { romanization: row.romanization.trim() } : {}),
    ...(examTags ? { examTags } : {}),
    ...(row.nuance_native?.trim() ? { nuanceNative: row.nuance_native.trim() } : {}),
    ...(row.media_provider?.trim() ? { mediaProvider: row.media_provider.trim() } : {}),
    ...(mediaMp4Url ? { mediaMp4Url } : {}),
    ...(mediaPosterUrl ? { mediaPosterUrl } : {}),
    ...(row.media_aspect_ratio?.trim() ? { mediaAspectRatio: row.media_aspect_ratio.trim() } : {}),
    ...(mediaAlternatives ? { mediaAlternatives } : {}),
    ...(visualIntentQueries ? { visualIntentQueries } : {}),
  };
}

export interface ServerVocabularyFetchResult {
  source: 'postgres' | 'local';
  vocabulary: VocabularyCard[];
}

/**
 * Reads vocabulary cards via the shared 60-second in-process TTL snapshot cache with
 * single-flight coalescing. Call `invalidateVocabularySnapshotCache()` after writes so newly
 * generated cards appear immediately without redeploying. Postgres rows win over static cards
 * that share the same lowercase word or id.
 */
async function loadVocabularyWithSourceUncached(): Promise<ServerVocabularyFetchResult> {
  const staticCards = getVocabularyFacts();
  const staticByWord = new Map<string, VocabularyCard>();
  for (const card of staticCards) {
    staticByWord.set(card.word.trim().toLowerCase(), card);
  }

  const mergeCards = (primary: VocabularyCard[]): VocabularyCard[] => {
    const seenWords = new Set<string>();
    const seenIds = new Set<string>();
    const merged: VocabularyCard[] = [];
    for (const rawCard of [...primary, ...staticCards]) {
      const wordKey = rawCard.word.trim().toLowerCase();
      const pairKey = `${wordKey}::${(rawCard.targetLang || 'en').toLowerCase()}::${(rawCard.nativeLang || 'tr').toLowerCase()}`;
      if (!wordKey || seenWords.has(pairKey) || seenIds.has(rawCard.id)) continue;
      seenWords.add(pairKey);
      seenIds.add(rawCard.id);

      const staticMatch = staticByWord.get(wordKey);
      const synonyms =
        Array.isArray(rawCard.synonyms) && rawCard.synonyms.length > 0
          ? rawCard.synonyms
          : staticMatch?.synonyms;
      const gifQuery = rawCard.gifQuery || staticMatch?.gifQuery;
      const cefrLevel =
        rawCard.cefrLevel && rawCard.cefrLevel !== 'B2'
          ? rawCard.cefrLevel
          : staticMatch?.cefrLevel || rawCard.cefrLevel || 'B2';

      merged.push({
        ...rawCard,
        cefrLevel,
        ...(Array.isArray(synonyms) ? { synonyms } : {}),
        ...(gifQuery ? { gifQuery } : {}),
      });
    }
    Object.freeze(merged);
    return merged;
  };

  if (!hasDatabaseUrl()) {
    return Object.freeze({ source: 'local' as const, vocabulary: mergeCards([]) });
  }

  try {
    if (process.env.NEXT_PHASE !== 'phase-production-build') {
      await ensureSchema();
    }
    const pool = getPool();
    const res = await pool.query<DbVocabularyRow>(
      `SELECT id, word, phonetic, part_of_speech, cefr_level, synonyms,
              meaning_tr, definition_en, example_en, example_tr,
              quiz_options, correct_index, gif_url, gif_query,
              media_type, media_source, media_credit, poster_url,
              target_lang, native_lang, romanization, exam_tags, nuance_native,
              media_provider, media_mp4_url, media_poster_url, media_aspect_ratio,
              media_alternatives, visual_intent_queries, created_at
       FROM vocabulary_cards
       ORDER BY created_at DESC, word ASC`
    );
    const dbCards = res.rows
      .map(mapDbVocabularyRow)
      .filter((card): card is VocabularyCard => card !== null);
    return Object.freeze({ source: 'postgres' as const, vocabulary: mergeCards(dbCards) });
  } catch (err) {
    console.error('[lib/db] fetchVocabularyWithSourceServer fallback to static vocabulary:', err);
    return Object.freeze({ source: 'local' as const, vocabulary: mergeCards([]) });
  }
}

export async function fetchVocabularyWithSourceServer(): Promise<ServerVocabularyFetchResult> {
  return getVocabularySnapshotCache().getOrLoad(loadVocabularyWithSourceUncached);
}

export interface PaginatedVocabularyQueryOptions {
  offset?: number;
  limit?: number;
  nativeLang?: string;
  targetLang?: string;
  cefrLevel?: string;
}

export interface PaginatedVocabularyServerResult {
  source: 'postgres' | 'local';
  vocabulary: VocabularyCard[];
  total: number;
  offset: number;
  limit: number;
  hasMore: boolean;
}

export async function fetchPaginatedVocabularyWithSourceServer(
  options: PaginatedVocabularyQueryOptions = {}
): Promise<PaginatedVocabularyServerResult> {
  const nativeLang = options.nativeLang?.trim().toLowerCase() || undefined;
  const targetLang = options.targetLang?.trim().toLowerCase() || undefined;
  const cefrLevel = options.cefrLevel?.trim().toUpperCase() || undefined;
  const offset =
    typeof options.offset === 'number' && Number.isFinite(options.offset) && options.offset >= 0
      ? Math.floor(options.offset)
      : 0;
  const limit =
    typeof options.limit === 'number' && Number.isFinite(options.limit) && options.limit > 0
      ? Math.min(200, Math.floor(options.limit))
      : 24;

  const filterStatic = (): VocabularyCard[] =>
    getVocabularyFacts().filter((card) => {
      const cardTarget = (card.targetLang || 'en').toLowerCase();
      const cardNative = (card.nativeLang || 'tr').toLowerCase();
      if (targetLang && cardTarget !== targetLang) return false;
      if (nativeLang && cardNative !== nativeLang) return false;
      if (cefrLevel && cefrLevel !== 'ALL') {
        const tokens = (card.cefrLevel || 'B2').toUpperCase().split(/[^A-Z0-9]+/);
        if (!tokens.includes(cefrLevel)) return false;
      }
      return true;
    });

  const buildLocalPage = (source: 'postgres' | 'local'): PaginatedVocabularyServerResult => {
    const filtered = filterStatic();
    const sliced = filtered.slice(offset, offset + limit);
    return {
      source,
      vocabulary: sliced,
      total: filtered.length,
      offset,
      limit,
      hasMore: offset + sliced.length < filtered.length,
    };
  };

  if (!hasDatabaseUrl()) {
    return buildLocalPage('local');
  }

  try {
    if (process.env.NEXT_PHASE !== 'phase-production-build') {
      await ensureSchema();
    }
    const pool = getPool();
    const clauses: string[] = [];
    const filterParams: unknown[] = [];
    if (targetLang) {
      filterParams.push(targetLang);
      clauses.push(`LOWER(COALESCE(target_lang, 'en')) = $${filterParams.length}`);
    }
    if (nativeLang) {
      filterParams.push(nativeLang);
      clauses.push(`LOWER(COALESCE(native_lang, 'tr')) = $${filterParams.length}`);
    }
    if (cefrLevel && cefrLevel !== 'ALL') {
      filterParams.push(`%${cefrLevel}%`);
      clauses.push(`UPPER(COALESCE(cefr_level, 'B2')) LIKE $${filterParams.length}`);
    }
    const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
    const pageParams = [...filterParams, limit, offset];
    const limitIdx = filterParams.length + 1;
    const offsetIdx = filterParams.length + 2;

    const [countRes, rowsRes] = await Promise.all([
      pool.query<{ total: string }>(
        `SELECT COUNT(*)::text AS total FROM vocabulary_cards ${whereSql}`,
        filterParams
      ),
      pool.query<DbVocabularyRow>(
        `SELECT id, word, phonetic, part_of_speech, cefr_level, synonyms,
                meaning_tr, definition_en, example_en, example_tr,
                quiz_options, correct_index, gif_url, gif_query,
                media_type, media_source, media_credit, poster_url,
                target_lang, native_lang, romanization, exam_tags, nuance_native,
                media_provider, media_mp4_url, media_poster_url, media_aspect_ratio,
                media_alternatives, visual_intent_queries, created_at
         FROM vocabulary_cards
         ${whereSql}
         ORDER BY created_at DESC, word ASC
         LIMIT $${limitIdx} OFFSET $${offsetIdx}`,
        pageParams
      ),
    ]);

    const dbTotal = Number(countRes.rows[0]?.total ?? 0);
    if (dbTotal === 0) {
      return buildLocalPage('postgres');
    }

    const dbCards = rowsRes.rows
      .map(mapDbVocabularyRow)
      .filter((card): card is VocabularyCard => card !== null);

    return {
      source: 'postgres',
      vocabulary: dbCards,
      total: dbTotal,
      offset,
      limit,
      hasMore: offset + rowsRes.rows.length < dbTotal,
    };
  } catch (err) {
    console.warn('[lib/db] fetchPaginatedVocabularyWithSourceServer fallback to local:', err);
    return buildLocalPage('local');
  }
}

// =========================================================================
// Database Status Report (`GET /api/db-status`)
// =========================================================================

const GIF_HOURLY_LIMIT_DISPLAY = 90;
const GIF_API_HARD_LIMIT_DISPLAY = 100;
const CARD_GENERATION_INTERVAL_HOURS = 12;

export interface GifQuotaReport {
  used: number;
  limit: number;
  apiHardLimit: number;
  remaining: number;
  windowStartedAt: string | null;
  nextResetAt: string | null;
}

export interface SchedulerReport {
  isGeneratingCards: boolean;
  isMatchingGifs: boolean;
  cardGenerationIntervalHours: number;
}

export interface DatabaseStatusReport {
  ok: boolean;
  databaseConfigured: boolean;
  source: 'postgres' | 'local';
  factsCount: number;
  vocabularyCount: number;
  totalCards: number;
  cardsWithGif: number;
  cardsMissingGif: number;
  hourlyGifQuotaUsed: string;
  gifQuota: GifQuotaReport;
  nextGifWindowResetAt: string | null;
  last100CardRunAt: string | null;
  next100CardRunAt: string | null;
  scheduler: SchedulerReport;
  byCategory: Record<string, number>;
  latestFacts: Array<{ slug: string; category: string; created_at: string | null }>;
  checkedAt: string;
  error?: string;
}

function readLocalMemoryGifQuota(): GifQuotaReport {
  const now = Date.now();
  const cutoff = now - 3_600_000;
  const g = globalThis as typeof globalThis & { __scrollyGifQuotaTimestamps?: number[] };
  const raw = Array.isArray(g.__scrollyGifQuotaTimestamps) ? g.__scrollyGifQuotaTimestamps : [];
  const active = raw.filter((ts) => typeof ts === 'number' && ts > cutoff && ts <= now + 60_000);
  const used = Math.min(GIF_HOURLY_LIMIT_DISPLAY, active.length);
  const remaining = Math.max(0, GIF_HOURLY_LIMIT_DISPLAY - used);
  const oldest = active.length > 0 ? active[0] : null;
  return {
    used,
    limit: GIF_HOURLY_LIMIT_DISPLAY,
    apiHardLimit: GIF_API_HARD_LIMIT_DISPLAY,
    remaining,
    windowStartedAt: oldest !== null ? new Date(oldest).toISOString() : null,
    nextResetAt: oldest !== null ? new Date(oldest + 3_600_000).toISOString() : null,
  };
}

export async function getDatabaseStatusReport(): Promise<DatabaseStatusReport> {
  const checkedAt = new Date().toISOString();

  const buildLocalReport = (error?: string): DatabaseStatusReport => {
    const seedFacts = loadSeedFactsFromDisk();
    const staticVocab = getVocabularyFacts();
    const vocabCount = staticVocab.length;
    const byCategory: Record<string, number> = {};
    let cardsWithGif = 0;
    for (const fact of seedFacts) {
      byCategory[fact.category] = (byCategory[fact.category] ?? 0) + 1;
      if (fact.gifUrl && fact.gifUrl.trim().length > 0) {
        cardsWithGif += 1;
      }
    }
    for (const vocab of staticVocab) {
      if (vocab.gifUrl && vocab.gifUrl.trim().length > 0) {
        cardsWithGif += 1;
      }
    }
    const gifQuota = readLocalMemoryGifQuota();
    const totalCards = seedFacts.length + vocabCount;
    return {
      ok: !error,
      databaseConfigured: hasDatabaseUrl(),
      source: 'local',
      factsCount: seedFacts.length,
      vocabularyCount: vocabCount,
      totalCards,
      cardsWithGif,
      cardsMissingGif: Math.max(0, totalCards - cardsWithGif),
      hourlyGifQuotaUsed: `${gifQuota.used} / ${GIF_HOURLY_LIMIT_DISPLAY}`,
      gifQuota,
      nextGifWindowResetAt: gifQuota.nextResetAt,
      last100CardRunAt: null,
      next100CardRunAt: null,
      scheduler: {
        isGeneratingCards: false,
        isMatchingGifs: false,
        cardGenerationIntervalHours: CARD_GENERATION_INTERVAL_HOURS,
      },
      byCategory,
      latestFacts: [],
      checkedAt,
      ...(error ? { error } : {}),
    };
  };

  if (!hasDatabaseUrl()) {
    return buildLocalReport();
  }

  try {
    if (process.env.NEXT_PHASE !== 'phase-production-build') {
      await ensureSchema();
    }
    const pool = getPool();
    const [factsRes, vocabRes, categoryRes, latestRes, schedulerRes] = await Promise.all([
      pool.query<{ total: number; with_gif: number }>(
        `SELECT
           COUNT(*)::INT AS total,
           COUNT(*) FILTER (WHERE gif_url IS NOT NULL AND TRIM(gif_url) <> '')::INT AS with_gif
         FROM facts`
      ),
      pool.query<{ total: number; with_gif: number }>(
        `SELECT
           COUNT(*)::INT AS total,
           COUNT(*) FILTER (WHERE gif_url IS NOT NULL AND TRIM(gif_url) <> '')::INT AS with_gif
         FROM vocabulary_cards`
      ),
      pool.query<{ category: string; count: number }>(
        `SELECT category, COUNT(*)::INT AS count
         FROM facts
         GROUP BY category
         ORDER BY category ASC`
      ),
      pool.query<{ slug: string; category: string; created_at: Date | string | null }>(
        `SELECT slug, category, created_at
         FROM facts
         ORDER BY created_at DESC NULLS LAST, id DESC
         LIMIT 10`
      ),
      pool.query<{
        last_card_generation_at: Date | string | null;
        gif_hour_window_start: Date | string | null;
        gif_requests_in_window: number;
        window_expired: boolean;
        card_lock_active: boolean;
        gif_lock_active: boolean;
      }>(
        `SELECT
           last_card_generation_at,
           gif_hour_window_start,
           gif_requests_in_window,
           (gif_hour_window_start IS NULL OR gif_hour_window_start <= NOW() - INTERVAL '1 hour') AS window_expired,
           (is_generating_cards = TRUE AND (card_lock_started_at IS NULL OR card_lock_started_at > NOW() - INTERVAL '30 minutes')) AS card_lock_active,
           (is_matching_gifs = TRUE AND (gif_lock_started_at IS NULL OR gif_lock_started_at > NOW() - INTERVAL '10 minutes')) AS gif_lock_active
         FROM scheduler_state
         WHERE id = 1`
      ),
    ]);

    const byCategory: Record<string, number> = {};
    for (const row of categoryRes.rows) {
      byCategory[row.category] = Number(row.count ?? 0);
    }

    const factsCount = Number(factsRes.rows[0]?.total ?? 0);
    const vocabularyCount = Number(vocabRes.rows[0]?.total ?? 0);
    const totalCards = factsCount + vocabularyCount;
    const cardsWithGif =
      Number(factsRes.rows[0]?.with_gif ?? 0) + Number(vocabRes.rows[0]?.with_gif ?? 0);
    const cardsMissingGif = Math.max(0, totalCards - cardsWithGif);

    const schedRow = schedulerRes.rows[0];
    const windowExpired = Boolean(schedRow?.window_expired ?? true);
    const rawUsed = Number(schedRow?.gif_requests_in_window ?? 0);
    const used = windowExpired
      ? 0
      : Math.min(GIF_HOURLY_LIMIT_DISPLAY, Math.max(0, Math.floor(rawUsed)));
    const remaining = Math.max(0, GIF_HOURLY_LIMIT_DISPLAY - used);

    const windowStartIso =
      !windowExpired && schedRow?.gif_hour_window_start
        ? new Date(schedRow.gif_hour_window_start).toISOString()
        : null;
    const nextResetAt = windowStartIso
      ? new Date(Date.parse(windowStartIso) + 3_600_000).toISOString()
      : null;

    const lastRunIso = schedRow?.last_card_generation_at
      ? new Date(schedRow.last_card_generation_at).toISOString()
      : null;
    const nextRunIso = lastRunIso
      ? new Date(Date.parse(lastRunIso) + CARD_GENERATION_INTERVAL_HOURS * 3_600_000).toISOString()
      : null;

    const gifQuota: GifQuotaReport = {
      used,
      limit: GIF_HOURLY_LIMIT_DISPLAY,
      apiHardLimit: GIF_API_HARD_LIMIT_DISPLAY,
      remaining,
      windowStartedAt: windowStartIso,
      nextResetAt,
    };

    return {
      ok: true,
      databaseConfigured: true,
      source: 'postgres',
      factsCount,
      vocabularyCount,
      totalCards: factsCount + vocabularyCount,
      cardsWithGif,
      cardsMissingGif,
      hourlyGifQuotaUsed: `${used} / ${GIF_HOURLY_LIMIT_DISPLAY}`,
      gifQuota,
      nextGifWindowResetAt: nextResetAt,
      last100CardRunAt: lastRunIso,
      next100CardRunAt: nextRunIso,
      scheduler: {
        isGeneratingCards: Boolean(schedRow?.card_lock_active),
        isMatchingGifs: Boolean(schedRow?.gif_lock_active),
        cardGenerationIntervalHours: CARD_GENERATION_INTERVAL_HOURS,
      },
      byCategory,
      latestFacts: latestRes.rows.map((row) => ({
        slug: row.slug,
        category: row.category,
        created_at:
          row.created_at instanceof Date
            ? row.created_at.toISOString()
            : row.created_at
              ? String(row.created_at)
              : null,
      })),
      checkedAt,
    };
  } catch (err) {
    console.error('[lib/db] getDatabaseStatusReport failed:', err);
    return buildLocalReport('database_unreachable');
  }
}

export const getAllFactsServer = cache(async (): Promise<FactCard[]> => {
  const entries = await getAllFactsWithTimestampsServer();
  return entries.map((entry) => entry.fact);
});

export const getFactsByCategoryServer = cache(
  async (category: CategoryId | 'all'): Promise<FactCard[]> => {
    const allFacts = await getAllFactsServer();
    if (category === 'all') return allFacts;
    return allFacts.filter((item) => item.category === category);
  }
);

export const getFactBySlugServer = cache(
  async (slug: string): Promise<FactCard | undefined> => {
    const normalized = slug.trim();
    if (!normalized) return undefined;

    const allFacts = await getAllFactsServer();
    const direct = allFacts.find(
      (item) =>
        item.slug === normalized ||
        getFactPrimarySlug(item) === normalized ||
        item.en.slug === normalized ||
        item.tr.slug === normalized ||
        item.id === normalized
    );
    if (direct) return direct;

    const legacyId = LEGACY_SLUG_TO_FACT_ID[normalized];
    return legacyId ? allFacts.find((item) => item.id === legacyId) : undefined;
  }
);

// =========================================================================
// Wave 1 Typed DB Helpers (`ui_translations`, `facts.translations`,
// filtered `vocabulary_cards`, `user_srs_queue`, `fact_guess_buckets`)
// =========================================================================

export async function getUiTranslationsServer(
  lang: string
): Promise<Record<string, string> | null> {
  const cleanLang = lang.trim().toLowerCase();
  if (!cleanLang || !hasDatabaseUrl()) return null;
  try {
    if (process.env.NEXT_PHASE !== 'phase-production-build') {
      await ensureSchema();
    }
    const pool = getPool();
    const res = await pool.query<{ strings: unknown }>(
      'SELECT strings FROM ui_translations WHERE lang = $1 LIMIT 1',
      [cleanLang]
    );
    const row = res.rows[0];
    return row ? parseStringRecord(row.strings) ?? null : null;
  } catch (err) {
    console.warn('[lib/db] getUiTranslationsServer failed for %s:', cleanLang, err);
    return null;
  }
}

export async function upsertUiTranslationsServer(
  lang: string,
  strings: Record<string, string>
): Promise<boolean> {
  const cleanLang = lang.trim().toLowerCase();
  if (!cleanLang || !hasDatabaseUrl()) return false;
  try {
    await ensureSchema();
    const pool = getPool();
    await pool.query(
      `INSERT INTO ui_translations (lang, strings, updated_at)
       VALUES ($1, $2::jsonb, NOW())
       ON CONFLICT (lang) DO UPDATE SET
         strings = EXCLUDED.strings,
         updated_at = NOW()`,
      [cleanLang, JSON.stringify(strings)]
    );
    return true;
  } catch (err) {
    console.warn('[lib/db] upsertUiTranslationsServer failed for %s:', cleanLang, err);
    return false;
  }
}

export async function getFactTranslationsServer(
  slug: string
): Promise<Record<string, unknown> | null> {
  const cleanSlug = slug.trim();
  if (!cleanSlug || !hasDatabaseUrl()) return null;
  try {
    if (process.env.NEXT_PHASE !== 'phase-production-build') {
      await ensureSchema();
    }
    const pool = getPool();
    const res = await pool.query<{ translations: unknown }>(
      'SELECT translations FROM facts WHERE slug = $1 LIMIT 1',
      [cleanSlug]
    );
    return res.rows[0] ? parseOptionalRecord(res.rows[0].translations) ?? null : null;
  } catch (err) {
    console.warn('[lib/db] getFactTranslationsServer failed for %s:', cleanSlug, err);
    return null;
  }
}

export async function upsertFactTranslationsServer(
  slug: string,
  translations: Record<string, unknown>,
  options?: { preserveExisting?: boolean }
): Promise<boolean> {
  const cleanSlug = slug.trim();
  if (!cleanSlug || !hasDatabaseUrl()) return false;
  try {
    await ensureSchema();
    const pool = getPool();
    const mergeExpr = options?.preserveExisting
      ? "$2::jsonb || COALESCE(facts.translations, '{}'::jsonb)"
      : "COALESCE(facts.translations, '{}'::jsonb) || $2::jsonb";
    const res = await pool.query(
      `UPDATE facts
       SET translations = ${mergeExpr}
       WHERE slug = $1`,
      [cleanSlug, JSON.stringify(translations)]
    );
    return (res.rowCount ?? 0) > 0;
  } catch (err) {
    console.warn('[lib/db] upsertFactTranslationsServer failed for %s:', cleanSlug, err);
    return false;
  }
}

export interface VocabularyFilterOptions {
  nativeLang?: string;
  targetLang?: string;
  cefrLevel?: string;
  limit?: number;
  offset?: number;
}

export async function getVocabularyCardsFilteredServer(
  options: VocabularyFilterOptions = {}
): Promise<ServerVocabularyFetchResult & { total?: number; hasMore?: boolean }> {
  const nativeLang = options.nativeLang?.trim().toLowerCase() || undefined;
  const targetLang = options.targetLang?.trim().toLowerCase() || undefined;
  const cefrLevel = options.cefrLevel?.trim().toUpperCase() || undefined;
  const offset =
    typeof options.offset === 'number' && Number.isFinite(options.offset) && options.offset >= 0
      ? Math.floor(options.offset)
      : 0;
  const limit =
    typeof options.limit === 'number' && options.limit > 0
      ? Math.min(1000, Math.floor(options.limit))
      : 500;

  const filterLocal = (cards: VocabularyCard[]): { items: VocabularyCard[]; total: number } => {
    const matched = cards.filter((card) => {
      const cardTarget = (card.targetLang || 'en').toLowerCase();
      const cardNative = (card.nativeLang || 'tr').toLowerCase();
      if (targetLang && cardTarget !== targetLang) return false;
      if (nativeLang && cardNative !== nativeLang) return false;
      if (cefrLevel && cefrLevel !== 'ALL') {
        const tokens = (card.cefrLevel || 'B2').toUpperCase().split(/[^A-Z0-9]+/);
        if (!tokens.includes(cefrLevel)) return false;
      }
      return true;
    });
    return {
      items: matched.slice(offset, offset + limit),
      total: matched.length,
    };
  };

  if (!hasDatabaseUrl()) {
    const local = filterLocal(getVocabularyFacts());
    return {
      source: 'local',
      vocabulary: local.items,
      total: local.total,
      hasMore: offset + local.items.length < local.total,
    };
  }

  try {
    if (process.env.NEXT_PHASE !== 'phase-production-build') {
      await ensureSchema();
    }
    const pool = getPool();
    const clauses: string[] = [];
    const filterParams: unknown[] = [];
    if (targetLang) {
      filterParams.push(targetLang);
      clauses.push(`LOWER(COALESCE(target_lang, 'en')) = $${filterParams.length}`);
    }
    if (nativeLang) {
      filterParams.push(nativeLang);
      clauses.push(`LOWER(COALESCE(native_lang, 'tr')) = $${filterParams.length}`);
    }
    if (cefrLevel && cefrLevel !== 'ALL') {
      filterParams.push(`%${cefrLevel}%`);
      clauses.push(`UPPER(COALESCE(cefr_level, 'B2')) LIKE $${filterParams.length}`);
    }
    const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
    const pageParams = [...filterParams, limit, offset];
    const limitIdx = filterParams.length + 1;
    const offsetIdx = filterParams.length + 2;

    const [countRes, res] = await Promise.all([
      pool.query<{ total: string }>(
        `SELECT COUNT(*)::text AS total FROM vocabulary_cards ${whereSql}`,
        filterParams
      ),
      pool.query<DbVocabularyRow>(
        `SELECT id, word, phonetic, part_of_speech, cefr_level, synonyms,
                meaning_tr, definition_en, example_en, example_tr,
                quiz_options, correct_index, gif_url, gif_query,
                media_type, media_source, media_credit, poster_url,
                target_lang, native_lang, romanization, exam_tags, nuance_native,
                media_provider, media_mp4_url, media_poster_url, media_aspect_ratio,
                media_alternatives, visual_intent_queries, created_at
         FROM vocabulary_cards
         ${whereSql}
         ORDER BY created_at DESC, word ASC
         LIMIT $${limitIdx} OFFSET $${offsetIdx}`,
        pageParams
      ),
    ]);

    const dbTotal = Number(countRes.rows[0]?.total ?? 0);
    const dbCards = res.rows
      .map(mapDbVocabularyRow)
      .filter((card): card is VocabularyCard => card !== null);
    if (dbTotal > 0) {
      return {
        source: 'postgres',
        vocabulary: dbCards,
        total: dbTotal,
        hasMore: offset + res.rows.length < dbTotal,
      };
    }
    const local = filterLocal(getVocabularyFacts());
    return {
      source: 'postgres',
      vocabulary: local.items,
      total: local.total,
      hasMore: offset + local.items.length < local.total,
    };
  } catch (err) {
    console.warn('[lib/db] getVocabularyCardsFilteredServer fallback to local:', err);
    const local = filterLocal(getVocabularyFacts());
    return {
      source: 'local',
      vocabulary: local.items,
      total: local.total,
      hasMore: offset + local.items.length < local.total,
    };
  }
}

export interface SrsQueueItem {
  id: number;
  deviceId: string;
  itemType: string;
  itemId: string;
  easeFactor: number;
  intervalDays: number;
  repetitions: number;
  nextReviewAt: string;
  lastReviewedAt: string | null;
  createdAt: string;
}

export interface UpsertSrsReviewInput {
  deviceId: string;
  itemType: string;
  itemId: string;
  quality: number; // 0..5 SM-2 recall quality
}

interface DbSrsRow {
  id: number;
  device_id: string;
  item_type: string;
  item_id: string;
  ease_factor: string | number;
  interval_days: number;
  repetitions: number;
  next_review_at: Date | string;
  last_reviewed_at: Date | string | null;
  created_at: Date | string;
}

function mapDbSrsRow(row: DbSrsRow): SrsQueueItem {
  return {
    id: Number(row.id),
    deviceId: row.device_id,
    itemType: row.item_type,
    itemId: row.item_id,
    easeFactor: Number(row.ease_factor ?? 2.5),
    intervalDays: Number(row.interval_days ?? 1),
    repetitions: Number(row.repetitions ?? 0),
    nextReviewAt: parseTimestamp(row.next_review_at).toISOString(),
    lastReviewedAt: row.last_reviewed_at ? parseTimestamp(row.last_reviewed_at).toISOString() : null,
    createdAt: parseTimestamp(row.created_at).toISOString(),
  };
}

export async function getDueSrsItemsServer(
  deviceId: string,
  options: { itemType?: string; limit?: number; includeFuture?: boolean } = {}
): Promise<SrsQueueItem[]> {
  const cleanDevice = deviceId.trim();
  if (!cleanDevice || !hasDatabaseUrl()) return [];
  const limit =
    typeof options.limit === 'number' && options.limit > 0
      ? Math.min(200, Math.floor(options.limit))
      : 40;
  try {
    await ensureSchema();
    const pool = getPool();
    const params: unknown[] = [cleanDevice];
    const clauses: string[] = ['device_id = $1'];
    if (options.itemType?.trim()) {
      params.push(options.itemType.trim());
      clauses.push(`item_type = $${params.length}`);
    }
    if (!options.includeFuture) {
      clauses.push('next_review_at <= NOW()');
    }
    params.push(limit);
    const res = await pool.query<DbSrsRow>(
      `SELECT * FROM user_srs_queue
       WHERE ${clauses.join(' AND ')}
       ORDER BY next_review_at ASC
       LIMIT $${params.length}`,
      params
    );
    return res.rows.map(mapDbSrsRow);
  } catch (err) {
    console.error('[lib/db] getDueSrsItemsServer failed:', err);
    throw err;
  }
}

export async function upsertSrsReviewServer(
  input: UpsertSrsReviewInput
): Promise<SrsQueueItem | null> {
  const deviceId = input.deviceId.trim();
  const itemType = normalizeSrsItemType(input.itemType);
  const itemId = input.itemId.trim();
  if (!deviceId || !itemId || !hasDatabaseUrl()) return null;

  const q = Math.max(0, Math.min(5, Math.round(input.quality)));
  try {
    await ensureSchema();
    const pool = getPool();
    const existingRes = await pool.query<DbSrsRow>(
      `SELECT * FROM user_srs_queue
       WHERE device_id = $1 AND item_type = $2 AND item_id = $3
       LIMIT 1`,
      [deviceId, itemType, itemId]
    );
    const existing = existingRes.rows[0];
    const nextState = computeSm2NextState(
      existing
        ? {
            itemType: normalizeSrsItemType(existing.item_type),
            itemId: existing.item_id,
            easeFactor: Number(existing.ease_factor ?? 2.5),
            intervalDays: Number(existing.interval_days ?? 1),
            repetitions: Number(existing.repetitions ?? 0),
            nextReviewAt: parseTimestamp(existing.next_review_at).toISOString(),
            lastReviewedAt: existing.last_reviewed_at
              ? parseTimestamp(existing.last_reviewed_at).toISOString()
              : null,
            createdAt: parseTimestamp(existing.created_at).toISOString(),
          }
        : { itemType, itemId },
      q
    );

    const res = await pool.query<DbSrsRow>(
      `INSERT INTO user_srs_queue (
         device_id, item_type, item_id, ease_factor, interval_days,
         repetitions, next_review_at, last_reviewed_at
       ) VALUES ($1, $2, $3, $4, $5, $6, $7::timestamptz, $8::timestamptz)
       ON CONFLICT (device_id, item_type, item_id) DO UPDATE SET
         ease_factor = EXCLUDED.ease_factor,
         interval_days = EXCLUDED.interval_days,
         repetitions = EXCLUDED.repetitions,
         next_review_at = EXCLUDED.next_review_at,
         last_reviewed_at = EXCLUDED.last_reviewed_at
       RETURNING *`,
      [
        deviceId,
        itemType,
        itemId,
        nextState.easeFactor,
        nextState.intervalDays,
        nextState.repetitions,
        nextState.nextReviewAt,
        nextState.lastReviewedAt,
      ]
    );
    return res.rows[0] ? mapDbSrsRow(res.rows[0]) : null;
  } catch (err) {
    console.error('[lib/db] upsertSrsReviewServer failed:', err);
    throw err;
  }
}

export interface FactGuessBucket {
  factSlug: string;
  bucketIndex: number;
  bucketMin: number | null;
  bucketMax: number | null;
  count: number;
  updatedAt: string;
}

export interface IncrementGuessBucketInput {
  factSlug: string;
  bucketIndex: number;
  bucketMin?: number | null;
  bucketMax?: number | null;
}

interface DbGuessBucketRow {
  fact_slug: string;
  bucket_index: number;
  bucket_min: string | number | null;
  bucket_max: string | number | null;
  count: number;
  updated_at: Date | string;
}

function mapDbGuessBucketRow(row: DbGuessBucketRow): FactGuessBucket {
  return {
    factSlug: row.fact_slug,
    bucketIndex: Number(row.bucket_index),
    bucketMin: row.bucket_min !== null && row.bucket_min !== undefined ? Number(row.bucket_min) : null,
    bucketMax: row.bucket_max !== null && row.bucket_max !== undefined ? Number(row.bucket_max) : null,
    count: Number(row.count ?? 0),
    updatedAt: parseTimestamp(row.updated_at).toISOString(),
  };
}

export async function getFactGuessHistogramServer(
  factSlug: string
): Promise<FactGuessBucket[]> {
  const cleanSlug = factSlug.trim();
  if (!cleanSlug || !hasDatabaseUrl()) return [];
  try {
    if (process.env.NEXT_PHASE !== 'phase-production-build') {
      await ensureSchema();
    }
    const pool = getPool();
    const res = await pool.query<DbGuessBucketRow>(
      `SELECT * FROM fact_guess_buckets
       WHERE fact_slug = $1
       ORDER BY bucket_index ASC`,
      [cleanSlug]
    );
    return res.rows.map(mapDbGuessBucketRow);
  } catch (err) {
    console.warn('[lib/db] getFactGuessHistogramServer failed for %s:', cleanSlug, err);
    return [];
  }
}

export async function incrementFactGuessBucketServer(
  input: IncrementGuessBucketInput
): Promise<FactGuessBucket[]> {
  const cleanSlug = input.factSlug.trim();
  const bucketIndex = Math.max(0, Math.floor(input.bucketIndex));
  if (!cleanSlug || !hasDatabaseUrl()) return [];
  try {
    await ensureSchema();
    const pool = getPool();
    await pool.query(
      `INSERT INTO fact_guess_buckets (fact_slug, bucket_index, bucket_min, bucket_max, count, updated_at)
       VALUES ($1, $2, $3, $4, 1, NOW())
       ON CONFLICT (fact_slug, bucket_index) DO UPDATE SET
         bucket_min = COALESCE(EXCLUDED.bucket_min, fact_guess_buckets.bucket_min),
         bucket_max = COALESCE(EXCLUDED.bucket_max, fact_guess_buckets.bucket_max),
         count = fact_guess_buckets.count + 1,
         updated_at = NOW()`,
      [cleanSlug, bucketIndex, input.bucketMin ?? null, input.bucketMax ?? null]
    );
    return getFactGuessHistogramServer(cleanSlug);
  } catch (err) {
    console.warn('[lib/db] incrementFactGuessBucketServer failed for %s:', cleanSlug, err);
    return [];
  }
}

