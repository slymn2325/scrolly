import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { getVocabularyFacts } from '@/data/vocabularyFacts';
import {
  ALL_CATEGORY_IDS,
  buildFactFamilyPrompt,
  generateUnifiedCards,
  getAiGenerationToken,
  isBannedCliche,
  isNearDuplicateFactText,
  isRootOrGenericUrl,
  VALID_CATEGORY_SET,
  VALID_SKETCH_TYPES,
  verifySourceUrlLive,
} from '@/lib/aiCardGenerator';
import {
  ensureSchema,
  getPool,
  hasDatabaseUrl,
  invalidateFactsSnapshotCache,
  invalidateVocabularySnapshotCache,
  loadSeedFactsFromDisk,
} from '@/lib/db';
import { resolveFactGraphLinks } from '@/lib/factGraphLinker';
import {
  hasConfiguredGifProviderKeys,
  isRenderableGifImageUrl,
  sanitizeVisualQuery,
} from '@/lib/gifService';
import { ENABLED_LANG_CODES, type EnabledLanguageCode } from '@/lib/languages';
import { getContactRecipientEmail, getEmailFromAddress, hasResendApiKey } from '@/lib/mailer';
import { matchMedia3Layer, toMediaAlternativeArray } from '@/lib/mediaMatcher';
import { captureServerException } from '@/lib/sentryServer';
import {
  backfillMissingFactGifsServer,
  buildSpecificGifQuery,
  buildVocabularyGifQuery,
  getHourlyGifQuotaStatusServer,
  type BackfillGifResult,
} from '@/lib/serverGifMatcher';
import type { CategoryId } from '@/types/fact';

export const CARD_GENERATION_INTERVAL_HOURS = 1;
export const HOURLY_FACTS_LIMIT_DEFAULT = 1;
export const HOURLY_FACTS_LIMIT_MAX = 4;
export const HOURLY_VOCAB_LIMIT_DEFAULT = 2;
export const HOURLY_VOCAB_LIMIT_MAX = 5;
export const TARGET_CARDS_PER_HEROKU_RUN =
  HOURLY_FACTS_LIMIT_DEFAULT + HOURLY_VOCAB_LIMIT_DEFAULT;

export const MAX_DB_ROWS_DEFAULT = 8500;
export const DB_ROW_GUARD_THRESHOLD = 0.85;
const MAX_RUN_DURATION_MS = 75_000; // < 90s Heroku Scheduler target within 384MB dyno
const SCHEDULER_INTERVAL_MS = 15 * 60 * 1000;
const SCHEDULER_STARTUP_DELAY_MS = 8000;
const SCHEDULER_TICK_THROTTLE_MS = 60 * 1000;
export const CARD_FAILURE_BACKOFF_BASE_MINUTES = 15;
export const CARD_FAILURE_BACKOFF_MAX_MINUTES = 120;
export const SCHEDULER_DEDUP_FACTS_LIMIT_DEFAULT = 250;
export const SCHEDULER_DEDUP_VOCAB_LIMIT_DEFAULT = 400;

const SKETCH_ID_PATTERN = /^(space|nature|human|history|science|weird|statistics)-(0[1-9]|10)$/;
const VALID_SKETCH_SET = new Set(VALID_SKETCH_TYPES);
const VALID_VOCAB_POS = new Set(['isim', 'sıfat', 'fiil', 'zarf', 'edat']);

const BANNED_VISUAL_WORDS = new Set([
  'meme',
  'memes',
  'reaction',
  'reactions',
  'funny',
  'anime',
  'text',
  'quote',
  'quotes',
  'caption',
  'lol',
  'wtf',
  'mrw',
  'mfw',
  'subtitles',
  'sticker',
  'stickers',
]);

const PRIORITY_LANGUAGE_PAIRS: ReadonlyArray<readonly [EnabledLanguageCode, EnabledLanguageCode]> = [
  // Turkish native -> all 11 active target languages
  ['tr', 'en'],
  ['tr', 'es'],
  ['tr', 'de'],
  ['tr', 'fr'],
  ['tr', 'it'],
  ['tr', 'pt'],
  ['tr', 'ja'],
  ['tr', 'ko'],
  ['tr', 'ar'],
  ['tr', 'ru'],
  ['tr', 'zh'],
  // English native -> all 11 active target languages
  ['en', 'es'],
  ['en', 'de'],
  ['en', 'fr'],
  ['en', 'it'],
  ['en', 'pt'],
  ['en', 'ja'],
  ['en', 'ko'],
  ['en', 'tr'],
  ['en', 'ar'],
  ['en', 'ru'],
  ['en', 'zh'],
  // High-demand reverse pairs
  ['es', 'en'],
  ['de', 'en'],
  ['fr', 'en'],
];

export interface SchedulerBatchPlanItem {
  batchNumber: number;
  batchSize: number;
  factsCount: number;
  vocabCount: number;
  targetCategories: CategoryId[];
}

export interface HourlyMicroBatchLimits {
  factsLimit: number;
  vocabLimit: number;
  totalLimit: number;
  source: 'hourly_env' | 'explicit_count';
}

export interface PostgresRowGuardStatus {
  paused: boolean;
  totalLiveRows: number;
  maxDbRows: number;
  ratio: number;
  thresholdRatio: number;
  alertSent: boolean;
}

export interface ValidatedQuiz {
  question: string;
  options: [string, string, string];
  correctIndex: 0 | 1 | 2;
  explanation: string;
}

export interface ValidatedGeneratedFact {
  slug: string;
  category: CategoryId;
  title_tr: string;
  title_en: string;
  summary_tr: string;
  summary_en: string;
  detail_tr: string;
  detail_en: string;
  question_tr: string;
  question_en: string;
  unit_tr: string;
  unit_en: string;
  min_val: number;
  max_val: number;
  answer_val: number;
  sketch_type: string;
  visual_query: string;
  gif_query: string;
  quiz_tr: ValidatedQuiz | null;
  quiz_en: ValidatedQuiz | null;
  source_name: string;
  source_url: string;
}

export interface ValidatedVocabularyCard {
  id: string;
  category: 'vocabulary';
  word: string;
  phonetic: string;
  partOfSpeech: 'isim' | 'sıfat' | 'fiil' | 'zarf' | 'edat';
  cefrLevel: string;
  synonyms: string[];
  meaningTr: string;
  definitionEn: string;
  exampleEn: string;
  exampleTr: string;
  quizOptions: [string, string, string] | [string, string, string, string];
  correctIndex: 0 | 1 | 2 | 3;
  gifQuery: string;
  gifUrl: string | null;
  targetLang?: string;
  nativeLang?: string;
}

export interface CardGenerationJobResult {
  started: boolean;
  insertedFacts: number;
  insertedVocab: number;
  batchesCompleted: number;
  modelUsed?: string;
  skippedReason?: string;
  rowGuard?: PostgresRowGuardStatus;
  error?: string;
}

interface EngagementRow {
  category: string;
  title_en: string;
  likes_count: number;
  avg_dwell_sec: number;
  detail_opens: number;
}

declare global {
  var __scrollyHerokuSchedulerStarted: boolean | undefined;
  var __scrollySchedulerStartupTimer: ReturnType<typeof setTimeout> | undefined;
  var __scrollySchedulerPeriodicTimer: ReturnType<typeof setInterval> | undefined;
  var __scrollySchedulerTickLastAt: number | undefined;
  var __scrollyCardGenerationBackoffUntil: number | undefined;
  var __scrollyCardGenerationInFlight: Promise<CardGenerationJobResult> | undefined;
  var __scrollySchedulerTickInFlight:
    | Promise<{ cardsTriggered: boolean; gifsTriggered: boolean }>
    | undefined;
}

export { isBannedCliche };

function clampInt(raw: unknown, fallback: number, min: number, max: number): number {
  const parsed = Number.parseInt(String(raw ?? ''), 10);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, parsed));
}

