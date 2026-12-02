import type { Metadata } from 'next';
import { cookies, headers } from 'next/headers';
import DailyTripleGame from '@/components/DailyTripleGame';
import { getAllFactsServer, loadSeedFactsFromDisk } from '@/lib/db';
import { normalizeEnabledLanguage, type EnabledLanguageCode } from '@/lib/languages';
import { LANG_COOKIE_NAME, UI_LANG_COOKIE_NAME } from '@/lib/locale';
import type { FactCard } from '@/types/fact';
import { pickSeededFacts } from '@/utils/seededRandom';
import { dailyPuzzleNumber } from '@/utils/viralShare';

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

async function resolvePageLang(queryLang?: string): Promise<EnabledLanguageCode> {
  const fromQuery = normalizeEnabledLanguage(queryLang);
  if (fromQuery) return fromQuery;

  try {
    const cookieStore = await cookies();
    const fromCookie =
      normalizeEnabledLanguage(cookieStore.get(UI_LANG_COOKIE_NAME)?.value) ??
      normalizeEnabledLanguage(cookieStore.get(LANG_COOKIE_NAME)?.value);
    if (fromCookie) return fromCookie;
  } catch {
    // Ignore cookie read failures in edge/guest contexts
  }

  try {
    const headerStore = await headers();
    const fromHeader =
      normalizeEnabledLanguage(headerStore.get('x-scrolly-lang')) ??
      normalizeEnabledLanguage(headerStore.get('x-detected-lang'));
    if (fromHeader) return fromHeader;
  } catch {
    // Ignore header read failures
  }

  return 'tr';
}

function isValidDailyTripleFact(fact: FactCard): boolean {
  const trVal = fact.tr?.guessChallenge?.correctValue;
  const enVal = fact.en?.guessChallenge?.correctValue;
  return (
    fact.tr?.guessChallenge?.type === 'slider' &&
    fact.en?.guessChallenge?.type === 'slider' &&
    typeof trVal === 'number' &&
    Number.isFinite(trVal) &&
    typeof enVal === 'number' &&
    Number.isFinite(enVal)
  );
}

async function selectTodayUtcTripleFacts(utcDate: string): Promise<FactCard[]> {
  let pool = loadSeedFactsFromDisk().filter(isValidDailyTripleFact);
  if (pool.length < 3) {
    try {
      const allFacts = await getAllFactsServer();
      const serverPool = allFacts.filter(isValidDailyTripleFact);
      if (serverPool.length >= pool.length) {
        pool = serverPool;
      }
    } catch {
      // Fallback safely to static seed pool for direct guest visits
    }
  }
  if (pool.length <= 3) return pool;

  const candidates = pickSeededFacts(pool, Math.min(12, pool.length), `daily-triple-${utcDate}`);
  const picked: FactCard[] = [];
  const usedCats = new Set<string>();
  for (const fact of candidates) {
    if (!usedCats.has(fact.category)) {
      picked.push(fact);
      usedCats.add(fact.category);
      if (picked.length === 3) break;
    }
  }
  for (const fact of candidates) {
    if (picked.length >= 3) break;
    if (!picked.some((p) => p.id === fact.id)) {
      picked.push(fact);
    }
  }
  return picked.slice(0, 3);
}

interface DailyPageProps {
  searchParams: Promise<{ lang?: string }>;
}

export default async function DailyPage({ searchParams }: DailyPageProps) {
  let query: { lang?: string };
  try {
    query = (await searchParams) ?? {};
  } catch {
    query = {};
  }
  const lang = await resolvePageLang(query?.lang);
  const utcToday = new Date().toISOString().slice(0, 10);
  const puzzleNumber = Math.max(1, dailyPuzzleNumber(utcToday));
  const facts = await selectTodayUtcTripleFacts(utcToday);

  return (
    <DailyTripleGame
      initialDate={utcToday}
      puzzleNumber={puzzleNumber}
      facts={facts}
      initialLang={lang}
    />
  );
}
