import type { Metadata } from 'next';
import { cookies, headers } from 'next/headers';
import PublishersPageClient from '@/components/stories/PublishersPageClient';
import {
  LANG_COOKIE_NAME,
  UI_LANG_COOKIE_NAME,
  detectInitialLocaleFromHeaders,
  extractCountryHeader,
  normalizeLocale,
} from '@/lib/locale';
import type { StoryLanguage } from '@/types/story';

interface PublishersPageProps {
  searchParams: Promise<{ lang?: string | string[] }>;
}

async function resolvePublishersRequestLocale(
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

export async function generateMetadata({ searchParams }: PublishersPageProps): Promise<Metadata> {
  const { language } = await resolvePublishersRequestLocale(searchParams);
  const isEn = language === 'en';
  const canonicalUrl = 'https://scrolly.live/publishers';

  return {
    title: isEn
      ? 'Scrolly for Publishers, Newsletters & EdTech Teams | Pricing & Embeds'
      : 'Yayıncılar, Bültenler & EdTech Ekipleri İçin Scrolly | Fiyatlandırma & Embed',
    description: isEn
      ? 'Turn static articles into swipeable, GIF-backed interactive stories with 1-line embeds. Compare Starter and Pro plans or join the Pro waitlist.'
      : 'Durağan makaleleri 30 saniyede kaydırılabilir etkileşimli hikâyelere dönüştürün. Başlangıç ve Pro planlarını inceleyin veya Pro bekleme listesine katılın.',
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

export default async function PublishersPage({ searchParams }: PublishersPageProps) {
  const { language, country } = await resolvePublishersRequestLocale(searchParams);

  return <PublishersPageClient initialLanguage={language} initialCountry={country} />;
}
