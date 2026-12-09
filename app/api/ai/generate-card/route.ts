import { NextResponse } from 'next/server';
import {
  generateUnifiedCards,
  getAiGenerationToken,
  isNearDuplicateFactText,
  resolveStudioOrSecretAuth,
  VALID_CATEGORY_SET,
  type GeneratedFactPayload,
  type GeneratedLanguagePayload,
  type UnifiedCardType,
} from '@/lib/aiCardGenerator';
import { ensureSchema, getPool, hasDatabaseUrl } from '@/lib/db';
import { resolveFactGraphLinks } from '@/lib/factGraphLinker';
import { checkPostgresRowLimitGuard } from '@/lib/herokuCardScheduler';
import { getDefaultTargetLang, normalizeEnabledLanguage } from '@/lib/languages';
import {
  matchMedia3Layer,
  toMediaAlternativeArray,
  type MediaMatchResult,
} from '@/lib/mediaMatcher';
import { checkRateLimit, extractClientIp } from '@/lib/rateLimit';
import {
  createRequestBudget,
  isTimeoutError,
  mapWithConcurrency,
  raceWithTimeout,
} from '@/lib/requestBudget';
import { readJsonBodyWithLimit } from '@/lib/requestSecurity';
import type { CategoryId } from '@/types/fact';

export const dynamic = 'force-dynamic';

const NO_STORE_HEADERS = {
  'Cache-Control': 'no-store, max-age=0',
};

const GENERATE_CARD_BUDGET_MS = 24_000;
const MEDIA_MATCH_CONCURRENCY = 3;
const MEDIA_MATCH_PER_CARD_CAP_MS = 5_000;
const MEDIA_MATCH_MIN_BUDGET_MS = 1_500;

const VALID_CARD_TYPES = new Set<UnifiedCardType>(['fact', 'language', 'myth_fact', 'timeline']);

const CLIENT_ERROR_CODES = new Set([
  'invalid_source_url',
  'unsupported_protocol',
  'credentials_not_allowed',
  'port_not_allowed',
  'blocked_private_host',
  'blocked_private_ip',
  'dns_resolution_failed',
  'insufficient_source_text',
  'unsupported_content_type',
  'too_many_redirects',
]);