export function resolveHourlyMicroBatchLimits(options?: {
  targetTotal?: number;
  factsLimit?: number;
  vocabLimit?: number;
}): HourlyMicroBatchLimits {
  const hasExplicitFacts =
    typeof options?.factsLimit === 'number' ||
    Boolean(process.env.HOURLY_FACTS_LIMIT && process.env.HOURLY_FACTS_LIMIT.trim());
  const hasExplicitVocab =
    typeof options?.vocabLimit === 'number' ||
    Boolean(process.env.HOURLY_VOCAB_LIMIT && process.env.HOURLY_VOCAB_LIMIT.trim());

  const explicitTargetTotal =
    typeof options?.targetTotal === 'number' && Number.isFinite(options.targetTotal)
      ? options.targetTotal
      : process.env.TARGET_CARDS_PER_RUN?.trim()
        ? Number.parseInt(process.env.TARGET_CARDS_PER_RUN.trim(), 10)
        : undefined;

  if (
    !hasExplicitFacts &&
    !hasExplicitVocab &&
    typeof explicitTargetTotal === 'number' &&
    Number.isFinite(explicitTargetTotal) &&
    explicitTargetTotal > 0
  ) {
    const capped = Math.min(
      HOURLY_FACTS_LIMIT_MAX + HOURLY_VOCAB_LIMIT_MAX,
      Math.max(1, Math.floor(explicitTargetTotal))
    );
    const factsLimit =
      capped === 1
        ? 1
        : Math.min(HOURLY_FACTS_LIMIT_MAX, Math.max(1, Math.round(capped * 0.35)));
    const vocabLimit = Math.min(HOURLY_VOCAB_LIMIT_MAX, Math.max(0, capped - factsLimit));
    return {
      factsLimit,
      vocabLimit,
      totalLimit: factsLimit + vocabLimit,
      source: 'explicit_count',
    };
  }

  const factsLimit =
    typeof options?.factsLimit === 'number'
      ? Math.min(HOURLY_FACTS_LIMIT_MAX, Math.max(0, Math.floor(options.factsLimit)))
      : clampInt(
          process.env.HOURLY_FACTS_LIMIT,
          HOURLY_FACTS_LIMIT_DEFAULT,
          0,
          HOURLY_FACTS_LIMIT_MAX
        );
  const vocabLimit =
    typeof options?.vocabLimit === 'number'
      ? Math.min(HOURLY_VOCAB_LIMIT_MAX, Math.max(0, Math.floor(options.vocabLimit)))
      : clampInt(
          process.env.HOURLY_VOCAB_LIMIT,
          HOURLY_VOCAB_LIMIT_DEFAULT,
          0,
          HOURLY_VOCAB_LIMIT_MAX
        );

  return {
    factsLimit,
    vocabLimit,
    totalLimit: factsLimit + vocabLimit,
    source: 'hourly_env',
  };
}

function normalizeSlug(rawSlug: unknown, titleEn: string): string {
  const base = String(rawSlug || titleEn || `fact-${Date.now()}`)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
  return base || `scrolly-fact-${Date.now()}`;
}

function normalizeQuizObj(rawQuiz: unknown, fallbackExplanation: string): ValidatedQuiz | null {
  if (!rawQuiz || typeof rawQuiz !== 'object') return null;
  const q = rawQuiz as Record<string, unknown>;
  const question = typeof q.question === 'string' ? q.question.trim() : '';
  const correctIndex = Number(q.correctIndex);
  if (!question || !Array.isArray(q.options) || q.options.length !== 3) return null;
  if (correctIndex !== 0 && correctIndex !== 1 && correctIndex !== 2) return null;

  const options = q.options.map((o) => String(o || '').trim());
  const uniqueCount = new Set(options.map((o) => o.toLowerCase())).size;
  const allPureNumbers = options.every((o) => /^[\d.,%+\-\s]+$/.test(o));
  if (uniqueCount !== 3 || options.some((o) => !o) || allPureNumbers) {
    return null;
  }

  return {
    question,
    options: [options[0], options[1], options[2]],
    correctIndex: correctIndex as 0 | 1 | 2,
    explanation:
      typeof q.explanation === 'string' && q.explanation.trim()
        ? q.explanation.trim()
        : fallbackExplanation,
  };
}

function areDistinctSummaryAndDetail(shortSummary: string, fullDetail: string): boolean {
  const normSummary = shortSummary.trim().replace(/\s+/g, ' ').toLowerCase();
  const normDetail = fullDetail.trim().replace(/\s+/g, ' ').toLowerCase();
  if (!normSummary || !normDetail) return false;
  return normSummary !== normDetail;
}

export async function validateGeneratedFact(
  rawItem: unknown,
  existingSlugs: Set<string>,
  existingTitlesEn: Set<string>,
  options: { skipUrlFetch?: boolean } = {}
): Promise<ValidatedGeneratedFact | null> {
  if (!rawItem || typeof rawItem !== 'object') return null;
  const item = rawItem as Record<string, unknown>;

  const categoryRaw = String(item.category || '').trim().toLowerCase();
  if (!VALID_CATEGORY_SET.has(categoryRaw)) return null;
  const category = categoryRaw as CategoryId;

  const titleTr = String(item.title_tr || '').trim();
  const titleEn = String(item.title_en || '').trim();
  const summaryTr = String(item.summary_tr || item.shortSummary || '').trim();
  const summaryEn = String(item.summary_en || '').trim();
  const detailTr = String(item.detail_tr || item.fullDetail || '').trim();
  const detailEn = String(item.detail_en || '').trim();
  const questionTr = String(item.question_tr || '').trim();
  const questionEn = String(item.question_en || '').trim();
  const sourceName = String(item.source_name || '').trim();
  const sourceUrl = String(item.source_url || '').trim();

  if (
    !titleTr ||
    !titleEn ||
    !summaryTr ||
    !summaryEn ||
    !detailTr ||
    !detailEn ||
    !questionTr ||
    !questionEn ||
    !sourceName ||
    !/^https:\/\/[^\s]+$/i.test(sourceUrl)
  ) {
    return null;
  }

  if (!areDistinctSummaryAndDetail(summaryTr, detailTr) || !areDistinctSummaryAndDetail(summaryEn, detailEn)) {
    return null;
  }

  if (existingTitlesEn.has(titleEn.toLowerCase())) {
    return null;
  }

  if (isBannedCliche(item)) {
    return null;
  }

  let slug = normalizeSlug(item.slug, titleEn);
  if (existingSlugs.has(slug)) {
    slug = `${slug}-${Date.now().toString(36).slice(-4)}`;
  }

  const rawMin = Number(item.min_val);
  const rawMax = Number(item.max_val);
  const rawAnswer = Number(item.answer_val);
  if (!Number.isFinite(rawMin) || !Number.isFinite(rawMax) || !Number.isFinite(rawAnswer)) {
    return null;
  }
  const minVal = Math.min(rawMin, rawMax);
  const maxVal = rawMax <= minVal ? minVal + 10 : rawMax;
  const answerVal = Math.min(maxVal, Math.max(minVal, rawAnswer));

  const sketchTypeRaw = String(item.sketch_type || '').trim().toLowerCase();
  if (!VALID_SKETCH_SET.has(sketchTypeRaw) && !SKETCH_ID_PATTERN.test(sketchTypeRaw)) {
    return null;
  }

  const sourceCheck = options.skipUrlFetch
    ? { ok: !isRootOrGenericUrl(sourceUrl), finalUrl: sourceUrl }
    : await verifySourceUrlLive(sourceUrl, 5000);
  if (!sourceCheck.ok) {
    return null;
  }

  const verifiedSourceUrl = sourceCheck.finalUrl || sourceUrl;
  const visualTokens = String(item.visualQuery || item.visual_query || '')
    .toLowerCase()
    .replace(/[^\x20-\x7E]/g, ' ')
    .replace(/[^a-z0-9\s-]/g, ' ')
    .split(/\s+/)
    .filter((w) => w && !BANNED_VISUAL_WORDS.has(w))
    .slice(0, 3);
  const fallbackTokens = titleEn
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 4 && !BANNED_VISUAL_WORDS.has(w))
    .slice(0, 3);
  const visualQuery =
    visualTokens.length >= 2
      ? visualTokens.join(' ')
      : fallbackTokens.length >= 2
        ? fallbackTokens.join(' ')
        : 'science discovery animation';

  const gifQuery =
    buildSpecificGifQuery({
      slug,
      category,
      visualQuery,
      titleEn,
      summaryEn,
    }) || visualQuery;

  return {
    slug,
    category,
    title_tr: titleTr,
    title_en: titleEn,
    summary_tr: summaryTr,
    summary_en: summaryEn,
    detail_tr: detailTr,
    detail_en: detailEn,
    question_tr: questionTr,
    question_en: questionEn,
    unit_tr: String(item.unit_tr || '').trim(),
    unit_en: String(item.unit_en || '').trim(),
    min_val: minVal,
    max_val: maxVal,
    answer_val: answerVal,
    sketch_type: sketchTypeRaw,
    visual_query: visualQuery,
    gif_query: gifQuery,
    quiz_tr: normalizeQuizObj(item.quiz_tr, detailTr),
    quiz_en: normalizeQuizObj(item.quiz_en, detailEn),
    source_name: sourceName,
    source_url: verifiedSourceUrl,
  };
}

