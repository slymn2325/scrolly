import { getPool } from '@/lib/db/pool';
import { ensureSchema } from '@/lib/db/schema';
import {
  deduplicateLeaderboardRows,
  getDailyLookupDates,
  isDuplicateRecentSubmission,
  isValidDeviceId,
  sanitizeCategoryAccuracy,
  sanitizeCategoryWeights,
  sanitizeDateStr,
  sanitizeHandle,
  sanitizeLearningLangs,
  sanitizeNonNegInt,
  sanitizeOptionalLang,
  sanitizeStringArray,
  sanitizeUsername,
  sanitizeVocabNotebook,
} from '@/lib/progress/sanitizers';
import type {
  DbLeaderboardRow,
  PersistedProfileDto,
  ProfileUpsertInput,
} from '@/lib/progress/types';
import { consumeXpBudget } from '@/lib/rateLimit';
import type {
  ApplyEventsBatchInput,
  ApplyEventsBatchResult,
  PgQueryable,
  ProgressRepository,
  RecordQuizSubmissionInput,
  WeeklyDigestRecipient,
} from '@/lib/repositories/types';
import type { AuthUserDto } from '@/types/auth';

interface DbProgressRow {
  id: string;
  user_id: string | null;
  device_id: string | null;
  display_name: string | null;
  handle: string | null;
  xp: number | null;
  weekly_xp: number | null;
  daily_best_score: number | null;
  last_daily_quiz_date: string | null;
  streak: number | null;
  last_visit_date: string | null;
  seen_ids: unknown;
  favorite_ids: unknown;
  liked_ids: unknown;
  vocab_notebook: unknown;
  category_weights: unknown;
  category_accuracy: unknown;
  badges: unknown;
  linked_device_ids: unknown;
  ui_lang: string | null;
  native_lang: string | null;
  learning_langs: string[] | null;
  active_target_lang: string | null;
  weekly_digest_opt_in: boolean | null;
  updated_at: Date | string | null;
}

const PROGRESS_SELECT_COLUMNS = `
  id, user_id, device_id, display_name, handle, xp, weekly_xp,
  daily_best_score, last_daily_quiz_date, streak, last_visit_date,
  seen_ids, favorite_ids, liked_ids, vocab_notebook,
  category_weights, category_accuracy, badges, linked_device_ids,
  ui_lang, native_lang, learning_langs, active_target_lang,
  weekly_digest_opt_in, updated_at
`;

function mapDbProgressRowToDto(row: DbProgressRow, fallbackDeviceId = ''): PersistedProfileDto {
  const activeTargetLang = sanitizeOptionalLang(row.active_target_lang) ?? 'en';
  return {
    deviceId: row.device_id || fallbackDeviceId || row.id,
    userId: row.user_id ?? null,
    username: row.display_name || 'Merak Kâşifi',
    handle: sanitizeHandle(row.handle),
    xp: sanitizeNonNegInt(row.xp, 0),
    weeklyXp: sanitizeNonNegInt(row.weekly_xp, 0),
    dailyBestScore: sanitizeNonNegInt(row.daily_best_score, 0),
    lastDailyQuizDate: sanitizeDateStr(row.last_daily_quiz_date),
    streak: sanitizeNonNegInt(row.streak, 0, 36500),
    lastVisitDate: sanitizeDateStr(row.last_visit_date),
    seenIds: sanitizeStringArray(row.seen_ids, 2500),
    favoriteIds: sanitizeStringArray(row.favorite_ids, 500),
    likedIds: sanitizeStringArray(row.liked_ids, 500),
    vocabNotebook: sanitizeVocabNotebook(row.vocab_notebook, 250),
    categoryWeights: sanitizeCategoryWeights(row.category_weights),
    categoryAccuracy: sanitizeCategoryAccuracy(row.category_accuracy),
    badges: sanitizeStringArray(row.badges, 60),
    linkedDeviceIds: sanitizeStringArray(row.linked_device_ids, 50),
    uiLang: sanitizeOptionalLang(row.ui_lang),
    nativeLang: sanitizeOptionalLang(row.native_lang),
    learningLangs: sanitizeLearningLangs(row.learning_langs, activeTargetLang),
    activeTargetLang,
    weeklyDigestOptIn: Boolean(row.weekly_digest_opt_in),
    updatedAt:
      row.updated_at instanceof Date
        ? row.updated_at.toISOString()
        : String(row.updated_at || new Date().toISOString()),
  };
}