async function loadDbDedupContext(
  cardType: UnifiedCardType,
  nativeLang: string,
  targetLang: string
): Promise<{
  existingSlugs: string[];
  existingTitles: string[];
  existingSummaries: string[];
  existingWords: string[];
}> {
  if (!hasDatabaseUrl()) {
    return { existingSlugs: [], existingTitles: [], existingSummaries: [], existingWords: [] };
  }

  try {
    await ensureSchema();
    const pool = getPool();
    if (cardType === 'language') {
      const vocabRes = await pool.query<{ word: string }>(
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

    const factsRes = await pool.query<{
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

    for (const row of factsRes.rows) {
      if (row.slug) existingSlugs.push(row.slug);
      if (row.title_en) existingTitles.push(row.title_en);
      if (row.title_tr) existingTitles.push(row.title_tr);
      if (row.summary_en) existingSummaries.push(row.summary_en);
      if (row.summary_tr) existingSummaries.push(row.summary_tr);
    }

    return { existingSlugs, existingTitles, existingSummaries, existingWords: [] };
  } catch (err) {
    console.warn('[POST /api/ai/generate-card] Dedup preload skipped:', err);
    return { existingSlugs: [], existingTitles: [], existingSummaries: [], existingWords: [] };
  }
}

function dedupeBatchMedia<T extends { media?: MediaMatchResult }>(items: T[]): T[] {
  const usedUrls = new Set<string>();
  return items.map((item) => {
    const media = item.media;
    if (!media?.primary?.url) return item;
    if (!usedUrls.has(media.primary.url)) {
      usedUrls.add(media.primary.url);
      return item;
    }
    const replacement = media.alternatives.find((alt) => alt.url && !usedUrls.has(alt.url)) ?? null;
    if (replacement) {
      usedUrls.add(replacement.url);
      return {
        ...item,
        media: {
          ...media,
          primary: replacement,
          alternatives: [
            media.primary,
            ...media.alternatives.filter((alt) => alt.url !== replacement.url),
          ],
        },
      };
    }
    return item;
  });
}

export async function POST(request: Request) {
  const budget = createRequestBudget(GENERATE_CARD_BUDGET_MS);
  const auth = await resolveStudioOrSecretAuth(request);
  if (!auth.ok) return auth.response;

  const ip = extractClientIp(request);
  const rateKey =
    auth.mode === 'secret'
      ? `ai_generate_card:secret:${ip}`
      : `ai_generate_card:user:${auth.user.id}:${ip}`;
  const rl = checkRateLimit(rateKey, auth.mode === 'secret' ? 60 : 12, 60_000);
  if (!rl.allowed) {
    return NextResponse.json(
      { ok: false, error: 'rate_limited' },
      { status: 429, headers: { ...NO_STORE_HEADERS, 'Retry-After': String(rl.retryAfterSec) } }
    );
  }

  if (!getAiGenerationToken()) {
    return NextResponse.json(
      { ok: false, error: 'ai_provider_unconfigured' },
      { status: 503, headers: NO_STORE_HEADERS }
    );
  }

  const parsed = await readJsonBodyWithLimit<Record<string, unknown>>(request, 64 * 1024);
  if (!parsed.ok) {
    return NextResponse.json(
      { ok: false, error: parsed.error },
      { status: parsed.status, headers: NO_STORE_HEADERS }
    );
  }

  const body = parsed.data;
  const rawCardType = String(body.cardType || 'fact').trim().toLowerCase() as UnifiedCardType;
  if (!VALID_CARD_TYPES.has(rawCardType)) {
    return NextResponse.json(
      { ok: false, error: 'invalid_card_type' },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const rawCategory = typeof body.category === 'string' ? body.category.trim().toLowerCase() : '';
  const category: CategoryId | undefined = VALID_CATEGORY_SET.has(rawCategory)
    ? (rawCategory as CategoryId)
    : undefined;

  const nativeLang = normalizeEnabledLanguage(body.nativeLang) ?? 'tr';
  const targetLang = normalizeEnabledLanguage(body.targetLang) ?? getDefaultTargetLang(nativeLang);
  const cefrLevel = typeof body.cefrLevel === 'string' ? body.cefrLevel.trim().toUpperCase() : 'B2';
  const topic = typeof body.topic === 'string' ? body.topic.trim().slice(0, 200) : undefined;
  const sourceUrl = typeof body.sourceUrl === 'string' ? body.sourceUrl.trim() : undefined;
  const sourceText =
    typeof body.sourceText === 'string' ? body.sourceText.trim().slice(0, 16 * 1024) : undefined;
  const rawCount = Number(body.count ?? 1);
  const count = Number.isFinite(rawCount) ? Math.max(1, Math.min(5, Math.floor(rawCount))) : 1;
  const shouldMatchMedia = body.matchMedia !== false;
  const saveToDb = body.saveToDb === true || body.save === true;
  const targetLanguages = Array.isArray(body.targetLanguages)
    ? body.targetLanguages.filter((l): l is string => typeof l === 'string')
    : undefined;

  try {
    const dedup = await loadDbDedupContext(rawCardType, nativeLang, targetLang);
    const generated = await generateUnifiedCards({
      cardType: rawCardType,
      topic,
      category,
      nativeLang,
      targetLang,
      cefrLevel,
      sourceUrl,
      sourceText,
      count,
      targetLanguages,
      existingSlugs: dedup.existingSlugs,
      existingTitles: dedup.existingTitles,
      existingSummaries: dedup.existingSummaries,
      existingWords: dedup.existingWords,
      allowNeedsReview: !saveToDb,
      useSearchGrounding: !sourceUrl && !sourceText,
      budget,
    });

    if (!generated.ok) {
      const isTimeout = generated.error === 'request_timeout' || budget.isExpired();
      const status = isTimeout
        ? 504
        : generated.error && CLIENT_ERROR_CODES.has(generated.error)
          ? 400
          : 422;
      return NextResponse.json(
        {
          ok: false,
          error: isTimeout ? 'request_timeout' : generated.error || 'generation_failed',
          rejectedCount: generated.rejectedCount,
        },
        { status, headers: NO_STORE_HEADERS }
      );
    }

    const dbSaveReserveMs = saveToDb ? 2_500 : 500;

    const rawEnrichedFacts: Array<GeneratedFactPayload & { media?: MediaMatchResult }> =
      await mapWithConcurrency(generated.facts, MEDIA_MATCH_CONCURRENCY, async (fact) => {
        if (!shouldMatchMedia) return { ...fact };
        const mediaTimeoutMs = budget.clampTimeoutMs(MEDIA_MATCH_PER_CARD_CAP_MS, dbSaveReserveMs);
        if (mediaTimeoutMs < MEDIA_MATCH_MIN_BUDGET_MS) return { ...fact };

        const raced = await raceWithTimeout(
          matchMedia3Layer({
            emotionQuery: fact.visual_intent_queries.emotionQuery,
            actionQuery: fact.visual_intent_queries.actionQuery,
            cinematicQuery: fact.visual_intent_queries.cinematicQuery,
            title: fact.title_en,
            summary: fact.summary_en,
            category: fact.category,
            strategy: 'parallel',
          }),
          mediaTimeoutMs
        );
        return raced.timedOut ? { ...fact } : { ...fact, media: raced.value };
      });
    const enrichedFacts = dedupeBatchMedia(rawEnrichedFacts);

    const rawEnrichedLanguage: Array<GeneratedLanguagePayload & { media?: MediaMatchResult }> =
      await mapWithConcurrency(generated.languageCards, MEDIA_MATCH_CONCURRENCY, async (langCard) => {
        if (!shouldMatchMedia) return { ...langCard };
        const mediaTimeoutMs = budget.clampTimeoutMs(MEDIA_MATCH_PER_CARD_CAP_MS, dbSaveReserveMs);
        if (mediaTimeoutMs < MEDIA_MATCH_MIN_BUDGET_MS) return { ...langCard };

        const raced = await raceWithTimeout(
          matchMedia3Layer({
            emotionQuery: langCard.visualIntentQueries.emotionQuery,
            actionQuery: langCard.visualIntentQueries.actionQuery,
            cinematicQuery: langCard.visualIntentQueries.cinematicQuery,
            word: langCard.targetLang === 'en' ? langCard.word : undefined,
            summary: langCard.definitionTarget,
            strategy: 'parallel',
          }),
          mediaTimeoutMs
        );
        return raced.timedOut ? { ...langCard } : { ...langCard, media: raced.value };
      });
    const enrichedLanguage = dedupeBatchMedia(rawEnrichedLanguage);

    let savedCount = 0;
    let dbRowGuardPaused = false;
    let saveSkippedReason: string | undefined;

    if (saveToDb) {
      if (!hasDatabaseUrl()) {
        saveSkippedReason = 'no_database';
      } else {
        const guard = await checkPostgresRowLimitGuard({ sendAlertOnPause: true });
        if (guard.paused) {
          dbRowGuardPaused = true;
          saveSkippedReason = 'db_row_guard_paused';
        } else {
          await ensureSchema();
          const pool = getPool();

          for (const fact of enrichedFacts) {
            if (fact.verification_status !== 'verified') continue;
            const dup = isNearDuplicateFactText(
              {
                titleEn: fact.title_en,
                titleTr: fact.title_tr,
                summaryEn: fact.summary_en,
                summaryTr: fact.summary_tr,
              },
              { titles: dedup.existingTitles, summaries: dedup.existingSummaries }
            );
            if (dup.duplicate) continue;

            const primary = fact.media?.primary ?? null;
            const alternatives = fact.media ? toMediaAlternativeArray(fact.media.alternatives) : [];
            const graphLinks = await resolveFactGraphLinks(pool, {
              slug: fact.slug,
              category: fact.category,
              titleEn: fact.title_en,
              summaryEn: fact.summary_en,
            });

            const insRes = await pool.query<{ id: number }>(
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
                fact.slug,
                fact.category,
                fact.title_tr,
                fact.title_en,
                fact.summary_tr,
                fact.summary_en,
                fact.detail_tr,
                fact.detail_en,
                fact.question_tr,
                fact.question_en,
                fact.unit_tr,
                fact.unit_en,
                fact.min_val,
                fact.max_val,
                fact.answer_val,
                fact.sketch_type,
                fact.visual_query,
                primary?.url || null,
                fact.gif_query,
                primary?.type || 'gif',
                primary?.provider || null,
                primary?.credit || null,
                primary?.posterUrl || null,
                fact.quiz_tr ? JSON.stringify(fact.quiz_tr) : null,
                fact.quiz_en ? JSON.stringify(fact.quiz_en) : null,
                fact.source_name,
                fact.source_url,
                JSON.stringify(fact.translations),
                fact.cardType,
                fact.verification_status,
                JSON.stringify(alternatives),
                JSON.stringify(fact.visual_intent_queries),
                fact.myth_fact_payload ? JSON.stringify(fact.myth_fact_payload) : null,
                fact.timeline_payload ? JSON.stringify(fact.timeline_payload) : null,
                graphLinks.relatedSlugs,
                graphLinks.seriesSlug,
              ]
            );
            if ((insRes.rowCount ?? 0) > 0) {
              savedCount += 1;
              dedup.existingTitles.push(fact.title_en, fact.title_tr);
              dedup.existingSummaries.push(fact.summary_en, fact.summary_tr);
            }
          }

          for (const vocab of enrichedLanguage) {
            const primary = vocab.media?.primary ?? null;
            const alternatives = vocab.media ? toMediaAlternativeArray(vocab.media.alternatives) : [];

            const insRes = await pool.query<{ id: string }>(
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
            if ((insRes.rowCount ?? 0) > 0) savedCount += 1;
          }
        }
      }
    }

    return NextResponse.json(
      {
        ok: true,
        cardType: rawCardType,
        modelUsed: generated.modelUsed,
        cards: rawCardType === 'language' ? enrichedLanguage : enrichedFacts,
        facts: enrichedFacts,
        languageCards: enrichedLanguage,
        saved: savedCount > 0,
        savedCount,
        ...(dbRowGuardPaused ? { dbRowGuardPaused: true } : {}),
        ...(saveSkippedReason ? { saveSkippedReason } : {}),
        rejectedCount: generated.rejectedCount,
        ...(generated.sourceExtracted ? { sourceExtracted: generated.sourceExtracted } : {}),
      },
      { headers: NO_STORE_HEADERS }
    );
  } catch (err) {
    const timedOut = isTimeoutError(err);
    const code = timedOut ? 'request_timeout' : err instanceof Error ? err.message : 'generation_failed';
    const status = timedOut ? 504 : CLIENT_ERROR_CODES.has(code) ? 400 : 500;
    console.error('[POST /api/ai/generate-card] Error:', code);
    return NextResponse.json(
      { ok: false, error: code },
      { status, headers: NO_STORE_HEADERS }
    );
  }
}