export function validateVocabularyCard(
  raw: unknown,
  existingWords: Set<string>
): ValidatedVocabularyCard | null {
  if (!raw || typeof raw !== 'object') return null;
  const item = raw as Record<string, unknown>;
  const word = String(item.word || '').trim();
  const phonetic = String(item.phonetic || '').trim();
  const partOfSpeechRaw = String(item.partOfSpeech || '').trim();
  const meaningTr = String(item.meaningTr || item.meaningNative || '').trim();
  const definitionEn = String(item.definitionEn || item.definitionTarget || '').trim();
  const exampleEn = String(item.exampleEn || item.exampleTarget || '').trim();
  const exampleTr = String(item.exampleTr || item.exampleNative || '').trim();
  const quizOptions = Array.isArray(item.quizOptions)
    ? item.quizOptions.map((o) => String(o || '').trim()).filter(Boolean).slice(0, 4)
    : [];
  const correctIndex = Number(item.correctIndex);

  if (!word || word.length < 2 || existingWords.has(word.toLowerCase())) return null;
  if (
    !phonetic.startsWith('/') ||
    !phonetic.endsWith('/') ||
    phonetic.includes('…') ||
    phonetic.includes('mart')
  ) {
    return null;
  }
  if (!VALID_VOCAB_POS.has(partOfSpeechRaw)) return null;
  if (!meaningTr || !definitionEn || !exampleEn || !exampleTr) return null;

  if (
    (quizOptions.length !== 3 && quizOptions.length !== 4) ||
    new Set(quizOptions.map((o) => o.toLowerCase())).size !== quizOptions.length
  ) {
    return null;
  }
  if (!Number.isInteger(correctIndex) || correctIndex < 0 || correctIndex >= quizOptions.length) {
    return null;
  }

  const slugWord = word
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);

  const rawCefr = String(item.cefrLevel || item.cefr_level || '')
    .trim()
    .toUpperCase();
  const cefrLevel = /^(A1|A2|B1|B2|C1|C2|B1\/B2|B2\/C1|C1\/C2)$/.test(rawCefr)
    ? rawCefr
    : 'B2';

  const wordLower = word.toLowerCase();
  const seenSyns = new Set<string>([wordLower]);
  const synonyms: string[] = [];
  if (Array.isArray(item.synonyms)) {
    for (const rawSyn of item.synonyms) {
      const cleanSyn = String(rawSyn || '')
        .trim()
        .toLowerCase()
        .replace(/[^a-z-\s]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 32);
      if (!cleanSyn || seenSyns.has(cleanSyn)) continue;
      seenSyns.add(cleanSyn);
      synonyms.push(cleanSyn);
      if (synonyms.length >= 3) break;
    }
  }

  const rawGifQuery =
    typeof item.gifQuery === 'string'
      ? item.gifQuery
      : typeof item.gif_query === 'string'
        ? item.gif_query
        : '';
  const sanitizedGifQuery = sanitizeVisualQuery(rawGifQuery);
  const gifQuery =
    sanitizedGifQuery && sanitizedGifQuery.split(' ').length >= 2
      ? sanitizedGifQuery
      : buildVocabularyGifQuery({
          word,
          partOfSpeech: partOfSpeechRaw,
          definitionEn,
          exampleEn,
          gifQuery: sanitizedGifQuery || undefined,
        });

  const rawGifUrl =
    typeof item.gifUrl === 'string'
      ? item.gifUrl.trim()
      : typeof item.gif_url === 'string'
        ? item.gif_url.trim()
        : '';
  const gifUrl = rawGifUrl && isRenderableGifImageUrl(rawGifUrl) ? rawGifUrl : null;

  return {
    id: `vocab-gen-${slugWord || 'card'}-${Date.now().toString(36)}`,
    category: 'vocabulary',
    word,
    phonetic,
    partOfSpeech: partOfSpeechRaw as ValidatedVocabularyCard['partOfSpeech'],
    cefrLevel,
    synonyms,
    meaningTr,
    definitionEn,
    exampleEn,
    exampleTr,
    quizOptions:
      quizOptions.length === 4
        ? [quizOptions[0], quizOptions[1], quizOptions[2], quizOptions[3]]
        : [quizOptions[0], quizOptions[1], quizOptions[2]],
    correctIndex: correctIndex as 0 | 1 | 2 | 3,
    gifQuery,
    gifUrl,
  };
}

export function buildSchedulerBatchPlan(
  targetTotal = TARGET_CARDS_PER_HEROKU_RUN,
  categoriesOverride?: CategoryId[]
): SchedulerBatchPlanItem[] {
  const limits = resolveHourlyMicroBatchLimits({ targetTotal });
  const cats =
    categoriesOverride && categoriesOverride.length > 0
      ? categoriesOverride.slice(0, Math.max(1, limits.factsLimit))
      : ALL_CATEGORY_IDS.slice(0, Math.max(1, limits.factsLimit));

  if (limits.totalLimit <= 0) return [];
  return [
    {
      batchNumber: 1,
      batchSize: limits.totalLimit,
      factsCount: limits.factsLimit,
      vocabCount: limits.vocabLimit,
      targetCategories: cats,
    },
  ];
}

async function sendRowGuardResendAlert(status: {
  totalLiveRows: number;
  maxDbRows: number;
  ratio: number;
}): Promise<boolean> {
  if (!hasResendApiKey()) return false;
  const apiKey = (process.env.RESEND_API_KEY || '').trim();
  const from = getEmailFromAddress();
  const to = getContactRecipientEmail();
  const pct = (status.ratio * 100).toFixed(1);

  const subject = `[Scrolly Alert] Postgres Row Guard Paused (${pct}% of ${status.maxDbRows})`;
  const text = [
    'Scrolly Postgres Row Limit Safety Guard activated.',
    '',
    `Live rows (pg_stat_user_tables): ${status.totalLiveRows}`,
    `Configured MAX_DB_ROWS: ${status.maxDbRows}`,
    `Usage: ${pct}% (threshold >= 85%)`,
    '',
    'Automated hourly card generation has been paused cleanly until table rows decrease or MAX_DB_ROWS is raised.',
  ].join('\n');

  const html = `<!DOCTYPE html><html><body style="font-family:sans-serif;padding:20px;color:#0f172a;">
    <h2 style="margin:0 0 12px 0;color:#b91c1c;">Scrolly Postgres Row Limit Safety Guard</h2>
    <p>Hourly AI card generation has been automatically paused because database live rows reached <strong>${pct}%</strong> of the configured safety ceiling.</p>
    <ul>
      <li><strong>Live rows:</strong> ${status.totalLiveRows}</li>
      <li><strong>MAX_DB_ROWS:</strong> ${status.maxDbRows}</li>
      <li><strong>Threshold:</strong> 85%</li>
    </ul>
    <p>Action: Upgrade Postgres plan / raise <code>MAX_DB_ROWS</code> or prune stale telemetry tables, then generation will auto-resume.</p>
  </body></html>`;

  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ from, to: [to], subject, html, text }),
      signal: AbortSignal.timeout(8000),
    });
    return res.ok;
  } catch (err) {
    console.warn('[herokuCardScheduler] Failed sending Resend row guard alert:', err);
    return false;
  }
}

/**
 * Checks total live Postgres rows via `pg_stat_user_tables` against `MAX_DB_ROWS` (default 8500).
 * At >= 85%, pauses generation in `scheduler_state.db_row_guard_paused = true` and sends a one-time
 * Resend alert guarded by `db_row_guard_notified_at`.
 */
export async function checkPostgresRowLimitGuard(options?: {
  sendAlertOnPause?: boolean;
}): Promise<PostgresRowGuardStatus> {
  const maxDbRows = clampInt(process.env.MAX_DB_ROWS, MAX_DB_ROWS_DEFAULT, 100, 10_000_000);
  if (!hasDatabaseUrl()) {
    return {
      paused: false,
      totalLiveRows: 0,
      maxDbRows,
      ratio: 0,
      thresholdRatio: DB_ROW_GUARD_THRESHOLD,
      alertSent: false,
    };
  }

  await ensureSchema();
  const pool = getPool();
  const statRes = await pool.query<{ total_live_rows: string | number }>(
    `SELECT COALESCE(SUM(n_live_tup), 0)::BIGINT AS total_live_rows
     FROM pg_stat_user_tables
     WHERE schemaname = 'public'`
  );
  const totalLiveRows = Math.max(0, Number(statRes.rows[0]?.total_live_rows ?? 0));
  const ratio = maxDbRows > 0 ? totalLiveRows / maxDbRows : 0;

  if (ratio >= DB_ROW_GUARD_THRESHOLD) {
    const stateRes = await pool.query<{ db_row_guard_notified_at: Date | string | null }>(
      `UPDATE scheduler_state
       SET db_row_guard_paused = TRUE,
           updated_at = NOW()
       WHERE id = 1
       RETURNING db_row_guard_notified_at`
    );

    const alreadyNotified = Boolean(stateRes.rows[0]?.db_row_guard_notified_at);
    let alertSent = false;

    if (!alreadyNotified && options?.sendAlertOnPause !== false) {
      alertSent = await sendRowGuardResendAlert({ totalLiveRows, maxDbRows, ratio });
      if (alertSent) {
        await pool.query(
          `UPDATE scheduler_state
           SET db_row_guard_notified_at = NOW(),
               updated_at = NOW()
           WHERE id = 1 AND db_row_guard_notified_at IS NULL`
        );
      }
    }

    return {
      paused: true,
      totalLiveRows,
      maxDbRows,
      ratio,
      thresholdRatio: DB_ROW_GUARD_THRESHOLD,
      alertSent,
    };
  }

  await pool.query(
    `UPDATE scheduler_state
     SET db_row_guard_paused = FALSE,
         db_row_guard_notified_at = NULL,
         updated_at = NOW()
     WHERE id = 1 AND (db_row_guard_paused = TRUE OR db_row_guard_notified_at IS NOT NULL)`
  );

  return {
    paused: false,
    totalLiveRows,
    maxDbRows,
    ratio,
    thresholdRatio: DB_ROW_GUARD_THRESHOLD,
    alertSent: false,
  };
}

