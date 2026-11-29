import { NextResponse } from 'next/server';
import { getVocabularyFacts } from '@/data/vocabularyFacts';
import {
  ensureSchema,
  getPool,
  getVocabularyCardsFilteredServer,
  hasDatabaseUrl,
} from '@/lib/db';
import {
  getDefaultTargetLang,
  getLanguageMeta,
  getSmartExamTagsForLang,
  isEnabledLanguage,
  type EnabledLanguageCode,
} from '@/lib/languages';
import { isSearchOrAiBot, resolveApiAppLocale } from '@/lib/locale';
import { sanitizeDisplayText } from '@/lib/originPolicy';
import { checkRateLimit, extractClientIp } from '@/lib/rateLimit';
import { resolveCardMedia } from '@/lib/resolveCardMedia.mjs';
import {
  buildVocabularyGifQuery,
  matchAndPersistVocabularyGifServer,
} from '@/lib/serverGifMatcher';
import type { VocabPartOfSpeech, VocabularyCard } from '@/types/vocabulary';

export const dynamic = 'force-dynamic';

const NO_STORE_HEADERS = {
  'Cache-Control': 'no-store, max-age=0',
};

const VALID_CEFR_FILTERS = new Set(['ALL', 'A1', 'A2', 'B1', 'B2', 'C1', 'C2']);
const VALID_POS = new Set<VocabPartOfSpeech>(['isim', 'sıfat', 'fiil', 'zarf', 'edat']);
const POS_ALIASES: Record<string, VocabPartOfSpeech> = {
  noun: 'isim',
  adjective: 'sıfat',
  adj: 'sıfat',
  verb: 'fiil',
  adverb: 'zarf',
  adv: 'zarf',
  preposition: 'edat',
  prep: 'edat',
};

const PAIR_COOLDOWN_MS = 2 * 60_000;
const BOUNDED_EMPTY_GEN_WAIT_MS = 7500;
const MICRO_BATCH_SIZE = 5;
const FALLBACK_MODELS = ['gemini-2.5-flash', 'gemini-4-hydrogen', 'gemini-2.5-pro'] as const;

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

function getGenerationToken(): string {
  return String(process.env.GEMINI_API_KEY || process.env.AI_API_KEY || '').trim();
}

function matchesCefr(cardCefr: string | undefined, cefrFilter: string): boolean {
  if (cefrFilter === 'ALL') return true;
  const tokens = (cardCefr || 'B2').toUpperCase().split(/[^A-Z0-9]+/);
  return tokens.includes(cefrFilter);
}

function normalizePos(raw: unknown): VocabPartOfSpeech {
  const clean = String(raw || '').trim().toLowerCase();
  if (VALID_POS.has(clean as VocabPartOfSpeech)) return clean as VocabPartOfSpeech;
  return POS_ALIASES[clean] ?? 'isim';
}

function extractJsonRecord(rawText: string): Record<string, unknown> | null {
  const cleaned = rawText
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  if (!cleaned) return null;
  try {
    const parsed = JSON.parse(cleaned) as unknown;
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
  } catch {
    const first = cleaned.indexOf('{');
    const last = cleaned.lastIndexOf('}');
    if (first >= 0 && last > first) {
      try {
        const sliced = JSON.parse(cleaned.slice(first, last + 1)) as unknown;
        if (sliced && typeof sliced === 'object' && !Array.isArray(sliced)) {
          return sliced as Record<string, unknown>;
        }
      } catch {
        return null;
      }
    }
  }
  return null;
}

function slugifyWord(word: string): string {
  const ascii = word
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 28);
  if (ascii) return ascii;
  let hash = 2166136261;
  for (let i = 0; i < word.length; i += 1) {
    hash ^= word.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return `w-${(hash >>> 0).toString(36)}`;
}

