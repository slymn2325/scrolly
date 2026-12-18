import BrandLogo from '@/components/BrandLogo';
import { getCategoryMeta, type Language } from '@/i18n/translations';
import { getFactBySlugServer } from '@/lib/db';
import { hasUnsupportedOgScript, renderSafeOgImage } from '@/lib/safeOgImage';
import type { FactCard } from '@/types/fact';
import { resolveEditorialAccent } from '@/utils/storyCanvasGenerator';

export const factOgSize = { width: 1200, height: 630 };

const FALLBACK = {
  tr: {
    title: 'Scrolly Mikro Keşif Kartı',
    summary: 'Bilimsel kaynaklara dayalı bilgi kartı.',
    source: 'Kaynak',
  },
  en: {
    title: 'Scrolly Micro-Learning Card',
    summary: 'A source-checked fact card.',
    source: 'Source',
  },
} as const;

export function renderFactOpenGraphImage(fact: FactCard | null, lang: Language) {
  const copy = FALLBACK[lang];
  const content = fact?.[lang];
  const accentColor = resolveEditorialAccent(fact?.accentColor);
  const catMeta = getCategoryMeta(fact?.category || 'science');
  const titleText = hasUnsupportedOgScript(content?.title) ? copy.title : content?.title || copy.title;
  const summaryTextRaw = hasUnsupportedOgScript(content?.factText)
    ? copy.summary
    : content?.factText || copy.summary;
  const summaryText =
    summaryTextRaw.length > 130 ? `${summaryTextRaw.slice(0, 127)}...` : summaryTextRaw;
  const rawSourceName = content?.sourceName || fact?.sourceName || content?.sourceHint || 'scrolly.live';
  const sourceName = hasUnsupportedOgScript(rawSourceName) ? 'scrolly.live' : rawSourceName;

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
            padding: '40px 48px 32px',
          }}
        >
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'flex-end',
              width: '100%',
            }}
          >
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
              <span>{catMeta.emoji}</span>
              <span>{catMeta.label[lang]}</span>
            </div>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
            <div
              style={{
                display: 'flex',
                fontSize: titleText.length > 52 ? '44px' : '52px',
                fontWeight: 800,
                lineHeight: 1.15,
                color: '#0F172A',
              }}
            >
              {titleText}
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
              {summaryText}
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
              <BrandLogo size={64} id="fact-og-brand" title="Scrolly" />
              <span style={{ fontSize: '24px', fontWeight: 800, color: '#0F172A' }}>scrolly.live</span>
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
                {`${copy.source}: ${sourceName}`}
              </span>
            </div>
          </div>
        </div>
      </div>
    ),
    { ...factOgSize },
    {
      title: titleText,
      subtitle: summaryText,
      badge: catMeta.label[lang],
    }
  );
}

export async function loadFactOpenGraphImage(slug: string, lang: Language) {
  const fact = await getFactBySlugServer(slug).catch(() => null);
  return renderFactOpenGraphImage(fact ?? null, lang);
}