export async function selectLeastPopulatedCategories(count: number): Promise<CategoryId[]> {
  const safeCount = Math.max(0, Math.min(ALL_CATEGORY_IDS.length, Math.floor(count)));
  if (safeCount === 0) return [];

  const counts = new Map<CategoryId, number>();
  for (const cat of ALL_CATEGORY_IDS) {
    counts.set(cat, 0);
  }

  if (hasDatabaseUrl()) {
    try {
      const pool = getPool();
      const res = await pool.query<{ category: string; count: number }>(
        `SELECT category, COUNT(*)::INT AS count FROM facts GROUP BY category`
      );
      for (const row of res.rows) {
        if (VALID_CATEGORY_SET.has(row.category)) {
          counts.set(row.category as CategoryId, Number(row.count ?? 0));
        }
      }
    } catch (err) {
      console.warn('[herokuCardScheduler] Category count query skipped:', err);
    }
  } else {
    const seedFacts = loadSeedFactsFromDisk();
    for (const f of seedFacts) {
      if (VALID_CATEGORY_SET.has(f.category)) {
        counts.set(f.category as CategoryId, (counts.get(f.category as CategoryId) ?? 0) + 1);
      }
    }
  }

  const hourRotation = new Date().getUTCHours() % ALL_CATEGORY_IDS.length;
  const rotatedOrder = ALL_CATEGORY_IDS.map((cat, idx) => ({
    cat,
    count: counts.get(cat) ?? 0,
    tieOrder: (idx - hourRotation + ALL_CATEGORY_IDS.length) % ALL_CATEGORY_IDS.length,
  }));

  rotatedOrder.sort((a, b) => a.count - b.count || a.tieOrder - b.tieOrder);
  return rotatedOrder.slice(0, safeCount).map((entry) => entry.cat);
}

export type SchedulableFactFormat = 'fact' | 'myth_fact' | 'timeline';

export const TARGET_MYTH_FACT_RATIO = 0.18;
export const TARGET_TIMELINE_RATIO = 0.12;

export interface CardFormatCounts {
  total: number;
  fact: number;
  myth_fact: number;
  timeline: number;
}

/**
 * Quota-aware format selector that keeps interactive formats balanced
 * (targeting >= 15% myth_fact and >= 10% timeline) even when
 * HOURLY_FACTS_LIMIT_DEFAULT is 1.
 */
export function selectBalancedCardType(counts: CardFormatCounts): SchedulableFactFormat {
  const total = Math.max(0, Number(counts.total || 0));
  const mythCount = Math.max(0, Number(counts.myth_fact || 0));
  const timelineCount = Math.max(0, Number(counts.timeline || 0));

  if (total === 0) {
    return 'fact';
  }

  const mythRatio = mythCount / total;
  const timelineRatio = timelineCount / total;
  const mythDeficit = TARGET_MYTH_FACT_RATIO - mythRatio;
  const timelineDeficit = TARGET_TIMELINE_RATIO - timelineRatio;

  if (mythDeficit > 0 || timelineDeficit > 0) {
    return mythDeficit >= timelineDeficit ? 'myth_fact' : 'timeline';
  }

  return 'fact';
}

export async function selectUnderrepresentedCardTypes(
  count: number
): Promise<SchedulableFactFormat[]> {
  const safeCount = Math.max(0, Math.floor(count));
  if (safeCount === 0) return [];

  const counts: CardFormatCounts = { total: 0, fact: 0, myth_fact: 0, timeline: 0 };

  if (hasDatabaseUrl()) {
    try {
      const pool = getPool();
      const res = await pool.query<{ card_type: string; count: number }>(
        `SELECT LOWER(COALESCE(NULLIF(TRIM(card_type), ''), 'fact')) AS card_type, COUNT(*)::INT AS count
         FROM facts
         GROUP BY 1`
      );
      for (const row of res.rows) {
        const n = Math.max(0, Number(row.count ?? 0));
        counts.total += n;
        if (row.card_type === 'myth_fact' || row.card_type === 'myth_buster') {
          counts.myth_fact += n;
        } else if (row.card_type === 'timeline') {
          counts.timeline += n;
        } else {
          counts.fact += n;
        }
      }
    } catch (err) {
      console.warn('[herokuCardScheduler] Card format count query skipped:', err);
    }
  } else {
    const seedFacts = loadSeedFactsFromDisk();
    for (const f of seedFacts) {
      counts.total += 1;
      if (f.cardType === 'myth_fact' || f.cardType === 'myth_buster') {
        counts.myth_fact += 1;
      } else if (f.cardType === 'timeline') {
        counts.timeline += 1;
      } else {
        counts.fact += 1;
      }
    }
  }

  const selected: SchedulableFactFormat[] = [];
  for (let i = 0; i < safeCount; i += 1) {
    const nextFormat = selectBalancedCardType(counts);
    selected.push(nextFormat);
    counts.total += 1;
    counts[nextFormat] += 1;
  }

  return selected;
}

export function buildEnabledLanguagePairsCatalog(): Array<{
  nativeLang: EnabledLanguageCode;
  targetLang: EnabledLanguageCode;
}> {
  const pairs: Array<{ nativeLang: EnabledLanguageCode; targetLang: EnabledLanguageCode }> = [];
  const seen = new Set<string>();

  for (const [nativeLang, targetLang] of PRIORITY_LANGUAGE_PAIRS) {
    const key = `${nativeLang}->${targetLang}`;
    if (!seen.has(key)) {
      seen.add(key);
      pairs.push({ nativeLang, targetLang });
    }
  }

  for (const nativeLang of ENABLED_LANG_CODES) {
    for (const targetLang of ENABLED_LANG_CODES) {
      if (nativeLang === targetLang) continue;
      const key = `${nativeLang}->${targetLang}`;
      if (!seen.has(key)) {
        seen.add(key);
        pairs.push({ nativeLang, targetLang });
      }
    }
  }

  return pairs;
}

export async function selectLeastPopulatedLanguagePairs(count: number): Promise<
  Array<{ nativeLang: EnabledLanguageCode; targetLang: EnabledLanguageCode; cefrLevel: string }>
> {
  const safeCount = Math.max(0, Math.min(12, Math.floor(count)));
  if (safeCount === 0) return [];

  const catalog = buildEnabledLanguagePairsCatalog();
  const counts = new Map<string, number>();

  if (hasDatabaseUrl()) {
    try {
      const pool = getPool();
      const res = await pool.query<{
        native_lang: string;
        target_lang: string;
        count: number;
      }>(
        `SELECT LOWER(COALESCE(native_lang, 'tr')) AS native_lang,
                LOWER(COALESCE(target_lang, 'en')) AS target_lang,
                COUNT(*)::INT AS count
         FROM vocabulary_cards
         GROUP BY 1, 2`
      );
      for (const row of res.rows) {
        counts.set(`${row.native_lang}->${row.target_lang}`, Number(row.count ?? 0));
      }
    } catch (err) {
      console.warn('[herokuCardScheduler] Language pair count query skipped:', err);
    }
  }

  const hourRotation = new Date().getUTCHours();
  const priorityKeys = new Set(
    PRIORITY_LANGUAGE_PAIRS.map(([n, t]) => `${n}->${t}`)
  );
  const ranked = catalog.map((pair, idx) => ({
    ...pair,
    count: counts.get(`${pair.nativeLang}->${pair.targetLang}`) ?? 0,
    isPriority: priorityKeys.has(`${pair.nativeLang}->${pair.targetLang}`),
    tieOrder: (idx + hourRotation) % catalog.length,
  }));

  ranked.sort((a, b) => {
    const aEmpty = a.count === 0 ? 0 : 1;
    const bEmpty = b.count === 0 ? 0 : 1;
    if (aEmpty !== bEmpty) return aEmpty - bEmpty;
    if (a.count === 0 && b.count === 0 && a.isPriority !== b.isPriority) {
      return a.isPriority ? -1 : 1;
    }
    if (a.count !== b.count) return a.count - b.count;
    if (a.isPriority !== b.isPriority) return a.isPriority ? -1 : 1;
    return a.tieOrder - b.tieOrder;
  });

  const cefrCycle = ['B1', 'B2', 'A2', 'C1'];
  return ranked.slice(0, safeCount).map((entry, idx) => ({
    nativeLang: entry.nativeLang,
    targetLang: entry.targetLang,
    cefrLevel: cefrCycle[(hourRotation + idx) % cefrCycle.length],
  }));
}

