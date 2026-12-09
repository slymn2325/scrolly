import { getVocabularyFacts } from '@/data/vocabularyFacts';
import { getPool } from '@/lib/db/pool';
import { ensureSchema } from '@/lib/db/schema';
import {
  buildStaticServerEntries,
  loadSeedFactsFromDisk,
  mapDbRowToFactCard,
  mapDbVocabularyRow,
  parseTimestamp,
  type DbFactRow,
  type DbVocabularyRow,
  type ServerFactEntry,
  type ServerFactsFetchResult,
  type ServerVocabularyFetchResult,
} from '@/lib/db/seedFacts';
import type {
  ContentRepository,
  DatabaseStatusReport,
  FactGuessBucket,
  IncrementGuessBucketInput,
  PgQueryable,
  VocabularyFilterOptions,
} from '@/lib/repositories/types';
import type { VocabularyCard } from '@/types/vocabulary';
import { isRetiredDuplicateFact } from '@/utils/factsData';

const GIF_HOURLY_LIMIT_DISPLAY = 90;
const GIF_API_HARD_LIMIT_DISPLAY = 100;
const CARD_GENERATION_INTERVAL_HOURS = 12;

interface DbGuessBucketRow {
  fact_slug: string;
  bucket_index: number;
  bucket_min: string | number;
  bucket_max: string | number;
  count: number;
}

function mapDbGuessBucketRow(row: DbGuessBucketRow): FactGuessBucket {
  return {
    factSlug: row.fact_slug,
    bucketIndex: Number(row.bucket_index) || 0,
    bucketMin: Number(row.bucket_min) || 0,
    bucketMax: Number(row.bucket_max) || 0,
    count: Number(row.count) || 0,
  };
}

function parseJsonbHistogram(raw: unknown): Map<number, number> {
  const map = new Map<number, number>();
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return map;
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    const idx = Number(k);
    const cnt = Number(v);
    if (Number.isInteger(idx) && idx >= 0 && Number.isFinite(cnt) && cnt > 0) {
      map.set(idx, Math.floor(cnt));
    }
  }
  return map;
}

