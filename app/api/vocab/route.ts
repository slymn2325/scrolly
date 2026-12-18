import { NextResponse } from 'next/server';
import { getVocabularyFacts } from '@/data/vocabularyFacts';
import { consumeAiDailyBudget } from '@/lib/aiBudget';
import {
  generateUnifiedCards,
  getAiGenerationToken,
  resolveStudioOrSecretAuth,
  type GeneratedLanguagePayload,
} from '@/lib/aiCardGenerator';
import {
  ensureSchema,
  getPool,
  getVocabularyCardsFilteredServer,
  hasDatabaseUrl,
} from '@/lib/db';
import {
  getDefaultTargetLang,
  isEnabledLanguage,
  type EnabledLanguageCode,
} from '@/lib/languages';
import { isSearchOrAiBot, resolveApiAppLocale } from '@/lib/locale';
import { matchMedia3Layer, toMediaAlternativeArray } from '@/lib/mediaMatcher';
import { checkRateLimit, extractClientIp } from '@/lib/rateLimit';
import { readJsonBodyWithLimit } from '@/lib/requestSecurity';
import type { VocabularyCard } from '@/types/vocabulary';

export const dynamic = 'force-dynamic';

const NO_STORE_HEADERS = {
  'Cache-Control': 'no-store, max-age=0',
};

const VALID_CEFR_FILTERS = new Set(['ALL', 'A1', 'A2', 'B1', 'B2', 'C1', 'C2']);
const PAIR_COOLDOWN_MS = 2 * 60_000;
const EMPTY_PAIR_COOLDOWN_MS = 12_000;
const BOUNDED_EMPTY_GEN_WAIT_MS = 9000;
const FAST_FIRST_BATCH_SIZE = 2;
const BACKGROUND_FILL_BATCH_SIZE = 3;
const MICRO_BATCH_SIZE = 5;
const RECENT_WORD_DEDUP_LIMIT = 150;

declare global {
  var __scrollyVocabPairGenInFlight: Map<string, Promise<VocabularyCard[]>> | undefined;
  var __scrollyVocabPairGenCooldown: Map<string, number> | undefined;
}

function getPairInFlightMap(): Map<string, Promise<VocabularyCard[]>> {
  if (!globalThis.__scrollyVocabPairGenInFlight) {
    globalThis.__scrollyVocabPairGenInFlight = new Map<string, Promise<VocabularyCard[]>>();
  }
  return globalThis.__scrollyVocabPairGenInFlight;
}

function getPairCooldownMap(): Map<string, number> {
  if (!globalThis.__scrollyVocabPairGenCooldown) {
    globalThis.__scrollyVocabPairGenCooldown = new Map<string, number>();
  }
  return globalThis.__scrollyVocabPairGenCooldown;
}