export async function acquirePostgresCardGenerationLock(
  force: boolean
): Promise<string | null> {
  if (!hasDatabaseUrl()) return null;
  await ensureSchema();
  const pool = getPool();
  const ownerToken = `card-${process.pid}-${crypto.randomUUID()}`;
  const res = await pool.query<{ id: number }>(
    `UPDATE scheduler_state
     SET is_generating_cards = TRUE,
         card_lock_started_at = NOW(),
         card_lock_owner = $2,
         updated_at = NOW()
     WHERE id = 1
       AND (
         is_generating_cards = FALSE
         OR card_lock_started_at IS NULL
         OR card_lock_started_at <= NOW() - INTERVAL '15 minutes'
       )
       AND (
         $1::boolean = TRUE
         OR (
           (last_card_generation_at IS NULL OR last_card_generation_at <= NOW() - INTERVAL '50 minutes')
           AND (card_generation_retry_after IS NULL OR card_generation_retry_after <= NOW())
         )
       )
     RETURNING id`,
    [force, ownerToken]
  );
  return (res.rowCount ?? 0) > 0 ? ownerToken : null;
}

export async function releasePostgresCardGenerationLock(
  ownerToken: string,
  markCompletedRun: boolean
): Promise<boolean> {
  if (!hasDatabaseUrl() || !ownerToken) return false;
  try {
    const pool = getPool();
    const res = await pool.query<{ card_generation_retry_after: Date | string | null }>(
      `UPDATE scheduler_state
       SET is_generating_cards = FALSE,
           card_lock_started_at = NULL,
           card_lock_owner = NULL,
           last_card_generation_at = CASE
             WHEN $1::boolean = TRUE THEN NOW()
             ELSE last_card_generation_at
           END,
           card_generation_consecutive_failures = CASE
             WHEN $1::boolean = TRUE THEN 0
             ELSE LEAST(COALESCE(card_generation_consecutive_failures, 0) + 1, 8)
           END,
           card_generation_retry_after = CASE
             WHEN $1::boolean = TRUE THEN NULL
             ELSE NOW() + (
               LEAST(
                 ${CARD_FAILURE_BACKOFF_BASE_MINUTES} * POWER(2, LEAST(COALESCE(card_generation_consecutive_failures, 0), 3)),
                 ${CARD_FAILURE_BACKOFF_MAX_MINUTES}
               ) * INTERVAL '1 minute'
             )
           END,
           updated_at = NOW()
       WHERE id = 1
         AND card_lock_owner = $2
       RETURNING card_generation_retry_after`,
      [markCompletedRun, ownerToken]
    );

    if ((res.rowCount ?? 0) === 0) {
      return false;
    }

    if (markCompletedRun) {
      globalThis.__scrollyCardGenerationBackoffUntil = undefined;
    } else {
      const retryAfterRaw = res.rows[0]?.card_generation_retry_after;
      const retryAfterMs = retryAfterRaw ? Date.parse(String(retryAfterRaw)) : NaN;
      globalThis.__scrollyCardGenerationBackoffUntil = Number.isFinite(retryAfterMs)
        ? retryAfterMs
        : Date.now() + CARD_FAILURE_BACKOFF_BASE_MINUTES * 60 * 1000;
    }
    return true;
  } catch (err) {
    console.warn('[herokuCardScheduler] Failed releasing Postgres card generation lock:', err);
    if (!markCompletedRun) {
      globalThis.__scrollyCardGenerationBackoffUntil =
        Date.now() + CARD_FAILURE_BACKOFF_BASE_MINUTES * 60 * 1000;
    }
    return false;
  }
}

export interface DedupBaselineOptions {
  targetCategories?: CategoryId[];
  targetPairs?: Array<{ nativeLang: string; targetLang: string }>;
  maxFacts?: number;
  maxVocab?: number;
}

export async function loadDedupBaselinesFromDbAndSeed(options?: DedupBaselineOptions) {
  const pool = getPool();
  const seedFacts = loadSeedFactsFromDisk();
  const existingSlugs = new Set<string>();
  const existingTitles: string[] = [];
  const existingSummaries: string[] = [];
  const existingVocabByPair = new Map<string, string[]>();

  const targetCategorySet =
    options?.targetCategories !== undefined ? new Set(options.targetCategories) : null;
  const targetPairKeys =
    options?.targetPairs !== undefined
      ? Array.from(
          new Set(
            options.targetPairs.map(
              (p) => `${p.nativeLang.toLowerCase()}->${p.targetLang.toLowerCase()}`
            )
          )
        )
      : null;
  const targetPairSet = targetPairKeys ? new Set(targetPairKeys) : null;

  const maxFacts = clampInt(
    options?.maxFacts ?? process.env.SCHEDULER_DEDUP_FACTS_LIMIT,
    SCHEDULER_DEDUP_FACTS_LIMIT_DEFAULT,
    10,
    1000
  );
  const maxVocab = clampInt(
    options?.maxVocab ?? process.env.SCHEDULER_DEDUP_VOCAB_LIMIT,
    SCHEDULER_DEDUP_VOCAB_LIMIT_DEFAULT,
    10,
    2000
  );

  for (const f of seedFacts) {
    if (targetCategorySet && !targetCategorySet.has(f.category)) continue;
    for (const s of [f.slug, f.tr?.slug, f.en?.slug]) {
      if (s) existingSlugs.add(String(s));
    }
    if (f.en?.title) existingTitles.push(f.en.title);
    if (f.tr?.title) existingTitles.push(f.tr.title);
    if (f.en?.factText) existingSummaries.push(f.en.factText);
    if (f.tr?.factText) existingSummaries.push(f.tr.factText);
  }

  for (const v of getVocabularyFacts()) {
    if (!v.word) continue;
    const pairKey = `${(v.nativeLang || 'tr').toLowerCase()}->${(v.targetLang || 'en').toLowerCase()}`;
    if (targetPairSet && !targetPairSet.has(pairKey)) continue;
    const list = existingVocabByPair.get(pairKey) ?? [];
    list.push(v.word.trim().toLowerCase());
    existingVocabByPair.set(pairKey, list);
  }

  try {
    const vocabGenRaw = await fs.readFile(
      path.join(process.cwd(), 'data', 'vocabularyGenerated.json'),
      'utf8'
    );
    const parsed = JSON.parse(vocabGenRaw);
    if (Array.isArray(parsed)) {
      for (const item of parsed) {
        if (!item?.word) continue;
        const pairKey = `${String(item.nativeLang || 'tr').toLowerCase()}->${String(item.targetLang || 'en').toLowerCase()}`;
        if (targetPairSet && !targetPairSet.has(pairKey)) continue;
        const list = existingVocabByPair.get(pairKey) ?? [];
        list.push(String(item.word).trim().toLowerCase());
        existingVocabByPair.set(pairKey, list);
      }
    }
  } catch {
    // optional file
  }

  const scopedCategories = targetCategorySet ? Array.from(targetCategorySet) : null;
  const factsQueryPromise =
    scopedCategories !== null && scopedCategories.length === 0
      ? Promise.resolve({
          rows: [] as Array<{
            slug: string;
            title_en: string | null;
            title_tr: string | null;
            summary_en: string | null;
            summary_tr: string | null;
          }>,
        })
      : scopedCategories !== null
        ? pool.query<{
            slug: string;
            title_en: string | null;
            title_tr: string | null;
            summary_en: string | null;
            summary_tr: string | null;
          }>(
            `SELECT slug, title_en, title_tr, summary_en, summary_tr
             FROM facts
             WHERE category = ANY($1::text[])
             ORDER BY created_at DESC NULLS LAST, id DESC
             LIMIT $2`,
            [scopedCategories, maxFacts]
          )
        : pool.query<{
            slug: string;
            title_en: string | null;
            title_tr: string | null;
            summary_en: string | null;
            summary_tr: string | null;
          }>(
            `SELECT slug, title_en, title_tr, summary_en, summary_tr
             FROM facts
             ORDER BY created_at DESC NULLS LAST, id DESC
             LIMIT $1`,
            [maxFacts]
          );

  const vocabQueryPromise =
    targetPairKeys !== null && targetPairKeys.length === 0
      ? Promise.resolve({
          rows: [] as Array<{
            word: string;
            target_lang: string | null;
            native_lang: string | null;
          }>,
        })
      : targetPairKeys !== null
        ? pool.query<{ word: string; target_lang: string | null; native_lang: string | null }>(
            `SELECT word,
                    LOWER(COALESCE(target_lang, 'en')) AS target_lang,
                    LOWER(COALESCE(native_lang, 'tr')) AS native_lang
             FROM vocabulary_cards
             WHERE (LOWER(COALESCE(native_lang, 'tr')) || '->' || LOWER(COALESCE(target_lang, 'en'))) = ANY($1::text[])
             ORDER BY created_at DESC NULLS LAST
             LIMIT $2`,
            [targetPairKeys, maxVocab]
          )
        : pool.query<{ word: string; target_lang: string | null; native_lang: string | null }>(
            `SELECT word,
                    LOWER(COALESCE(target_lang, 'en')) AS target_lang,
                    LOWER(COALESCE(native_lang, 'tr')) AS native_lang
             FROM vocabulary_cards
             ORDER BY created_at DESC NULLS LAST
             LIMIT $1`,
            [maxVocab]
          );

  const [dbFacts, dbVocab, topEngaged] = await Promise.all([
    factsQueryPromise,
    vocabQueryPromise,
    pool
      .query<EngagementRow>(
        `SELECT category, title_en, likes_count, avg_dwell_sec, detail_opens
         FROM fact_engagement_summary
         ORDER BY likes_count DESC, avg_dwell_sec DESC, detail_opens DESC
         LIMIT 5`
      )
      .then((r) => r.rows)
      .catch(() => [] as EngagementRow[]),
  ]);

  for (const r of dbFacts.rows) {
    if (r.slug) existingSlugs.add(String(r.slug));
    if (r.title_en) existingTitles.push(r.title_en);
    if (r.title_tr) existingTitles.push(r.title_tr);
    if (r.summary_en) existingSummaries.push(r.summary_en);
    if (r.summary_tr) existingSummaries.push(r.summary_tr);
  }

  for (const r of dbVocab.rows) {
    if (!r.word) continue;
    const pairKey = `${(r.native_lang || 'tr').toLowerCase()}->${(r.target_lang || 'en').toLowerCase()}`;
    const list = existingVocabByPair.get(pairKey) ?? [];
    list.push(r.word.trim().toLowerCase());
    existingVocabByPair.set(pairKey, list);
  }

  return {
    existingSlugs,
    existingTitles,
    existingSummaries,
    existingVocabByPair,
    topEngaged,
  };
}

