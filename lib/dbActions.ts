import type { CategoryFilter } from '@/i18n/translations';
import {
  sanitizeAttribution,
  toDbAttributionFields,
  type FirstTouchAttribution,
} from '@/lib/attribution';
import { ensureSchema, getPool, hasDatabaseUrl } from '@/lib/db';
import { getMemoryDuelMap } from '@/lib/duelServer';
import {
  generateRoomCode,
  isDummyActorId,
  isShortRoomCode,
  normalizeDuelCategory,
  normalizeRoomCode,
  resolveEffectiveRoom,
  sanitizePlayerEmoji,
  sanitizePlayerName,
  type ScrollaPlayer,
  type ScrollaRoom,
  type ScrollaRoomStatus,
} from '@/lib/duelStore';
import type { CategoryId } from '@/types/fact';
import type { SavedVocabularyEntry, VocabPartOfSpeech } from '@/types/vocabulary';
import { normalizeEnabledLanguage, type EnabledLanguageCode } from '@/lib/languages';
import { sanitizeDisplayText } from '@/lib/originPolicy';
import { consumeXpBudget } from '@/lib/rateLimit';

export interface PersistedProfileDto {
  deviceId: string;
  userId?: string | null;
  username: string;
  handle: string;
  xp: number;
  weeklyXp: number;
  dailyBestScore: number;
  lastDailyQuizDate: string;
  streak: number;
  lastVisitDate: string;
  seenIds: string[];
  favoriteIds: string[];
  likedIds: string[];
  vocabNotebook: SavedVocabularyEntry[];
  categoryWeights: Record<string, number>;
  categoryAccuracy: Record<string, { attempts: number; totalPct: number }>;
  badges: string[];
  uiLang?: EnabledLanguageCode | null;
  nativeLang?: EnabledLanguageCode | null;
  learningLangs?: EnabledLanguageCode[];
  activeTargetLang?: EnabledLanguageCode | null;
  weeklyDigestOptIn?: boolean;
  acquisitionSource?: string | null;
  acquisitionMedium?: string | null;
  acquisitionCampaign?: string | null;
  acquisitionRef?: string | null;
  landingPath?: string | null;
  referrerHost?: string | null;
  firstTouchAttribution?: FirstTouchAttribution | null;
  createdAt?: string;
  updatedAt: string;
}

export interface ProfileUpsertInput {
  deviceId: string;
  userId?: string | null;
  username?: string;
  handle?: string;
  xp?: number;
  weeklyXp?: number;
  dailyBestScore?: number;
  lastDailyQuizDate?: string;
  streak?: number;
  lastVisitDate?: string;
  seenIds?: string[];
  favoriteIds?: string[];
  likedIds?: string[];
  vocabNotebook?: SavedVocabularyEntry[];
  categoryWeights?: Record<string, number>;
  categoryAccuracy?: Record<string, { attempts: number; totalPct: number }>;
  badges?: string[];
  uiLang?: string | null;
  nativeLang?: string | null;
  learningLangs?: string[];
  activeTargetLang?: string | null;
  weeklyDigestOptIn?: boolean;
  attribution?: FirstTouchAttribution | null;
  reset?: boolean;
  existingProfile?: PersistedProfileDto | null;
}

export interface DbLeaderboardRow {
  deviceId: string;
  userId?: string | null;
  username: string;
  handle?: string;
  score: number;
  xp: number;
  weeklyXp: number;
  streak: number;
  updatedAt: string;
}

interface MemoryQuizSubmission {
  deviceId: string;
  username: string;
  mode: 'daily' | 'weekly' | 'memory' | 'duel';
  score: number;
  correctCount: number;
  totalQuestions: number;
  quizDate: string;
  createdAtMs: number;
}

const VALID_CATEGORY_IDS = new Set<CategoryId>([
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

export interface MemoryGrowthEvent {
  deviceId: string;
  userId: string | null;
  eventSlug: string;
  category: string;
  eventType: string;
  meta: Record<string, unknown>;
  acquisitionSource: string | null;
  acquisitionMedium: string | null;
  acquisitionCampaign: string | null;
  createdAt: string;
}

declare global {
  var __scrollyMemoryProfiles: Map<string, PersistedProfileDto> | undefined;
  var __scrollyMemoryQuizSubmissions: MemoryQuizSubmission[] | undefined;
  var __scrollyMemoryGrowthEvents: MemoryGrowthEvent[] | undefined;
  var __scrollyRecentSubmissions: Map<string, number> | undefined;
}

export function getMemoryGrowthEvents(): MemoryGrowthEvent[] {
  if (!globalThis.__scrollyMemoryGrowthEvents) {
    globalThis.__scrollyMemoryGrowthEvents = [];
  }
  return globalThis.__scrollyMemoryGrowthEvents;
}

export function getMemoryProfileMap(): Map<string, PersistedProfileDto> {
  if (!globalThis.__scrollyMemoryProfiles) {
    globalThis.__scrollyMemoryProfiles = new Map<string, PersistedProfileDto>();
  }
  return globalThis.__scrollyMemoryProfiles;
}

export function getMemoryQuizSubmissions(): MemoryQuizSubmission[] {
  if (!globalThis.__scrollyMemoryQuizSubmissions) {
    globalThis.__scrollyMemoryQuizSubmissions = [];
  }
  return globalThis.__scrollyMemoryQuizSubmissions;
}

export function isValidDeviceId(raw: unknown): raw is string {
  if (typeof raw !== 'string') return false;
  const trimmed = raw.trim();
  if (trimmed.length < 4 || trimmed.length > 128) return false;
  return !isDummyActorId(trimmed);
}

function isDuplicateRecentSubmission(dedupeKey: string, windowMs = 8_000): boolean {
  if (!globalThis.__scrollyRecentSubmissions) {
    globalThis.__scrollyRecentSubmissions = new Map<string, number>();
  }
  const map = globalThis.__scrollyRecentSubmissions;
  const now = Date.now();
  const prev = map.get(dedupeKey);
  if (typeof prev === 'number' && now - prev < windowMs) {
    return true;
  }
  if (map.size > 1000) {
    for (const [k, ts] of map.entries()) {
      if (now - ts >= windowMs) {
        map.delete(k);
      }
    }
  }
  map.set(dedupeKey, now);
  return false;
}

export function sanitizeStringArray(arr: unknown, maxLen: number): string[] {
  if (!Array.isArray(arr)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of arr) {
    if (typeof item === 'string') {
      const clean = item.trim().slice(0, 140);
      if (clean && !seen.has(clean)) {
        seen.add(clean);
        out.push(clean);
        if (out.length >= maxLen) break;
      }
    }
  }
  return out;
}

const VALID_SAVED_POS = new Set<VocabPartOfSpeech>(['isim', 'sıfat', 'fiil', 'zarf', 'edat']);

export function sanitizeVocabNotebook(raw: unknown, maxLen = 250): SavedVocabularyEntry[] {
  if (!Array.isArray(raw)) return [];
  const byWord = new Map<string, SavedVocabularyEntry>();

  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Partial<SavedVocabularyEntry>;
    const word = typeof obj.word === 'string' ? obj.word.trim().slice(0, 80) : '';
    if (!word) continue;
    const wordKey = word.toLowerCase();
    const pos =
      typeof obj.partOfSpeech === 'string' &&
      VALID_SAVED_POS.has(obj.partOfSpeech as VocabPartOfSpeech)
        ? (obj.partOfSpeech as VocabPartOfSpeech)
        : 'isim';
    const savedAtRaw = typeof obj.savedAt === 'string' ? obj.savedAt.trim() : '';
    const savedAt =
      savedAtRaw && !Number.isNaN(Date.parse(savedAtRaw))
        ? new Date(savedAtRaw).toISOString()
        : new Date().toISOString();

    const candidate: SavedVocabularyEntry = {
      id:
        typeof obj.id === 'string' && obj.id.trim()
          ? obj.id.trim().slice(0, 120)
          : `vocab-${wordKey}`,
      word,
      phonetic: typeof obj.phonetic === 'string' ? obj.phonetic.trim().slice(0, 80) : '',
      partOfSpeech: pos,
      meaningTr: typeof obj.meaningTr === 'string' ? obj.meaningTr.trim().slice(0, 240) : '',
      exampleEn: typeof obj.exampleEn === 'string' ? obj.exampleEn.trim().slice(0, 400) : '',
      exampleTr: typeof obj.exampleTr === 'string' ? obj.exampleTr.trim().slice(0, 400) : '',
      savedAt,
    };

    const existing = byWord.get(wordKey);
    if (!existing) {
      byWord.set(wordKey, candidate);
    } else {
      const existingTs = Date.parse(existing.savedAt) || 0;
      const incomingTs = Date.parse(candidate.savedAt) || 0;
      if (incomingTs >= existingTs) {
        byWord.set(wordKey, {
          ...existing,
          ...candidate,
          meaningTr: candidate.meaningTr || existing.meaningTr,
          exampleEn: candidate.exampleEn || existing.exampleEn,
          exampleTr: candidate.exampleTr || existing.exampleTr,
          phonetic: candidate.phonetic || existing.phonetic,
        });
      }
    }
    if (byWord.size >= maxLen) break;
  }

  return Array.from(byWord.values()).sort(
    (a, b) => (Date.parse(b.savedAt) || 0) - (Date.parse(a.savedAt) || 0)
  );
}

export function sanitizeNonNegInt(value: unknown, fallback = 0, max = 5_000_000): number {
  const num = Number(value);
  if (!Number.isFinite(num) || num < 0) return fallback;
  return Math.min(max, Math.floor(num));
}

export function sanitizeUsername(raw: unknown): string {
  return sanitizeDisplayText(raw, 28, 'Merak Kâşifi');
}

export function sanitizeHandle(raw: unknown): string {
  const clean = String(raw || '')
    .trim()
    .replace(/^@+/, '')
    .replace(/[^a-zA-Z0-9._-]/g, '')
    .slice(0, 28);
  return clean ? `@${clean.toLowerCase()}` : '';
}

function sanitizeOptionalLang(raw: unknown): EnabledLanguageCode | null {
  return normalizeEnabledLanguage(typeof raw === 'string' ? raw : null);
}

function sanitizeLearningLangs(
  raw: unknown,
  activeTargetLang?: EnabledLanguageCode | null
): EnabledLanguageCode[] {
  const out: EnabledLanguageCode[] = [];
  const seen = new Set<EnabledLanguageCode>();
  if (Array.isArray(raw)) {
    for (const item of raw) {
      const clean = sanitizeOptionalLang(item);
      if (clean && !seen.has(clean)) {
        seen.add(clean);
        out.push(clean);
      }
    }
  }
  if (activeTargetLang && !seen.has(activeTargetLang)) {
    out.unshift(activeTargetLang);
  }
  return out.length > 0 ? out.slice(0, 12) : ['en'];
}

function sanitizeCategoryKey(rawKey: string): CategoryId | 'vocabulary' | null {
  const clean = rawKey.trim().toLowerCase();
  if (clean === 'weird_records' || clean === 'weird-records') return 'records';
  if (clean === 'human-body') return 'human_body';
  if (clean === 'tech-ai') return 'tech_ai';
  if (clean === 'art-design') return 'art_design';
  if (clean === 'food-science') return 'food_science';
  if (clean === 'everyday-physics') return 'everyday_physics';
  if (clean === 'istatistik') return 'statistics';
  if (clean === 'vocabulary') return 'vocabulary';
  return VALID_CATEGORY_IDS.has(clean as CategoryId) ? (clean as CategoryId) : null;
}

export function sanitizeCategoryWeights(raw: unknown): Record<string, number> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out: Record<string, number> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    const cat = sanitizeCategoryKey(k);
    const num = Number(v);
    if (cat && Number.isFinite(num) && num >= 0) {
      if (num > 0) {
        out[cat] = Math.min(1000, Math.max(0.1, Number(num.toFixed(2))));
      }
    }
  }
  return out;
}

