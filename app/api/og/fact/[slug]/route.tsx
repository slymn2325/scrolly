import BrandLogo from '@/components/BrandLogo';
import { getCategoryMeta, type Language } from '@/i18n/translations';
import { getFactBySlugServer } from '@/lib/db';
import { getLanguageMeta, normalizeEnabledLanguage, type EnabledLanguageCode } from '@/lib/languages';
import { hasUnsupportedOgScript, renderSafeOgImage } from '@/lib/safeOgImage';
import type { FactCard } from '@/types/fact';
import { resolveEditorialAccent } from '@/utils/storyCanvasGenerator';

export const dynamic = 'force-dynamic';

const CACHE_HEADERS = {
  'Cache-Control': 'public, max-age=3600, s-maxage=86400, stale-while-revalidate=604800',
};

const COPY_BY_LANG: Partial<Record<EnabledLanguageCode, {
  fallbackTitle: string;
  fallbackSummary: string;
  sourceLabel: string;
  guessCta: string;
  badge: string;
}>> = {
  tr: {
    fallbackTitle: 'Scrolly Mikro Keşif Kartı',
    fallbackSummary: 'Birincil bilimsel kaynaklara dayalı 1 dakikalık keşif kartı.',
    sourceLabel: 'Kaynak',
    guessCta: 'Sen olsan ne tahmin ederdin? scrolly.live',
    badge: 'DOĞRULANMIŞ GERÇEK',
  },
  en: {
    fallbackTitle: 'Scrolly Micro-Learning Card',
    fallbackSummary: 'A source-checked micro-discovery card built to test your intuition.',
    sourceLabel: 'Source',
    guessCta: 'Lock your guess on scrolly.live',
    badge: 'VERIFIED DISCOVERY',
  },
  es: {
    fallbackTitle: 'Tarjeta de Micro-Descubrimiento Scrolly',
    fallbackSummary: 'Dato verificado con fuentes primarias para poner a prueba tu intuición.',
    sourceLabel: 'Fuente',
    guessCta: 'Haz tu estimación en scrolly.live',
    badge: 'DATO VERIFICADO',
  },
  de: {
    fallbackTitle: 'Scrolly Mikro-Wissenskarte',
    fallbackSummary: 'Geprüftes Faktenwissen mit Primärquelle für deine Intuition.',
    sourceLabel: 'Quelle',
    guessCta: 'Schätze mit auf scrolly.live',
    badge: 'GEPRÜFTER FAKT',
  },
  fr: {
    fallbackTitle: 'Carte Micro-Découverte Scrolly',
    fallbackSummary: 'Une découverte vérifiée par des sources scientifiques.',
    sourceLabel: 'Source',
    guessCta: 'Fais ton estimation sur scrolly.live',
    badge: 'FAIT VÉRIFIÉ',
  },
};

function resolveLocalizedFactContent(fact: FactCard | null, lang: EnabledLanguageCode) {
  const translated = fact?.translations?.[lang];
  const baseLang: Language = lang === 'tr' ? 'tr' : 'en';
  const base = fact?.[baseLang] ?? fact?.en ?? fact?.tr;
  const fallbackCopy = COPY_BY_LANG[lang] ?? COPY_BY_LANG.en!;

  const title = (translated?.title || base?.title || fallbackCopy.fallbackTitle).trim();
  const factText = (translated?.factText || base?.factText || fallbackCopy.fallbackSummary).trim();
  const guessPrompt = (translated?.guessChallenge?.prompt || base?.guessChallenge?.prompt || '').trim();
  const sourceName = (
    translated?.sourceName ||
    base?.sourceName ||
    fact?.sourceName ||
    base?.sourceHint ||
    'scrolly.live'
  ).trim();

  return { title, factText, guessPrompt, sourceName, fallbackCopy };
}

function truncateText(text: string, maxLen: number): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (clean.length <= maxLen) return clean;
  return `${clean.slice(0, maxLen - 3).trim()}...`;
}