async function generateVocabCardsWithGemini(params: {
  nativeLang: EnabledLanguageCode;
  targetLang: EnabledLanguageCode;
  cefr: string;
  existingWords: string[];
  token: string;
}): Promise<VocabularyCard[]> {
  const targetMeta = getLanguageMeta(params.targetLang);
  const nativeMeta = getLanguageMeta(params.nativeLang);
  const targetLabel = targetMeta
    ? `${targetMeta.englishName} (${targetMeta.nativeName})`
    : params.targetLang;
  const nativeLabel = nativeMeta
    ? `${nativeMeta.englishName} (${nativeMeta.nativeName})`
    : params.nativeLang;
  const effectiveCefr = params.cefr === 'ALL' ? 'B1' : params.cefr;
  const examHint = getSmartExamTagsForLang(params.targetLang).slice(0, 3).join(', ');

  const systemPrompt = [
    `You are a Language Lab 2.0 curriculum designer creating ${MICRO_BATCH_SIZE} high-utility ${targetLabel} vocabulary cards explained in ${nativeLabel}.`,
    'Return ONLY a valid JSON object: { "cards": [ ... ] } with exactly 5 distinct items.',
    'Each item must include:',
    '- "word": target word or short phrase in target language',
    '- "phonetic": IPA notation wrapped in slashes like /.../',
    targetMeta?.needsRomanization
      ? '- "romanization": clear phonetic romanization (Romaji/Pinyin/Revised Romanization/etc.)'
      : '- "romanization": optional pronunciation guide or null',
    '- "partOfSpeech": one of "noun", "adjective", "verb", "adverb", "preposition"',
    `- "cefrLevel": "${effectiveCefr}" (or A1..C2)`,
    '- "synonyms": array of 2 target-language synonyms or collocations',
    `- "meaningTr": concise accurate meaning in ${nativeLabel}`,
    '- "definitionEn": concise clear English definition',
    `- "exampleEn": natural everyday sentence in ${targetLabel} containing the exact word`,
    `- "exampleTr": natural translation of the example sentence in ${nativeLabel}`,
    `- "quizOptions": array of 3 or 4 short meaning choices in ${nativeLabel} (exactly 1 matches meaningTr)`,
    '- "correctIndex": 0-based index of the correct choice in quizOptions',
    `- "examTags": array of 1-2 tags (choose from ${examHint} or "Daily Slang")`,
    `- "nuanceNative": crisp 1-line cultural or usage nuance in ${nativeLabel} (max 140 chars)`,
    '- "gifQuery": 2-4 concrete English visual keywords for stock video/GIF search',
  ].join('\n');

  const avoidList = params.existingWords.slice(0, 30).join(', ');
  const userPrompt = [
    `Native language: ${nativeLabel}`,
    `Target language to learn: ${targetLabel}`,
    `CEFR focus: ${effectiveCefr}`,
    avoidList ? `Do NOT repeat these words: ${avoidList}` : '',
  ]
    .filter(Boolean)
    .join('\n');

  const customEndpoint = String(process.env.AI_MODELS_ENDPOINT || '').trim();
  const preferredModel = String(process.env.AI_MODEL_NAME || '').trim();
  const models = Array.from(new Set([preferredModel, ...FALLBACK_MODELS].filter(Boolean)));

  for (const modelName of models) {
    try {
      let contentText = '';
      if (customEndpoint) {
        const res = await fetch(customEndpoint, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${params.token}`,
            Accept: 'application/json',
            'Content-Type': 'application/json',
          },
          signal: AbortSignal.timeout(14_000),
          body: JSON.stringify({
            model: modelName,
            response_format: { type: 'json_object' },
            temperature: 0.65,
            max_tokens: 4096,
            messages: [
              { role: 'system', content: systemPrompt },
              { role: 'user', content: userPrompt },
            ],
          }),
        });
        if (!res.ok) continue;
        const data = (await res.json()) as {
          choices?: Array<{ message?: { content?: string } }>;
        };
        contentText = data?.choices?.[0]?.message?.content || '';
      } else {
        const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
          modelName
        )}:generateContent`;
        const res = await fetch(endpoint, {
          method: 'POST',
          headers: {
            Accept: 'application/json',
            'Content-Type': 'application/json',
            'x-goog-api-key': params.token,
          },
          signal: AbortSignal.timeout(14_000),
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: systemPrompt }] },
            contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
            generationConfig: {
              temperature: 0.65,
              maxOutputTokens: 4096,
              responseMimeType: 'application/json',
            },
          }),
        });
        if (!res.ok) continue;
        const data = (await res.json()) as {
          candidates?: Array<{
            content?: { parts?: Array<{ text?: string; thought?: boolean }> };
          }>;
        };
        const parts = data?.candidates?.[0]?.content?.parts ?? [];
        contentText = parts
          .filter((p) => !p.thought && typeof p.text === 'string')
          .map((p) => String(p.text))
          .join('\n')
          .trim();
      }

      const parsed = extractJsonRecord(contentText);
      const rawCards = Array.isArray(parsed?.cards) ? parsed.cards : [];
      if (rawCards.length === 0) continue;

      const existingSet = new Set(params.existingWords.map((w) => w.trim().toLowerCase()));
      const out: VocabularyCard[] = [];
      const defaultExamTags = getSmartExamTagsForLang(params.targetLang).slice(0, 2);

      for (const rawItem of rawCards) {
        if (!rawItem || typeof rawItem !== 'object' || Array.isArray(rawItem)) continue;
        const rec = rawItem as Record<string, unknown>;
        const word = sanitizeDisplayText(rec.word, 80);
        const meaningTr = sanitizeDisplayText(rec.meaningTr, 160);
        const exampleEn = sanitizeDisplayText(rec.exampleEn, 280);
        const exampleTr = sanitizeDisplayText(rec.exampleTr, 280);
        if (!word || !meaningTr || !exampleEn) continue;
        const lower = word.toLowerCase();
        if (existingSet.has(lower)) continue;
        existingSet.add(lower);

        const rawOpts = Array.isArray(rec.quizOptions)
          ? rec.quizOptions
              .map((opt) => sanitizeDisplayText(opt, 120))
              .filter(Boolean)
              .slice(0, 4)
          : [];
        if (rawOpts.length < 3) continue;
        const quizOptions =
          rawOpts.length >= 4
            ? ([rawOpts[0], rawOpts[1], rawOpts[2], rawOpts[3]] as [string, string, string, string])
            : ([rawOpts[0], rawOpts[1], rawOpts[2]] as [string, string, string]);
        const rawIdx = Number(rec.correctIndex);
        const correctIndex = (
          rawIdx >= 0 && rawIdx < quizOptions.length ? rawIdx : 0
        ) as 0 | 1 | 2 | 3;

        const rawSyns = Array.isArray(rec.synonyms)
          ? rec.synonyms
              .map((s) => sanitizeDisplayText(s, 48))
              .filter(Boolean)
              .slice(0, 3)
          : [];
        const rawTags = Array.isArray(rec.examTags)
          ? rec.examTags
              .map((t) => sanitizeDisplayText(t, 32))
              .filter(Boolean)
              .slice(0, 3)
          : defaultExamTags;
        const cefrRaw = sanitizeDisplayText(rec.cefrLevel, 10).toUpperCase();
        const cefrLevel = /^(A1|A2|B1|B2|C1|C2)$/.test(cefrRaw) ? cefrRaw : effectiveCefr;
        const romanization = sanitizeDisplayText(rec.romanization, 120) || undefined;
        const nuanceNative = sanitizeDisplayText(rec.nuanceNative, 200) || undefined;
        const definitionEn = sanitizeDisplayText(rec.definitionEn, 200) || meaningTr;
        const phonetic = sanitizeDisplayText(rec.phonetic, 80);
        const partOfSpeech = normalizePos(rec.partOfSpeech);
        const gifQuery = buildVocabularyGifQuery({
          word,
          partOfSpeech,
          definitionEn,
          exampleEn,
          gifQuery: sanitizeDisplayText(rec.gifQuery, 80) || undefined,
        });

        out.push({
          id: `vocab-${params.targetLang}-${params.nativeLang}-${slugifyWord(word)}-${Date.now().toString(36)}`,
          category: 'vocabulary',
          word,
          phonetic,
          partOfSpeech,
          cefrLevel,
          synonyms: rawSyns,
          meaningTr,
          definitionEn,
          exampleEn,
          exampleTr: exampleTr || meaningTr,
          quizOptions,
          correctIndex,
          gifQuery,
          targetLang: params.targetLang,
          nativeLang: params.nativeLang,
          ...(romanization ? { romanization } : {}),
          examTags: rawTags.length > 0 ? rawTags : defaultExamTags,
          ...(nuanceNative ? { nuanceNative } : {}),
        });
        if (out.length >= MICRO_BATCH_SIZE) break;
      }

      if (out.length > 0) return out;
    } catch {
      continue;
    }
  }

  return [];
}