/**
 * Hourly Micro-Batch Generator (default 1 fact + 2 vocab cards) designed for
 * Heroku Scheduler (`Every hour`) inside a 384MB dyno & < 90s runtime budget.
 */
export async function runCardGenerationJob(options?: {
  force?: boolean;
  targetTotal?: number;
  factsLimit?: number;
  vocabLimit?: number;
}): Promise<CardGenerationJobResult> {
  if (!hasDatabaseUrl()) {
    return {
      started: false,
      insertedFacts: 0,
      insertedVocab: 0,
      batchesCompleted: 0,
      skippedReason: 'no_database',
    };
  }
  if (!getAiGenerationToken()) {
    return {
      started: false,
      insertedFacts: 0,
      insertedVocab: 0,
      batchesCompleted: 0,
      skippedReason: 'no_api_key',
    };
  }
  if (globalThis.__scrollyCardGenerationInFlight) {
    return globalThis.__scrollyCardGenerationInFlight;
  }

  const job = (async (): Promise<CardGenerationJobResult> => {
    const rowGuard = await checkPostgresRowLimitGuard({ sendAlertOnPause: true });
    if (rowGuard.paused) {
      return {
        started: false,
        insertedFacts: 0,
        insertedVocab: 0,
        batchesCompleted: 0,
        skippedReason: 'db_row_guard_paused',
        rowGuard,
      };
    }

    const lockOwner = await acquirePostgresCardGenerationLock(Boolean(options?.force));
    if (!lockOwner) {
      return {
        started: false,
        insertedFacts: 0,
        insertedVocab: 0,
        batchesCompleted: 0,
        skippedReason: 'not_due_or_locked',
      };
    }

    const runStartedAt = Date.now();
    let insertedFacts = 0;
    let insertedVocab = 0;
    let batchesCompleted = 0;
    let lastModelUsed: string | undefined;

    try {
      const pool = getPool();
      const limits = resolveHourlyMicroBatchLimits({
        targetTotal: options?.targetTotal,
        factsLimit: options?.factsLimit,
        vocabLimit: options?.vocabLimit,
      });

      const [targetCategories, targetCardTypes, targetPairs] = await Promise.all([
        selectLeastPopulatedCategories(limits.factsLimit),
        selectUnderrepresentedCardTypes(limits.factsLimit),
        selectLeastPopulatedLanguagePairs(limits.vocabLimit),
      ]);

      const baseline = await loadDedupBaselinesFromDbAndSeed({
        targetCategories,
        targetPairs,
      });

      const engagementStrings = baseline.topEngaged.map(
        (r, idx) =>
          `${idx + 1}. [${r.category}] "${r.title_en}" (likes=${r.likes_count}, avg_dwell_sec=${r.avg_dwell_sec})`
      );

      for (let i = 0; i < targetCategories.length; i += 1) {
        if (Date.now() - runStartedAt >= MAX_RUN_DURATION_MS) break;
        const category = targetCategories[i];
        const cardType = targetCardTypes[i] ?? 'fact';

        const generated = await generateUnifiedCards({
          cardType,
          category,
          count: 1,
          existingSlugs: Array.from(baseline.existingSlugs),
          existingTitles: baseline.existingTitles,
          existingSummaries: baseline.existingSummaries,
          engagementContext: engagementStrings,
          allowNeedsReview: false,
          useSearchGrounding: true,
        });

        if (generated.modelUsed) lastModelUsed = generated.modelUsed;
        const clean = generated.facts[0];
        if (!clean || clean.verification_status !== 'verified') continue;

        const dupCheck = isNearDuplicateFactText(
          {
            titleEn: clean.title_en,
            titleTr: clean.title_tr,
            summaryEn: clean.summary_en,
            summaryTr: clean.summary_tr,
          },
          { titles: baseline.existingTitles, summaries: baseline.existingSummaries }
        );
        if (dupCheck.duplicate) continue;

        const media = await matchMedia3Layer({
          emotionQuery: clean.visual_intent_queries.emotionQuery,
          actionQuery: clean.visual_intent_queries.actionQuery,
          cinematicQuery: clean.visual_intent_queries.cinematicQuery,
          title: clean.title_en,
          summary: clean.summary_en,
          category: clean.category,
        });
        const primary = media.primary;
        const alternatives = toMediaAlternativeArray(media.alternatives);

        const graphLinks = await resolveFactGraphLinks(pool, {
          slug: clean.slug,
          category: clean.category,
          titleEn: clean.title_en,
          summaryEn: clean.summary_en,
        });

        const res = await pool.query<{ id: number }>(
          `INSERT INTO facts (
            slug, category, title_tr, title_en, summary_tr, summary_en,
            detail_tr, detail_en, question_tr, question_en,
            unit_tr, unit_en, min_val, max_val, answer_val,
            sketch_type, visual_query, gif_url, gif_query,
            media_type, media_source, media_credit, poster_url,
            quiz_tr, quiz_en, source_name, source_url, likes_count,
            translations, card_type, verification_status,
            media_alternatives, visual_intent_queries,
            myth_fact_payload, timeline_payload,
            related_slugs, series_slug
          ) VALUES (
            $1, $2, $3, $4, $5, $6,
            $7, $8, $9, $10,
            $11, $12, $13, $14, $15,
            $16, $17, $18, $19,
            $20, $21, $22, $23,
            $24::jsonb, $25::jsonb, $26, $27, 0,
            $28::jsonb, $29, $30,
            $31::jsonb, $32::jsonb,
            $33::jsonb, $34::jsonb,
            $35::text[], $36
          )
          ON CONFLICT (slug) DO NOTHING
          RETURNING id`,
          [
            clean.slug,
            clean.category,
            clean.title_tr,
            clean.title_en,
            clean.summary_tr,
            clean.summary_en,
            clean.detail_tr,
            clean.detail_en,
            clean.question_tr,
            clean.question_en,
            clean.unit_tr,
            clean.unit_en,
            clean.min_val,
            clean.max_val,
            clean.answer_val,
            clean.sketch_type,
            clean.visual_query,
            primary?.url || null,
            clean.gif_query,
            primary?.type || 'gif',
            primary?.provider || null,
            primary?.credit || null,
            primary?.posterUrl || null,
            clean.quiz_tr ? JSON.stringify(clean.quiz_tr) : null,
            clean.quiz_en ? JSON.stringify(clean.quiz_en) : null,
            clean.source_name,
            clean.source_url,
            JSON.stringify(clean.translations),
            clean.cardType,
            clean.verification_status,
            JSON.stringify(alternatives),
            JSON.stringify(clean.visual_intent_queries),
            clean.myth_fact_payload ? JSON.stringify(clean.myth_fact_payload) : null,
            clean.timeline_payload ? JSON.stringify(clean.timeline_payload) : null,
            graphLinks.relatedSlugs,
            graphLinks.seriesSlug,
          ]
        );
        baseline.existingSlugs.add(clean.slug);
        baseline.existingTitles.push(clean.title_en, clean.title_tr);
        baseline.existingSummaries.push(clean.summary_en, clean.summary_tr);
        if ((res.rowCount ?? 0) > 0) {
          insertedFacts += 1;
          invalidateFactsSnapshotCache();
        }
      }

      for (const pair of targetPairs) {
        if (Date.now() - runStartedAt >= MAX_RUN_DURATION_MS) break;
        const pairKey = `${pair.nativeLang}->${pair.targetLang}`;
        const existingPairWords = baseline.existingVocabByPair.get(pairKey) ?? [];

        const generated = await generateUnifiedCards({
          cardType: 'language',
          nativeLang: pair.nativeLang,
          targetLang: pair.targetLang,
          cefrLevel: pair.cefrLevel,
          count: 1,
          existingWords: existingPairWords,
        });

        if (generated.modelUsed) lastModelUsed = generated.modelUsed;
        const vocab = generated.languageCards[0];
        if (!vocab) continue;

        const media = await matchMedia3Layer({
          emotionQuery: vocab.visualIntentQueries.emotionQuery,
          actionQuery: vocab.visualIntentQueries.actionQuery,
          cinematicQuery: vocab.visualIntentQueries.cinematicQuery,
          word: vocab.targetLang === 'en' ? vocab.word : undefined,
          summary: vocab.definitionTarget,
        });
        const primary = media.primary;
        const alternatives = toMediaAlternativeArray(media.alternatives);

        const res = await pool.query<{ id: string }>(
          `INSERT INTO vocabulary_cards (
            id, word, phonetic, part_of_speech, cefr_level, synonyms,
            meaning_tr, definition_en, example_en, example_tr,
            quiz_options, correct_index, gif_url, gif_query,
            media_type, media_source, media_credit, poster_url,
            target_lang, native_lang, romanization, exam_tags, nuance_native,
            media_provider, media_mp4_url, media_poster_url, media_aspect_ratio,
            media_alternatives, visual_intent_queries
          ) VALUES (
            $1, $2, $3, $4, $5, $6::jsonb,
            $7, $8, $9, $10,
            $11::jsonb, $12, $13, $14,
            $15, $16, $17, $18,
            $19, $20, $21, $22::text[], $23,
            $24, $25, $26, $27,
            $28::jsonb, $29::jsonb
          )
          ON CONFLICT (word, target_lang, native_lang) DO NOTHING
          RETURNING id`,
          [
            vocab.id,
            vocab.word,
            vocab.phonetic,
            vocab.partOfSpeech,
            vocab.cefrLevel,
            JSON.stringify(vocab.synonyms),
            vocab.meaningTr,
            vocab.definitionEn,
            vocab.exampleEn,
            vocab.exampleTr,
            JSON.stringify(vocab.quizOptions),
            vocab.correctIndex,
            primary?.url || null,
            vocab.gifQuery,
            primary?.type || 'gif',
            primary?.provider || null,
            primary?.credit || null,
            primary?.posterUrl || null,
            vocab.targetLang,
            vocab.nativeLang,
            vocab.romanization,
            vocab.examTags,
            vocab.nuanceNative,
            primary?.provider || null,
            primary?.mp4Url || (primary?.type === 'video' ? primary.url : null),
            primary?.posterUrl || null,
            primary?.aspectRatio || null,
            JSON.stringify(alternatives),
            JSON.stringify(vocab.visualIntentQueries),
          ]
        );

        existingPairWords.push(vocab.word.toLowerCase());
        baseline.existingVocabByPair.set(pairKey, existingPairWords);
        if ((res.rowCount ?? 0) > 0) {
          insertedVocab += 1;
          invalidateVocabularySnapshotCache();
        }
      }

      batchesCompleted = 1;

      if ((insertedFacts > 0 || insertedVocab > 0) && hasConfiguredGifProviderKeys()) {
        triggerGifQueueJob({ force: false, maxPerRun: 4 });
      }

      return {
        started: true,
        insertedFacts,
        insertedVocab,
        batchesCompleted,
        rowGuard,
        ...(lastModelUsed ? { modelUsed: lastModelUsed } : {}),
      };
    } catch (err) {
      console.error('[herokuCardScheduler] Card generation job failed:', err);
      captureServerException(err, {
        component: 'herokuCardScheduler',
        operation: 'runCardGenerationJob',
        extra: { insertedFacts, insertedVocab, batchesCompleted },
      });
      return {
        started: true,
        insertedFacts,
        insertedVocab,
        batchesCompleted,
        error: err instanceof Error ? err.message : String(err),
      };
    } finally {
      await releasePostgresCardGenerationLock(lockOwner, insertedFacts + insertedVocab > 0);
    }
  })().finally(() => {
    globalThis.__scrollyCardGenerationInFlight = undefined;
  });

  globalThis.__scrollyCardGenerationInFlight = job;
  return job;
}

