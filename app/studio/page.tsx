import type { Metadata } from 'next';
import { cookies, headers } from 'next/headers';
import StudioGateClient from '@/components/stories/StudioGateClient';
import { getSyncUiStrings } from '@/i18n/lazyLoader';
import { BRAND_OG_IMAGE } from '@/lib/homeMetadata';
import {
  LANG_COOKIE_NAME,
  UI_LANG_COOKIE_NAME,
  detectInitialLocaleFromHeaders,
  extractCountryHeader,
  normalizeLocale,
} from '@/lib/locale';
import type { StoryLanguage } from '@/types/story';

interface StudioPageProps {
  searchParams: Promise<{ lang?: string | string[] }>;
}

async function resolveStudioRequestLocale(
  searchParams: Promise<{ lang?: string | string[] }>
): Promise<{ language: StoryLanguage; country: string | null }> {
  let rawLang: string | undefined;
  try {
    const params = await searchParams;
    rawLang = Array.isArray(params?.lang) ? params.lang[0] : params?.lang;
  } catch {
    rawLang = undefined;
  }

  let cookieLang: StoryLanguage | null = null;
  try {
    const cookieStore = await cookies();
    cookieLang =
      normalizeLocale(cookieStore.get(UI_LANG_COOKIE_NAME)?.value) ??
      normalizeLocale(cookieStore.get(LANG_COOKIE_NAME)?.value);
  } catch {
    // Ignore cookies() failure outside request scope
  }

  let country: string | null = null;
  let headerLang: StoryLanguage | null = null;
  let detectedLang: StoryLanguage | null = null;
  try {
    const hdrs = await headers();
    country = extractCountryHeader(hdrs);
    headerLang = normalizeLocale(hdrs.get('x-scrolly-lang'));
    detectedLang = detectInitialLocaleFromHeaders(hdrs);
  } catch {
    // Ignore headers() failure outside request scope
  }

  const language: StoryLanguage =
    normalizeLocale(rawLang) ?? headerLang ?? cookieLang ?? detectedLang ?? 'tr';

  return { language, country };
}

async function resolveStudioCanonicalLang(
  searchParams: Promise<{ lang?: string | string[] }>
): Promise<StoryLanguage> {
  try {
    const params = await searchParams;
    const rawLang = Array.isArray(params?.lang) ? params.lang[0] : params?.lang;
    return normalizeLocale(rawLang) ?? 'tr';
  } catch {
    return 'tr';
  }
}

const OG_LOCALES: Record<StoryLanguage, string> = {
  tr: 'tr_TR',
  en: 'en_US',
};

const STUDIO_CANONICAL_URLS: Record<StoryLanguage, string> = {
  tr: 'https://scrolly.live/studio',
  en: 'https://scrolly.live/studio?lang=en',
};

export async function generateMetadata({ searchParams }: StudioPageProps): Promise<Metadata> {
  const language = await resolveStudioCanonicalLang(searchParams);
  const t = getSyncUiStrings(language);
  const trUrl = STUDIO_CANONICAL_URLS.tr;
  const enUrl = STUDIO_CANONICAL_URLS.en;
  const canonicalUrl = STUDIO_CANONICAL_URLS[language];

  return {
    title: t.studioMetaTitle,
    description: t.studioMetaDescription,
    alternates: {
      canonical: canonicalUrl,
      languages: {
        tr: trUrl,
        en: enUrl,
        'x-default': trUrl,
      },
    },
    openGraph: {
      title: t.studioMetaTitle,
      description: t.studioMetaDescription,
      url: canonicalUrl,
      siteName: 'Scrolly',
      locale: OG_LOCALES[language],
      type: 'website',
      images: [
        {
          ...BRAND_OG_IMAGE,
          alt: t.studioMetaTitle,
        },
      ],
    },
    twitter: {
      card: 'summary_large_image',
      title: t.studioMetaTitle,
      description: t.studioMetaDescription,
      images: [BRAND_OG_IMAGE.url],
    },
  };
}

export default async function StudioPage({ searchParams }: StudioPageProps) {
  const { language, country } = await resolveStudioRequestLocale(searchParams);

  return <StudioGateClient initialLanguage={language} initialCountry={country} />;
}