async function enrichMediaAndPersistBatch(cards: VocabularyCard[]): Promise<VocabularyCard[]> {
  const enriched = await Promise.all(
    cards.map(async (card) => {
      try {
        const media = await resolveCardMedia({
          query: card.gifQuery || card.word,
          category: 'vocabulary',
          slug: card.id,
          isVocab: true,
        });
        const mediaUrl = typeof media?.url === 'string' && media.url.startsWith('https://')
          ? media.url
          : null;
        if (mediaUrl) {
          const isVideo =
            media.mediaType === 'video' || /\.mp4(?:$|[?#])/i.test(mediaUrl);
          return {
            ...card,
            gifUrl: mediaUrl,
            ...(media.posterUrl ? { posterUrl: media.posterUrl, mediaPosterUrl: media.posterUrl } : {}),
            ...(media.mediaType ? { mediaType: media.mediaType } : {}),
            ...(media.mediaSource
              ? { mediaSource: media.mediaSource, mediaProvider: media.mediaSource }
              : {}),
            ...(media.mediaCredit ? { mediaCredit: media.mediaCredit } : {}),
            ...(isVideo ? { mediaMp4Url: mediaUrl } : {}),
          };
        }
      } catch {
        // Best-effort media enrichment
      }
      return card;
    })
  );

  if (hasDatabaseUrl()) {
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
             media_provider, media_mp4_url, media_poster_url
           ) VALUES (
             $1, $2, $3, $4, $5, $6::jsonb,
             $7, $8, $9, $10,
             $11::jsonb, $12, $13, $14,
             $15, $16, $17, $18,
             $19, $20, $21, $22::text[], $23,
             $24, $25, $26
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
          ]
        );

        if (!card.gifUrl) {
          void matchAndPersistVocabularyGifServer({
            id: card.id,
            word: card.word,
            partOfSpeech: card.partOfSpeech,
            definitionEn: card.definitionEn,
            exampleEn: card.exampleEn,
            gifQuery: card.gifQuery,
          }).catch(() => undefined);
        }
      }
    } catch (err) {
      console.warn('[GET /api/vocab] Persist batch failed gracefully:', err);
    }
  }

  return enriched;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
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

    const dbResult = await getVocabularyCardsFilteredServer({
      nativeLang,
      targetLang,
      cefrLevel: cefr === 'ALL' ? undefined : cefr,
      limit,
    });

    const filteredDbCards = dbResult.vocabulary.filter(
      (c) =>
        (c.targetLang || 'en').toLowerCase() === targetLang &&
        (c.nativeLang || 'tr').toLowerCase() === nativeLang &&
        matchesCefr(c.cefrLevel, cefr)
    );

    let mergedCards: VocabularyCard[] = [...filteredDbCards];
    if (targetLang === 'en') {
      const staticFiltered = getVocabularyFacts().filter((c) => matchesCefr(c.cefrLevel, cefr));
      if (nativeLang === 'tr' || mergedCards.length === 0) {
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

    const pairCardCount =
      targetLang === 'en' && nativeLang !== 'tr'
        ? filteredDbCards.length
        : mergedCards.length;

    const isBot = isSearchOrAiBot(request.headers.get('user-agent'));
    const geminiToken = getGenerationToken();
    const pairKey = `${nativeLang}::${targetLang}::${cefr}`;
    let generating = false;

    if (!isBot && pairCardCount < 10 && geminiToken) {
      const cooldownMap = getPairCooldownMap();
      const lastGenAt = cooldownMap.get(pairKey) ?? 0;
      const inFlightMap = getPairInFlightMap();
      const existingInFlight = inFlightMap.get(pairKey);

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
      } else if (Date.now() - lastGenAt >= PAIR_COOLDOWN_MS) {
        const genRl = checkRateLimit(`vocab_gen:${ip}`, 5, 10 * 60_000);
        if (genRl.allowed) {
          cooldownMap.set(pairKey, Date.now());
          generating = true;
          const existingWords = mergedCards.map((c) => c.word);
          const task = generateVocabCardsWithGemini({
            nativeLang,
            targetLang,
            cefr,
            existingWords,
            token: geminiToken,
          })
            .then((generated) => (generated.length > 0 ? enrichMediaAndPersistBatch(generated) : []))
            .catch(() => [] as VocabularyCard[])
            .finally(() => {
              inFlightMap.delete(pairKey);
            });
          inFlightMap.set(pairKey, task);

          if (mergedCards.length === 0) {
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
      }
    }

    const finalCards = mergedCards.slice(0, limit);
    return NextResponse.json(
      {
        ok: true,
        source: dbResult.source,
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
    console.error('[GET /api/vocab] Error:', err);
    return NextResponse.json(
      { ok: false, error: 'vocab_unavailable' },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}
