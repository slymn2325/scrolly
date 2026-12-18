import { NextResponse } from 'next/server';
import { getCategoryMeta } from '@/i18n/translations';
import { getFactBySlugServer } from '@/lib/db';
import {
  buildFactCanonicalUrlForLang,
  buildThinGuardedFactHreflang,
  getEnabledTranslatedLangsForFact,
  hasFactTranslatedContent,
} from '@/lib/factMultilingual';
import { formatValueWithUnit } from '@/lib/formatUnit';
import { ENABLED_LANG_CODES, type EnabledLanguageCode } from '@/lib/languages';
import { checkRateLimit, extractClientIp } from '@/lib/rateLimit';
import {
  categoryIdToRouteSlug,
  getFactPrimarySlug,
  isRetiredDuplicateFact,
} from '@/utils/factsData';
import { looksLikeIpaPhonetic } from '@/utils/phoneticDisplay';
import { getTurkishFactSlug } from '@/utils/turkishSeo';

export const dynamic = 'force-dynamic';

const PUBLIC_API_HEADERS = {
  'Cache-Control': 'public, max-age=60, s-maxage=300, stale-while-revalidate=3600',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
};

export async function OPTIONS() {
  return new NextResponse(null, {
    status: 204,
    headers: PUBLIC_API_HEADERS,
  });
}

