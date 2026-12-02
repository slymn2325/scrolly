import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { normalizeEnabledLanguage } from '@/lib/languages';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: "Günün 3'lü Tahmini — Daily Numeric Guess | Scrolly",
  description:
    'Dünya genelinde herkesle aynı 3 doğrulanmış sayısal tahmin sorusu. Günlük sezgi skorunu ölç, serini koru ve cevapsız emoji sonucunu arkadaşlarınla paylaş.',
  alternates: {
    canonical: 'https://scrolly.live/?tab=quiz&mode=daily',
  },
  openGraph: {
    title: "Günün 3'lü Tahmini — Scrolly",
    description:
      'Same 3 daily numerical intuition challenges worldwide. Lock your guesses and share your spoiler-free emoji intuition grid.',
    url: 'https://scrolly.live/?tab=quiz&mode=daily',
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
  searchParams: Promise<{ lang?: string }>;
}

export default async function DailyPage({ searchParams }: DailyPageProps) {
  let query: { lang?: string };
  try {
    query = (await searchParams) ?? {};
  } catch {
    query = {};
  }
  const lang = normalizeEnabledLanguage(query?.lang);
  redirect(lang === 'en' ? '/en?tab=quiz&mode=daily' : '/?tab=quiz&mode=daily');
}