export interface CardGenerationDryRunResult {
  seedFactCount: number;
  categoryCount: number;
  limits: HourlyMicroBatchLimits;
  selectedCategories: CategoryId[];
  selectedCardTypes: SchedulableFactFormat[];
  engagementContextCount: number;
  promptIncludesEngagement: boolean;
  promptPreview: string;
  rowGuardThresholdRows: number;
  maxDbRows: number;
  trigramDedupWorking: boolean;
  antiClicheWorking: boolean;
}

/**
 * Offline/DB-aware dry-run that exercises the unified `lib/aiCardGenerator.ts`
 * prompt builder, underrepresented category/format selectors, `topEngaged`
 * engagement context injection, row-guard math, and dedup/cliché guards.
 */
export async function runCardGenerationDryRun(options?: {
  targetTotal?: number;
  factsLimit?: number;
  vocabLimit?: number;
}): Promise<CardGenerationDryRunResult> {
  const seedFacts = loadSeedFactsFromDisk();
  if (seedFacts.length === 0) {
    throw new Error('Dry-run failed: no seed facts loaded from public/data/facts/*.json');
  }

  const limits = resolveHourlyMicroBatchLimits({
    targetTotal: options?.targetTotal,
    factsLimit: options?.factsLimit,
    vocabLimit: options?.vocabLimit,
  });

  const [selectedCategories, selectedCardTypes] = await Promise.all([
    selectLeastPopulatedCategories(Math.max(1, limits.factsLimit)),
    selectUnderrepresentedCardTypes(Math.max(1, limits.factsLimit)),
  ]);

  let topEngaged: EngagementRow[] = [];
  if (hasDatabaseUrl()) {
    try {
      const pool = getPool();
      const res = await pool.query<EngagementRow>(
        `SELECT category, title_en, likes_count, avg_dwell_sec, detail_opens
         FROM fact_engagement_summary
         ORDER BY likes_count DESC, avg_dwell_sec DESC, detail_opens DESC
         LIMIT 5`
      );
      topEngaged = res.rows;
    } catch {
      topEngaged = [];
    }
  }

  if (topEngaged.length === 0) {
    topEngaged = seedFacts.slice(0, 3).map((fact, idx) => ({
      category: fact.category,
      title_en: fact.en.title,
      likes_count: 120 - idx * 15,
      avg_dwell_sec: 24 - idx * 2,
      detail_opens: 45 - idx * 5,
    }));
  }

  const engagementStrings = topEngaged.map(
    (r, idx) =>
      `${idx + 1}. [${r.category}] "${r.title_en}" (likes=${r.likes_count}, avg_dwell_sec=${r.avg_dwell_sec})`
  );

  const primaryCategory = selectedCategories[0] ?? 'science';
  const primaryCardType = selectedCardTypes[0] ?? 'fact';
  const existingTitles = seedFacts
    .slice(0, 80)
    .flatMap((f) => [f.en.title, f.tr.title])
    .filter(Boolean);

  const prompt = buildFactFamilyPrompt({
    cardType: primaryCardType,
    count: 1,
    categories: [primaryCategory],
    extraLangs: [],
    existingTitles,
    engagementContext: engagementStrings,
  });

  const promptIncludesEngagement =
    prompt.userPrompt.includes('High-engagement examples for tone inspiration:') &&
    engagementStrings.every((line) => prompt.userPrompt.includes(line));

  if (!promptIncludesEngagement) {
    throw new Error('Dry-run failed: unified prompt did not include topEngaged context');
  }

  const sampleFact = seedFacts[0];
  const dupResult = isNearDuplicateFactText(
    {
      titleEn: sampleFact.en.title,
      titleTr: sampleFact.tr.title,
      summaryEn: sampleFact.en.factText,
      summaryTr: sampleFact.tr.factText,
    },
    {
      titles: [sampleFact.en.title, sampleFact.tr.title],
      summaries: [sampleFact.en.factText, sampleFact.tr.factText],
    }
  );
  const antiClicheWorking = isBannedCliche({
    title_en: 'A teaspoon of neutron star weighs billions of tons',
  });
  const categoryCount = new Set(seedFacts.map((f) => f.category)).size;
  const maxDbRows = Number(process.env.MAX_DB_ROWS) || MAX_DB_ROWS_DEFAULT;
  const rowGuardThresholdRows = Math.floor(maxDbRows * DB_ROW_GUARD_THRESHOLD);

  return {
    seedFactCount: seedFacts.length,
    categoryCount,
    limits,
    selectedCategories,
    selectedCardTypes,
    engagementContextCount: engagementStrings.length,
    promptIncludesEngagement,
    promptPreview: prompt.userPrompt.slice(0, 420),
    rowGuardThresholdRows,
    maxDbRows,
    trigramDedupWorking: dupResult.duplicate,
    antiClicheWorking,
  };
}