export async function GET(
  request: Request,
  context: { params: Promise<{ slug: string }> }
) {
  const ip = extractClientIp(request);
  const rl = checkRateLimit(`public_fact_api:${ip}`, 60, 60_000);
  if (!rl.allowed) {
    return NextResponse.json(
      { ok: false, error: 'rate_limited' },
      {
        status: 429,
        headers: {
          'Cache-Control': 'no-store, max-age=0',
          'Retry-After': String(rl.retryAfterSec),
          'Access-Control-Allow-Origin': '*',
        },
      }
    );
  }

  const { slug: rawSlug } = await context.params;
  let decoded: string;
  try {
    decoded = decodeURIComponent(rawSlug);
  } catch {
    decoded = rawSlug;
  }

  const cleanSlug = decoded.trim().replace(/\.json$/i, '');
  if (!cleanSlug || looksLikeIpaPhonetic(`/${cleanSlug}`)) {
    return NextResponse.json(
      { ok: false, error: 'invalid_slug' },
      { status: 400, headers: PUBLIC_API_HEADERS }
    );
  }

  let fact;
  try {
    fact = await getFactBySlugServer(cleanSlug);
  } catch (err) {
    console.warn('[GET /api/public/facts] Lookup failed:', err);
    return NextResponse.json(
      { ok: false, error: 'fact_not_found' },
      { status: 404, headers: PUBLIC_API_HEADERS }
    );
  }
  if (!fact || isRetiredDuplicateFact(fact)) {
    return NextResponse.json(
      { ok: false, error: 'fact_not_found' },
      { status: 404, headers: PUBLIC_API_HEADERS }
    );
  }

  const primarySlug = getFactPrimarySlug(fact);
  const kartSlug = getTurkishFactSlug(fact);
  const categoryMeta = getCategoryMeta(fact.category);
  const categorySlug = categoryIdToRouteSlug(fact.category);
  const availableLanguages = getEnabledTranslatedLangsForFact(fact);
  const hreflang = buildThinGuardedFactHreflang(fact, primarySlug, kartSlug) ?? {};

  const sourceName =
    fact.en.sourceName ||
    fact.tr.sourceName ||
    fact.sourceName ||
    fact.en.sourceHint ||
    'Scrolly Research Archive';
  const sourceUrl = fact.en.sourceUrl || fact.tr.sourceUrl || fact.sourceUrl || null;

  const guessTr = fact.tr.guessChallenge;
  const guessEn = fact.en.guessChallenge;

  let numericalAnswer: Record<string, unknown> | null = null;
  if (guessEn?.type === 'slider' && typeof guessEn.correctValue === 'number') {
    numericalAnswer = {
      type: 'slider',
      value: guessEn.correctValue,
      min: guessEn.min ?? 0,
      max: guessEn.max ?? 100,
      step: guessEn.step ?? 1,
      unitTr: guessTr?.unit || '',
      unitEn: guessEn.unit || '',
      questionTr: guessTr?.prompt || fact.tr.title,
      questionEn: guessEn.prompt || fact.en.title,
      formattedTr: guessTr?.unit
        ? formatValueWithUnit(guessTr.correctValue ?? guessEn.correctValue, guessTr.unit, 'tr')
        : String(guessTr?.correctValue ?? guessEn.correctValue),
      formattedEn: guessEn.unit
        ? formatValueWithUnit(guessEn.correctValue, guessEn.unit, 'en')
        : String(guessEn.correctValue),
    };
  } else if (
    guessEn?.type === 'binary' &&
    Array.isArray(guessEn.options) &&
    typeof guessEn.correctOptionIndex === 'number'
  ) {
    numericalAnswer = {
      type: 'binary',
      questionTr: guessTr?.prompt || fact.tr.title,
      questionEn: guessEn.prompt || fact.en.title,
      answerTr:
        guessTr?.options && typeof guessTr.correctOptionIndex === 'number'
          ? guessTr.options[guessTr.correctOptionIndex] ?? ''
          : '',
      answerEn: guessEn.options[guessEn.correctOptionIndex] ?? '',
    };
  }

  const translationsOut: Partial<
    Record<
      EnabledLanguageCode,
      {
        title: string;
        summary: string;
        deepDiveDetail: string;
        tag?: string;
        url: string;
      }
    >
  > = {};

  for (const code of ENABLED_LANG_CODES) {
    if (!hasFactTranslatedContent(fact, code)) continue;
    if (code === 'tr' || code === 'en') {
      translationsOut[code] = {
        title: fact[code].title,
        summary: fact[code].factText,
        deepDiveDetail: fact[code].deepDiveDetail,
        ...(fact[code].tag ? { tag: fact[code].tag } : {}),
        url: buildFactCanonicalUrlForLang(primarySlug, code, kartSlug),
      };
    } else {
      const trData = fact.translations?.[code];
      if (trData?.title && trData.factText) {
        translationsOut[code] = {
          title: trData.title,
          summary: trData.factText,
          deepDiveDetail: trData.deepDiveDetail || fact.en.deepDiveDetail,
          ...(trData.tag ? { tag: trData.tag } : {}),
          url: buildFactCanonicalUrlForLang(primarySlug, code, kartSlug),
        };
      }
    }
  }

  const canonicalFactUrl = buildFactCanonicalUrlForLang(primarySlug, 'tr', kartSlug);
  const verifiedIso = fact.createdAt || '2026-01-01T00:00:00.000Z';
  const citationYear = verifiedIso.slice(0, 4) || '2026';
  const formattedCitation = `Scrolly (${citationYear}). "${fact.en.title}". Primary source: ${sourceName}${sourceUrl ? ` (${sourceUrl})` : ''}. ${canonicalFactUrl}`;

  return NextResponse.json(
    {
      ok: true,
      schemaVersion: '1.1',
      id: fact.id,
      slug: primarySlug,
      canonicalUrl: canonicalFactUrl,
      englishUrl: buildFactCanonicalUrlForLang(primarySlug, 'en'),
      openDataJsonUrl: `https://scrolly.live/api/public/facts/${encodeURIComponent(primarySlug)}.json`,
      title: {
        tr: fact.tr.title,
        en: fact.en.title,
      },
      summary: {
        tr: fact.tr.factText,
        en: fact.en.factText,
      },
      category: {
        id: fact.category,
        slug: categorySlug,
        label: {
          tr: categoryMeta.label.tr,
          en: categoryMeta.label.en,
        },
      },
      cardType: fact.cardType || 'fact',
      verificationStatus: fact.verificationStatus || 'verified',
      createdAt: fact.createdAt || null,
      updatedAt: verifiedIso,
      content: {
        tr: {
          title: fact.tr.title,
          summary: fact.tr.factText,
          deepDiveDetail: fact.tr.deepDiveDetail,
          tag: fact.tr.tag || categoryMeta.label.tr,
          quiz: fact.tr.quiz,
        },
        en: {
          title: fact.en.title,
          summary: fact.en.factText,
          deepDiveDetail: fact.en.deepDiveDetail,
          tag: fact.en.tag || categoryMeta.label.en,
          quiz: fact.en.quiz,
        },
      },
      numericalAnswer,
      citation: {
        sourceName,
        sourceUrl,
        verified: (fact.verificationStatus || 'verified') === 'verified',
        formatted: formattedCitation,
      },
      availableLanguages,
      hreflang,
      translations: translationsOut,
    },
    {
      status: 200,
      headers: PUBLIC_API_HEADERS,
    }
  );
}