export function createProgressPostgresRepository(injectedDb?: PgQueryable): ProgressRepository {
  const getDb = async (): Promise<PgQueryable> => {
    if (injectedDb) return injectedDb;
    await ensureSchema();
    return getPool();
  };

  const resolveLinkedUserId = async (db: PgQueryable, deviceId: string): Promise<string | null> => {
    const res = await db.query<{ user_id: string }>(
      `SELECT user_id FROM user_devices WHERE device_id = $1 LIMIT 1`,
      [deviceId]
    );
    return res.rows[0]?.user_id ?? null;
  };

  const repo: ProgressRepository = {
    mode: 'postgres',

    async getProgressByDeviceId(
      deviceId: string
    ): Promise<{ profile: PersistedProfileDto | null; source: 'postgres' }> {
      if (!isValidDeviceId(deviceId)) {
        return { profile: null, source: 'postgres' };
      }
      const cleanDeviceId = deviceId.trim().slice(0, 128);
      const db = await getDb();
      const linkedUserId = await resolveLinkedUserId(db, cleanDeviceId);
      if (linkedUserId) {
        const res = await db.query<DbProgressRow>(
          `SELECT ${PROGRESS_SELECT_COLUMNS} FROM user_progress WHERE user_id = $1 LIMIT 1`,
          [linkedUserId]
        );
        const row = res.rows[0];
        return {
          profile: row ? mapDbProgressRowToDto(row, cleanDeviceId) : null,
          source: 'postgres',
        };
      }

      const res = await db.query<DbProgressRow>(
        `SELECT ${PROGRESS_SELECT_COLUMNS}
         FROM user_progress
         WHERE device_id = $1 AND user_id IS NULL
         LIMIT 1`,
        [cleanDeviceId]
      );
      const row = res.rows[0];
      return {
        profile: row ? mapDbProgressRowToDto(row, cleanDeviceId) : null,
        source: 'postgres',
      };
    },

    async getProgressByUserId(
      userId: string
    ): Promise<{ profile: PersistedProfileDto | null; source: 'postgres' }> {
      const clean = userId.trim();
      if (!clean) return { profile: null, source: 'postgres' };
      const db = await getDb();
      const res = await db.query<DbProgressRow>(
        `SELECT ${PROGRESS_SELECT_COLUMNS} FROM user_progress WHERE user_id = $1 LIMIT 1`,
        [clean]
      );
      const row = res.rows[0];
      return {
        profile: row ? mapDbProgressRowToDto(row) : null,
        source: 'postgres',
      };
    },

    async upsertProgress(input: ProfileUpsertInput): Promise<{
      profile: PersistedProfileDto | null;
      persisted: boolean;
      source: 'postgres';
      xpAwarded?: number;
    }> {
      if (!isValidDeviceId(input.deviceId)) {
        return { profile: null, persisted: false, source: 'postgres' };
      }
      const cleanDeviceId = input.deviceId.trim().slice(0, 128);
      const db = await getDb();
      const linkedUserId = input.userId || (await resolveLinkedUserId(db, cleanDeviceId));
      const rowId = linkedUserId ? `user:${linkedUserId}` : `device:${cleanDeviceId}`;

      if (linkedUserId) {
        await db.query(
          `INSERT INTO user_devices (device_id, user_id)
           VALUES ($1, $2)
           ON CONFLICT (device_id) DO NOTHING`,
          [cleanDeviceId, linkedUserId]
        );
      }

      const existingRes = await db.query<DbProgressRow>(
        `SELECT ${PROGRESS_SELECT_COLUMNS} FROM user_progress WHERE id = $1 LIMIT 1`,
        [rowId]
      );
      const existing = existingRes.rows[0]
        ? mapDbProgressRowToDto(existingRes.rows[0], cleanDeviceId)
        : null;

      if (input.reset) {
        const cleanUsername = sanitizeUsername(input.username);
        const cleanHandle = sanitizeHandle(input.handle);
        const cleanLastVisit = sanitizeDateStr(input.lastVisitDate);
        const nextUiLang = sanitizeOptionalLang(input.uiLang) ?? existing?.uiLang ?? null;
        const nextNativeLang = sanitizeOptionalLang(input.nativeLang) ?? existing?.nativeLang ?? null;
        const nextTargetLang =
          sanitizeOptionalLang(input.activeTargetLang) ?? existing?.activeTargetLang ?? 'en';
        const nextLearningLangs = input.learningLangs
          ? sanitizeLearningLangs(input.learningLangs, nextTargetLang)
          : existing?.learningLangs ?? ['en'];
        const nextWeeklyDigest =
          typeof input.weeklyDigestOptIn === 'boolean'
            ? input.weeklyDigestOptIn
            : Boolean(existing?.weeklyDigestOptIn);

        const res = await db.query<DbProgressRow>(
          `INSERT INTO user_progress (
             id, user_id, device_id, display_name, handle, xp, weekly_xp,
             daily_best_score, last_daily_quiz_date, streak, last_visit_date,
             seen_ids, favorite_ids, liked_ids, vocab_notebook,
             category_weights, category_accuracy, badges, linked_device_ids,
             ui_lang, native_lang, learning_langs, active_target_lang,
             weekly_digest_opt_in, updated_at
           )
           VALUES (
             $1, $2, $3, $4, $5, 0, 0,
             0, '', 0, $6,
             '[]'::jsonb, '[]'::jsonb, '[]'::jsonb, '[]'::jsonb,
             '{}'::jsonb, '{}'::jsonb, '[]'::jsonb, $7::jsonb,
             $8, $9, $10, $11, $12, NOW()
           )
           ON CONFLICT (id) DO UPDATE SET
             display_name = EXCLUDED.display_name,
             handle = EXCLUDED.handle,
             xp = 0,
             weekly_xp = 0,
             daily_best_score = 0,
             last_daily_quiz_date = '',
             streak = 0,
             last_visit_date = EXCLUDED.last_visit_date,
             seen_ids = '[]'::jsonb,
             favorite_ids = '[]'::jsonb,
             liked_ids = '[]'::jsonb,
             vocab_notebook = '[]'::jsonb,
             category_weights = '{}'::jsonb,
             category_accuracy = '{}'::jsonb,
             badges = '[]'::jsonb,
             ui_lang = EXCLUDED.ui_lang,
             native_lang = EXCLUDED.native_lang,
             learning_langs = EXCLUDED.learning_langs,
             active_target_lang = EXCLUDED.active_target_lang,
             weekly_digest_opt_in = EXCLUDED.weekly_digest_opt_in,
             updated_at = NOW()
           RETURNING ${PROGRESS_SELECT_COLUMNS}`,
          [
            rowId,
            linkedUserId,
            cleanDeviceId,
            cleanUsername,
            cleanHandle,
            cleanLastVisit,
            JSON.stringify(linkedUserId ? [cleanDeviceId] : []),
            nextUiLang,
            nextNativeLang,
            nextLearningLangs,
            nextTargetLang,
            nextWeeklyDigest,
          ]
        );
        return {
          profile: res.rows[0] ? mapDbProgressRowToDto(res.rows[0], cleanDeviceId) : null,
          persisted: true,
          source: 'postgres',
        };
      }

      const nextActiveTargetLang =
        input.activeTargetLang !== undefined
          ? sanitizeOptionalLang(input.activeTargetLang) ?? existing?.activeTargetLang ?? 'en'
          : existing?.activeTargetLang ?? 'en';
      const nextUsername =
        input.username !== undefined && input.username.trim()
          ? sanitizeUsername(input.username)
          : existing?.username || 'Merak Kâşifi';
      const nextHandle =
        input.handle !== undefined ? sanitizeHandle(input.handle) : existing?.handle || '';
      const nextLastVisit =
        sanitizeDateStr(input.lastVisitDate) || existing?.lastVisitDate || '';
      const nextSeen =
        input.seenIds !== undefined ? sanitizeStringArray(input.seenIds, 2500) : existing?.seenIds ?? [];
      const nextFavs =
        input.favoriteIds !== undefined
          ? sanitizeStringArray(input.favoriteIds, 500)
          : existing?.favoriteIds ?? [];
      const nextLikes =
        input.likedIds !== undefined
          ? sanitizeStringArray(input.likedIds, 500)
          : existing?.likedIds ?? [];
      const nextVocab =
        input.vocabNotebook !== undefined
          ? sanitizeVocabNotebook(input.vocabNotebook, 250)
          : existing?.vocabNotebook ?? [];
      const nextWeights =
        input.categoryWeights !== undefined
          ? sanitizeCategoryWeights(input.categoryWeights)
          : existing?.categoryWeights ?? {};
      const nextAccuracy =
        input.categoryAccuracy !== undefined
          ? sanitizeCategoryAccuracy(input.categoryAccuracy)
          : existing?.categoryAccuracy ?? {};
      const nextBadges =
        input.badges !== undefined
          ? sanitizeStringArray(input.badges, 60)
          : existing?.badges ?? [];
      const nextLinkedDevices = linkedUserId
        ? sanitizeStringArray([...(existing?.linkedDeviceIds ?? []), cleanDeviceId], 50)
        : existing?.linkedDeviceIds ?? [];
      const nextUiLang =
        input.uiLang !== undefined ? sanitizeOptionalLang(input.uiLang) : existing?.uiLang ?? null;
      const nextNativeLang =
        input.nativeLang !== undefined
          ? sanitizeOptionalLang(input.nativeLang)
          : existing?.nativeLang ?? null;
      const nextLearningLangs =
        input.learningLangs !== undefined
          ? sanitizeLearningLangs(input.learningLangs, nextActiveTargetLang)
          : existing?.learningLangs ?? sanitizeLearningLangs(undefined, nextActiveTargetLang);
      const nextWeeklyDigest =
        typeof input.weeklyDigestOptIn === 'boolean'
          ? input.weeklyDigestOptIn
          : Boolean(existing?.weeklyDigestOptIn);

      const res = await db.query<DbProgressRow>(
        `INSERT INTO user_progress (
           id, user_id, device_id, display_name, handle, xp, weekly_xp,
           daily_best_score, last_daily_quiz_date, streak, last_visit_date,
           seen_ids, favorite_ids, liked_ids, vocab_notebook,
           category_weights, category_accuracy, badges, linked_device_ids,
           ui_lang, native_lang, learning_langs, active_target_lang,
           weekly_digest_opt_in, updated_at
         )
         VALUES (
           $1, $2, $3, $4, $5, $6, $7,
           $8, $9, $10, $11,
           $12::jsonb, $13::jsonb, $14::jsonb, $15::jsonb,
           $16::jsonb, $17::jsonb, $18::jsonb, $19::jsonb,
           $20, $21, $22, $23, $24, NOW()
         )
         ON CONFLICT (id) DO UPDATE SET
           device_id = COALESCE(user_progress.device_id, EXCLUDED.device_id),
           display_name = EXCLUDED.display_name,
           handle = EXCLUDED.handle,
           last_visit_date = EXCLUDED.last_visit_date,
           seen_ids = EXCLUDED.seen_ids,
           favorite_ids = EXCLUDED.favorite_ids,
           liked_ids = EXCLUDED.liked_ids,
           vocab_notebook = EXCLUDED.vocab_notebook,
           category_weights = EXCLUDED.category_weights,
           category_accuracy = EXCLUDED.category_accuracy,
           badges = EXCLUDED.badges,
           linked_device_ids = EXCLUDED.linked_device_ids,
           ui_lang = EXCLUDED.ui_lang,
           native_lang = EXCLUDED.native_lang,
           learning_langs = EXCLUDED.learning_langs,
           active_target_lang = EXCLUDED.active_target_lang,
           weekly_digest_opt_in = EXCLUDED.weekly_digest_opt_in,
           updated_at = NOW()
         RETURNING ${PROGRESS_SELECT_COLUMNS}`,
        [
          rowId,
          linkedUserId,
          cleanDeviceId,
          nextUsername,
          nextHandle,
          existing?.xp ?? 0,
          existing?.weeklyXp ?? 0,
          existing?.dailyBestScore ?? 0,
          existing?.lastDailyQuizDate ?? '',
          existing?.streak ?? 0,
          nextLastVisit,
          JSON.stringify(nextSeen),
          JSON.stringify(nextFavs),
          JSON.stringify(nextLikes),
          JSON.stringify(nextVocab),
          JSON.stringify(nextWeights),
          JSON.stringify(nextAccuracy),
          JSON.stringify(nextBadges),
          JSON.stringify(nextLinkedDevices),
          nextUiLang,
          nextNativeLang,
          nextLearningLangs,
          nextActiveTargetLang,
          nextWeeklyDigest,
        ]
      );

      return {
        profile: res.rows[0] ? mapDbProgressRowToDto(res.rows[0], cleanDeviceId) : null,
        persisted: true,
        source: 'postgres',
      };
    },

    async saveUserCanonicalProgress(
      user: AuthUserDto,
      linkedGuestId?: string | null,
      options?: { deleteGuestRow?: boolean }
    ): Promise<AuthUserDto> {
      const db = await getDb();
      const validGuest =
        linkedGuestId && isValidDeviceId(linkedGuestId) ? linkedGuestId.trim().slice(0, 128) : null;
      const linkedDevices = sanitizeStringArray(
        [...(user.linkedDeviceIds || []), ...(validGuest ? [validGuest] : [])],
        50
      );
      const rowId = `user:${user.id}`;

      await db.query(
        `INSERT INTO user_progress (
           id, user_id, device_id, display_name, xp, weekly_xp,
           daily_best_score, last_daily_quiz_date, streak, last_visit_date,
           last_active_date, seen_ids, favorite_ids, liked_ids, vocab_notebook,
           category_weights, category_accuracy, badges, linked_device_ids, updated_at
         )
         VALUES (
           $1, $2, $3, $4, $5, $6,
           $7, $8, $9, $10,
           CASE WHEN $5 > 0 OR $9 > 0 THEN CURRENT_DATE ELSE NULL END,
           $11::jsonb, $12::jsonb, $13::jsonb, $14::jsonb,
           $15::jsonb, $16::jsonb, $17::jsonb, $18::jsonb, NOW()
         )
         ON CONFLICT (id) DO UPDATE SET
           device_id = COALESCE(EXCLUDED.device_id, user_progress.device_id),
           display_name = EXCLUDED.display_name,
           xp = EXCLUDED.xp,
           weekly_xp = EXCLUDED.weekly_xp,
           daily_best_score = EXCLUDED.daily_best_score,
           last_daily_quiz_date = EXCLUDED.last_daily_quiz_date,
           streak = EXCLUDED.streak,
           last_visit_date = EXCLUDED.last_visit_date,
           last_active_date = COALESCE(EXCLUDED.last_active_date, user_progress.last_active_date),
           seen_ids = EXCLUDED.seen_ids,
           favorite_ids = EXCLUDED.favorite_ids,
           liked_ids = EXCLUDED.liked_ids,
           vocab_notebook = EXCLUDED.vocab_notebook,
           category_weights = EXCLUDED.category_weights,
           category_accuracy = EXCLUDED.category_accuracy,
           badges = EXCLUDED.badges,
           linked_device_ids = EXCLUDED.linked_device_ids,
           updated_at = NOW()`,
        [
          rowId,
          user.id,
          validGuest || linkedDevices[0] || null,
          user.nickname,
          user.xp,
          user.weeklyXp,
          user.dailyBestScore,
          user.lastDailyQuizDate,
          user.streak,
          user.lastVisitDate,
          JSON.stringify(user.seenIds),
          JSON.stringify(user.favoriteIds),
          JSON.stringify(user.likedIds),
          JSON.stringify(user.vocabNotebook),
          JSON.stringify(user.categoryWeights),
          JSON.stringify(user.categoryAccuracy),
          JSON.stringify(user.badges),
          JSON.stringify(linkedDevices),
        ]
      );

      for (const devId of linkedDevices) {
        await db.query(
          `INSERT INTO user_devices (device_id, user_id)
           VALUES ($1, $2)
           ON CONFLICT (device_id) DO NOTHING`,
          [devId, user.id]
        );
      }

      if (validGuest && options?.deleteGuestRow !== false) {
        await db.query(
          `DELETE FROM user_progress WHERE device_id = $1 AND user_id IS NULL`,
          [validGuest]
        );
      }

      return {
        ...user,
        linkedDeviceIds: linkedDevices,
        updatedAt: new Date().toISOString(),
      };
    },

    async applyEventsBatch(input: ApplyEventsBatchInput): Promise<ApplyEventsBatchResult> {
      const db = await getDb();
      const cleanDeviceId = input.deviceId.trim().slice(0, 128);
      const resolvedUserId =
        input.userId ?? (input.skipDeviceLinkLookup ? null : await resolveLinkedUserId(db, cleanDeviceId));
      const rowId = resolvedUserId ? `user:${resolvedUserId}` : `device:${cleanDeviceId}`;

      const knownSlugs = new Set<string>(input.knownSlugs);
      const unknownSlugs = Array.from(
        new Set(
          input.events
            .map((ev) => ev.fact_slug)
            .filter((slug) => Boolean(slug) && !knownSlugs.has(slug))
        )
      );
      if (unknownSlugs.length > 0) {
        const [dbFacts, dbVocab] = await Promise.all([
          db.query<{ matched: string }>(
            `SELECT slug AS matched FROM facts WHERE slug = ANY($1::text[])
             UNION
             SELECT sketch_type AS matched FROM facts WHERE sketch_type = ANY($1::text[])
             UNION
             SELECT id::text AS matched FROM facts WHERE id::text = ANY($1::text[])`,
            [unknownSlugs]
          ),
          db.query<{ matched: string }>(
            `SELECT id AS matched FROM vocabulary_cards WHERE id = ANY($1::text[])
             UNION
             SELECT word AS matched FROM vocabulary_cards WHERE word = ANY($1::text[])`,
            [unknownSlugs]
          ),
        ]);
        for (const row of [...dbFacts.rows, ...dbVocab.rows]) {
          if (row.matched) knownSlugs.add(row.matched);
        }
      }

      const likesMap: Record<string, number> = {};
      let processed = 0;
      let computedXpDelta = 0;
      const addedLikes: string[] = [];
      const removedLikes: string[] = [];
      const addedSaves: string[] = [];
      const removedSaves: string[] = [];
      const viewedSlugs: string[] = [];
      let latestUsername = '';

      const batchSlugSet = new Set<string>();
      for (const ev of input.events) {
        if (ev.username) latestUsername = ev.username;
        if (ev.event_type !== 'profile_sync' && ev.fact_slug && knownSlugs.has(ev.fact_slug)) {
          batchSlugSet.add(ev.fact_slug);
        }
      }

      const batchSlugs = Array.from(batchSlugSet);
      if (batchSlugs.length > 0) {
        const existingEventsRes = await db.query<{
          fact_slug: string;
          event_type: string;
          has_qualifying_quiz: boolean;
        }>(
          `SELECT
             fact_slug,
             event_type,
             BOOL_OR(
               event_type = 'quiz_answer'
               AND (meta->>'correct') = 'true'
               AND (meta->>'award_xp') = 'true'
             ) AS has_qualifying_quiz
           FROM fact_events
           WHERE device_id = $1
             AND fact_slug = ANY($2::text[])
           GROUP BY fact_slug, event_type`,
          [cleanDeviceId, batchSlugs]
        );

        const existingEventKeys = new Set<string>();
        const existingLikedSlugs = new Set<string>();
        const existingViewedSlugs = new Set<string>();
        const existingQuizXpSlugs = new Set<string>();

        for (const row of existingEventsRes.rows) {
          existingEventKeys.add(`${row.fact_slug}\0${row.event_type}`);
          if (row.event_type === 'like') existingLikedSlugs.add(row.fact_slug);
          if (row.event_type === 'view' || row.event_type === 'card_dwell') {
            existingViewedSlugs.add(row.fact_slug);
          }
          if (row.event_type === 'quiz_answer' && row.has_qualifying_quiz === true) {
            existingQuizXpSlugs.add(row.fact_slug);
          }
        }

        const seenConditionalKeys = new Set<string>(existingEventKeys);
        const seenViewedSlugs = new Set<string>(existingViewedSlugs);
        const seenQualifyingQuizSlugs = new Set<string>(existingQuizXpSlugs);

        const unconditionalEvents: Array<{
          fact_slug: string;
          category: string;
          event_type: string;
          metaJson: string;
        }> = [];
        const conditionalEvents: Array<{
          fact_slug: string;
          category: string;
          event_type: string;
          metaJson: string;
          potentialXp: number;
        }> = [];
        const likeStateBySlug = new Map<
          string,
          {
            hasLikeInBatch: boolean;
            finalState: 'liked' | 'unliked';
            hadPriorLikeEvent: boolean;
          }
        >();

        for (const ev of input.events) {
          if (ev.event_type === 'profile_sync' || !ev.fact_slug) continue;
          if (!knownSlugs.has(ev.fact_slug)) continue;
          const evCategory = ev.category || 'general';

          if (input.xpOnceTypes.has(ev.event_type) && ev.event_type !== 'quiz_answer') {
            if (ev.event_type === 'save') {
              addedSaves.push(ev.fact_slug);
            } else if (ev.event_type === 'view' || ev.event_type === 'card_dwell') {
              viewedSlugs.push(ev.fact_slug);
            }

            const key = `${ev.fact_slug}\0${ev.event_type}`;
            if (!seenConditionalKeys.has(key)) {
              seenConditionalKeys.add(key);

              let potentialXp = 0;
              if (ev.event_type === 'save') {
                potentialXp = input.xpWeights.save ?? 0;
              } else if (ev.event_type === 'view' || ev.event_type === 'card_dwell') {
                if (!seenViewedSlugs.has(ev.fact_slug)) {
                  seenViewedSlugs.add(ev.fact_slug);
                  potentialXp = input.xpWeights.view ?? 0;
                }
              } else if (ev.event_type === 'quick_guess' || ev.event_type === 'guess') {
                const rawAward = Number(ev.rawMeta?.xp_awarded);
                potentialXp =
                  Number.isFinite(rawAward) && rawAward >= 0
                    ? Math.min(20, Math.floor(rawAward))
                    : input.xpWeights.quick_guess ?? 15;
              } else {
                potentialXp = input.xpWeights[ev.event_type] ?? 0;
              }

              conditionalEvents.push({
                fact_slug: ev.fact_slug,
                category: evCategory,
                event_type: ev.event_type,
                metaJson: ev.metaJson,
                potentialXp,
              });
            }
          } else {
            unconditionalEvents.push({
              fact_slug: ev.fact_slug,
              category: evCategory,
              event_type: ev.event_type,
              metaJson: ev.metaJson,
            });

            if (ev.event_type === 'like') {
              addedLikes.push(ev.fact_slug);
              const prev = likeStateBySlug.get(ev.fact_slug);
              if (prev) {
                prev.hasLikeInBatch = true;
                prev.finalState = 'liked';
              } else {
                likeStateBySlug.set(ev.fact_slug, {
                  hasLikeInBatch: true,
                  finalState: 'liked',
                  hadPriorLikeEvent: existingLikedSlugs.has(ev.fact_slug),
                });
              }
            } else if (ev.event_type === 'unlike') {
              removedLikes.push(ev.fact_slug);
              const prev = likeStateBySlug.get(ev.fact_slug);
              if (prev) {
                prev.finalState = 'unliked';
              } else {
                likeStateBySlug.set(ev.fact_slug, {
                  hasLikeInBatch: false,
                  finalState: 'unliked',
                  hadPriorLikeEvent: existingLikedSlugs.has(ev.fact_slug),
                });
              }
            } else if (ev.event_type === 'unsave') {
              removedSaves.push(ev.fact_slug);
            } else if (ev.event_type === 'quiz_answer') {
              const shouldAward =
                ev.rawMeta?.correct === true && ev.rawMeta?.award_xp === true;
              if (shouldAward && !seenQualifyingQuizSlugs.has(ev.fact_slug)) {
                seenQualifyingQuizSlugs.add(ev.fact_slug);
                computedXpDelta += input.xpWeights.quiz_answer ?? 0;
              }
            }
          }
        }

        if (unconditionalEvents.length > 0) {
          await db.query(
            `INSERT INTO fact_events (device_id, user_id, fact_slug, category, event_type, meta)
             SELECT $1, $2, u.fact_slug, u.category, u.event_type, u.meta::jsonb
             FROM UNNEST($3::text[], $4::text[], $5::text[], $6::text[])
               AS u(fact_slug, category, event_type, meta)`,
            [
              cleanDeviceId,
              resolvedUserId,
              unconditionalEvents.map((e) => e.fact_slug),
              unconditionalEvents.map((e) => e.category),
              unconditionalEvents.map((e) => e.event_type),
              unconditionalEvents.map((e) => e.metaJson),
            ]
          );
          processed += unconditionalEvents.length;
        }

        if (conditionalEvents.length > 0) {
          const insertedConditional = await db.query<{ fact_slug: string; event_type: string }>(
            `INSERT INTO fact_events (device_id, user_id, fact_slug, category, event_type, meta)
             SELECT $1, $2, u.fact_slug, u.category, u.event_type, u.meta::jsonb
             FROM UNNEST($3::text[], $4::text[], $5::text[], $6::text[])
               AS u(fact_slug, category, event_type, meta)
             WHERE NOT EXISTS (
               SELECT 1 FROM fact_events fe
               WHERE fe.device_id = $1
                 AND fe.fact_slug = u.fact_slug
                 AND fe.event_type = u.event_type
             )
             ON CONFLICT DO NOTHING
             RETURNING fact_slug, event_type`,
            [
              cleanDeviceId,
              resolvedUserId,
              conditionalEvents.map((e) => e.fact_slug),
              conditionalEvents.map((e) => e.category),
              conditionalEvents.map((e) => e.event_type),
              conditionalEvents.map((e) => e.metaJson),
            ]
          );

          const potentialXpByKey = new Map<string, number>();
          for (const item of conditionalEvents) {
            potentialXpByKey.set(`${item.fact_slug}\0${item.event_type}`, item.potentialXp);
          }
          for (const row of insertedConditional.rows) {
            const key = `${row.fact_slug}\0${row.event_type}`;
            if (potentialXpByKey.has(key)) {
              processed += 1;
              computedXpDelta += potentialXpByKey.get(key) ?? 0;
            }
          }
        }

        const slugsToLike: string[] = [];
        const slugsToUnlike: string[] = [];
        for (const [slug, state] of likeStateBySlug.entries()) {
          if (state.finalState === 'liked') {
            slugsToLike.push(slug);
          } else {
            slugsToUnlike.push(slug);
          }
        }

        const likeDeltaSlugs: string[] = [];
        const likeDeltas: number[] = [];

        if (slugsToLike.length > 0) {
          const insertedLikes = await db.query<{ fact_slug: string }>(
            `INSERT INTO fact_likes (fact_slug, device_id)
             SELECT u.fact_slug, $2
             FROM UNNEST($1::text[]) AS u(fact_slug)
             ON CONFLICT (fact_slug, device_id) DO NOTHING
             RETURNING fact_slug`,
            [slugsToLike, cleanDeviceId]
          );
          for (const row of insertedLikes.rows) {
            likeDeltaSlugs.push(row.fact_slug);
            likeDeltas.push(1);
            const state = likeStateBySlug.get(row.fact_slug);
            if (state && !state.hadPriorLikeEvent) {
              computedXpDelta += input.xpWeights.like ?? 0;
            }
          }
        }

        if (slugsToUnlike.length > 0) {
          const deletedLikes = await db.query<{ fact_slug: string }>(
            `DELETE FROM fact_likes
             WHERE device_id = $1 AND fact_slug = ANY($2::text[])
             RETURNING fact_slug`,
            [cleanDeviceId, slugsToUnlike]
          );
          const deletedSlugSet = new Set(deletedLikes.rows.map((r) => r.fact_slug));
          for (const slug of deletedSlugSet) {
            likeDeltaSlugs.push(slug);
            likeDeltas.push(-1);
          }
          for (const slug of slugsToUnlike) {
            const state = likeStateBySlug.get(slug);
            if (
              state &&
              state.hasLikeInBatch &&
              !state.hadPriorLikeEvent &&
              !deletedSlugSet.has(slug)
            ) {
              computedXpDelta += input.xpWeights.like ?? 0;
            }
          }
        }

        if (likeDeltaSlugs.length > 0) {
          const updatedFacts = await db.query<{
            input_slug: string;
            slug: string;
            likes_count: number;
          }>(
            `UPDATE facts AS f
             SET likes_count = GREATEST(COALESCE(f.likes_count, 0) + v.delta, 0)
             FROM UNNEST($1::text[], $2::int[]) AS v(input_slug, delta)
             WHERE f.slug = v.input_slug OR f.sketch_type = v.input_slug
             RETURNING v.input_slug, f.slug, f.likes_count`,
            [likeDeltaSlugs, likeDeltas]
          );
          for (const row of updatedFacts.rows) {
            const count = Number(row.likes_count ?? 0);
            if (row.input_slug) likesMap[row.input_slug] = count;
            if (row.slug) likesMap[row.slug] = count;
          }
        }
      }

      const boundedXp = Math.min(
        input.maxXpPerBatch,
        input.consumeXpBudgetFn(resolvedUserId || cleanDeviceId, computedXpDelta)
      );

      // Single canonical progress row update (no dual users+profiles sync!)
      let existing: PersistedProfileDto | null;
      if (input.existingProfile !== undefined) {
        existing = input.existingProfile;
      } else {
        const existingRes = await db.query<DbProgressRow>(
          `SELECT ${PROGRESS_SELECT_COLUMNS} FROM user_progress WHERE id = $1 LIMIT 1`,
          [rowId]
        );
        existing = existingRes.rows[0]
          ? mapDbProgressRowToDto(existingRes.rows[0], cleanDeviceId)
          : null;
      }

      const removedLikeSet = new Set(removedLikes);
      const likedSet = new Set((existing?.likedIds ?? []).filter((id) => !removedLikeSet.has(id)));
      for (const s of addedLikes) if (!removedLikeSet.has(s)) likedSet.add(s);

      const removedSaveSet = new Set(removedSaves);
      const favSet = new Set((existing?.favoriteIds ?? []).filter((id) => !removedSaveSet.has(id)));
      for (const s of addedSaves) if (!removedSaveSet.has(s)) favSet.add(s);

      const seenSet = new Set(existing?.seenIds ?? []);
      for (const s of viewedSlugs) seenSet.add(s);

      const today = new Date().toISOString().slice(0, 10);
      const yesterday = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
      let nextStreak = existing?.streak ?? 0;
      if (boundedXp > 0) {
        const lastVisit = existing?.lastVisitDate || '';
        if (lastVisit === today) {
          nextStreak = Math.max(nextStreak, 1);
        } else if (lastVisit === yesterday) {
          nextStreak = nextStreak + 1;
        } else {
          nextStreak = 1;
        }
      }

      await db.query(
        `INSERT INTO user_progress (
           id, user_id, device_id, display_name, xp, weekly_xp,
           streak, last_visit_date, last_active_date,
           seen_ids, favorite_ids, liked_ids, linked_device_ids, updated_at
         )
         VALUES (
           $1, $2, $3, $4, $5, $6,
           $7, $8, CASE WHEN $5 > 0 THEN CURRENT_DATE ELSE NULL END,
           $9::jsonb, $10::jsonb, $11::jsonb, $12::jsonb, NOW()
         )
         ON CONFLICT (id) DO UPDATE SET
           display_name = CASE WHEN $4 <> '' THEN $4 ELSE user_progress.display_name END,
           xp = user_progress.xp + $13,
           weekly_xp = user_progress.weekly_xp + $13,
           streak = $7,
           last_visit_date = CASE WHEN $13 > 0 THEN $8 ELSE user_progress.last_visit_date END,
           last_active_date = CASE WHEN $13 > 0 THEN CURRENT_DATE ELSE user_progress.last_active_date END,
           seen_ids = $9::jsonb,
           favorite_ids = $10::jsonb,
           liked_ids = $11::jsonb,
           linked_device_ids = $12::jsonb,
           updated_at = NOW()`,
        [
          rowId,
          resolvedUserId,
          cleanDeviceId,
          latestUsername ? sanitizeUsername(latestUsername) : existing?.username || '',
          (existing?.xp ?? 0) + boundedXp,
          (existing?.weeklyXp ?? 0) + boundedXp,
          nextStreak,
          boundedXp > 0 ? today : existing?.lastVisitDate || '',
          JSON.stringify(Array.from(seenSet).slice(-2500)),
          JSON.stringify(Array.from(favSet).slice(0, 500)),
          JSON.stringify(Array.from(likedSet).slice(0, 500)),
          JSON.stringify(
            resolvedUserId
              ? sanitizeStringArray([...(existing?.linkedDeviceIds ?? []), cleanDeviceId], 50)
              : existing?.linkedDeviceIds ?? []
          ),
          boundedXp,
        ]
      );

      return { inserted: processed, xpAwarded: boundedXp, likesMap, source: 'postgres' };
    },

    async getLeaderboardRows(
      mode: 'daily' | 'weekly' | 'all',
      limit = 25,
      clientDate?: string
    ): Promise<{ rows: DbLeaderboardRow[]; source: 'postgres' }> {
      const db = await getDb();
      const safeLimit = Math.min(50, Math.max(5, Math.floor(limit)));
      const lookupDates = getDailyLookupDates(clientDate);

      if (mode === 'daily') {
        const res = await db.query<{
          device_id: string | null;
          user_id: string | null;
          display_name: string | null;
          handle: string | null;
          score: number | null;
          xp: number | null;
          weekly_xp: number | null;
          streak: number | null;
          updated_at: Date | string | null;
        }>(
          `SELECT
             COALESCE(up.device_id, up.id) AS device_id,
             up.user_id,
             up.display_name,
             up.handle,
             up.daily_best_score AS score,
             up.xp,
             up.weekly_xp,
             up.streak,
             up.updated_at
           FROM user_progress up
           WHERE up.last_daily_quiz_date = ANY($1::text[])
             AND up.daily_best_score > 0
           ORDER BY up.daily_best_score DESC, up.xp DESC
           LIMIT $2`,
          [lookupDates, safeLimit * 2]
        );
        const rows = deduplicateLeaderboardRows(
          res.rows.map((r) => ({
            deviceId: r.device_id || '',
            userId: r.user_id ?? null,
            username: r.display_name || 'Merak Kâşifi',
            handle: sanitizeHandle(r.handle),
            score: sanitizeNonNegInt(r.score, 0),
            xp: sanitizeNonNegInt(r.xp, 0),
            weeklyXp: sanitizeNonNegInt(r.weekly_xp, 0),
            streak: sanitizeNonNegInt(r.streak, 0),
            updatedAt:
              r.updated_at instanceof Date
                ? r.updated_at.toISOString()
                : String(r.updated_at || new Date().toISOString()),
          }))
        )
          .sort((a, b) => b.score - a.score || b.xp - a.xp)
          .slice(0, safeLimit);
        return { rows, source: 'postgres' };
      }

      const orderCol = mode === 'weekly' ? 'GREATEST(up.weekly_xp, 0)' : 'up.xp';
      const whereClause =
        mode === 'weekly' ? 'WHERE up.weekly_xp > 0 OR up.xp > 0' : 'WHERE up.xp > 0';

      const res = await db.query<{
        device_id: string | null;
        user_id: string | null;
        display_name: string | null;
        handle: string | null;
        score: number | null;
        xp: number | null;
        weekly_xp: number | null;
        streak: number | null;
        updated_at: Date | string | null;
      }>(
        `SELECT
           COALESCE(up.device_id, up.id) AS device_id,
           up.user_id,
           up.display_name,
           up.handle,
           ${mode === 'weekly' ? 'CASE WHEN up.weekly_xp > 0 THEN up.weekly_xp ELSE up.xp END' : 'up.xp'} AS score,
           up.xp,
           up.weekly_xp,
           up.streak,
           up.updated_at
         FROM user_progress up
         ${whereClause}
         ORDER BY ${orderCol} DESC, up.xp DESC
         LIMIT $1`,
        [safeLimit * 2]
      );

      const rows = deduplicateLeaderboardRows(
        res.rows.map((r) => ({
          deviceId: r.device_id || '',
          userId: r.user_id ?? null,
          username: r.display_name || 'Merak Kâşifi',
          handle: sanitizeHandle(r.handle),
          score: sanitizeNonNegInt(r.score, 0),
          xp: sanitizeNonNegInt(r.xp, 0),
          weeklyXp: sanitizeNonNegInt(r.weekly_xp, 0),
          streak: sanitizeNonNegInt(r.streak, 0),
          updatedAt:
            r.updated_at instanceof Date
              ? r.updated_at.toISOString()
              : String(r.updated_at || new Date().toISOString()),
        }))
      )
        .sort((a, b) => b.score - a.score || b.xp - a.xp)
        .slice(0, safeLimit);

      return { rows, source: 'postgres' };
    },

    async recordQuizSubmission(input: RecordQuizSubmissionInput): Promise<{
      persisted: boolean;
      xpAwarded: number;
      safeScore: number;
      source: 'postgres';
    }> {
      if (!isValidDeviceId(input.deviceId)) {
        return { persisted: false, xpAwarded: 0, safeScore: 0, source: 'postgres' };
      }
      const db = await getDb();
      const cleanDeviceId = input.deviceId.trim().slice(0, 128);
      const resolvedUserId = input.userId || (await resolveLinkedUserId(db, cleanDeviceId));
      const rowId = resolvedUserId ? `user:${resolvedUserId}` : `device:${cleanDeviceId}`;

      const cleanTotal = sanitizeNonNegInt(input.totalQuestions, 5, 25);
      const cleanCorrect = Math.min(cleanTotal, sanitizeNonNegInt(input.correctCount, 0, 25));
      const maxTheoreticalScore =
        input.mode === 'daily'
          ? Math.max(120, cleanCorrect * 140)
          : input.mode === 'weekly'
            ? Math.max(120, cleanCorrect * 140)
            : input.mode === 'memory'
              ? Math.max(80, cleanCorrect * 120)
              : Math.max(100, cleanCorrect * 130);
      const rawScore = sanitizeNonNegInt(input.score, 0, 50_000);
      const safeScore = Math.min(rawScore, maxTheoreticalScore);
      const safeUsername = sanitizeUsername(input.username);
      const safeQuizDate = sanitizeDateStr(input.quizDate) || new Date().toISOString().slice(0, 10);

      const dedupeKey = `${cleanDeviceId}:${input.mode}:${safeQuizDate}:${safeScore}:${cleanCorrect}`;
      if (isDuplicateRecentSubmission(dedupeKey, 8_000)) {
        return { persisted: true, xpAwarded: 0, safeScore, source: 'postgres' };
      }

      const rawXp =
        input.mode === 'daily'
          ? Math.min(90, Math.round(safeScore * 0.25))
          : Math.min(75, Math.round(safeScore * 0.2));

      const insRes = await db.query<{ id: number }>(
        `INSERT INTO quiz_submissions (device_id, username, mode, score, correct_count, total_questions, quiz_date)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         ON CONFLICT DO NOTHING
         RETURNING id`,
        [cleanDeviceId, safeUsername, input.mode, safeScore, cleanCorrect, cleanTotal, safeQuizDate]
      );
      const inserted = (insRes.rowCount ?? insRes.rows.length) > 0;
      const xpAwarded = inserted ? consumeXpBudget(resolvedUserId || cleanDeviceId, rawXp) : 0;

      // Single canonical progress table update
      await db.query(
        `INSERT INTO user_progress (
           id, user_id, device_id, display_name, xp, weekly_xp,
           daily_best_score, last_daily_quiz_date, updated_at
         )
         VALUES (
           $1, $2, $3, $4, $5, $5,
           CASE WHEN $6 = 'daily' THEN $7 ELSE 0 END,
           CASE WHEN $6 = 'daily' THEN $8 ELSE '' END,
           NOW()
         )
         ON CONFLICT (id) DO UPDATE SET
           display_name = CASE WHEN $4 <> '' THEN $4 ELSE user_progress.display_name END,
           xp = user_progress.xp + $5,
           weekly_xp = user_progress.weekly_xp + $5,
           daily_best_score = CASE
             WHEN $6 = 'daily' AND user_progress.last_daily_quiz_date = $8
               THEN GREATEST(user_progress.daily_best_score, $7)
             WHEN $6 = 'daily' THEN $7
             ELSE user_progress.daily_best_score
           END,
           last_daily_quiz_date = CASE
             WHEN $6 = 'daily' THEN $8
             ELSE user_progress.last_daily_quiz_date
           END,
           updated_at = NOW()`,
        [rowId, resolvedUserId, cleanDeviceId, safeUsername, xpAwarded, input.mode, safeScore, safeQuizDate]
      );

      return { persisted: true, xpAwarded, safeScore, source: 'postgres' };
    },

    async saveContactMessage(input): Promise<boolean> {
      try {
        const db = await getDb();
        await db.query(
          `INSERT INTO contact_messages (name, email, subject, message, lang)
           VALUES ($1, $2, $3, $4, $5)`,
          [input.name, input.email, input.subject, input.message, input.lang]
        );
        return true;
      } catch (err) {
        console.error('[progressPostgresRepository] Failed to save contact message:', err);
        return false;
      }
    },

    async listWeeklyDigestRecipients(limit: number): Promise<WeeklyDigestRecipient[]> {
      const db = await getDb();
      const res = await db.query<{
        user_id: string;
        email: string;
        display_name: string | null;
        ui_lang: string | null;
        streak: number | null;
        xp: number | null;
        weekly_xp: number | null;
      }>(
        `SELECT
           up.user_id,
           u.email,
           up.display_name,
           up.ui_lang,
           up.streak,
           up.xp,
           up.weekly_xp
         FROM user_progress up
         INNER JOIN users u ON u.id = up.user_id
         WHERE up.weekly_digest_opt_in = TRUE
           AND (up.weekly_digest_last_sent_at IS NULL OR up.weekly_digest_last_sent_at < NOW() - INTERVAL '6 days')
         ORDER BY up.updated_at DESC
         LIMIT $1`,
        [limit]
      );
      return res.rows.map((r) => ({
        userId: r.user_id,
        email: r.email,
        displayName: r.display_name || '',
        uiLang: r.ui_lang,
        streak: sanitizeNonNegInt(r.streak, 0),
        xp: sanitizeNonNegInt(r.xp, 0),
        weeklyXp: sanitizeNonNegInt(r.weekly_xp, 0),
      }));
    },

    async markWeeklyDigestSent(userId: string): Promise<void> {
      const db = await getDb();
      await db.query(
        `UPDATE user_progress
         SET weekly_digest_last_sent_at = NOW(), updated_at = NOW()
         WHERE user_id = $1`,
        [userId]
      );
    },
  };

  return repo;
}