export function createContentPostgresRepository(injectedDb?: PgQueryable): ContentRepository {
  const getDb = async (): Promise<PgQueryable> => {
    if (injectedDb) return injectedDb;
    await ensureSchema();
    return getPool();
  };

  const repo: ContentRepository = {
    mode: 'postgres',

    isPersistent(): boolean {
      return true;
    },

    async fetchFacts(): Promise<ServerFactsFetchResult> {
      const seedFacts = loadSeedFactsFromDisk();
      try {
        const db = await getDb();
        const result = await db.query<DbFactRow>(
          `SELECT id, slug, category, title_tr, title_en, summary_tr, summary_en,
                  detail_tr, detail_en, question_tr, question_en, unit_tr, unit_en,
                  min_val, max_val, answer_val, sketch_type, visual_query, gif_url, gif_query,
                  media_type, media_source, media_credit, poster_url, quiz_tr, quiz_en,
                  source_name, source_url, likes_count, created_at, translations,
                  card_type, verification_status, related_slugs, media_alternatives,
                  visual_intent_queries, guess_histogram, myth_fact_payload, timeline_payload,
                  series_slug
           FROM facts
           ORDER BY id ASC`
        );

        if (!result.rows || result.rows.length === 0) {
          return { source: 'local', entries: buildStaticServerEntries(seedFacts) };
        }

        const entries: ServerFactEntry[] = [];
        for (const row of result.rows) {
          const fact = mapDbRowToFactCard(row, seedFacts);
          if (isRetiredDuplicateFact(fact)) continue;
          entries.push({
            fact,
            updatedAt: parseTimestamp(row.created_at),
          });
        }
        return { source: 'postgres', entries };
      } catch (err) {
        console.warn('[contentPostgresRepository.fetchFacts] Falling back to static:', err);
        return { source: 'local', entries: buildStaticServerEntries(seedFacts) };
      }
    },

    async fetchVocabulary(): Promise<ServerVocabularyFetchResult> {
      try {
        const db = await getDb();
        const res = await db.query<DbVocabularyRow>(
          `SELECT id, word, phonetic, part_of_speech, cefr_level, synonyms,
                  meaning_tr, definition_en, example_en, example_tr,
                  quiz_options, correct_index, gif_url, gif_query,
                  media_type, media_source, media_credit, poster_url,
                  target_lang, native_lang, romanization, exam_tags,
                  nuance_native, media_alternatives, visual_intent_queries, created_at
           FROM public.vocabulary_cards
           ORDER BY created_at DESC, id ASC`
        );
        const mapped = res.rows
          .map((row) => mapDbVocabularyRow(row))
          .filter((item): item is VocabularyCard => item !== null);
        if (mapped.length > 0) {
          return { source: 'postgres', vocabulary: mapped };
        }
      } catch (err) {
        console.warn('[contentPostgresRepository.fetchVocabulary] Falling back to static:', err);
      }
      return { source: 'local', vocabulary: getVocabularyFacts() };
    },

    async getVocabularyFiltered(
      options: VocabularyFilterOptions = {}
    ): Promise<{ source: 'postgres' | 'static'; cards: VocabularyCard[] }> {
      const targetLang = options.targetLang?.trim().toLowerCase() || '';
      const nativeLang = options.nativeLang?.trim().toLowerCase() || '';
      const cefrLevel = options.cefrLevel?.trim().toUpperCase() || '';
      const examTag = options.examTag?.trim().toUpperCase() || '';
      const limit = Math.min(500, Math.max(1, Math.floor(options.limit ?? 200)));

      try {
        const db = await getDb();
        const where: string[] = [];
        const params: unknown[] = [];

        if (targetLang) {
          params.push(targetLang);
          where.push(`LOWER(COALESCE(target_lang, 'en')) = $${params.length}`);
        }
        if (nativeLang) {
          params.push(nativeLang);
          where.push(`LOWER(COALESCE(native_lang, 'tr')) = $${params.length}`);
        }
        if (cefrLevel) {
          params.push(cefrLevel);
          where.push(`UPPER(COALESCE(cefr_level, '')) = $${params.length}`);
        }
        if (examTag) {
          params.push(examTag);
          where.push(`$${params.length} = ANY(exam_tags)`);
        }
        params.push(limit);

        const sql = `
          SELECT id, word, phonetic, part_of_speech, cefr_level, synonyms,
                 meaning_tr, definition_en, example_en, example_tr,
                 quiz_options, correct_index, gif_url, gif_query,
                 media_type, media_source, media_credit, poster_url,
                 target_lang, native_lang, romanization, exam_tags,
                 nuance_native, media_alternatives, visual_intent_queries, created_at
          FROM public.vocabulary_cards
          ${where.length > 0 ? `WHERE ${where.join(' AND ')}` : ''}
          ORDER BY created_at DESC, id ASC
          LIMIT $${params.length}`;

        const res = await db.query<DbVocabularyRow>(sql, params);
        const cards = res.rows
          .map((row) => mapDbVocabularyRow(row))
          .filter((item): item is VocabularyCard => item !== null);
        return { source: 'postgres', cards };
      } catch (err) {
        console.warn('[contentPostgresRepository.getVocabularyFiltered] Fallback to static:', err);
        const fallback = getVocabularyFacts().filter((card) => {
          if (targetLang && (card.targetLang || 'en').toLowerCase() !== targetLang) return false;
          if (nativeLang && (card.nativeLang || 'tr').toLowerCase() !== nativeLang) return false;
          if (cefrLevel && (card.cefrLevel || '').toUpperCase() !== cefrLevel) return false;
          if (examTag && !(card.examTags || []).some((t) => t.toUpperCase() === examTag)) return false;
          return true;
        });
        return { source: 'static', cards: fallback.slice(0, limit) };
      }
    },

    async getUiTranslations(lang: string): Promise<Record<string, string> | null> {
      const cleanLang = lang.trim().toLowerCase().slice(0, 16);
      if (!cleanLang) return null;
      try {
        const db = await getDb();
        const res = await db.query<{ strings: unknown }>(
          `SELECT strings FROM ui_translations WHERE lang = $1 LIMIT 1`,
          [cleanLang]
        );
        const raw = res.rows[0]?.strings;
        if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
        return raw as Record<string, string>;
      } catch {
        return null;
      }
    },

    async upsertUiTranslations(lang: string, strings: Record<string, string>): Promise<boolean> {
      const cleanLang = lang.trim().toLowerCase().slice(0, 16);
      if (!cleanLang) return false;
      try {
        const db = await getDb();
        await db.query(
          `INSERT INTO ui_translations (lang, strings, updated_at)
           VALUES ($1, $2::jsonb, NOW())
           ON CONFLICT (lang) DO UPDATE
           SET strings = EXCLUDED.strings, updated_at = NOW()`,
          [cleanLang, JSON.stringify(strings)]
        );
        return true;
      } catch {
        return false;
      }
    },

    async getFactTranslations(
      slug: string
    ): Promise<Record<string, Record<string, unknown>> | null> {
      const cleanSlug = slug.trim().slice(0, 200);
      if (!cleanSlug) return null;
      try {
        const db = await getDb();
        const res = await db.query<{ translations: unknown }>(
          `SELECT translations FROM facts WHERE slug = $1 OR sketch_type = $1 LIMIT 1`,
          [cleanSlug]
        );
        const raw = res.rows[0]?.translations;
        if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
        return raw as Record<string, Record<string, unknown>>;
      } catch {
        return null;
      }
    },

    async upsertFactTranslations(
      slug: string,
      lang: string,
      payload: Record<string, unknown>
    ): Promise<boolean> {
      const cleanSlug = slug.trim().slice(0, 200);
      const cleanLang = lang.trim().toLowerCase().slice(0, 16);
      if (!cleanSlug || !cleanLang) return false;
      try {
        const db = await getDb();
        await db.query(
          `UPDATE facts
           SET translations = COALESCE(translations, '{}'::jsonb) || jsonb_build_object($2::text, $3::jsonb)
           WHERE slug = $1 OR sketch_type = $1`,
          [cleanSlug, cleanLang, JSON.stringify(payload)]
        );
        return true;
      } catch {
        return false;
      }
    },

    async getFactGuessHistogram(
      slug: string
    ): Promise<{ buckets: FactGuessBucket[]; source: 'postgres' }> {
      const cleanSlug = slug.trim().slice(0, 200);
      if (!cleanSlug) return { buckets: [], source: 'postgres' };
      try {
        const db = await getDb();
        const res = await db.query<DbGuessBucketRow>(
          `SELECT fact_slug, bucket_index, bucket_min, bucket_max, count
           FROM fact_guess_buckets
           WHERE fact_slug = $1
           ORDER BY bucket_index ASC`,
          [cleanSlug]
        );
        return { buckets: res.rows.map(mapDbGuessBucketRow), source: 'postgres' };
      } catch {
        return { buckets: [], source: 'postgres' };
      }
    },

    async incrementFactGuessBucket(
      input: IncrementGuessBucketInput
    ): Promise<{ buckets: FactGuessBucket[]; source: 'postgres' }> {
      const cleanSlug = input.factSlug.trim().slice(0, 200);
      if (!cleanSlug) return { buckets: [], source: 'postgres' };
      const idx = Math.max(0, Math.min(200, Math.floor(input.bucketIndex)));
      try {
        const db = await getDb();
        await db.query(
          `INSERT INTO fact_guess_buckets (fact_slug, bucket_index, bucket_min, bucket_max, count, updated_at)
           VALUES ($1, $2, $3, $4, 1, NOW())
           ON CONFLICT (fact_slug, bucket_index) DO UPDATE
           SET count = fact_guess_buckets.count + 1,
               bucket_min = EXCLUDED.bucket_min,
               bucket_max = EXCLUDED.bucket_max,
               updated_at = NOW()`,
          [cleanSlug, idx, input.bucketMin, input.bucketMax]
        );
        const hist = await repo.getFactGuessHistogram(cleanSlug);
        return { buckets: hist.buckets, source: 'postgres' };
      } catch {
        return { buckets: [], source: 'postgres' };
      }
    },

    async readFactsHistogramColumn(slug: string): Promise<Map<number, number>> {
      try {
        const db = await getDb();
        const res = await db.query<{ guess_histogram: unknown }>(
          `SELECT guess_histogram FROM facts WHERE slug = $1 OR sketch_type = $1 LIMIT 1`,
          [slug]
        );
        return parseJsonbHistogram(res.rows[0]?.guess_histogram);
      } catch {
        return new Map();
      }
    },

    async syncFactsHistogramColumn(slug: string, buckets: FactGuessBucket[]): Promise<void> {
      if (buckets.length === 0) return;
      const histogramObj: Record<string, number> = {};
      for (const bucket of buckets) {
        if (bucket.count > 0) {
          histogramObj[String(bucket.bucketIndex)] = bucket.count;
        }
      }
      try {
        const db = await getDb();
        await db.query(
          `UPDATE facts SET guess_histogram = $2::jsonb WHERE slug = $1 OR sketch_type = $1`,
          [slug, JSON.stringify(histogramObj)]
        );
      } catch {
        // Non-fatal mirror update
      }
    },

    async getFactGifUrl(slugOrId: string): Promise<string | null> {
      if (!slugOrId) return null;
      try {
        const db = await getDb();
        const res = await db.query<{ gif_url: string | null }>(
          `SELECT gif_url FROM facts WHERE slug = $1 OR sketch_type = $1 LIMIT 1`,
          [slugOrId.trim().slice(0, 140)]
        );
        const url = res.rows[0]?.gif_url?.trim();
        return url && url.startsWith('http') ? url : null;
      } catch {
        return null;
      }
    },

    async updateFactGifUrl(slugOrId: string, gifUrl: string, gifQuery?: string): Promise<void> {
      if (!slugOrId || !gifUrl) return;
      try {
        const db = await getDb();
        await db.query(
          `UPDATE facts
           SET gif_url = $2, gif_query = COALESCE(NULLIF($3, ''), gif_query)
           WHERE slug = $1 OR sketch_type = $1`,
          [slugOrId.trim().slice(0, 140), gifUrl.trim().slice(0, 500), (gifQuery || '').trim().slice(0, 140)]
        );
      } catch {
        // Non-fatal
      }
    },

    async updateFactGifQueryOnly(slugOrId: string, gifQuery: string): Promise<void> {
      if (!slugOrId || !gifQuery) return;
      try {
        const db = await getDb();
        await db.query(
          `UPDATE facts SET gif_query = $2 WHERE slug = $1 OR sketch_type = $1`,
          [slugOrId.trim().slice(0, 140), gifQuery.trim().slice(0, 140)]
        );
      } catch {
        // Non-fatal
      }
    },

    async getVocabularyGifUrl(idOrWord: string, fallbackWord?: string): Promise<string | null> {
      if (!idOrWord && !fallbackWord) return null;
      try {
        const db = await getDb();
        const cleanKey = idOrWord.trim().slice(0, 140);
        const cleanWord = (fallbackWord || '').trim().slice(0, 140);
        const res = await db.query<{ gif_url: string | null }>(
          `SELECT gif_url FROM public.vocabulary_cards
           WHERE id = $1 OR LOWER(word) = LOWER($1) OR ($2 <> '' AND LOWER(word) = LOWER($2))
           LIMIT 1`,
          [cleanKey, cleanWord]
        );
        const url = res.rows[0]?.gif_url?.trim();
        return url && url.startsWith('http') ? url : null;
      } catch {
        return null;
      }
    },

    async updateVocabularyGifUrl(
      idOrWord: string,
      gifUrl: string,
      gifQuery?: string,
      fallbackWord?: string
    ): Promise<void> {
      if ((!idOrWord && !fallbackWord) || !gifUrl) return;
      try {
        const db = await getDb();
        await db.query(
          `UPDATE public.vocabulary_cards
           SET gif_url = $3, gif_query = COALESCE(NULLIF($4, ''), gif_query)
           WHERE id = $1 OR LOWER(word) = LOWER($1) OR ($2 <> '' AND LOWER(word) = LOWER($2))`,
          [
            idOrWord.trim().slice(0, 140),
            (fallbackWord || '').trim().slice(0, 140),
            gifUrl.trim().slice(0, 500),
            (gifQuery || '').trim().slice(0, 140),
          ]
        );
      } catch {
        // Non-fatal
      }
    },

    async updateVocabularyGifQueryOnly(
      idOrWord: string,
      gifQuery: string,
      fallbackWord?: string
    ): Promise<void> {
      if ((!idOrWord && !fallbackWord) || !gifQuery) return;
      try {
        const db = await getDb();
        await db.query(
          `UPDATE public.vocabulary_cards
           SET gif_query = $3
           WHERE id = $1 OR LOWER(word) = LOWER($1) OR ($2 <> '' AND LOWER(word) = LOWER($2))`,
          [idOrWord.trim().slice(0, 140), (fallbackWord || '').trim().slice(0, 140), gifQuery.trim().slice(0, 140)]
        );
      } catch {
        // Non-fatal
      }
    },

    async getRecentWordsForPair(
      targetLang: string,
      nativeLang: string,
      limit: number
    ): Promise<string[]> {
      try {
        const db = await getDb();
        const res = await db.query<{ word: string }>(
          `SELECT word
           FROM public.vocabulary_cards
           WHERE LOWER(COALESCE(target_lang, 'en')) = $1
             AND LOWER(COALESCE(native_lang, 'tr')) = $2
           ORDER BY created_at DESC
           LIMIT $3`,
          [targetLang.toLowerCase(), nativeLang.toLowerCase(), limit]
        );
        return res.rows.map((r) => String(r.word || '').trim()).filter(Boolean);
      } catch {
        return [];
      }
    },

    async getGenerationDedupContext(
      cardType: 'fact' | 'language',
      nativeLang: string,
      targetLang: string
    ) {
      try {
        const db = await getDb();
        if (cardType === 'language') {
          const vocabRes = await db.query<{ word: string }>(
            `SELECT word
             FROM vocabulary_cards
             WHERE LOWER(COALESCE(target_lang, 'en')) = $1
               AND LOWER(COALESCE(native_lang, 'tr')) = $2
             ORDER BY created_at DESC
             LIMIT 500`,
            [targetLang.toLowerCase(), nativeLang.toLowerCase()]
          );
          return {
            existingSlugs: [],
            existingTitles: [],
            existingSummaries: [],
            existingWords: vocabRes.rows.map((r) => r.word).filter(Boolean),
          };
        }

        const factsRes = await db.query<{
          slug: string;
          title_en: string | null;
          title_tr: string | null;
          summary_en: string | null;
          summary_tr: string | null;
        }>(
          `SELECT slug, title_en, title_tr, summary_en, summary_tr
           FROM facts
           ORDER BY created_at DESC, id DESC
           LIMIT 600`
        );

        const existingSlugs: string[] = [];
        const existingTitles: string[] = [];
        const existingSummaries: string[] = [];
        for (const r of factsRes.rows) {
          if (r.slug) existingSlugs.push(r.slug);
          if (r.title_en) existingTitles.push(r.title_en);
          if (r.title_tr) existingTitles.push(r.title_tr);
          if (r.summary_en) existingSummaries.push(r.summary_en);
          if (r.summary_tr) existingSummaries.push(r.summary_tr);
        }
        return { existingSlugs, existingTitles, existingSummaries, existingWords: [] };
      } catch {
        return { existingSlugs: [], existingTitles: [], existingSummaries: [], existingWords: [] };
      }
    },

    async selectTopMissedFacts(
      limit: number
    ): Promise<Array<{ slug: string; avgAccuracy: number | null }>> {
      try {
        const db = await getDb();
        const res = await db.query<{ slug: string; avg_accuracy: string | number | null }>(
          `SELECT slug, avg_accuracy
           FROM fact_engagement_summary
           ORDER BY
             CASE WHEN guess_attempts > 0 THEN 0 ELSE 1 END ASC,
             avg_accuracy ASC,
             guess_attempts DESC,
             created_at DESC
           LIMIT $1`,
          [limit]
        );
        return res.rows.map((r) => ({
          slug: r.slug,
          avgAccuracy: Number.isFinite(Number(r.avg_accuracy)) ? Math.round(Number(r.avg_accuracy)) : null,
        }));
      } catch {
        return [];
      }
    },

    async getDatabaseStatusReport(): Promise<DatabaseStatusReport> {
      const report: DatabaseStatusReport = {
        ok: false,
        databaseConfigured: true,
        connected: false,
        source: 'postgres',
        tables: {
          facts: 0,
          vocabularyCards: 0,
          profiles: 0,
          factEvents: 0,
          quizSubmissions: 0,
          gifCache: 0,
          stories: 0,
          challenges: 0,
          friendLeagues: 0,
          duelRooms: 0,
        },
        pendingGifCount: 0,
        gifQuota: {
          usedLastHour: 0,
          hourlyLimit: GIF_HOURLY_LIMIT_DISPLAY,
          apiHardLimit: GIF_API_HARD_LIMIT_DISPLAY,
          remaining: GIF_HOURLY_LIMIT_DISPLAY,
          resetAt: null,
          source: 'postgres',
        },
        scheduler: {
          lastCardGenerationAt: null,
          nextCardGenerationDueAt: null,
          intervalHours: CARD_GENERATION_INTERVAL_HOURS,
        },
      };

      try {
        const db = await getDb();
        const countRes = await db.query<{
          facts: string;
          vocabulary_cards: string;
          user_progress: string;
          fact_events: string;
          quiz_submissions: string;
          gif_cache: string;
          stories: string;
          challenges: string;
          friend_leagues: string;
          duel_rooms: string;
        }>(`
          SELECT
            (SELECT COUNT(*) FROM facts) AS facts,
            (SELECT COUNT(*) FROM public.vocabulary_cards) AS vocabulary_cards,
            (SELECT COUNT(*) FROM user_progress) AS user_progress,
            (SELECT COUNT(*) FROM fact_events) AS fact_events,
            (SELECT COUNT(*) FROM quiz_submissions) AS quiz_submissions,
            (SELECT COUNT(*) FROM gif_cache) AS gif_cache,
            (SELECT COUNT(*) FROM stories) AS stories,
            (SELECT COUNT(*) FROM challenges) AS challenges,
            (SELECT COUNT(*) FROM friend_leagues) AS friend_leagues,
            (SELECT COUNT(*) FROM duel_rooms) AS duel_rooms
        `);

        const row = countRes.rows[0];
        if (row) {
          report.ok = true;
          report.connected = true;
          report.tables = {
            facts: Number(row.facts) || 0,
            vocabularyCards: Number(row.vocabulary_cards) || 0,
            profiles: Number(row.user_progress) || 0,
            factEvents: Number(row.fact_events) || 0,
            quizSubmissions: Number(row.quiz_submissions) || 0,
            gifCache: Number(row.gif_cache) || 0,
            stories: Number(row.stories) || 0,
            challenges: Number(row.challenges) || 0,
            friendLeagues: Number(row.friend_leagues) || 0,
            duelRooms: Number(row.duel_rooms) || 0,
          };
        }
      } catch (err) {
        report.error = err instanceof Error ? err.message : String(err);
      }

      return report;
    },

    async queryRaw<T = Record<string, unknown>>(
      sql: string,
      params?: unknown[]
    ): Promise<{ rows: T[]; rowCount: number | null }> {
      const db = await getDb();
      return db.query<T>(sql, params);
    },
  };

  return repo;
}