export function sanitizeCategoryAccuracy(
  raw: unknown
): Record<string, { attempts: number; totalPct: number }> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out: Record<string, { attempts: number; totalPct: number }> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    const cat = sanitizeCategoryKey(k);
    if (!cat || cat === 'vocabulary' || !v || typeof v !== 'object') continue;
    const obj = v as { attempts?: unknown; totalPct?: unknown };
    out[cat] = {
      attempts: sanitizeNonNegInt(obj.attempts, 0, 50_000),
      totalPct: sanitizeNonNegInt(obj.totalPct, 0, 5_000_000),
    };
  }
  return out;
}

export function sanitizeDateStr(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim().slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(trimmed) ? trimmed : '';
}

function isDateNearUtc(dateStr: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return false;
  const parsed = Date.parse(`${dateStr}T00:00:00.000Z`);
  if (!Number.isFinite(parsed)) return false;
  return Math.abs(Date.now() - parsed) <= 42 * 60 * 60 * 1000;
}

function getDailyLookupDates(clientDate?: string): string[] {
  const now = new Date();
  const utcToday = now.toISOString().slice(0, 10);
  const dates = new Set<string>([utcToday]);
  // Eastern timezones (e.g. UTC+3 at 00:00-02:59 local) enter next calendar day before UTC midnight
  if (now.getUTCHours() >= 14) {
    dates.add(new Date(now.getTime() + 24 * 60 * 60 * 1000).toISOString().slice(0, 10));
  }
  const cleanClient = sanitizeDateStr(clientDate);
  if (cleanClient && isDateNearUtc(cleanClient)) {
    dates.add(cleanClient);
  }
  return Array.from(dates);
}

export async function getFactGifUrlDb(slugOrId: string): Promise<string | null> {
  if (!hasDatabaseUrl() || !slugOrId) return null;
  try {
    await ensureSchema();
    const pool = getPool();
    const res = await pool.query<{ gif_url: string | null }>(
      `SELECT gif_url
       FROM facts
       WHERE (slug = $1 OR sketch_type = $1)
         AND gif_url IS NOT NULL
         AND TRIM(gif_url) <> ''
       LIMIT 1`,
      [slugOrId.trim().slice(0, 160)]
    );
    const url = res.rows[0]?.gif_url?.trim() || '';
    return url.length > 0 ? url : null;
  } catch (err) {
    console.warn('[dbActions] getFactGifUrlDb skipped:', err);
    return null;
  }
}

export async function updateFactGifUrlDb(
  slugOrId: string,
  gifUrl: string,
  gifQuery?: string,
  media?: {
    mediaType?: string | null;
    mediaSource?: string | null;
    mediaCredit?: string | null;
    posterUrl?: string | null;
  }
): Promise<void> {
  if (!hasDatabaseUrl() || !slugOrId || !gifUrl) return;
  const cleanUrl = gifUrl.trim().slice(0, 800);
  if (!cleanUrl.startsWith('https://')) return;
  const cleanQuery = gifQuery ? gifQuery.trim().slice(0, 120) : '';
  try {
    await ensureSchema();
    const pool = getPool();
    await pool.query(
      `UPDATE facts
       SET gif_url = $2,
           gif_query = COALESCE(NULLIF($3, ''), gif_query),
           media_type = COALESCE(NULLIF($4, ''), media_type),
           media_source = COALESCE(NULLIF($5, ''), media_source),
           media_credit = COALESCE(NULLIF($6, ''), media_credit),
           poster_url = COALESCE(NULLIF($7, ''), poster_url)
       WHERE (slug = $1 OR sketch_type = $1)
         AND (gif_url IS NULL OR TRIM(gif_url) = '')`,
      [
        slugOrId.trim().slice(0, 160),
        cleanUrl,
        cleanQuery,
        media?.mediaType || '',
        media?.mediaSource || '',
        media?.mediaCredit || '',
        media?.posterUrl || '',
      ]
    );
  } catch (err) {
    console.warn('[dbActions] updateFactGifUrlDb skipped:', err);
  }
}

export async function updateFactGifQueryOnlyDb(slugOrId: string, gifQuery: string): Promise<void> {
  if (!hasDatabaseUrl() || !slugOrId || !gifQuery) return;
  const cleanQuery = gifQuery.trim().slice(0, 120);
  if (!cleanQuery) return;
  try {
    await ensureSchema();
    const pool = getPool();
    await pool.query(
      `UPDATE facts
       SET gif_query = $2
       WHERE (slug = $1 OR sketch_type = $1)
         AND (gif_query IS NULL OR TRIM(gif_query) = '')`,
      [slugOrId.trim().slice(0, 160), cleanQuery]
    );
  } catch (err) {
    console.warn('[dbActions] updateFactGifQueryOnlyDb skipped:', err);
  }
}

export async function getVocabularyGifUrlDb(
  idOrWord: string,
  fallbackWord?: string
): Promise<string | null> {
  if (!hasDatabaseUrl() || (!idOrWord && !fallbackWord)) return null;
  const primary = String(idOrWord || '')
    .trim()
    .slice(0, 160);
  const secondary = String(fallbackWord || idOrWord || '')
    .trim()
    .slice(0, 160);
  if (!primary && !secondary) return null;
  try {
    await ensureSchema();
    const pool = getPool();
    const res = await pool.query<{ gif_url: string | null }>(
      `SELECT gif_url
       FROM vocabulary_cards
       WHERE (
         id = $1
         OR LOWER(word) = LOWER($1)
         OR ($2 <> '' AND LOWER(word) = LOWER($2))
       )
         AND gif_url IS NOT NULL
         AND TRIM(gif_url) <> ''
       LIMIT 1`,
      [primary || secondary, secondary]
    );
    const url = res.rows[0]?.gif_url?.trim() || '';
    return url.length > 0 ? url : null;
  } catch (err) {
    console.warn('[dbActions] getVocabularyGifUrlDb skipped:', err);
    return null;
  }
}

export async function updateVocabularyGifUrlDb(
  idOrWord: string,
  gifUrl: string,
  gifQuery = '',
  fallbackWord?: string,
  media?: {
    mediaType?: string | null;
    mediaSource?: string | null;
    mediaCredit?: string | null;
    posterUrl?: string | null;
  }
): Promise<void> {
  if (!hasDatabaseUrl() || (!idOrWord && !fallbackWord) || !gifUrl) return;
  const cleanUrl = gifUrl.trim().slice(0, 800);
  if (!cleanUrl.startsWith('https://')) return;
  const primary = String(idOrWord || '')
    .trim()
    .slice(0, 160);
  const secondary = String(fallbackWord || idOrWord || '')
    .trim()
    .slice(0, 160);
  const cleanQuery = gifQuery ? gifQuery.trim().slice(0, 120) : '';
  try {
    await ensureSchema();
    const pool = getPool();
    await pool.query(
      `UPDATE vocabulary_cards
       SET gif_url = $2,
           gif_query = COALESCE(NULLIF($3, ''), gif_query),
           media_type = COALESCE(NULLIF($5, ''), media_type),
           media_source = COALESCE(NULLIF($6, ''), media_source),
           media_credit = COALESCE(NULLIF($7, ''), media_credit),
           poster_url = COALESCE(NULLIF($8, ''), poster_url)
       WHERE (
         id = $1
         OR LOWER(word) = LOWER($1)
         OR ($4 <> '' AND LOWER(word) = LOWER($4))
       )
         AND (gif_url IS NULL OR TRIM(gif_url) = '')`,
      [
        primary || secondary,
        cleanUrl,
        cleanQuery,
        secondary,
        media?.mediaType || '',
        media?.mediaSource || '',
        media?.mediaCredit || '',
        media?.posterUrl || '',
      ]
    );
  } catch (err) {
    console.warn('[dbActions] updateVocabularyGifUrlDb skipped:', err);
  }
}

