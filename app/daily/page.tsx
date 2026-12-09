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

export const metadata: Metadata = {
  title: "Günün 3'lü Tahmini — Daily Numeric Guess | Scrolly",
  description:
    'Dünya genelinde herkesle aynı 3 doğrulanmış sayısal tahmin sorusu. Günlük sezgi skorunu ölç, serini koru ve cevapsız emoji sonucunu arkadaşlarınla paylaş.',
  alternates: {
    canonical: 'https://scrolly.live/daily',
  },
  openGraph: {
    title: "Günün 3'lü Tahmini — Scrolly",
    description:
      'Same 3 daily numerical intuition challenges worldwide. Lock your guesses and share your spoiler-free emoji intuition grid.',
    url: 'https://scrolly.live/daily',
    siteName: 'Scrolly',
    type: 'website',
    images: [
      {
        url: 'https://scrolly.live/api/og/daily',
        width: 1200,
        height: 630,
        alt: "Günün 3'lü Tahmini | Daily Triple Guess — Scrolly",
      },
    ],
  },
  twitter: {
    card: 'summary_large_image',
    title: "Günün 3'lü Tahmini — Scrolly",
    description:
      'Same 3 daily numerical intuition challenges worldwide. Lock your guesses and share your spoiler-free emoji intuition grid.',
    images: ['https://scrolly.live/api/og/daily'],
  },
};

interface DailyPageProps {
  searchParams: Promise<{ lang?: string | string[] }>;
}

function firstQueryValue(raw: string | string[] | undefined): string | null {
  const val = Array.isArray(raw) ? raw[0] : raw;
  return typeof val === 'string' ? val : null;
}

export default async function DailyPage({ searchParams }: DailyPageProps) {
  const [query, cookieStore, hdrs] = await Promise.all([
    searchParams.catch(() => ({} as { lang?: string | string[] })),
    cookies(),
    headers(),
  ]);

  const resolvedLang: EnabledLanguageCode =
    normalizeEnabledLanguage(firstQueryValue(query?.lang)) ??
    normalizeEnabledLanguage(cookieStore.get(UI_LANG_COOKIE_NAME)?.value) ??
    normalizeEnabledLanguage(hdrs.get('x-scrolly-lang')) ??
    normalizeEnabledLanguage(cookieStore.get(LANG_COOKIE_NAME)?.value) ??
    'tr';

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
