'use client';

import React from 'react';
import { BookOpen, Clapperboard, ImageIcon } from 'lucide-react';
import PoweredByGiphyBadge from '@/components/PoweredByGiphyBadge';
import { normalizeEnabledLanguage, type EnabledLanguageCode } from '@/lib/languages';
import {
  detectMediaProvider,
  type DetectableMediaCard,
  type MediaProviderId,
} from '@/lib/mediaProvider';
import type { Language } from '@/i18n/translations';

const PEXELS_CREDIT_COPY: Record<EnabledLanguageCode, string> = {
  tr: 'Fotoğraf ve videolar: Pexels',
  en: 'Photos & Videos provided by Pexels',
  es: 'Fotos y vídeos de Pexels',
  de: 'Fotos & Videos von Pexels',
  fr: 'Photos et vidéos par Pexels',
  it: 'Foto e video su Pexels',
  pt: 'Fotos e vídeos por Pexels',
  ja: '写真・動画提供: Pexels',
  ko: '사진 및 동영상 제공: Pexels',
  ar: 'الصور والفيديو عبر Pexels',
  ru: 'Фото и видео: Pexels',
  zh: '图片与视频由 Pexels 提供',
};

const PIXABAY_CREDIT_COPY: Record<EnabledLanguageCode, string> = {
  tr: 'Görsel kaynağı: Pixabay',
  en: 'Media via Pixabay',
  es: 'Multimedia vía Pixabay',
  de: 'Medien über Pixabay',
  fr: 'Média via Pixabay',
  it: 'Media via Pixabay',
  pt: 'Mídia via Pixabay',
  ja: 'メディア提供: Pixabay',
  ko: '미디어 제공: Pixabay',
  ar: 'الوسائط عبر Pixabay',
  ru: 'Медиа: Pixabay',
  zh: '媒体来源: Pixabay',
};

const MEDIA_LINK_COPY: Record<EnabledLanguageCode, string> = {
  tr: 'Medya',
  en: 'Media',
  es: 'Ver medio',
  de: 'Medien',
  fr: 'Média',
  it: 'Media',
  pt: 'Mídia',
  ja: 'メディア',
  ko: '미디어',
  ar: 'الوسائط',
  ru: 'Медиа',
  zh: '媒体',
};

export interface MediaAttributionInput extends DetectableMediaCard {
  mediaCredit?: string | null;
  author?: string | null;
  license?: string | null;
}

const GENERIC_CREDIT = new Set([
  'giphy',
  'pexels',
  'pixabay',
  'wikimedia',
  'wikimedia commons',
  'nasa',
  'unsplash',
]);

function firstHttps(...urls: Array<string | null | undefined>): string | null {
  for (const raw of urls) {
    const value = (raw || '').trim();
    if (value.startsWith('https://')) return value;
  }
  return null;
}

function namedCredit(credit: string | null | undefined, providerId: MediaProviderId): string {
  const value = (credit || '').trim();
  if (!value || GENERIC_CREDIT.has(value.toLowerCase())) return '';
  if (value.toLowerCase() === providerId) return '';
  return value;
}

function AttributionRow({
  provider,
  children,
  className = '',
}: {
  provider: MediaProviderId;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      data-testid="media-attribution-badge"
      data-provider={provider}
      className={`flex min-w-0 flex-wrap items-center gap-2 text-cik-text-2 ${className}`.trim()}
    >
      {children}
    </div>
  );
}

export default function MediaAttributionBadge({
  card,
  lang = 'tr',
  className = '',
}: {
  card: MediaAttributionInput | null | undefined;
  lang?: Language | EnabledLanguageCode | string;
  className?: string;
}) {
  const provider = detectMediaProvider(card);
  if (!provider || !card) return null;

  const mediaHref = firstHttps(
    card.videoUrl,
    card.mediaUrl,
    card.gifUrl,
    card.imageUrl,
    card.posterUrl
  );
  const author = (card.author || '').trim() || namedCredit(card.mediaCredit, provider.id);
  const license = (card.license || '').trim();
  const uiLang: EnabledLanguageCode =
    normalizeEnabledLanguage(lang) ?? (lang === 'en' ? 'en' : 'tr');
  const giphyLang: Language = uiLang === 'tr' ? 'tr' : 'en';

  switch (provider.id) {
    case 'giphy':
      return (
        <AttributionRow provider="giphy" className={className}>
          <PoweredByGiphyBadge compact lang={giphyLang} />
        </AttributionRow>
      );
    case 'pexels':
      return (
        <AttributionRow provider="pexels" className={className}>
          <span className="cik-caption-2 inline-flex h-6 shrink-0 items-center rounded-pill bg-cik-cta px-2 text-cik-on-cta">
            Pexels
          </span>
          <a
            href="https://www.pexels.com"
            target="_blank"
            rel="noopener noreferrer"
            className="cik-caption-2 min-w-0 text-cik-cta underline"
          >
            {PEXELS_CREDIT_COPY[uiLang] ?? PEXELS_CREDIT_COPY.en}
          </a>
          {author ? <span className="cik-caption-2 min-w-0">{author}</span> : null}
          {mediaHref ? (
            <a
              href={mediaHref}
              target="_blank"
              rel="noopener noreferrer"
              className="cik-caption-2 text-cik-cta underline"
            >
              {MEDIA_LINK_COPY[uiLang] ?? MEDIA_LINK_COPY.en}
            </a>
          ) : null}
        </AttributionRow>
      );
    case 'pixabay':
      return (
        <AttributionRow provider="pixabay" className={className}>
          <ImageIcon className="h-4 w-4 shrink-0 text-cik-cta" aria-hidden="true" />
          <a
            href="https://pixabay.com"
            target="_blank"
            rel="noopener noreferrer"
            className="cik-caption-2 text-cik-cta underline"
          >
            {PIXABAY_CREDIT_COPY[uiLang] ?? PIXABAY_CREDIT_COPY.en}
          </a>
        </AttributionRow>
      );
    case 'wikimedia':
      return (
        <AttributionRow provider="wikimedia" className={className}>
          <BookOpen className="h-4 w-4 shrink-0 text-cik-cta" aria-hidden="true" />
          <a
            href={mediaHref || 'https://commons.wikimedia.org'}
            target="_blank"
            rel="noopener noreferrer"
            className="cik-caption-2 text-cik-cta underline"
          >
            Wikimedia Commons
          </a>
          {author ? <span className="cik-caption-2 min-w-0">{author}</span> : null}
          {license ? <span className="cik-caption-2 min-w-0">{license}</span> : null}
        </AttributionRow>
      );
    case 'nasa':
      return (
        <AttributionRow provider="nasa" className={className}>
          <Clapperboard className="h-4 w-4 shrink-0 text-cik-cta" aria-hidden="true" />
          <a
            href={mediaHref || 'https://www.nasa.gov'}
            target="_blank"
            rel="noopener noreferrer"
            className="cik-caption-2 text-cik-cta underline"
          >
            NASA
          </a>
        </AttributionRow>
      );
    case 'unsplash':
      return null;
    default: {
      const unreachable: never = provider.id;
      return unreachable;
    }
  }
}