export async function updateVocabularyGifQueryOnlyDb(
  idOrWord: string,
  gifQuery: string,
  fallbackWord?: string
): Promise<void> {
  if (!hasDatabaseUrl() || (!idOrWord && !fallbackWord) || !gifQuery) return;
  const cleanQuery = gifQuery.trim().slice(0, 120);
  if (!cleanQuery) return;
  const primary = String(idOrWord || '')
    .trim()
    .slice(0, 160);
  const secondary = String(fallbackWord || idOrWord || '')
    .trim()
    .slice(0, 160);
  try {
    await ensureSchema();
    const pool = getPool();
    await pool.query(
      `UPDATE vocabulary_cards
       SET gif_query = $2
       WHERE (
         id = $1
         OR LOWER(word) = LOWER($1)
         OR ($3 <> '' AND LOWER(word) = LOWER($3))
       )
         AND (gif_query IS NULL OR TRIM(gif_query) = '')`,
      [primary || secondary, cleanQuery, secondary]
    );
  } catch (err) {
    console.warn('[dbActions] updateVocabularyGifQueryOnlyDb skipped:', err);
  }
}

export async function getProfileByDeviceId(
  deviceId: string
): Promise<{ persisted: boolean; profile: PersistedProfileDto | null }> {
  if (!isValidDeviceId(deviceId)) {
    return { persisted: false, profile: null };
  }
  const cleanId = deviceId.trim().slice(0, 128);
  if (!hasDatabaseUrl()) {
    return {
      persisted: false,
      profile: getMemoryProfileMap().get(cleanId) ?? null,
    };
  }

  await ensureSchema();
  const pool = getPool();
  const res = await pool.query<{
    device_id: string;
    user_id: string | null;
    username: string | null;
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
    ui_lang: string | null;
    native_lang: string | null;
    learning_langs: unknown;
    active_target_lang: string | null;
    weekly_digest_opt_in: boolean | null;
    acquisition_source: string | null;
    acquisition_medium: string | null;
    acquisition_campaign: string | null;
    acquisition_ref: string | null;
    landing_path: string | null;
    referrer_host: string | null;
    first_touch_attribution: unknown;
    created_at: Date | string | null;
    updated_at: Date | string | null;
  }>(
    `SELECT device_id, user_id, username, handle, xp, weekly_xp, daily_best_score,
            last_daily_quiz_date, streak, last_visit_date,
            seen_ids, favorite_ids, liked_ids, vocab_notebook,
            category_weights, category_accuracy, badges,
            ui_lang, native_lang, learning_langs, active_target_lang, weekly_digest_opt_in,
            acquisition_source, acquisition_medium, acquisition_campaign, acquisition_ref,
            landing_path, referrer_host, first_touch_attribution, created_at,
            updated_at
     FROM profiles
     WHERE device_id = $1`,
    [cleanId]
  );

  const row = res.rows[0];
  if (!row) {
    return { persisted: true, profile: null };
  }

  const activeTargetLang = sanitizeOptionalLang(row.active_target_lang) ?? 'en';
  const learningLangs = sanitizeLearningLangs(row.learning_langs, activeTargetLang);

  return {
    persisted: true,
    profile: {
      deviceId: row.device_id,
      userId: row.user_id || null,
      username: sanitizeUsername(row.username),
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
      badges: sanitizeStringArray(row.badges, 40),
      uiLang: sanitizeOptionalLang(row.ui_lang),
      nativeLang: sanitizeOptionalLang(row.native_lang),
      learningLangs,
      activeTargetLang,
      weeklyDigestOptIn: Boolean(row.weekly_digest_opt_in),
      acquisitionSource: row.acquisition_source ?? null,
      acquisitionMedium: row.acquisition_medium ?? null,
      acquisitionCampaign: row.acquisition_campaign ?? null,
      acquisitionRef: row.acquisition_ref ?? null,
      landingPath: row.landing_path ?? null,
      referrerHost: row.referrer_host ?? null,
      firstTouchAttribution: sanitizeAttribution(row.first_touch_attribution),
      createdAt:
        row.created_at instanceof Date
          ? row.created_at.toISOString()
          : row.created_at
            ? String(row.created_at)
            : undefined,
      updatedAt:
        row.updated_at instanceof Date
          ? row.updated_at.toISOString()
          : String(row.updated_at || new Date().toISOString()),
    },
  };
}