function matchesCefr(cardCefr: string | undefined, cefrFilter: string): boolean {
  if (cefrFilter === 'ALL') return true;
  const tokens = (cardCefr || 'B2').toUpperCase().split(/[^A-Z0-9]+/);
  return tokens.includes(cefrFilter);
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function mapGeneratedLanguageToVocabCard(payload: GeneratedLanguagePayload): VocabularyCard {
  const meaningNative = payload.meaningNative || payload.meaningTr;
  const definitionTarget = payload.definitionTarget || payload.definitionEn || meaningNative;
  const exampleTarget = payload.exampleTarget || payload.exampleEn;
  const exampleNative = payload.exampleNative || payload.exampleTr || meaningNative;

  return {
    id: payload.id,
    category: 'vocabulary',
    word: payload.word,
    phonetic: payload.phonetic,
    partOfSpeech: payload.partOfSpeech,
    cefrLevel: payload.cefrLevel,
    synonyms: payload.synonyms,
    meaningTr: meaningNative,
    definitionEn: definitionTarget,
    exampleEn: exampleTarget,
    exampleTr: exampleNative,
    quizOptions: payload.quizOptions,
    correctIndex: payload.correctIndex,
    gifQuery: payload.gifQuery,
    targetLang: payload.targetLang,
    nativeLang: payload.nativeLang,
    ...(payload.romanization ? { romanization: payload.romanization } : {}),
    examTags: payload.examTags,
    ...(payload.nuanceNative ? { nuanceNative: payload.nuanceNative } : {}),
    visualIntentQueries: { ...payload.visualIntentQueries },
  };
}

async function loadRecentWordsForPair(
  targetLang: EnabledLanguageCode,
  nativeLang: EnabledLanguageCode
): Promise<string[]> {
  if (!hasDatabaseUrl()) return [];
  try {
    await ensureSchema();
    const pool = getPool();
    const res = await pool.query<{ word: string }>(
      `SELECT word
       FROM public.vocabulary_cards
       WHERE LOWER(COALESCE(target_lang, 'en')) = $1
         AND LOWER(COALESCE(native_lang, 'tr')) = $2
       ORDER BY created_at DESC
       LIMIT $3`,
      [targetLang, nativeLang, RECENT_WORD_DEDUP_LIMIT]
    );
    return res.rows.map((r) => String(r.word || '').trim()).filter(Boolean);
  } catch {
    return [];
  }
}

async function enrichMediaAndPersistBatch(cards: VocabularyCard[]): Promise<VocabularyCard[]> {
  const settled = await Promise.all(
    cards.map(async (card) => {
      try {
        const media = await matchMedia3Layer({
          word: card.word,
          topic: card.word,
          title: card.word,
          summary: card.definitionEn,
          category: 'vocabulary',
          gifQuery: card.gifQuery || card.word,
          emotionQuery: card.visualIntentQueries?.emotionQuery,
          actionQuery: card.visualIntentQueries?.actionQuery,
          cinematicQuery: card.visualIntentQueries?.cinematicQuery,
        });
        return { card, media };
      } catch {
        return { card, media: null };
      }
    })
  );

  const batchUsedUrls = new Set<string>();
  const batchUsedIds = new Set<string>();
  const enriched: VocabularyCard[] = settled.map(({ card, media }) => {
    if (!media) return card;
    const alternatives = toMediaAlternativeArray(media.alternatives);
    const queriesRecord: Record<string, string> = {
      emotionQuery: media.queries.emotionQuery,
      actionQuery: media.queries.actionQuery,
      cinematicQuery: media.queries.cinematicQuery,
    };

    const candidatePool = [media.primary, ...media.alternatives].filter(Boolean);
    const chosen =
      candidatePool.find(
        (m) =>
          m?.url?.startsWith('https://') &&
          !batchUsedUrls.has(m.url) &&
          (!m.id || !batchUsedIds.has(m.id))
      ) ?? media.primary;

    if (chosen?.url && chosen.url.startsWith('https://')) {
      batchUsedUrls.add(chosen.url);
      if (chosen.id) batchUsedIds.add(chosen.id);
      if (chosen.mp4Url) batchUsedUrls.add(chosen.mp4Url);
      if (chosen.posterUrl) batchUsedUrls.add(chosen.posterUrl);
      const mp4Url =
        chosen.mp4Url ||
        (chosen.type === 'video' || /\.mp4(?:$|[?#])/i.test(chosen.url)
          ? chosen.url
          : undefined);
      return {
        ...card,
        gifUrl: chosen.url,
        mediaType: chosen.type,
        mediaSource: chosen.provider,
        mediaProvider: chosen.provider,
        ...(chosen.credit ? { mediaCredit: chosen.credit } : {}),
        ...(chosen.posterUrl
          ? { posterUrl: chosen.posterUrl, mediaPosterUrl: chosen.posterUrl }
          : {}),
        ...(mp4Url ? { mediaMp4Url: mp4Url } : {}),
        ...(chosen.aspectRatio ? { mediaAspectRatio: chosen.aspectRatio } : {}),
        ...(alternatives.length > 0 ? { mediaAlternatives: alternatives } : {}),
        visualIntentQueries: queriesRecord,
      };
    }
    return {
      ...card,
      visualIntentQueries: queriesRecord,
    };
  });

  if (hasDatabaseUrl() && enriched.length > 0) {
    try {
      await ensureSchema();
      const pool = getPool();
      for (const card of enriched) {
        await pool.query(
          `INSERT INTO public.vocabulary_cards (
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
           ON CONFLICT (word, target_lang, native_lang) DO NOTHING`,
          [
            card.id,
            card.word,
            card.phonetic || '',
            card.partOfSpeech,
            card.cefrLevel || 'B1',
            JSON.stringify(card.synonyms ?? []),
            card.meaningTr,
            card.definitionEn,
            card.exampleEn,
            card.exampleTr,
            JSON.stringify(card.quizOptions),
            card.correctIndex,
            card.gifUrl || null,
            card.gifQuery || null,
            card.mediaType || null,
            card.mediaSource || null,
            card.mediaCredit || null,
            card.posterUrl || null,
            card.targetLang || 'en',
            card.nativeLang || 'tr',
            card.romanization || null,
            Array.isArray(card.examTags) ? card.examTags : [],
            card.nuanceNative || null,
            card.mediaProvider || card.mediaSource || null,
            card.mediaMp4Url || null,
            card.mediaPosterUrl || card.posterUrl || null,
            card.mediaAspectRatio || null,
            JSON.stringify(card.mediaAlternatives ?? []),
            JSON.stringify(card.visualIntentQueries ?? {}),
          ]
        );
      }
    } catch (err) {
      console.warn('[GET /api/vocab] Persist batch failed gracefully:', err);
    }
  }

  return enriched;
}

async function loadCachedVocabularyForPair(params: {
  nativeLang: EnabledLanguageCode;
  targetLang: EnabledLanguageCode;
  cefr: string;
  limit: number;
  offset?: number;
}): Promise<{
  source: string;
  mergedCards: VocabularyCard[];
  total: number;
  hasMore: boolean;
  pairCardCount: number;
}> {
  const { nativeLang, targetLang, cefr, limit, offset = 0 } = params;
  const dbResult = await getVocabularyCardsFilteredServer({
    nativeLang,
    targetLang,
    cefrLevel: cefr === 'ALL' ? undefined : cefr,
    limit,
    offset,
  });

  const filteredDbCards = dbResult.vocabulary.filter(
    (c) =>
      (c.targetLang || 'en').toLowerCase() === targetLang &&
      (c.nativeLang || 'tr').toLowerCase() === nativeLang &&
      matchesCefr(c.cefrLevel, cefr)
  );

  // When Postgres returned paginated rows directly, preserve exact SQL pagination metadata
  if (
    dbResult.source === 'postgres' &&
    typeof dbResult.total === 'number' &&
    dbResult.total > 0 &&
    (filteredDbCards.length > 0 || offset > 0)
  ) {
    return {
      source: dbResult.source,
      mergedCards: filteredDbCards,
      total: dbResult.total,
      hasMore: Boolean(dbResult.hasMore),
      pairCardCount: dbResult.total,
    };
  }

  let mergedCards: VocabularyCard[] = [...filteredDbCards];
  if (mergedCards.length === 0 && targetLang !== 'en') {
    const targetFallback = await getVocabularyCardsFilteredServer({
      targetLang,
      cefrLevel: cefr === 'ALL' ? undefined : cefr,
      limit,
      offset,
    });
    const genuineTargetCards = targetFallback.vocabulary.filter(
      (c) =>
        (c.targetLang || 'en').toLowerCase() === targetLang &&
        (c.nativeLang || 'tr').toLowerCase() !== targetLang &&
        matchesCefr(c.cefrLevel, cefr)
    );
    if (
      targetFallback.source === 'postgres' &&
      typeof targetFallback.total === 'number' &&
      targetFallback.total > 0
    ) {
      return {
        source: targetFallback.source,
        mergedCards: genuineTargetCards,
        total: targetFallback.total,
        hasMore: Boolean(targetFallback.hasMore),
        pairCardCount: targetFallback.total,
      };
    }
    mergedCards = [...genuineTargetCards];
  }

  if (targetLang === 'en') {
    const staticFiltered = getVocabularyFacts().filter((c) => matchesCefr(c.cefrLevel, cefr));
    if (nativeLang === 'tr' || mergedCards.length === 0) {
      if (offset > 0 && dbResult.source === 'local') {
        const slicedStatic = staticFiltered.slice(offset, offset + limit).map((seed) => ({
          ...seed,
          targetLang: 'en' as const,
          nativeLang: seed.nativeLang || 'tr',
        }));
        return {
          source: dbResult.source,
          mergedCards: slicedStatic,
          total: staticFiltered.length,
          hasMore: offset + slicedStatic.length < staticFiltered.length,
          pairCardCount: staticFiltered.length,
        };
      }
      const seenWords = new Set(mergedCards.map((c) => c.word.trim().toLowerCase()));
      for (const seed of staticFiltered) {
        const key = seed.word.trim().toLowerCase();
        if (!key || seenWords.has(key)) continue;
        seenWords.add(key);
        mergedCards.push({
          ...seed,
          targetLang: 'en',
          nativeLang: seed.nativeLang || 'tr',
        });
      }
    }
  }

  const total = mergedCards.length;
  const pageCards = mergedCards.slice(offset, offset + limit);
  const pairCardCount =
    targetLang === 'en' && nativeLang === 'tr'
      ? total
      : filteredDbCards.length;

  return {
    source: dbResult.source,
    mergedCards: pageCards,
    total,
    hasMore: offset + pageCards.length < total,
    pairCardCount,
  };
}

export async function GET(request: Request) {
  const ip = extractClientIp(request);
  const rl = checkRateLimit(`vocab_get:${ip}`, 120, 60_000);
  if (!rl.allowed) {
    return NextResponse.json(
      { ok: false, error: 'rate_limited' },
      { status: 429, headers: { ...NO_STORE_HEADERS, 'Retry-After': String(rl.retryAfterSec) } }
    );
  }

  try {
    const { searchParams } = new URL(request.url);
    const rawNative = searchParams.get('nativeLang');
    const rawTarget = searchParams.get('targetLang');
    const rawCefr = searchParams.get('cefr');
    const rawLimit = searchParams.get('limit');
    const rawOffset = searchParams.get('offset');

    let nativeLang: EnabledLanguageCode;
    if (rawNative !== null && rawNative.trim().length > 0) {
      const clean = rawNative.trim().toLowerCase();
      if (!isEnabledLanguage(clean)) {
        return NextResponse.json(
          { ok: false, error: 'unsupported_native_lang' },
          { status: 400, headers: NO_STORE_HEADERS }
        );
      }
      nativeLang = clean;
    } else {
      nativeLang = resolveApiAppLocale(request);
    }

    let targetLang: EnabledLanguageCode;
    if (rawTarget !== null && rawTarget.trim().length > 0) {
      const clean = rawTarget.trim().toLowerCase();
      if (!isEnabledLanguage(clean)) {
        return NextResponse.json(
          { ok: false, error: 'unsupported_target_lang' },
          { status: 400, headers: NO_STORE_HEADERS }
        );
      }
      targetLang = clean;
    } else {
      targetLang = getDefaultTargetLang(nativeLang);
    }

    const cefr = (rawCefr || 'ALL').trim().toUpperCase();
    if (!VALID_CEFR_FILTERS.has(cefr)) {
      return NextResponse.json(
        { ok: false, error: 'invalid_cefr' },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const parsedLimit = rawLimit !== null ? Number(rawLimit) : 60;
    const limit =
      Number.isFinite(parsedLimit) && parsedLimit > 0
        ? Math.min(200, Math.floor(parsedLimit))
        : 60;
    const parsedOffset = rawOffset !== null ? Number(rawOffset) : 0;
    const offset =
      Number.isFinite(parsedOffset) && parsedOffset >= 0 ? Math.floor(parsedOffset) : 0;

    const { source, mergedCards, total, hasMore } = await loadCachedVocabularyForPair({
      nativeLang,
      targetLang,
      cefr,
      limit,
      offset,
    });

    const finalCards = mergedCards.slice(0, limit);
    return NextResponse.json(
      {
        ok: true,
        source,
        nativeLang,
        targetLang,
        cefr,
        total,
        offset,
        limit,
        hasMore,
        generating: false,
        cards: finalCards,
      },
      { status: 200, headers: NO_STORE_HEADERS }
    );
  } catch (err) {
    console.error('[GET /api/vocab] Error:', err);
    return NextResponse.json(
      { ok: false, error: 'vocab_unavailable' },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}

export async function POST(request: Request) {
  if (isSearchOrAiBot(request.headers.get('user-agent'))) {
    return NextResponse.json(
      { ok: false, error: 'bot_forbidden' },
      { status: 403, headers: NO_STORE_HEADERS }
    );
  }

  const auth = await resolveStudioOrSecretAuth(request);
  if (!auth.ok) return auth.response;

  const ip = extractClientIp(request);
  const rateKey =
    auth.mode === 'secret'
      ? `vocab_gen:secret:${ip}`
      : `vocab_gen:user:${auth.user.id}:${ip}`;
  const genRl = checkRateLimit(rateKey, auth.mode === 'secret' ? 30 : 8, 10 * 60_000);
  if (!genRl.allowed) {
    return NextResponse.json(
      { ok: false, error: 'rate_limited' },
      { status: 429, headers: { ...NO_STORE_HEADERS, 'Retry-After': String(genRl.retryAfterSec) } }
    );
  }

  const parsed = await readJsonBodyWithLimit<Record<string, unknown>>(request, 16 * 1024, {
    allowEmpty: true,
  });
  if (!parsed.ok) {
    return NextResponse.json(
      { ok: false, error: parsed.error },
      { status: parsed.status, headers: NO_STORE_HEADERS }
    );
  }

  try {
    const body = parsed.data;
    const rawNative = typeof body.nativeLang === 'string' ? body.nativeLang : null;
    const rawTarget = typeof body.targetLang === 'string' ? body.targetLang : null;
    const rawCefr = typeof body.cefr === 'string' ? body.cefr : null;
    const rawLimit = body.limit !== undefined && body.limit !== null ? Number(body.limit) : 60;

    let nativeLang: EnabledLanguageCode;
    if (rawNative !== null && rawNative.trim().length > 0) {
      const clean = rawNative.trim().toLowerCase();
      if (!isEnabledLanguage(clean)) {
        return NextResponse.json(
          { ok: false, error: 'unsupported_native_lang' },
          { status: 400, headers: NO_STORE_HEADERS }
        );
      }
      nativeLang = clean;
    } else {
      nativeLang = resolveApiAppLocale(request);
    }

    let targetLang: EnabledLanguageCode;
    if (rawTarget !== null && rawTarget.trim().length > 0) {
      const clean = rawTarget.trim().toLowerCase();
      if (!isEnabledLanguage(clean)) {
        return NextResponse.json(
          { ok: false, error: 'unsupported_target_lang' },
          { status: 400, headers: NO_STORE_HEADERS }
        );
      }
      targetLang = clean;
    } else {
      targetLang = getDefaultTargetLang(nativeLang);
    }

    const cefr = (rawCefr || 'ALL').trim().toUpperCase();
    if (!VALID_CEFR_FILTERS.has(cefr)) {
      return NextResponse.json(
        { ok: false, error: 'invalid_cefr' },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const limit =
      Number.isFinite(rawLimit) && rawLimit > 0
        ? Math.min(200, Math.floor(rawLimit))
        : 60;

    const cached = await loadCachedVocabularyForPair({
      nativeLang,
      targetLang,
      cefr,
      limit,
    });
    let mergedCards = cached.mergedCards;

    if (cached.pairCardCount >= 10 || nativeLang === targetLang) {
      return NextResponse.json(
        {
          ok: true,
          source: cached.source,
          nativeLang,
          targetLang,
          cefr,
          total: mergedCards.length,
          cached: true,
          generating: false,
          cards: mergedCards.slice(0, limit),
        },
        { status: 200, headers: NO_STORE_HEADERS }
      );
    }

    const aiToken = getAiGenerationToken();
    if (!aiToken) {
      return NextResponse.json(
        {
          ok: false,
          error: 'ai_provider_unconfigured',
          nativeLang,
          targetLang,
          cefr,
          generating: false,
          cards: mergedCards.slice(0, limit),
        },
        { status: 503, headers: NO_STORE_HEADERS }
      );
    }

    const pairKey = `${nativeLang}::${targetLang}::${cefr}`;
    const cooldownMap = getPairCooldownMap();
    const lastGenAt = cooldownMap.get(pairKey) ?? 0;
    const inFlightMap = getPairInFlightMap();
    const existingInFlight = inFlightMap.get(pairKey);
    const effectiveCooldownMs =
      mergedCards.length === 0 ? EMPTY_PAIR_COOLDOWN_MS : PAIR_COOLDOWN_MS;
    let generating = false;

    if (existingInFlight) {
      generating = true;
      if (mergedCards.length === 0) {
        const generated = await Promise.race([
          existingInFlight,
          sleep(BOUNDED_EMPTY_GEN_WAIT_MS).then(() => [] as VocabularyCard[]),
        ]);
        if (generated.length > 0) {
          mergedCards = [...generated, ...mergedCards];
          generating = false;
        }
      }
    } else if (Date.now() - lastGenAt >= effectiveCooldownMs) {
      const budget = await consumeAiDailyBudget({ userId: auth.user?.id ?? null });
      if (!budget.allowed) {
        return NextResponse.json(
          {
            ok: false,
            error: 'ai_budget_exhausted',
            reason: budget.reason,
            nativeLang,
            targetLang,
            cefr,
            generating: false,
            cards: mergedCards.slice(0, limit),
          },
          {
            status: 429,
            headers: { ...NO_STORE_HEADERS, 'Retry-After': String(budget.retryAfterSec) },
          }
        );
      }

      cooldownMap.set(pairKey, Date.now());
      generating = true;
      const isColdEmptyPair = mergedCards.length === 0;
      const recentDbWords = await loadRecentWordsForPair(targetLang, nativeLang);
      const existingWords = Array.from(
        new Set([
          ...recentDbWords,
          ...mergedCards.map((c) => c.word.trim()).filter(Boolean),
        ])
      ).slice(0, RECENT_WORD_DEDUP_LIMIT);

      const initialCount = isColdEmptyPair ? FAST_FIRST_BATCH_SIZE : MICRO_BATCH_SIZE;
      const userIdForBg = auth.user?.id ?? null;
      const task = generateUnifiedCards({
        cardType: 'language',
        nativeLang,
        targetLang,
        cefrLevel: cefr === 'ALL' ? 'B1' : cefr,
        count: initialCount,
        existingWords,
      })
        .then((result) => {
          const mapped = result.languageCards.map(mapGeneratedLanguageToVocabCard);
          return mapped.length > 0 ? enrichMediaAndPersistBatch(mapped) : [];
        })
        .then(async (persisted) => {
          if (isColdEmptyPair && persisted.length > 0) {
            const bgBudget = await consumeAiDailyBudget({ userId: userIdForBg });
            if (bgBudget.allowed) {
              const fillExclude = Array.from(
                new Set([
                  ...existingWords,
                  ...persisted.map((c) => c.word.trim()).filter(Boolean),
                ])
              ).slice(0, RECENT_WORD_DEDUP_LIMIT);
              void generateUnifiedCards({
                cardType: 'language',
                nativeLang,
                targetLang,
                cefrLevel: cefr === 'ALL' ? 'B1' : cefr,
                count: BACKGROUND_FILL_BATCH_SIZE,
                existingWords: fillExclude,
              })
                .then((bgResult) => {
                  const bgMapped = bgResult.languageCards.map(mapGeneratedLanguageToVocabCard);
                  return bgMapped.length > 0 ? enrichMediaAndPersistBatch(bgMapped) : [];
                })
                .catch(() => []);
            }
          }
          return persisted;
        })
        .catch(() => [] as VocabularyCard[])
        .finally(() => {
          inFlightMap.delete(pairKey);
        });
      inFlightMap.set(pairKey, task);

      if (isColdEmptyPair) {
        const generated = await Promise.race([
          task,
          sleep(BOUNDED_EMPTY_GEN_WAIT_MS).then(() => [] as VocabularyCard[]),
        ]);
        if (generated.length > 0) {
          mergedCards = [...generated, ...mergedCards];
          generating = false;
        }
      }
    }

    const finalCards = mergedCards.slice(0, limit);
    return NextResponse.json(
      {
        ok: true,
        source: cached.source,
        nativeLang,
        targetLang,
        cefr,
        total: mergedCards.length,
        generating,
        cards: finalCards,
      },
      { status: 200, headers: NO_STORE_HEADERS }
    );
  } catch (err) {
    console.error('[POST /api/vocab] Error:', err);
    return NextResponse.json(
      { ok: false, error: 'vocab_unavailable' },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}