export async function runGifQueueJob(options?: {
  force?: boolean;
  maxPerRun?: number;
}): Promise<BackfillGifResult> {
  return backfillMissingFactGifsServer({
    ...(typeof options?.maxPerRun === 'number' ? { maxPerRun: options.maxPerRun } : {}),
    ...(options?.force !== undefined ? { force: options.force } : {}),
  });
}

export function triggerCardGenerationJob(options?: { force?: boolean }): boolean {
  if (!hasDatabaseUrl() || !getAiGenerationToken()) {
    return false;
  }
  if (globalThis.__scrollyCardGenerationInFlight) {
    return false;
  }
  queueMicrotask(() => {
    void runCardGenerationJob(options).catch((err) => {
      console.warn('[herokuCardScheduler] Card generation background job error:', err);
      captureServerException(err, {
        component: 'herokuCardScheduler',
        operation: 'triggerCardGenerationJob',
      });
    });
  });
  return true;
}

export function triggerGifQueueJob(options?: { force?: boolean; maxPerRun?: number }): boolean {
  if (!hasDatabaseUrl() || !hasConfiguredGifProviderKeys()) {
    return false;
  }
  if (globalThis.__scrollyGifBackfillInFlight) {
    return false;
  }
  queueMicrotask(() => {
    void runGifQueueJob(options).catch((err) => {
      console.warn('[herokuCardScheduler] GIF queue background job error:', err);
      captureServerException(err, {
        component: 'herokuCardScheduler',
        operation: 'triggerGifQueueJob',
      });
    });
  });
  return true;
}

/**
 * Checks whether hourly card generation or the 90/hr GIF queue needs background work
 * and launches each non-blockingly under Postgres lock & row-limit guards.
 */
export async function runSchedulerTick(): Promise<{
  cardsTriggered: boolean;
  gifsTriggered: boolean;
}> {
  if (!hasDatabaseUrl()) {
    return { cardsTriggered: false, gifsTriggered: false };
  }
  if (globalThis.__scrollySchedulerTickInFlight) {
    return globalThis.__scrollySchedulerTickInFlight;
  }

  const tick = (async () => {
    let cardsTriggered = false;
    let gifsTriggered = false;

    try {
      await ensureSchema();
      const pool = getPool();
      const [schedRes, missingGifRes, quotaStatus, rowGuard] = await Promise.all([
        pool.query<{
          cards_due: boolean;
          card_lock_active: boolean;
          gif_lock_active: boolean;
        }>(
          `SELECT
             (
               (last_card_generation_at IS NULL OR last_card_generation_at <= NOW() - INTERVAL '50 minutes')
               AND (card_generation_retry_after IS NULL OR card_generation_retry_after <= NOW())
             ) AS cards_due,
             (is_generating_cards = TRUE AND (card_lock_started_at IS NULL OR card_lock_started_at > NOW() - INTERVAL '15 minutes')) AS card_lock_active,
             (is_matching_gifs = TRUE AND (gif_lock_started_at IS NULL OR gif_lock_started_at > NOW() - INTERVAL '10 minutes')) AS gif_lock_active
           FROM scheduler_state
           WHERE id = 1`
        ),
        pool.query<{ has_missing: boolean }>(
          `SELECT (
             EXISTS (SELECT 1 FROM facts WHERE gif_url IS NULL OR TRIM(gif_url) = '')
             OR
             EXISTS (SELECT 1 FROM vocabulary_cards WHERE gif_url IS NULL OR TRIM(gif_url) = '')
           ) AS has_missing`
        ),
        getHourlyGifQuotaStatusServer(),
        checkPostgresRowLimitGuard({ sendAlertOnPause: true }),
      ]);

      const state = schedRes.rows[0];
      const inMemoryBackoffActive = Boolean(
        globalThis.__scrollyCardGenerationBackoffUntil &&
          Date.now() < globalThis.__scrollyCardGenerationBackoffUntil
      );
      if (
        !rowGuard.paused &&
        !inMemoryBackoffActive &&
        state?.cards_due &&
        !state.card_lock_active &&
        getAiGenerationToken()
      ) {
        cardsTriggered = triggerCardGenerationJob({ force: false });
      }

      if (
        missingGifRes.rows[0]?.has_missing &&
        !state?.gif_lock_active &&
        hasConfiguredGifProviderKeys() &&
        !quotaStatus.exhausted
      ) {
        gifsTriggered = triggerGifQueueJob({ force: false });
      }
    } catch (err) {
      console.warn('[herokuCardScheduler] Scheduler tick failed cleanly:', err);
      captureServerException(err, {
        component: 'herokuCardScheduler',
        operation: 'runSchedulerTick',
      });
    }

    return { cardsTriggered, gifsTriggered };
  })().finally(() => {
    globalThis.__scrollySchedulerTickInFlight = undefined;
  });

  globalThis.__scrollySchedulerTickInFlight = tick;
  return tick;
}

/**
 * Throttled (60s), zero-blocking entrypoint wired to `/api/facts` so user traffic
 * nudges overdue hourly card runs or pending GIF queue items without slowing responses.
 */
export function triggerSchedulerTickNonBlocking(): boolean {
  if (!hasDatabaseUrl()) return false;
  const hasAi = Boolean(getAiGenerationToken());
  const hasGif = hasConfiguredGifProviderKeys();
  if (!hasAi && !hasGif) return false;

  const now = Date.now();
  const inMemoryBackoffActive = Boolean(
    globalThis.__scrollyCardGenerationBackoffUntil &&
      now < globalThis.__scrollyCardGenerationBackoffUntil
  );
  if (inMemoryBackoffActive && !hasGif) {
    return false;
  }

  const lastAt = globalThis.__scrollySchedulerTickLastAt ?? 0;
  if (now - lastAt < SCHEDULER_TICK_THROTTLE_MS) {
    return false;
  }
  globalThis.__scrollySchedulerTickLastAt = now;

  queueMicrotask(() => {
    void runSchedulerTick().catch((err) => {
      console.warn('[herokuCardScheduler] Throttled tick ignored error:', err);
      captureServerException(err, {
        component: 'herokuCardScheduler',
        operation: 'triggerSchedulerTickNonBlocking',
      });
    });
  });

  return true;
}

/**
 * Starts the Heroku server singleton scheduler with `.unref()` timers so CLI tools
 * and production builds never hang waiting on intervals.
 */
export function startHerokuCardScheduler(): void {
  if (process.env.NEXT_PHASE === 'phase-production-build') {
    return;
  }
  if (!hasDatabaseUrl()) {
    return;
  }
  if (globalThis.__scrollyHerokuSchedulerStarted) {
    return;
  }
  globalThis.__scrollyHerokuSchedulerStarted = true;

  const startupTimer = setTimeout(() => {
    void runSchedulerTick().catch((err) => {
      console.warn('[herokuCardScheduler] Startup tick failed:', err);
      captureServerException(err, {
        component: 'herokuCardScheduler',
        operation: 'startupTick',
      });
    });
  }, SCHEDULER_STARTUP_DELAY_MS);
  startupTimer.unref?.();
  globalThis.__scrollySchedulerStartupTimer = startupTimer;

  const periodicTimer = setInterval(() => {
    void runSchedulerTick().catch((err) => {
      console.warn('[herokuCardScheduler] Periodic tick failed:', err);
      captureServerException(err, {
        component: 'herokuCardScheduler',
        operation: 'periodicTick',
      });
    });
  }, SCHEDULER_INTERVAL_MS);
  periodicTimer.unref?.();
  globalThis.__scrollySchedulerPeriodicTimer = periodicTimer;
}

/**
 * Stops startup and periodic scheduler timers during graceful shutdown (`SIGTERM`/`SIGINT`).
 */
export function stopHerokuCardScheduler(): void {
  if (globalThis.__scrollySchedulerStartupTimer) {
    clearTimeout(globalThis.__scrollySchedulerStartupTimer);
    globalThis.__scrollySchedulerStartupTimer = undefined;
  }
  if (globalThis.__scrollySchedulerPeriodicTimer) {
    clearInterval(globalThis.__scrollySchedulerPeriodicTimer);
    globalThis.__scrollySchedulerPeriodicTimer = undefined;
  }
  globalThis.__scrollyHerokuSchedulerStarted = false;
}