export async function upsertProfileState(
  input: ProfileUpsertInput
): Promise<{ persisted: boolean; profile: PersistedProfileDto | null }> {
  if (!isValidDeviceId(input.deviceId)) {
    return { persisted: false, profile: null };
  }
  const cleanId = input.deviceId.trim().slice(0, 128);

  const memOnly = !hasDatabaseUrl();
  const today = new Date().toISOString().slice(0, 10);

  if (input.reset) {
    const username = sanitizeUsername(input.username);
    const handle = sanitizeHandle(input.handle);
    const prevMem = memOnly ? (getMemoryProfileMap().get(cleanId) ?? null) : null;
    const incomingAttr = toDbAttributionFields(input.attribution);
    const resetProfile: PersistedProfileDto = {
      deviceId: cleanId,
      userId: null,
      username,
      handle,
      xp: 0,
      weeklyXp: 0,
      dailyBestScore: 0,
      lastDailyQuizDate: '',
      streak: 0,
      lastVisitDate: '',
      seenIds: [],
      favoriteIds: [],
      likedIds: [],
      vocabNotebook: [],
      categoryWeights: {},
      categoryAccuracy: {},
      badges: [],
      uiLang: null,
      nativeLang: null,
      learningLangs: ['en'],
      activeTargetLang: 'en',
      weeklyDigestOptIn: false,
      acquisitionSource: prevMem?.acquisitionSource ?? incomingAttr.acquisitionSource,
      acquisitionMedium: prevMem?.acquisitionMedium ?? incomingAttr.acquisitionMedium,
      acquisitionCampaign: prevMem?.acquisitionCampaign ?? incomingAttr.acquisitionCampaign,
      acquisitionRef: prevMem?.acquisitionRef ?? incomingAttr.acquisitionRef,
      landingPath: prevMem?.landingPath ?? incomingAttr.landingPath,
      referrerHost: prevMem?.referrerHost ?? incomingAttr.referrerHost,
      firstTouchAttribution: prevMem?.firstTouchAttribution ?? incomingAttr.firstTouchAttribution,
      createdAt: prevMem?.createdAt ?? new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    if (memOnly) {
      getMemoryProfileMap().set(cleanId, resetProfile);
      return { persisted: false, profile: resetProfile };
    }

    await ensureSchema();
    const pool = getPool();
    const res = await pool.query(
      `INSERT INTO profiles (
        device_id, user_id, username, handle, xp, weekly_xp, daily_best_score,
        last_daily_quiz_date, streak, last_visit_date, last_active_date,
        seen_ids, favorite_ids, liked_ids, vocab_notebook,
        category_weights, category_accuracy, badges,
        ui_lang, native_lang, learning_langs, active_target_lang, weekly_digest_opt_in,
        acquisition_source, acquisition_medium, acquisition_campaign, acquisition_ref,
        landing_path, referrer_host, first_touch_attribution,
        updated_at
      ) VALUES (
        $1, NULL, $2, $3, 0, 0, 0,
        '', 0, '', NULL,
        '[]'::jsonb, '[]'::jsonb, '[]'::jsonb, '[]'::jsonb,
        '{}'::jsonb, '{}'::jsonb, '[]'::jsonb,
        NULL, NULL, '{"en"}'::text[], 'en', FALSE,
        $4, $5, $6, $7, $8, $9, $10::jsonb,
        NOW()
      )
      ON CONFLICT (device_id) DO UPDATE SET
        user_id = NULL,
        username = EXCLUDED.username,
        handle = EXCLUDED.handle,
        xp = 0,
        weekly_xp = 0,
        daily_best_score = 0,
        last_daily_quiz_date = '',
        streak = 0,
        last_visit_date = '',
        last_active_date = NULL,
        seen_ids = '[]'::jsonb,
        favorite_ids = '[]'::jsonb,
        liked_ids = '[]'::jsonb,
        vocab_notebook = '[]'::jsonb,
        category_weights = '{}'::jsonb,
        category_accuracy = '{}'::jsonb,
        badges = '[]'::jsonb,
        ui_lang = NULL,
        native_lang = NULL,
        learning_langs = '{"en"}'::text[],
        active_target_lang = 'en',
        weekly_digest_opt_in = FALSE,
        acquisition_source = COALESCE(profiles.acquisition_source, EXCLUDED.acquisition_source),
        acquisition_medium = COALESCE(profiles.acquisition_medium, EXCLUDED.acquisition_medium),
        acquisition_campaign = COALESCE(profiles.acquisition_campaign, EXCLUDED.acquisition_campaign),
        acquisition_ref = COALESCE(profiles.acquisition_ref, EXCLUDED.acquisition_ref),
        landing_path = COALESCE(profiles.landing_path, EXCLUDED.landing_path),
        referrer_host = COALESCE(profiles.referrer_host, EXCLUDED.referrer_host),
        first_touch_attribution = COALESCE(profiles.first_touch_attribution, EXCLUDED.first_touch_attribution),
        updated_at = NOW()
      RETURNING updated_at`,
      [
        cleanId,
        username,
        handle,
        incomingAttr.acquisitionSource,
        incomingAttr.acquisitionMedium,
        incomingAttr.acquisitionCampaign,
        incomingAttr.acquisitionRef,
        incomingAttr.landingPath,
        incomingAttr.referrerHost,
        incomingAttr.firstTouchAttribution
          ? JSON.stringify(incomingAttr.firstTouchAttribution)
          : null,
      ]
    );
    resetProfile.updatedAt =
      res.rows[0]?.updated_at instanceof Date
        ? res.rows[0].updated_at.toISOString()
        : resetProfile.updatedAt;
    return { persisted: true, profile: resetProfile };
  }

  // Fetch existing first to bound anomalous jumps and never lose newer scores/XP
  const prev =
    input.existingProfile !== undefined
      ? input.existingProfile
      : (await getProfileByDeviceId(cleanId)).profile;

  const username =
    typeof input.username === 'string' && input.username.trim().length > 0
      ? sanitizeUsername(input.username)
      : prev?.username || 'Merak Kâşifi';

  const handle =
    typeof input.handle === 'string' && input.handle.trim().length > 0
      ? sanitizeHandle(input.handle)
      : prev?.handle || '';

  // Bound client-reported XP deltas through the server-side rolling XP budget (max +150 per sync).
  const prevXp = prev?.xp ?? 0;
  const prevWeekly = prev?.weeklyXp ?? 0;
  const clientXp =
    typeof input.xp === 'number' && Number.isFinite(input.xp)
      ? sanitizeNonNegInt(input.xp, prevXp)
      : prevXp;
  const rawXpDelta = Math.max(0, Math.min(150, clientXp - prevXp));
  const grantedXpDelta = rawXpDelta > 0 ? consumeXpBudget(cleanId, rawXpDelta) : 0;
  const boundedXp = prevXp + grantedXpDelta;
  const boundedWeekly = Math.max(prevWeekly + grantedXpDelta, boundedXp);
  const nextDailyQuizDate = sanitizeDateStr(prev?.lastDailyQuizDate);
  const finalDailyBest = prev?.dailyBestScore ?? 0;
  const streak = boundedXp > 0 ? Math.max(1, prev?.streak ?? 0) : (prev?.streak ?? 0);

  const mergedSeen = sanitizeStringArray(
    [...(prev?.seenIds ?? []), ...(input.seenIds ?? [])],
    2500
  );
  const finalFavorites = Array.isArray(input.favoriteIds)
    ? sanitizeStringArray(input.favoriteIds, 500)
    : (prev?.favoriteIds ?? []);
  const finalLiked = Array.isArray(input.likedIds)
    ? sanitizeStringArray(input.likedIds, 500)
    : (prev?.likedIds ?? []);
  const finalVocab = Array.isArray(input.vocabNotebook)
    ? sanitizeVocabNotebook(input.vocabNotebook, 250)
    : (prev?.vocabNotebook ?? []);
  const finalWeights =
    input.categoryWeights && typeof input.categoryWeights === 'object'
      ? sanitizeCategoryWeights(input.categoryWeights)
      : (prev?.categoryWeights ?? {});
  const finalAccuracy =
    input.categoryAccuracy && typeof input.categoryAccuracy === 'object'
      ? sanitizeCategoryAccuracy(input.categoryAccuracy)
      : (prev?.categoryAccuracy ?? {});
  const mergedBadges = sanitizeStringArray([...(prev?.badges ?? []), ...(input.badges ?? [])], 40);

  const hasEarnedProgress =
    boundedXp > 0 ||
    streak > 0 ||
    mergedSeen.length > 0 ||
    finalFavorites.length > 0 ||
    finalLiked.length > 0 ||
    finalVocab.length > 0 ||
    mergedBadges.length > 0;

  const rawVisit = sanitizeDateStr(input.lastVisitDate);
  const prevVisit = sanitizeDateStr(prev?.lastVisitDate);
  const lastVisitDate =
    rawVisit && rawVisit >= prevVisit ? rawVisit : prevVisit || (hasEarnedProgress ? today : '');

  const nextUserId = prev?.userId ?? input.userId ?? null;
  const nextUiLang =
    input.uiLang !== undefined ? sanitizeOptionalLang(input.uiLang) : (prev?.uiLang ?? null);
  const nextNativeLang =
    input.nativeLang !== undefined
      ? sanitizeOptionalLang(input.nativeLang)
      : (prev?.nativeLang ?? null);
  const nextActiveTargetLang =
    input.activeTargetLang !== undefined
      ? (sanitizeOptionalLang(input.activeTargetLang) ?? prev?.activeTargetLang ?? 'en')
      : (prev?.activeTargetLang ?? 'en');
  const nextLearningLangs =
    input.learningLangs !== undefined
      ? sanitizeLearningLangs(input.learningLangs, nextActiveTargetLang)
      : sanitizeLearningLangs(prev?.learningLangs, nextActiveTargetLang);
  const nextWeeklyDigestOptIn =
    typeof input.weeklyDigestOptIn === 'boolean'
      ? input.weeklyDigestOptIn
      : Boolean(prev?.weeklyDigestOptIn);

  const incomingAttr = toDbAttributionFields(input.attribution);
  const nextAcquisitionSource = prev?.acquisitionSource ?? incomingAttr.acquisitionSource;
  const nextAcquisitionMedium = prev?.acquisitionMedium ?? incomingAttr.acquisitionMedium;
  const nextAcquisitionCampaign = prev?.acquisitionCampaign ?? incomingAttr.acquisitionCampaign;
  const nextAcquisitionRef = prev?.acquisitionRef ?? incomingAttr.acquisitionRef;
  const nextLandingPath = prev?.landingPath ?? incomingAttr.landingPath;
  const nextReferrerHost = prev?.referrerHost ?? incomingAttr.referrerHost;
  const nextFirstTouchAttribution =
    prev?.firstTouchAttribution ?? incomingAttr.firstTouchAttribution;

  const nextProfile: PersistedProfileDto = {
    deviceId: cleanId,
    userId: nextUserId,
    username,
    handle,
    xp: boundedXp,
    weeklyXp: boundedWeekly,
    dailyBestScore: finalDailyBest,
    lastDailyQuizDate: nextDailyQuizDate,
    streak,
    lastVisitDate,
    seenIds: mergedSeen,
    favoriteIds: finalFavorites,
    likedIds: finalLiked,
    vocabNotebook: finalVocab,
    categoryWeights: finalWeights,
    categoryAccuracy: finalAccuracy,
    badges: mergedBadges,
    uiLang: nextUiLang,
    nativeLang: nextNativeLang,
    learningLangs: nextLearningLangs,
    activeTargetLang: nextActiveTargetLang,
    weeklyDigestOptIn: nextWeeklyDigestOptIn,
    acquisitionSource: nextAcquisitionSource,
    acquisitionMedium: nextAcquisitionMedium,
    acquisitionCampaign: nextAcquisitionCampaign,
    acquisitionRef: nextAcquisitionRef,
    landingPath: nextLandingPath,
    referrerHost: nextReferrerHost,
    firstTouchAttribution: nextFirstTouchAttribution,
    createdAt: prev?.createdAt ?? new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };

  if (memOnly) {
    getMemoryProfileMap().set(cleanId, nextProfile);
    return { persisted: false, profile: nextProfile };
  }

  await ensureSchema();
  const pool = getPool();
  await pool.query(
    `INSERT INTO profiles (
      device_id, user_id, username, handle, xp, weekly_xp, daily_best_score,
      last_daily_quiz_date, streak, last_visit_date, last_active_date,
      seen_ids, favorite_ids, liked_ids, vocab_notebook,
      category_weights, category_accuracy, badges,
      ui_lang, native_lang, learning_langs, active_target_lang, weekly_digest_opt_in,
      acquisition_source, acquisition_medium, acquisition_campaign, acquisition_ref,
      landing_path, referrer_host, first_touch_attribution,
      updated_at
    ) VALUES (
      $1, $2, $3, $4, $5, $6, $7,
      $8, $9, $10, CASE WHEN $5 > 0 OR $9 > 0 THEN CURRENT_DATE ELSE NULL END,
      $11::jsonb, $12::jsonb, $13::jsonb, $14::jsonb,
      $15::jsonb, $16::jsonb, $17::jsonb,
      $18, $19, $20::text[], $21, $22,
      $23, $24, $25, $26, $27, $28, $29::jsonb,
      NOW()
    )
    ON CONFLICT (device_id) DO UPDATE SET
      user_id = COALESCE(profiles.user_id, EXCLUDED.user_id),
      username = EXCLUDED.username,
      handle = CASE WHEN TRIM(EXCLUDED.handle) <> '' THEN EXCLUDED.handle ELSE COALESCE(profiles.handle, '') END,
      xp = GREATEST(COALESCE(profiles.xp, 0), EXCLUDED.xp),
      weekly_xp = GREATEST(COALESCE(profiles.weekly_xp, 0), EXCLUDED.weekly_xp),
      daily_best_score = CASE
        WHEN EXCLUDED.last_daily_quiz_date > COALESCE(profiles.last_daily_quiz_date, '')
          THEN EXCLUDED.daily_best_score
        WHEN EXCLUDED.last_daily_quiz_date = COALESCE(profiles.last_daily_quiz_date, '')
          THEN GREATEST(COALESCE(profiles.daily_best_score, 0), EXCLUDED.daily_best_score)
        ELSE COALESCE(profiles.daily_best_score, 0)
      END,
      last_daily_quiz_date = GREATEST(
        COALESCE(profiles.last_daily_quiz_date, ''),
        EXCLUDED.last_daily_quiz_date
      ),
      streak = GREATEST(COALESCE(profiles.streak, 0), EXCLUDED.streak),
      last_visit_date = GREATEST(COALESCE(profiles.last_visit_date, ''), EXCLUDED.last_visit_date),
      last_active_date = CASE
        WHEN GREATEST(COALESCE(profiles.xp, 0), EXCLUDED.xp) > 0
          OR GREATEST(COALESCE(profiles.streak, 0), EXCLUDED.streak) > 0
        THEN CURRENT_DATE
        ELSE profiles.last_active_date
      END,
      seen_ids = EXCLUDED.seen_ids,
      favorite_ids = EXCLUDED.favorite_ids,
      liked_ids = EXCLUDED.liked_ids,
      vocab_notebook = EXCLUDED.vocab_notebook,
      category_weights = EXCLUDED.category_weights,
      category_accuracy = EXCLUDED.category_accuracy,
      badges = EXCLUDED.badges,
      ui_lang = COALESCE(EXCLUDED.ui_lang, profiles.ui_lang),
      native_lang = COALESCE(EXCLUDED.native_lang, profiles.native_lang),
      learning_langs = EXCLUDED.learning_langs,
      active_target_lang = COALESCE(EXCLUDED.active_target_lang, profiles.active_target_lang),
      weekly_digest_opt_in = EXCLUDED.weekly_digest_opt_in,
      acquisition_source = COALESCE(profiles.acquisition_source, EXCLUDED.acquisition_source),
      acquisition_medium = COALESCE(profiles.acquisition_medium, EXCLUDED.acquisition_medium),
      acquisition_campaign = COALESCE(profiles.acquisition_campaign, EXCLUDED.acquisition_campaign),
      acquisition_ref = COALESCE(profiles.acquisition_ref, EXCLUDED.acquisition_ref),
      landing_path = COALESCE(profiles.landing_path, EXCLUDED.landing_path),
      referrer_host = COALESCE(profiles.referrer_host, EXCLUDED.referrer_host),
      first_touch_attribution = COALESCE(profiles.first_touch_attribution, EXCLUDED.first_touch_attribution),
      updated_at = NOW()`,
    [
      cleanId,
      nextUserId,
      username,
      handle,
      boundedXp,
      boundedWeekly,
      finalDailyBest,
      nextDailyQuizDate,
      streak,
      lastVisitDate,
      JSON.stringify(mergedSeen),
      JSON.stringify(finalFavorites),
      JSON.stringify(finalLiked),
      JSON.stringify(finalVocab),
      JSON.stringify(finalWeights),
      JSON.stringify(finalAccuracy),
      JSON.stringify(mergedBadges),
      nextUiLang,
      nextNativeLang,
      nextLearningLangs,
      nextActiveTargetLang,
      nextWeeklyDigestOptIn,
      incomingAttr.acquisitionSource,
      incomingAttr.acquisitionMedium,
      incomingAttr.acquisitionCampaign,
      incomingAttr.acquisitionRef,
      incomingAttr.landingPath,
      incomingAttr.referrerHost,
      incomingAttr.firstTouchAttribution
        ? JSON.stringify(incomingAttr.firstTouchAttribution)
        : null,
    ]
  );

  return { persisted: true, profile: nextProfile };
}

const GENERIC_EXPLORER_EXACT_KEYS = new Set([
  '',
  'kasif',
  'merak kasifi',
  'curiosity explorer',
  'explorer',
  'scrolla explorer',
  'player',
  'anonim',
  'anonymous',
]);

const GENERIC_42_KEY_PATTERN =
  /^(?:merak\s+kasifi|curiosity\s+explorer|kasif|explorer)\s*#?\s*42$/i;

function normalizeLeaderboardNameKey(name: string): string {
  return String(name || '')
    .trim()
    .toLocaleLowerCase('tr-TR')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\u0131/g, 'i')
    .replace(/\s+/g, ' ');
}

