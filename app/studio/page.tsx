import type { Metadata } from 'next';
import { cookies, headers } from 'next/headers';
import StudioGateClient from '@/components/stories/StudioGateClient';
import {
  getSessionUserFromToken,
  readSessionTokenFromCookieValue,
  SESSION_COOKIE_NAME,
} from '@/lib/auth';
import { BRAND_OG_IMAGE } from '@/lib/homeMetadata';
import {
  extractCountryHeader,
  normalizeLocale,
  readLocaleFromCookieHeader,
} from '@/lib/locale';
import type { AuthUserDto } from '@/types/auth';
import type { StoryLanguage } from '@/types/story';

interface StudioPageProps {
  searchParams: Promise<{ lang?: string }>;
}

const STUDIO_CANONICAL_TR = 'https://scrolly.live/studio';
const STUDIO_CANONICAL_EN = 'https://scrolly.live/studio?lang=en';

export async function generateMetadata({
  searchParams,
}: StudioPageProps): Promise<Metadata> {
  const query = await searchParams;
  const lang: StoryLanguage = query?.lang === 'en' ? 'en' : 'tr';
  const isEn = lang === 'en';

  const title = isEn
    ? 'Scrolly Creator Studio — Interactive Story & Embed Platform | Scrolly'
    : 'Scrolly Creator Studio — Etkileşimli Hikâye & Embed Platformu | Scrolly';

  const description = isEn
    ? 'Turn static article URLs or text into swipeable, GIF-backed interactive stories with Quick Guess in 30 seconds and embed anywhere in 1 line.'
    : 'Durağan makale URL’lerini veya metinleri 30 saniyede GIF destekli, Quick Guess etkileşimli hikâyelere dönüştürün ve sitenize tek satır <iframe> ile gömün.';

  const canonicalUrl = isEn ? STUDIO_CANONICAL_EN : STUDIO_CANONICAL_TR;
  const image = { ...BRAND_OG_IMAGE, alt: title };

  return {
    title,
    description,
    alternates: {
      canonical: canonicalUrl,
      languages: {
        tr: STUDIO_CANONICAL_TR,
        en: STUDIO_CANONICAL_EN,
        'x-default': STUDIO_CANONICAL_TR,
      },
    },
    openGraph: {
      title,
      description,
      url: canonicalUrl,
      siteName: 'Scrolly',
      locale: isEn ? 'en_US' : 'tr_TR',
      type: 'website',
      images: [image],
    },
    twitter: {
      card: 'summary_large_image',
      title,
      description,
      images: [image.url],
    },
  };
}

export default async function StudioPage({ searchParams }: StudioPageProps) {
  const query = await searchParams;
  let initialCountry: string | null;
  let incomingCookieHeader: string | null;
  let initialSessionUser: AuthUserDto | null = null;

  try {
    const reqHeaders = await headers();
    initialCountry = extractCountryHeader(reqHeaders);
    incomingCookieHeader = reqHeaders.get('cookie');
  } catch {
    initialCountry = null;
    incomingCookieHeader = null;
  }

  const queryLang = normalizeLocale(query?.lang);
  const cookieLang = readLocaleFromCookieHeader(incomingCookieHeader);
  const initialLanguage: StoryLanguage = queryLang ?? cookieLang ?? 'tr';

  try {
    const cookieStore = await cookies();
    const rawSessionCookie = cookieStore.get(SESSION_COOKIE_NAME)?.value;
    const sessionToken = readSessionTokenFromCookieValue(rawSessionCookie);
    if (sessionToken) {
      initialSessionUser = await getSessionUserFromToken(sessionToken);
    }
  } catch {
    initialSessionUser = null;
  }

  return (
    <StudioGateClient
      initialCountry={initialCountry}
      initialLanguage={initialLanguage}
      initialSessionUser={initialSessionUser}
    />
  );
}