export async function GET(
  request: Request,
  context: { params: Promise<{ slug: string }> }
) {
  const { slug: rawSlug } = await context.params;
  let decodedSlug: string;
  try {
    decodedSlug = decodeURIComponent(rawSlug);
  } catch {
    decodedSlug = rawSlug;
  }

  const url = new URL(request.url);
  const isStory = url.searchParams.get('format') === 'story';
  const lang: EnabledLanguageCode = normalizeEnabledLanguage(url.searchParams.get('lang')) ?? 'tr';

  const fact = await getFactBySlugServer(decodedSlug).catch(() => undefined);
  const rawLocalized = resolveLocalizedFactContent(fact ?? null, lang);
  const useAsciiFallback =
    lang === 'ar' ||
    hasUnsupportedOgScript(
      `${rawLocalized.title} ${rawLocalized.factText} ${rawLocalized.guessPrompt} ${rawLocalized.sourceName}`
    );
  const effectiveLang: EnabledLanguageCode = useAsciiFallback ? 'en' : lang;
  const isRtl = !useAsciiFallback && getLanguageMeta(effectiveLang)?.dir === 'rtl';
  const catMeta = getCategoryMeta(fact?.category || 'science');
  const categoryLabel = useAsciiFallback
    ? `${catMeta.label.en} (AR)`
    : catMeta.label[effectiveLang] ?? catMeta.label.en;
  const accentColor = resolveEditorialAccent(fact?.accentColor || catMeta.accentColor);

  const resolvedLocalized = useAsciiFallback
    ? resolveLocalizedFactContent(fact ?? null, 'en')
    : rawLocalized;
  const title = hasUnsupportedOgScript(resolvedLocalized.title)
    ? COPY_BY_LANG.en!.fallbackTitle
    : resolvedLocalized.title;
  const factText = hasUnsupportedOgScript(resolvedLocalized.factText)
    ? COPY_BY_LANG.en!.fallbackSummary
    : resolvedLocalized.factText;
  const guessPrompt = hasUnsupportedOgScript(resolvedLocalized.guessPrompt)
    ? ''
    : resolvedLocalized.guessPrompt;
  const sourceName = hasUnsupportedOgScript(resolvedLocalized.sourceName)
    ? 'scrolly.live'
    : resolvedLocalized.sourceName;
  const fallbackCopy = resolvedLocalized.fallbackCopy;
  const ogFallback = {
    title: hasUnsupportedOgScript(title) ? 'Scrolly Micro-Learning Card' : title,
    subtitle: hasUnsupportedOgScript(factText)
      ? 'A source-checked micro-discovery card at scrolly.live.'
      : factText,
    badge: useAsciiFallback ? 'AR · VERIFIED DISCOVERY' : 'VERIFIED DISCOVERY',
  };

  if (isStory) {
    const storyTitle = truncateText(title, 110);
    const storyBody = truncateText(factText, 240);
    const storyPrompt = guessPrompt ? truncateText(guessPrompt, 120) : '';

    return renderSafeOgImage(
      (
        <div
          style={{
            width: '100%',
            height: '100%',
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'space-between',
            background: 'linear-gradient(165deg, #F8FAFC 0%, #F1F5F9 52%, #EEF2FF 100%)',
            padding: '64px 56px',
            fontFamily: 'sans-serif',
            direction: isRtl ? 'rtl' : 'ltr',
          }}
        >
          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              justifyContent: 'space-between',
              width: '100%',
              height: '100%',
              background: '#FFFFFF',
              borderRadius: '36px',
              border: '3px solid #E2E8F0',
              borderTop: '12px solid #4F46E5',
              padding: '64px 56px',
            }}
          >
            {/* Header pills */}
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                width: '100%',
                gap: '16px',
              }}
            >
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '12px',
                  padding: '14px 26px',
                  borderRadius: '999px',
                  background: '#EEF2FF',
                  border: '2px solid #C7D2FE',
                  color: '#4338CA',
                  fontSize: '28px',
                  fontWeight: 800,
                }}
              >
                <span>{fact?.emoji || catMeta.emoji}</span>
                <span>{categoryLabel}</span>
              </div>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  padding: '12px 22px',
                  borderRadius: '999px',
                  background: '#ECFDF5',
                  border: '2px solid #A7F3D0',
                  color: '#065F46',
                  fontSize: '22px',
                  fontWeight: 800,
                  letterSpacing: '0.06em',
                }}
              >
                <span>{fallbackCopy.badge}</span>
              </div>
            </div>

            {/* Hero content */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '34px' }}>
              <div
                style={{
                  display: 'flex',
                  width: '120px',
                  height: '8px',
                  borderRadius: '999px',
                  background: accentColor,
                }}
              />
              <div
                style={{
                  display: 'flex',
                  fontSize: storyTitle.length > 64 ? '58px' : '68px',
                  fontWeight: 800,
                  lineHeight: 1.12,
                  color: '#0F172A',
                }}
              >
                {storyTitle}
              </div>
              <div
                style={{
                  display: 'flex',
                  fontSize: '36px',
                  fontWeight: 600,
                  lineHeight: 1.45,
                  color: '#475569',
                }}
              >
                {storyBody}
              </div>

              {storyPrompt ? (
                <div
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '10px',
                    padding: '28px 32px',
                    borderRadius: '24px',
                    background: '#F8FAFC',
                    border: '2px solid #E2E8F0',
                  }}
                >
                  <span
                    style={{
                      fontSize: '22px',
                      fontWeight: 800,
                      letterSpacing: '0.08em',
                      color: '#4F46E5',
                    }}
                  >
                    QUICK GUESS
                  </span>
                  <span
                    style={{
                      fontSize: '30px',
                      fontWeight: 700,
                      lineHeight: 1.35,
                      color: '#0F172A',
                    }}
                  >
                    {storyPrompt}
                  </span>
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
                <span>{fallbackCopy.guessCta}</span>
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
                  <BrandLogo size={84} id="og-fact-story-logo" title="Scrolly" />
                  <div style={{ display: 'flex', flexDirection: 'column' }}>
                    <span style={{ fontSize: '34px', fontWeight: 800, color: '#0F172A' }}>
                      Scrolly
                    </span>
                    <span style={{ fontSize: '24px', fontWeight: 700, color: '#64748B' }}>
                      scrolly.live
                    </span>
                  </div>
                </div>
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    padding: '12px 22px',
                    borderRadius: '999px',
                    background: '#F1F5F9',
                    border: `2px solid ${accentColor}`,
                    fontSize: '22px',
                    fontWeight: 700,
                    color: '#475569',
                    maxWidth: '420px',
                  }}
                >
                  <span>
                    {`${fallbackCopy.sourceLabel}: ${truncateText(sourceName, 28)}`}
                  </span>
                </div>
              </div>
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

  // Default 1200x630 Open Graph Card
  const cardTitle = truncateText(title, 96);
  const cardSummary = truncateText(factText, 138);

  return renderSafeOgImage(
    (
      <div
        style={{
          width: '100%',
          height: '100%',
          display: 'flex',
          background: 'linear-gradient(165deg, #F8FAFC 0%, #F1F5F9 55%, #EEF2FF 100%)',
          padding: '36px',
          fontFamily: 'sans-serif',
          direction: isRtl ? 'rtl' : 'ltr',
        }}
      >
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'space-between',
            width: '100%',
            height: '100%',
            background: '#FFFFFF',
            borderRadius: '28px',
            border: '2px solid #E2E8F0',
            borderTop: `8px solid ${accentColor}`,
            padding: '40px 48px 34px',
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
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                padding: '8px 18px',
                borderRadius: '999px',
                background: '#ECFDF5',
                border: '2px solid #A7F3D0',
                color: '#065F46',
                fontSize: '18px',
                fontWeight: 800,
                letterSpacing: '0.06em',
              }}
            >
              <span>{fallbackCopy.badge}</span>
            </div>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '10px',
                padding: '10px 20px',
                borderRadius: '999px',
                background: '#EEF2FF',
                border: '2px solid #C7D2FE',
                color: '#4338CA',
                fontSize: '22px',
                fontWeight: 800,
              }}
            >
              <span>{fact?.emoji || catMeta.emoji}</span>
              <span>{categoryLabel}</span>
            </div>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
            <div
              style={{
                display: 'flex',
                fontSize: cardTitle.length > 52 ? '44px' : '52px',
                fontWeight: 800,
                lineHeight: 1.15,
                color: '#0F172A',
              }}
            >
              {cardTitle}
            </div>
            <div
              style={{
                display: 'flex',
                fontSize: '26px',
                fontWeight: 600,
                lineHeight: 1.4,
                color: '#475569',
              }}
            >
              {cardSummary}
            </div>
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
              <BrandLogo size={64} id="og-fact-card-logo" title="Scrolly" />
              <span style={{ fontSize: '24px', fontWeight: 800, color: '#0F172A' }}>
                scrolly.live
              </span>
            </div>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                padding: '10px 18px',
                borderRadius: '999px',
                background: '#F1F5F9',
                border: `2px solid ${accentColor}`,
                fontSize: '20px',
                fontWeight: 700,
                color: '#475569',
              }}
            >
              <span>
                {`${fallbackCopy.sourceLabel}: ${truncateText(sourceName, 36)}`}
              </span>
            </div>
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