function deriveDeterministicExplorerTag(deviceId: string): number {
  let hash = 2166136261;
  for (let i = 0; i < deviceId.length; i += 1) {
    hash ^= deviceId.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const unsigned = hash >>> 0;
  return 100 + (unsigned % 9899);
}

/**
 * Normalizes legacy `#42` / generic explorer defaults and deduplicates any colliding
 * nicknames across distinct devices while preserving custom higher-ranked names.
 */
export function deduplicateLeaderboardRows(rows: DbLeaderboardRow[]): DbLeaderboardRow[] {
  const seenIdentityKeys = new Set<string>();
  const usedNameKeys = new Set<string>();
  const out: DbLeaderboardRow[] = [];

  for (const row of rows) {
    const cleanDeviceId = String(row.deviceId || '').trim();
    if (!cleanDeviceId) {
      continue;
    }
    const identityKey = row.userId ? `u:${row.userId}` : `d:${cleanDeviceId}`;
    if (seenIdentityKeys.has(identityKey)) {
      continue;
    }
    seenIdentityKeys.add(identityKey);

    const rawName = String(row.username || '')
      .trim()
      .slice(0, 28);
    const rawKey = normalizeLeaderboardNameKey(rawName);
    const baseTag = deriveDeterministicExplorerTag(cleanDeviceId);
    const isGeneric =
      GENERIC_EXPLORER_EXACT_KEYS.has(rawKey) || GENERIC_42_KEY_PATTERN.test(rawKey);
    const isEnglishDefault = /\b(curiosity|explorer|player|anonymous)\b/i.test(rawKey);

    let finalName = rawName;
    let finalHandle = row.handle ? sanitizeHandle(row.handle) : '';

    if (isGeneric) {
      const baseLabel = isEnglishDefault ? 'Curiosity Explorer' : 'Merak Kaşifi';
      let tag = baseTag;
      let candidate = `${baseLabel} #${tag}`;
      while (usedNameKeys.has(normalizeLeaderboardNameKey(candidate))) {
        tag = 100 + ((tag - 100 + 1) % 9899);
        candidate = `${baseLabel} #${tag}`;
      }
      finalName = candidate;
      if (!finalHandle || /^@?(?:kasif|explorer)42$/i.test(finalHandle)) {
        finalHandle = `@${isEnglishDefault ? 'explorer' : 'kasif'}${tag}`;
      }
    } else if (usedNameKeys.has(rawKey)) {
      const strippedBase =
        rawName
          .replace(/\s*#\d+\s*$/, '')
          .trim()
          .slice(0, 20) || 'Kaşif';
      let tag = baseTag;
      let candidate = `${strippedBase} #${tag}`;
      while (usedNameKeys.has(normalizeLeaderboardNameKey(candidate))) {
        tag = 100 + ((tag - 100 + 1) % 9899);
        candidate = `${strippedBase} #${tag}`;
      }
      finalName = candidate;
      if (!finalHandle) {
        finalHandle = sanitizeHandle(`${strippedBase}${tag}`);
      }
    }

    usedNameKeys.add(normalizeLeaderboardNameKey(finalName));

    out.push({
      ...row,
      deviceId: cleanDeviceId,
      username: finalName,
      handle: finalHandle || undefined,
    });
  }

  return out;
}

export async function getLeaderboardRows(
  tab: 'daily' | 'weekly' | 'alltime',
  limit = 50,
  clientDate?: string
): Promise<{ source: 'postgres' | 'local'; rows: DbLeaderboardRow[] }> {
  const safeLimit = Math.min(100, Math.max(5, limit));
  const dailyDates = getDailyLookupDates(clientDate);

  if (!hasDatabaseUrl()) {
    const profiles = Array.from(getMemoryProfileMap().values());
    const submissions = getMemoryQuizSubmissions();
    const dailyMaxByDevice = new Map<string, number>();
    const activeDateSet = new Set(dailyDates);

    for (const sub of submissions) {
      if (activeDateSet.has(sub.quizDate)) {
        const cur = dailyMaxByDevice.get(sub.deviceId) ?? 0;
        if (sub.score > cur) dailyMaxByDevice.set(sub.deviceId, sub.score);
      }
    }

    const rows: DbLeaderboardRow[] = profiles
      .filter((p) => p.xp > 0 || p.weeklyXp > 0 || p.dailyBestScore > 0)
      .map((p) => {
        const dailyProfileScore = activeDateSet.has(p.lastDailyQuizDate) ? p.dailyBestScore : 0;
        const dailySubScore = dailyMaxByDevice.get(p.deviceId) ?? 0;
        const score =
          tab === 'daily'
            ? Math.max(dailyProfileScore, dailySubScore)
            : tab === 'weekly'
              ? p.weeklyXp > 0
                ? p.weeklyXp
                : p.xp
              : p.xp;
        return {
          deviceId: p.deviceId,
          userId: p.userId ?? null,
          username: p.username,
          handle: p.handle || undefined,
          score,
          xp: p.xp,
          weeklyXp: p.weeklyXp,
          streak: p.streak,
          updatedAt: p.updatedAt,
        };
      })
      .sort((a, b) => b.score - a.score || b.xp - a.xp || b.updatedAt.localeCompare(a.updatedAt))
      .slice(0, safeLimit);

    return { source: 'local', rows: deduplicateLeaderboardRows(rows) };
  }

  await ensureSchema();
  const pool = getPool();

  if (tab === 'daily') {
    const res = await pool.query<{
      device_id: string;
      user_id: string | null;
      username: string | null;
      handle: string | null;
      score: number;
      xp: number;
      weekly_xp: number;
      streak: number;
      updated_at: Date | string;
    }>(
      `SELECT
         p.device_id,
         p.user_id,
         COALESCE(NULLIF(TRIM(u.nickname), ''), NULLIF(TRIM(p.username), ''), 'Kâşif') AS username,
         COALESCE(p.handle, '') AS handle,
         GREATEST(
           CASE WHEN p.last_daily_quiz_date = ANY($1::text[]) THEN COALESCE(p.daily_best_score, 0) ELSE 0 END,
           CASE WHEN u.last_daily_quiz_date = ANY($1::text[]) THEN COALESCE(u.daily_best_score, 0) ELSE 0 END,
           COALESCE(qs.max_score, 0),
           CASE
             WHEN p.last_active_date = CURRENT_DATE
               OR u.last_active_date = CURRENT_DATE
               OR p.last_visit_date = ANY($1::text[])
               OR u.last_visit_date = ANY($1::text[])
             THEN GREATEST(COALESCE(p.weekly_xp, 0), COALESCE(p.xp, 0), COALESCE(u.weekly_xp, 0), COALESCE(u.xp, 0))
             ELSE 0
           END
         )::INT AS score,
         GREATEST(COALESCE(p.xp, 0), COALESCE(u.xp, 0))::INT AS xp,
         GREATEST(COALESCE(p.weekly_xp, 0), COALESCE(u.weekly_xp, 0))::INT AS weekly_xp,
         GREATEST(COALESCE(p.streak, 0), COALESCE(u.streak, 0))::INT AS streak,
         GREATEST(p.updated_at, COALESCE(u.updated_at, p.updated_at)) AS updated_at
       FROM profiles p
       LEFT JOIN users u ON u.id = p.user_id
       LEFT JOIN (
         SELECT device_id, MAX(score)::INT AS max_score
         FROM quiz_submissions
         WHERE quiz_date = ANY($1::text[])
         GROUP BY device_id
       ) qs ON qs.device_id = p.device_id
       WHERE (p.last_daily_quiz_date = ANY($1::text[]) AND COALESCE(p.daily_best_score, 0) > 0)
          OR (u.last_daily_quiz_date = ANY($1::text[]) AND COALESCE(u.daily_best_score, 0) > 0)
          OR COALESCE(qs.max_score, 0) > 0
          OR COALESCE(p.xp, 0) > 0
          OR COALESCE(u.xp, 0) > 0
       ORDER BY score DESC, xp DESC, updated_at DESC
       LIMIT $2`,
      [dailyDates, safeLimit]
    );

    const mapped = res.rows.map((r) => ({
      deviceId: r.device_id,
      userId: r.user_id || null,
      username: sanitizeUsername(r.username),
      handle: sanitizeHandle(r.handle) || undefined,
      score: r.score,
      xp: r.xp,
      weeklyXp: r.weekly_xp,
      streak: r.streak,
      updatedAt: r.updated_at instanceof Date ? r.updated_at.toISOString() : String(r.updated_at),
    }));

    return {
      source: 'postgres',
      rows: deduplicateLeaderboardRows(mapped),
    };
  }

  const staticLeaderboardSql =
    tab === 'weekly'
      ? `SELECT
           p.device_id,
           p.user_id,
           COALESCE(NULLIF(TRIM(u.nickname), ''), NULLIF(TRIM(p.username), ''), 'Kâşif') AS username,
           COALESCE(p.handle, '') AS handle,
           GREATEST(COALESCE(p.xp, 0), COALESCE(u.xp, 0))::INT AS xp,
           GREATEST(COALESCE(p.weekly_xp, 0), COALESCE(u.weekly_xp, 0))::INT AS weekly_xp,
           GREATEST(COALESCE(p.streak, 0), COALESCE(u.streak, 0))::INT AS streak,
           GREATEST(p.updated_at, COALESCE(u.updated_at, p.updated_at)) AS updated_at
         FROM profiles p
         LEFT JOIN users u ON u.id = p.user_id
         WHERE COALESCE(p.xp, 0) > 0
            OR COALESCE(p.weekly_xp, 0) > 0
            OR COALESCE(p.daily_best_score, 0) > 0
            OR COALESCE(u.xp, 0) > 0
            OR COALESCE(u.weekly_xp, 0) > 0
         ORDER BY GREATEST(
                    CASE WHEN COALESCE(p.weekly_xp, 0) > 0 THEN COALESCE(p.weekly_xp, 0) ELSE COALESCE(p.xp, 0) END,
                    CASE WHEN COALESCE(u.weekly_xp, 0) > 0 THEN COALESCE(u.weekly_xp, 0) ELSE COALESCE(u.xp, 0) END
                  ) DESC,
                  GREATEST(COALESCE(p.xp, 0), COALESCE(u.xp, 0)) DESC,
                  GREATEST(COALESCE(p.streak, 0), COALESCE(u.streak, 0)) DESC,
                  updated_at DESC
         LIMIT $1`
      : `SELECT
           p.device_id,
           p.user_id,
           COALESCE(NULLIF(TRIM(u.nickname), ''), NULLIF(TRIM(p.username), ''), 'Kâşif') AS username,
           COALESCE(p.handle, '') AS handle,
           GREATEST(COALESCE(p.xp, 0), COALESCE(u.xp, 0))::INT AS xp,
           GREATEST(COALESCE(p.weekly_xp, 0), COALESCE(u.weekly_xp, 0))::INT AS weekly_xp,
           GREATEST(COALESCE(p.streak, 0), COALESCE(u.streak, 0))::INT AS streak,
           GREATEST(p.updated_at, COALESCE(u.updated_at, p.updated_at)) AS updated_at
         FROM profiles p
         LEFT JOIN users u ON u.id = p.user_id
         WHERE COALESCE(p.xp, 0) > 0
            OR COALESCE(p.weekly_xp, 0) > 0
            OR COALESCE(p.daily_best_score, 0) > 0
            OR COALESCE(u.xp, 0) > 0
            OR COALESCE(u.weekly_xp, 0) > 0
         ORDER BY GREATEST(COALESCE(p.xp, 0), COALESCE(u.xp, 0)) DESC,
                  GREATEST(COALESCE(p.streak, 0), COALESCE(u.streak, 0)) DESC,
                  updated_at DESC
         LIMIT $1`;

  const res = await pool.query<{
    device_id: string;
    user_id: string | null;
    username: string | null;
    handle: string | null;
    xp: number;
    weekly_xp: number;
    streak: number;
    updated_at: Date | string;
  }>(staticLeaderboardSql, [safeLimit]);

  const mapped = res.rows.map((r) => ({
    deviceId: r.device_id,
    userId: r.user_id || null,
    username: sanitizeUsername(r.username),
    handle: sanitizeHandle(r.handle) || undefined,
    score: tab === 'weekly' ? (r.weekly_xp > 0 ? r.weekly_xp : r.xp) : r.xp,
    xp: r.xp,
    weeklyXp: r.weekly_xp,
    streak: r.streak,
    updatedAt: r.updated_at instanceof Date ? r.updated_at.toISOString() : String(r.updated_at),
  }));

  return {
    source: 'postgres',
    rows: deduplicateLeaderboardRows(mapped),
  };
}

export async function recordQuizSubmission(input: {
  deviceId: string;
  username: string;
  handle?: string;
  mode: 'daily' | 'weekly' | 'memory' | 'duel';
  score: number;
  correctCount: number;
  totalQuestions: number;
  answers?: boolean[];
  durationSec?: number;
  clientDate?: string;
}): Promise<{ persisted: boolean; xpAwarded: number; safeScore: number }> {
  if (!isValidDeviceId(input.deviceId)) {
    return { persisted: false, xpAwarded: 0, safeScore: 0 };
  }
  const cleanId = input.deviceId.trim().slice(0, 128);

  const username = sanitizeUsername(input.username);
  const handle = sanitizeHandle(input.handle);
  // Compute server-verified quiz cap from answer streak + timing when answers are sent, otherwise cap strictly.
  const safeTotal = sanitizeNonNegInt(input.totalQuestions, 1, 15);
  let safeCorrect: number;
  let maxAllowedScore: number;
  if (Array.isArray(input.answers)) {
    const boundedAnswers = input.answers.slice(0, safeTotal).map(Boolean);
    safeCorrect = boundedAnswers.filter(Boolean).length;
    let streak = 0;
    let comboScore = 0;
    for (const ans of boundedAnswers) {
      if (ans) {
        streak += 1;
        comboScore += 100 + 25 * streak;
      } else {
        streak = 0;
      }
    }
    const budgetSec =
      input.mode === 'weekly' ? 105 : input.mode === 'daily' || input.mode === 'duel' ? 75 : 60;
    const effectiveDuration = sanitizeNonNegInt(input.durationSec ?? budgetSec, 2, 600);
    const speedBonus = safeCorrect > 0 ? Math.max(0, budgetSec - effectiveDuration) * 5 : 0;
    const duelBonus = input.mode === 'duel' && safeCorrect > 0 ? 150 : 0;
    maxAllowedScore = safeCorrect === 0 ? 0 : Math.min(3500, comboScore + speedBonus + duelBonus);
  } else {
    safeCorrect = Math.min(safeTotal, sanitizeNonNegInt(input.correctCount, 0, 15));
    maxAllowedScore = safeCorrect === 0 ? 0 : safeCorrect * 125;
  }

  const safeScore = safeCorrect === 0 ? 0 : sanitizeNonNegInt(input.score, 0, maxAllowedScore);
  let xpAward =
    safeCorrect === 0
      ? 0
      : consumeXpBudget(cleanId, Math.min(safeScore, maxAllowedScore, safeCorrect * 250));
  const cleanClientDate = sanitizeDateStr(input.clientDate);
  const quizDate =
    cleanClientDate && isDateNearUtc(cleanClientDate)
      ? cleanClientDate
      : new Date().toISOString().slice(0, 10);

  const dedupeKey = `${cleanId}:${input.mode}:${safeScore}:${safeCorrect}`;
  if (isDuplicateRecentSubmission(dedupeKey)) {
    return { persisted: hasDatabaseUrl(), xpAwarded: 0, safeScore };
  }

  if (!hasDatabaseUrl()) {
    const nowMs = Date.now();
    const subs = getMemoryQuizSubmissions();
    if (input.mode === 'daily') {
      const alreadySubmittedDaily = subs.some(
        (s) => s.deviceId === cleanId && s.mode === 'daily' && s.quizDate === quizDate
      );
      if (alreadySubmittedDaily) {
        xpAward = 0;
      }
    } else {
      const recentSameMode = subs.some(
        (s) => s.deviceId === cleanId && s.mode === input.mode && nowMs - s.createdAtMs < 15_000
      );
      const count1h = subs.filter(
        (s) => s.deviceId === cleanId && s.score > 0 && nowMs - s.createdAtMs < 3_600_000
      ).length;
      const count24h = subs.filter(
        (s) => s.deviceId === cleanId && s.score > 0 && nowMs - s.createdAtMs < 86_400_000
      ).length;
      if (recentSameMode || count1h >= 8 || count24h >= 25) {
        xpAward = 0;
      }
    }

    subs.push({
      deviceId: cleanId,
      username,
      mode: input.mode,
      score: xpAward > 0 ? safeScore : 0,
      correctCount: safeCorrect,
      totalQuestions: safeTotal,
      quizDate,
      createdAtMs: nowMs,
    });
    if (subs.length > 500) subs.splice(0, subs.length - 500);

    const map = getMemoryProfileMap();
    const prev = map.get(cleanId);
    const nowIso = new Date(nowMs).toISOString();
    const nextDailyBest =
      input.mode === 'daily'
        ? prev && prev.lastDailyQuizDate === quizDate
          ? Math.max(prev.dailyBestScore, safeScore)
          : safeScore
        : (prev?.dailyBestScore ?? 0);
    const nextDailyDate = input.mode === 'daily' ? quizDate : (prev?.lastDailyQuizDate ?? '');

    const todayStr = new Date(nowMs).toISOString().slice(0, 10);
    const yesterdayStr = new Date(nowMs - 86_400_000).toISOString().slice(0, 10);
    let nextStreak = prev?.streak ?? 0;
    if (xpAward > 0) {
      const prevVisit = sanitizeDateStr(prev?.lastVisitDate);
      if (prevVisit === todayStr) {
        nextStreak = Math.max(prev?.streak ?? 0, 1);
      } else if (prevVisit === yesterdayStr) {
        nextStreak = (prev?.streak ?? 0) + 1;
      } else {
        nextStreak = 1;
      }
    }

    map.set(cleanId, {
      deviceId: cleanId,
      userId: prev?.userId ?? null,
      username,
      handle: handle || prev?.handle || '',
      xp: (prev?.xp ?? 0) + xpAward,
      weeklyXp: (prev?.weeklyXp ?? 0) + xpAward,
      dailyBestScore: nextDailyBest,
      lastDailyQuizDate: nextDailyDate,
      streak: nextStreak,
      lastVisitDate: xpAward > 0 ? todayStr : prev?.lastVisitDate || quizDate,
      seenIds: prev?.seenIds ?? [],
      favoriteIds: prev?.favoriteIds ?? [],
      likedIds: prev?.likedIds ?? [],
      vocabNotebook: prev?.vocabNotebook ?? [],
      categoryWeights: prev?.categoryWeights ?? {},
      categoryAccuracy: prev?.categoryAccuracy ?? {},
      badges: prev?.badges ?? [],
      uiLang: prev?.uiLang ?? null,
      nativeLang: prev?.nativeLang ?? null,
      learningLangs: prev?.learningLangs ?? ['en'],
      activeTargetLang: prev?.activeTargetLang ?? 'en',
      weeklyDigestOptIn: prev?.weeklyDigestOptIn ?? false,
      updatedAt: nowIso,
    });
    return { persisted: false, xpAwarded: xpAward, safeScore };
  }

  await ensureSchema();
  const pool = getPool();

  if (input.mode === 'daily') {
    const quizInsert = await pool.query<{ id: number }>(
      `INSERT INTO quiz_submissions (device_id, username, mode, score, correct_count, total_questions, quiz_date)
       SELECT $1, $2, $3, $4, $5, $6, $7
       WHERE NOT EXISTS (
         SELECT 1 FROM quiz_submissions
         WHERE device_id = $1 AND mode = 'daily' AND quiz_date = $7
       )
       RETURNING id`,
      [cleanId, username, input.mode, safeScore, safeCorrect, safeTotal, quizDate]
    );
    if ((quizInsert.rowCount ?? 0) === 0) {
      // Replay of same-day daily quiz: update display score only, no XP.
      await pool.query(
        `UPDATE profiles
         SET username = $2,
             handle = CASE WHEN TRIM($3) <> '' THEN $3 ELSE COALESCE(handle, '') END,
             daily_best_score = GREATEST(COALESCE(daily_best_score, 0), $4),
             last_daily_quiz_date = $5,
             updated_at = NOW()
         WHERE device_id = $1`,
        [cleanId, username, handle, safeScore, quizDate]
      );
      return { persisted: true, xpAwarded: 0, safeScore };
    }
  } else {
    const rateCheck = await pool.query<{
      recent_same_mode: boolean;
      count_1h: number;
      count_24h: number;
    }>(
      `SELECT
         EXISTS (
           SELECT 1 FROM quiz_submissions
           WHERE device_id = $1 AND mode = $2 AND created_at > NOW() - INTERVAL '15 seconds'
         ) AS recent_same_mode,
         COUNT(*) FILTER (WHERE score > 0 AND created_at > NOW() - INTERVAL '1 hour')::INT AS count_1h,
         COUNT(*) FILTER (WHERE score > 0 AND created_at > NOW() - INTERVAL '24 hours')::INT AS count_24h
       FROM quiz_submissions
       WHERE device_id = $1`,
      [cleanId, input.mode]
    );
    const rc = rateCheck.rows[0];
    if (
      rc?.recent_same_mode ||
      Number(rc?.count_1h ?? 0) >= 8 ||
      Number(rc?.count_24h ?? 0) >= 25
    ) {
      xpAward = 0;
    }

    if (xpAward > 0) {
      await pool.query(
        `INSERT INTO quiz_submissions (device_id, username, mode, score, correct_count, total_questions, quiz_date)
         VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [cleanId, username, input.mode, safeScore, safeCorrect, safeTotal, quizDate]
      );
    }
  }

  const earnedStreak = xpAward > 0 ? 1 : 0;

  await pool.query(
    `INSERT INTO profiles (
      device_id, username, handle, xp, weekly_xp, daily_best_score, last_daily_quiz_date, last_visit_date, last_active_date, streak, updated_at
    ) VALUES (
      $1, $2, $3, $4, $4, $5, $6, $7, CASE WHEN $4 > 0 THEN CURRENT_DATE ELSE NULL END, $9, NOW()
    )
    ON CONFLICT (device_id) DO UPDATE SET
      username = EXCLUDED.username,
      handle = CASE WHEN TRIM(EXCLUDED.handle) <> '' THEN EXCLUDED.handle ELSE COALESCE(profiles.handle, '') END,
      xp = COALESCE(profiles.xp, 0) + $4,
      weekly_xp = COALESCE(profiles.weekly_xp, 0) + $4,
      daily_best_score = CASE
        WHEN $8 = 'daily' AND COALESCE(profiles.last_daily_quiz_date, '') = $7
          THEN GREATEST(COALESCE(profiles.daily_best_score, 0), $5)
        WHEN $8 = 'daily' AND COALESCE(profiles.last_daily_quiz_date, '') < $7
          THEN $5
        ELSE COALESCE(profiles.daily_best_score, 0)
      END,
      last_daily_quiz_date = CASE
        WHEN $8 = 'daily' THEN GREATEST(COALESCE(profiles.last_daily_quiz_date, ''), $7)
        ELSE COALESCE(profiles.last_daily_quiz_date, '')
      END,
      streak = CASE
        WHEN $4 > 0 THEN
          CASE
            WHEN profiles.last_active_date = CURRENT_DATE THEN GREATEST(COALESCE(profiles.streak, 0), 1)
            WHEN profiles.last_active_date = (CURRENT_DATE - INTERVAL '1 day')::date THEN COALESCE(profiles.streak, 0) + 1
            ELSE 1
          END
        ELSE COALESCE(profiles.streak, 0)
      END,
      last_active_date = CASE WHEN $4 > 0 THEN CURRENT_DATE ELSE profiles.last_active_date END,
      updated_at = NOW()`,
    [
      cleanId,
      username,
      handle,
      xpAward,
      input.mode === 'daily' ? safeScore : 0,
      input.mode === 'daily' ? quizDate : '',
      quizDate,
      input.mode,
      earnedStreak,
    ]
  );

  return { persisted: true, xpAwarded: xpAward, safeScore };
}

// =========================================================================
// Scrolla (1v1 Duel) Authoritative Server Room Store
// =========================================================================

function mapDbRoomRow(row: {
  code: string;
  mode: string;
  category: string;
  question_count: number;
  card_ids: unknown;
  host_id: string;
  players: unknown;
  kicked_ids: unknown;
  kicked_actor_keys?: unknown;
  status: string;
  starts_at: Date | string | null;
  created_at: Date | string;
  updated_at: Date | string;
}): ScrollaRoom {
  return {
    code: normalizeRoomCode(row.code),
    mode: 'duel',
    category: normalizeDuelCategory(row.category),
    questionCount: Number(row.question_count || 5),
    cardIds: Array.isArray(row.card_ids) ? (row.card_ids as string[]) : [],
    hostId: String(row.host_id),
    players: Array.isArray(row.players) ? (row.players as ScrollaPlayer[]) : [],
    kickedIds: Array.isArray(row.kicked_ids) ? (row.kicked_ids as string[]) : [],
    kickedActorKeys: Array.isArray(row.kicked_actor_keys)
      ? (row.kicked_actor_keys as string[])
      : [],
    status: (row.status || 'lobby') as ScrollaRoomStatus,
    startsAt:
      row.starts_at instanceof Date
        ? row.starts_at.toISOString()
        : row.starts_at
          ? String(row.starts_at)
          : null,
    createdAt:
      row.created_at instanceof Date ? row.created_at.toISOString() : String(row.created_at),
    updatedAt:
      row.updated_at instanceof Date ? row.updated_at.toISOString() : String(row.updated_at),
  };
}

export async function createDuelRoomDb(params: {
  hostId: string;
  hostActorKey?: string;
  hostName: string;
  hostEmoji?: string;
  category: CategoryFilter;
  questionCount: number;
  cardIds: string[];
}): Promise<{ room: ScrollaRoom; serverNow: string }> {
  const hostId = params.hostId.trim().slice(0, 128);
  const hostName = sanitizePlayerName(params.hostName);
  const hostEmoji = sanitizePlayerEmoji(params.hostEmoji);

  if (!hasDatabaseUrl()) {
    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    const map = getMemoryDuelMap();
    const cutoff = nowMs - 6 * 60 * 60 * 1000;
    for (const [existingCode, existingRoom] of map.entries()) {
      const updatedMs = Date.parse(existingRoom.updatedAt || existingRoom.createdAt);
      if (Number.isFinite(updatedMs) && updatedMs < cutoff) {
        map.delete(existingCode);
      }
    }

    let code = generateRoomCode(6);
    while (map.has(code)) {
      code = generateRoomCode(6);
    }
    const hostPlayer: ScrollaPlayer = {
      id: hostId,
      name: hostName,
      emoji: hostEmoji,
      ready: false,
      score: null,
      finishedAt: null,
      joinedAt: nowIso,
      ...(params.hostActorKey ? { actorKey: params.hostActorKey } : {}),
    };
    const room: ScrollaRoom = {
      code,
      mode: 'duel',
      category: params.category,
      questionCount: params.questionCount,
      cardIds: params.cardIds,
      hostId: hostPlayer.id,
      players: [hostPlayer],
      kickedIds: [],
      kickedActorKeys: [],
      status: 'lobby',
      startsAt: null,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    map.set(code, room);
    return { room, serverNow: nowIso };
  }

  await ensureSchema();
  const pool = getPool();

  // Opportunistic prune of expired rooms (> 6 hours old)
  await pool.query(`DELETE FROM duel_rooms WHERE updated_at < NOW() - INTERVAL '6 hours'`);

  const nowPlaceholder = new Date().toISOString();
  const hostPlayer: ScrollaPlayer = {
    id: hostId,
    name: hostName,
    emoji: hostEmoji,
    ready: false,
    score: null,
    finishedAt: null,
    joinedAt: nowPlaceholder,
    ...(params.hostActorKey ? { actorKey: params.hostActorKey } : {}),
  };

  for (let attempt = 0; attempt < 6; attempt += 1) {
    const code = generateRoomCode(6);
    const res = await pool.query(
      `INSERT INTO duel_rooms (
        code, mode, category, question_count, card_ids, host_id, players, kicked_ids, kicked_actor_keys, status, starts_at, created_at, updated_at
      ) VALUES (
        $1, 'duel', $2, $3, $4::jsonb, $5, $6::jsonb, '[]'::jsonb, '[]'::jsonb, 'lobby', NULL, NOW(), NOW()
      )
      ON CONFLICT (code) DO NOTHING
      RETURNING *, NOW() AS db_now`,
      [
        code,
        params.category,
        params.questionCount,
        JSON.stringify(params.cardIds),
        hostPlayer.id,
        JSON.stringify([hostPlayer]),
      ]
    );
    const row = res.rows[0];
    if (row) {
      const dbNowDate = row.db_now instanceof Date ? row.db_now : new Date();
      return {
        room: mapDbRoomRow(row),
        serverNow: dbNowDate.toISOString(),
      };
    }
  }

  throw new Error('Could not allocate unique Scrolla room code.');
}

export async function getDuelRoomDb(
  rawCode: string
): Promise<{ room: ScrollaRoom; serverNow: string } | null> {
  if (!isShortRoomCode(rawCode)) return null;
  const code = normalizeRoomCode(rawCode);

  if (!hasDatabaseUrl()) {
    const nowMs = Date.now();
    const room = getMemoryDuelMap().get(code);
    if (!room) return null;
    return {
      room: resolveEffectiveRoom(room, nowMs),
      serverNow: new Date(nowMs).toISOString(),
    };
  }

  await ensureSchema();
  const pool = getPool();
  const res = await pool.query(`SELECT *, NOW() AS db_now FROM duel_rooms WHERE code = $1`, [code]);
  const row = res.rows[0];
  if (!row) return null;
  const dbNowDate = row.db_now instanceof Date ? row.db_now : new Date();
  return {
    room: resolveEffectiveRoom(mapDbRoomRow(row), dbNowDate.getTime()),
    serverNow: dbNowDate.toISOString(),
  };
}

export async function mutateDuelRoomDb(
  rawCode: string,
  mutator: (
    room: ScrollaRoom,
    nowIso: string
  ) => { next: ScrollaRoom; errorStatus?: number; errorCode?: string }
): Promise<{ ok: boolean; room?: ScrollaRoom; serverNow: string; status: number; error?: string }> {
  const fallbackNow = new Date().toISOString();
  if (!isShortRoomCode(rawCode)) {
    return { ok: false, status: 400, error: 'invalid_code', serverNow: fallbackNow };
  }
  const code = normalizeRoomCode(rawCode);

  if (!hasDatabaseUrl()) {
    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    const map = getMemoryDuelMap();
    const existing = map.get(code);
    if (!existing) {
      return { ok: false, status: 404, error: 'room_not_found', serverNow: nowIso };
    }
    const effective = resolveEffectiveRoom(existing, nowMs);
    const outcome = mutator(structuredClone(effective), nowIso);
    if (outcome.errorCode) {
      return {
        ok: false,
        status: outcome.errorStatus || 400,
        error: outcome.errorCode,
        room: effective,
        serverNow: nowIso,
      };
    }
    const updated = { ...outcome.next, updatedAt: nowIso };
    if (updated.players.length === 0) {
      map.delete(code);
    } else {
      map.set(code, updated);
    }
    return { ok: true, status: 200, room: updated, serverNow: nowIso };
  }

  await ensureSchema();
  const pool = getPool();
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const selectRes = await client.query(
      `SELECT *, NOW() AS db_now FROM duel_rooms WHERE code = $1 FOR UPDATE`,
      [code]
    );
    const row = selectRes.rows[0];
    if (!row) {
      await client.query('ROLLBACK');
      return {
        ok: false,
        status: 404,
        error: 'room_not_found',
        serverNow: new Date().toISOString(),
      };
    }

    const nowDate = row.db_now instanceof Date ? row.db_now : new Date();
    const nowIso = nowDate.toISOString();
    const effective = resolveEffectiveRoom(mapDbRoomRow(row), nowDate.getTime());
    const outcome = mutator(structuredClone(effective), nowIso);

    if (outcome.errorCode) {
      await client.query('ROLLBACK');
      return {
        ok: false,
        status: outcome.errorStatus || 400,
        error: outcome.errorCode,
        room: effective,
        serverNow: nowIso,
      };
    }

    const next = { ...outcome.next, updatedAt: nowIso };
    if (next.players.length === 0) {
      await client.query(`DELETE FROM duel_rooms WHERE code = $1`, [code]);
    } else {
      await client.query(
        `UPDATE duel_rooms
         SET host_id = $2,
             players = $3::jsonb,
             kicked_ids = $4::jsonb,
             kicked_actor_keys = $5::jsonb,
             status = $6,
             starts_at = $7,
             updated_at = NOW()
         WHERE code = $1`,
        [
          code,
          next.hostId,
          JSON.stringify(next.players),
          JSON.stringify(next.kickedIds),
          JSON.stringify(next.kickedActorKeys ?? []),
          next.status,
          next.startsAt,
        ]
      );
    }
    await client.query('COMMIT');
    return { ok: true, status: 200, room: next, serverNow: nowIso };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

export type { CategoryId };
