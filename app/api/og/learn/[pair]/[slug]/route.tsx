import BrandLogo from '@/components/BrandLogo';
import { getVocabularyFacts } from '@/data/vocabularyFacts';
import { getVocabularyCardsFilteredServer } from '@/lib/db';
import {
  getLanguageMeta,
  normalizeEnabledLanguage,
  type EnabledLanguageCode,
} from '@/lib/languages';
import { hasUnsupportedOgScript, renderSafeOgImage } from '@/lib/safeOgImage';
import type { VocabularyCard } from '@/types/vocabulary';

export const dynamic = 'force-dynamic';

const CACHE_HEADERS = {
  'Cache-Control': 'public, max-age=3600, s-maxage=86400, stale-while-revalidate=604800',
};

function parsePairParam(pairRaw: string): {
  nativeLang: EnabledLanguageCode;
  targetLang: EnabledLanguageCode;
} {
  const clean = String(pairRaw || '').trim().toLowerCase();
  const parts = clean.split(/[-_]/).filter(Boolean);
  if (parts.length >= 2) {
    const nativeLang = normalizeEnabledLanguage(parts[0]) ?? 'tr';
    const targetLang = normalizeEnabledLanguage(parts[1]) ?? 'en';
    return { nativeLang, targetLang };
  }
  const single = normalizeEnabledLanguage(parts[0]);
  if (single) {
    return { nativeLang: single === 'en' ? 'tr' : 'en', targetLang: single };
  }
  return { nativeLang: 'tr', targetLang: 'en' };
}

async function resolveVocabularyCard(
  slug: string,
  nativeLang: EnabledLanguageCode,
  targetLang: EnabledLanguageCode
): Promise<VocabularyCard | null> {
  const targetSlug = slug.trim().toLowerCase();
  const matches = (card: VocabularyCard) =>
    card.id.toLowerCase() === targetSlug || card.word.trim().toLowerCase() === targetSlug;

  const filtered = await getVocabularyCardsFilteredServer({
    nativeLang,
    targetLang,
    limit: 500,
  }).catch(() => ({ vocabulary: [] as VocabularyCard[] }));

  const direct = filtered.vocabulary.find(matches);
  if (direct) return direct;

  const allLocal = getVocabularyFacts();
  const localMatch = allLocal.find(matches);
  if (localMatch) return localMatch;

  return filtered.vocabulary[0] ?? allLocal[0] ?? null;
}

function truncateText(text: string, maxLen: number): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (clean.length <= maxLen) return clean;
  return `${clean.slice(0, maxLen - 3).trim()}...`;
}

