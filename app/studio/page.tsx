import type { Metadata } from 'next';
import { cookies, headers } from 'next/headers';
import StudioGateClient from '@/components/stories/StudioGateClient';
import { getSyncUiStrings } from '@/i18n/lazyLoader';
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
    normalizeLocale(rawLang) ?? cookieLang ?? headerLang ?? detectedLang ?? 'tr';

  return { language, country };
}

export async function generateMetadata({ searchParams }: StudioPageProps): Promise<Metadata> {
  const { language } = await resolveStudioRequestLocale(searchParams);
  const t = getSyncUiStrings(language);
  const canonicalUrl = 'https://scrolly.live/studio';

  return {
    title: t.studioMetaTitle,
    description: t.studioMetaDescription,
    alternates: {
      canonical: canonicalUrl,
      languages: {
        tr: `${canonicalUrl}?lang=tr`,
        en: `${canonicalUrl}?lang=en`,
        'x-default': canonicalUrl,
      },
    },
  };
}

export default async function StudioPage({ searchParams }: StudioPageProps) {
  const { language, country } = await resolveStudioRequestLocale(searchParams);

  return <StudioGateClient initialLanguage={language} initialCountry={country} />;
}
