import type { Metadata } from 'next';
import { cookies, headers } from 'next/headers';
import DailyTripleGame from '@/components/DailyTripleGame';
import {
  getDailyTriplePuzzleNumber,
  getUtcTodayIso,
  isValidDailyTripleFact,
  selectDailyTripleFactsFromPool,
} from '@/lib/dailyTriple';
import { getAllFactsServer, loadSeedFactsFromDisk } from '@/lib/db';
import { normalizeEnabledLanguage, type EnabledLanguageCode } from '@/lib/languages';
import { LANG_COOKIE_NAME, UI_LANG_COOKIE_NAME } from '@/lib/locale';

export const dynamic = 'force-dynamic';

const DAILY_TR_URL = 'https://scrolly.live/daily';
const DAILY_EN_URL = 'https://scrolly.live/daily?lang=en';

const DAILY_META_COPY = {
  tr: {
    title: "Günün 3'lü Tahmini — Günlük Sayısal Tahmin | Scrolly",
    description:
      'Dünya genelinde herkesle aynı 3 doğrulanmış sayısal tahmin sorusu. Günlük sezgi skorunu ölç, serini koru ve cevapsız emoji sonucunu arkadaşlarınla paylaş.',
    ogTitle: "Günün 3'lü Tahmini — Scrolly",
    ogDescription:
      'Dünya genelinde herkesle aynı 3 günlük sayısal sezgi sorusu. Tahminlerini kilitle ve cevapsız emoji sonucunu paylaş.',
    url: DAILY_TR_URL,
    locale: 'tr_TR',
    imageUrl: 'https://scrolly.live/api/og/daily',
    imageAlt: "Günün 3'lü Tahmini — Scrolly",
  },
  en: {
    title: 'Daily Triple Guess — Daily Numeric Challenge | Scrolly',
    description:
      'Same 3 verified numerical estimation questions worldwide. Test your daily intuition score, protect your streak, and share a spoiler-free emoji grid.',
    ogTitle: 'Daily Triple Guess — Scrolly',
    ogDescription:
      'Same 3 daily numerical intuition challenges worldwide. Lock your guesses and share your spoiler-free emoji intuition grid.',
    url: DAILY_EN_URL,
    locale: 'en_US',
    imageUrl: 'https://scrolly.live/api/og/daily?lang=en',
    imageAlt: 'Daily Triple Guess — Scrolly',
  },
} as const;

interface DailyPageProps {
  searchParams: Promise<{ lang?: string | string[] }>;
}

function firstQueryValue(raw: string | string[] | undefined): string | null {
  const val = Array.isArray(raw) ? raw[0] : raw;
  return typeof val === 'string' ? val : null;
}

async function resolveDailyLang(
  searchParams: Promise<{ lang?: string | string[] }>
): Promise<EnabledLanguageCode> {
  const [query, cookieStore, hdrs] = await Promise.all([
    searchParams.catch(() => ({} as { lang?: string | string[] })),
    cookies(),
    headers(),
  ]);

  return (
    normalizeEnabledLanguage(firstQueryValue(query?.lang)) ??
    normalizeEnabledLanguage(hdrs.get('x-scrolly-lang')) ??
    normalizeEnabledLanguage(cookieStore.get(UI_LANG_COOKIE_NAME)?.value) ??
    normalizeEnabledLanguage(cookieStore.get(LANG_COOKIE_NAME)?.value) ??
    'tr'
  );
}

export async function generateMetadata({ searchParams }: DailyPageProps): Promise<Metadata> {
  const query = await searchParams.catch(() => ({} as { lang?: string | string[] }));
  const rawLang = normalizeEnabledLanguage(firstQueryValue(query?.lang));
  const copy =
    rawLang && Object.hasOwn(DAILY_META_COPY, rawLang)
      ? DAILY_META_COPY[rawLang as keyof typeof DAILY_META_COPY]
      : DAILY_META_COPY.tr;

  return {
    title: copy.title,
    description: copy.description,
    alternates: {
      canonical: copy.url,
      languages: {
        tr: DAILY_TR_URL,
        en: DAILY_EN_URL,
        'x-default': DAILY_TR_URL,
      },
    },
    openGraph: {
      title: copy.ogTitle,
      description: copy.ogDescription,
      url: copy.url,
      siteName: 'Scrolly',
      locale: copy.locale,
      type: 'website',
      images: [
        {
          url: copy.imageUrl,
          width: 1200,
          height: 630,
          alt: copy.imageAlt,
        },
      ],
    },
    twitter: {
      card: 'summary_large_image',
      title: copy.ogTitle,
      description: copy.ogDescription,
      images: [copy.imageUrl],
    },
  };
}

export default async function DailyPage({ searchParams }: DailyPageProps) {
  const resolvedLang = await resolveDailyLang(searchParams);

  const utcToday = getUtcTodayIso();
  const seedPool = loadSeedFactsFromDisk().filter(isValidDailyTripleFact);
  const candidatePool = seedPool.length >= 3 ? seedPool : await getAllFactsServer();
  const dailyTripleFacts = selectDailyTripleFactsFromPool(candidatePool, utcToday);
  const puzzleNumber = getDailyTriplePuzzleNumber(utcToday);

  return (
    <DailyTripleGame
      initialDate={utcToday}
      puzzleNumber={puzzleNumber}
      facts={dailyTripleFacts}
      initialLang={resolvedLang}
      uiLang={resolvedLang}
      embedded={false}
    />
  );
}