export async function GET(
  request: Request,
  context: { params: Promise<{ pair: string; slug: string }> }
) {
  const { pair: rawPair, slug: rawSlug } = await context.params;
  let decodedSlug: string;
  try {
    decodedSlug = decodeURIComponent(rawSlug);
  } catch {
    decodedSlug = rawSlug;
  }

  const url = new URL(request.url);
  const isStory = url.searchParams.get('format') === 'story';
  const { nativeLang, targetLang } = parsePairParam(rawPair);
  const uiLang: EnabledLanguageCode =
    normalizeEnabledLanguage(url.searchParams.get('lang')) ?? nativeLang;

  const card = await resolveVocabularyCard(decodedSlug, nativeLang, targetLang);
  const targetMeta = getLanguageMeta(card?.targetLang || targetLang);
  const nativeMeta = getLanguageMeta(card?.nativeLang || nativeLang);
  const rawWord = card?.word || decodedSlug || 'resilient';
  const rawPhonetic = card?.romanization || card?.phonetic || '';
  const word = hasUnsupportedOgScript(rawWord)
    ? card?.romanization || decodedSlug || 'Word Lab'
    : rawWord;
  const phonetic = hasUnsupportedOgScript(rawPhonetic) ? '' : rawPhonetic;
  const cefr = (card?.cefrLevel || 'B2').toUpperCase();
  const rawExamTag = card?.examTags?.[0] || card?.partOfSpeech || '';
  const examTag = hasUnsupportedOgScript(rawExamTag) ? '' : rawExamTag;
  const rawMeaning =
    uiLang === 'en' && card?.definitionEn
      ? card.definitionEn
      : card?.meaningTr || card?.definitionEn || '';
  const meaning = hasUnsupportedOgScript(rawMeaning)
    ? card?.definitionEn && !hasUnsupportedOgScript(card.definitionEn)
      ? card.definitionEn
      : 'Scrolly Language Lab vocabulary card'
    : rawMeaning;
  const rawExample = card?.exampleEn || '';
  const example = hasUnsupportedOgScript(rawExample) ? '' : rawExample;
  const rawNuance = card?.nuanceNative || (uiLang === 'tr' ? card?.exampleTr : '') || '';
  const nuance = hasUnsupportedOgScript(rawNuance) ? '' : rawNuance;
  const pairBadge = `${(card?.nativeLang || nativeLang).toUpperCase()} → ${(card?.targetLang || targetLang).toUpperCase()}`;
  const labLabel = uiLang === 'tr' ? 'SCROLLY DİL LABORATUVARI' : 'SCROLLY LANGUAGE LAB';
  const ctaLabel =
    uiLang === 'tr'
      ? `Telaffuzu dinle & test et · scrolly.live`
      : `Hear pronunciation & practice · scrolly.live`;
  const targetDisplayName = hasUnsupportedOgScript(targetMeta?.nativeName)
    ? targetMeta?.englishName || targetLang.toUpperCase()
    : targetMeta?.nativeName || targetLang.toUpperCase();
  const nativeDisplayName = hasUnsupportedOgScript(nativeMeta?.nativeName)
    ? nativeMeta?.englishName || nativeLang.toUpperCase()
    : nativeMeta?.nativeName || nativeLang.toUpperCase();
  const isWordRtl = !hasUnsupportedOgScript(word) && targetMeta?.dir === 'rtl';
  const ogFallback = {
    title: hasUnsupportedOgScript(word) ? 'Scrolly Language Lab' : `${word} (${cefr})`,
    subtitle: hasUnsupportedOgScript(meaning)
      ? `${pairBadge} vocabulary card with audio & practice.`
      : meaning,
    badge: `${pairBadge} · LANGUAGE LAB`,
  };

  if (isStory) {
    return renderSafeOgImage(
      (
        <div
          style={{
            width: '100%',
            height: '100%',
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'space-between',
            background: 'linear-gradient(160deg, #090D16 0%, #0F172A 55%, #1E1B4B 100%)',
            padding: '64px 56px',
            fontFamily: 'sans-serif',
            color: '#F8FAFC',
          }}
        >
          {/* Top Bar */}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              width: '100%',
            }}
          >
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '12px',
                padding: '14px 26px',
                borderRadius: '999px',
                background: '#1E1B4B',
                border: '2px solid #3730A3',
                color: '#E0E7FF',
                fontSize: '26px',
                fontWeight: 800,
              }}
            >
              <span>{pairBadge}</span>
              <span>·</span>
              <span>{targetDisplayName}</span>
            </div>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '12px',
              }}
            >
              <div
                style={{
                  display: 'flex',
                  padding: '14px 24px',
                  borderRadius: '999px',
                  background: '#4F46E5',
                  color: '#FFFFFF',
                  fontSize: '26px',
                  fontWeight: 800,
                }}
              >
                <span>{cefr}</span>
              </div>
              {examTag ? (
                <div
                  style={{
                    display: 'flex',
                    padding: '14px 22px',
                    borderRadius: '999px',
                    background: '#FEF3C7',
                    color: '#92400E',
                    fontSize: '24px',
                    fontWeight: 800,
                  }}
                >
                  <span>{examTag}</span>
                </div>
              ) : null}
            </div>
          </div>

          {/* Center Hero Word Card */}
          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: '28px',
              background: '#111827',
              borderRadius: '36px',
              border: '3px solid #312E81',
              borderTop: '10px solid #6366F1',
              padding: '60px 52px',
            }}
          >
            <span
              style={{
                fontSize: '24px',
                fontWeight: 800,
                letterSpacing: '0.1em',
                color: '#818CF8',
              }}
            >
              {labLabel}
            </span>

            <div
              style={{
                display: 'flex',
                fontSize: word.length > 14 ? '82px' : '104px',
                fontWeight: 800,
                lineHeight: 1.08,
                color: '#F8FAFC',
                direction: isWordRtl ? 'rtl' : 'ltr',
              }}
            >
              {word}
            </div>

            {phonetic ? (
              <div
                style={{
                  display: 'flex',
                  fontSize: '36px',
                  fontWeight: 600,
                  color: '#A5B4FC',
                }}
              >
                {phonetic}
              </div>
            ) : null}

            <div
              style={{
                display: 'flex',
                width: '120px',
                height: '8px',
                borderRadius: '999px',
                background: '#6366F1',
              }}
            />

            <div
              style={{
                display: 'flex',
                fontSize: '42px',
                fontWeight: 700,
                lineHeight: 1.32,
                color: '#34D399',
              }}
            >
              {truncateText(meaning, 120)}
            </div>

            {example ? (
              <div
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '10px',
                  padding: '28px 32px',
                  borderRadius: '24px',
                  background: '#090D16',
                  border: '2px solid #334155',
                }}
              >
                <span style={{ fontSize: '30px', fontWeight: 600, lineHeight: 1.4, color: '#F8FAFC' }}>
                  &ldquo;{truncateText(example, 130)}&rdquo;
                </span>
                {nuance ? (
                  <span style={{ fontSize: '25px', fontWeight: 600, color: '#94A3B8' }}>
                    {truncateText(nuance, 110)}
                  </span>
                ) : null}
              </div>
            ) : null}
          </div>

          {/* Footer */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '24px', width: '100%' }}>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                padding: '22px 32px',
                borderRadius: '24px',
                background: '#4F46E5',
                color: '#FFFFFF',
                fontSize: '28px',
                fontWeight: 800,
              }}
            >
              <span>{ctaLabel}</span>
            </div>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                width: '100%',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '18px' }}>
                <BrandLogo size={82} id="og-learn-story-logo" title="Scrolly" />
                <div style={{ display: 'flex', flexDirection: 'column' }}>
                  <span style={{ fontSize: '32px', fontWeight: 800, color: '#F8FAFC' }}>
                    Scrolly Word Lab
                  </span>
                  <span style={{ fontSize: '22px', fontWeight: 700, color: '#94A3B8' }}>
                    {nativeDisplayName} →{' '}
                    {targetDisplayName}
                  </span>
                </div>
              </div>
              <span style={{ fontSize: '24px', fontWeight: 800, color: '#A5B4FC' }}>
                scrolly.live
              </span>
            </div>
          </div>
        </div>
      ),
      {
        width: 1080,
        height: 1920,
        headers: CACHE_HEADERS,
      },
      ogFallback
    );
  }

  // Default 1200x630 Card
  return renderSafeOgImage(
    (
      <div
        style={{
          width: '100%',
          height: '100%',
          display: 'flex',
          background: 'linear-gradient(160deg, #090D16 0%, #0F172A 55%, #1E1B4B 100%)',
          padding: '36px',
          fontFamily: 'sans-serif',
        }}
      >
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'space-between',
            width: '100%',
            height: '100%',
            background: '#111827',
            borderRadius: '28px',
            border: '2px solid #312E81',
            borderTop: '8px solid #6366F1',
            padding: '42px 50px 36px',
          }}
        >
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              width: '100%',
            }}
          >
            <span
              style={{
                fontSize: '20px',
                fontWeight: 800,
                letterSpacing: '0.08em',
                color: '#818CF8',
              }}
            >
              {labLabel}
            </span>
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
              <span
                style={{
                  padding: '8px 18px',
                  borderRadius: '999px',
                  background: '#1E1B4B',
                  border: '2px solid #3730A3',
                  color: '#E0E7FF',
                  fontSize: '20px',
                  fontWeight: 800,
                }}
              >
                {pairBadge}
              </span>
              <span
                style={{
                  padding: '8px 18px',
                  borderRadius: '999px',
                  background: '#4F46E5',
                  color: '#FFFFFF',
                  fontSize: '20px',
                  fontWeight: 800,
                }}
              >
                {cefr}
              </span>
            </div>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
            <div
              style={{
                display: 'flex',
                alignItems: 'baseline',
                gap: '20px',
                flexWrap: 'wrap',
              }}
            >
              <span
                style={{
                  fontSize: word.length > 16 ? '56px' : '72px',
                  fontWeight: 800,
                  color: '#F8FAFC',
                  direction: isWordRtl ? 'rtl' : 'ltr',
                }}
              >
                {word}
              </span>
              {phonetic ? (
                <span style={{ fontSize: '28px', fontWeight: 600, color: '#A5B4FC' }}>
                  {phonetic}
                </span>
              ) : null}
            </div>

            <div style={{ display: 'flex', fontSize: '34px', fontWeight: 700, color: '#34D399' }}>
              {truncateText(meaning, 100)}
            </div>

            {example ? (
              <div style={{ display: 'flex', fontSize: '24px', fontWeight: 600, color: '#CBD5E1' }}>
                &ldquo;{truncateText(example, 110)}&rdquo;
              </div>
            ) : null}
          </div>

          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              width: '100%',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
              <BrandLogo size={64} id="og-learn-card-logo" title="Scrolly" />
              <span style={{ fontSize: '26px', fontWeight: 800, color: '#F8FAFC' }}>
                scrolly.live
              </span>
            </div>
            {examTag ? (
              <span
                style={{
                  padding: '10px 20px',
                  borderRadius: '999px',
                  background: '#FEF3C7',
                  color: '#92400E',
                  fontSize: '20px',
                  fontWeight: 800,
                }}
              >
                {examTag}
              </span>
            ) : null}
          </div>
        </div>
      </div>
    ),
    {
      width: 1200,
      height: 630,
      headers: CACHE_HEADERS,
    },
    ogFallback
  );
}
