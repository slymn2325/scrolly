import type { Metadata, Viewport } from 'next';
import { headers } from 'next/headers';
import DocScrollFrame from '@/components/DocScrollFrame';
import RootHtmlShell from '@/components/RootHtmlShell';
import { getAllFactsServer } from '@/lib/db';
import { getIndexableFactLanguages } from '@/lib/factMultilingual';
import { BRAND_OG_IMAGE } from '@/lib/homeMetadata';
import {
  getDirectionForLocale,
  normalizeAppLocale,
  type AppLocale,
} from '@/lib/locale';
import './globals.css';

export const metadata: Metadata = {
  metadataBase: new URL('https://scrolly.live'),
  title: 'Scrolly — Kaydır, Öğren, Şaşır | Mikro Öğrenme & Quiz',
  description:
    'Uzay, doğa, insan vücudu, tarih, bilim ve B1–C2 İngilizce kelime kartlarını kaydır; Hızlı Tahmin, 5 soruluk Quiz ve Scrolla 1v1 düellosunda yarış!',
  applicationName: 'Scrolly',
  appleWebApp: {
    capable: true,
    statusBarStyle: 'black-translucent',
    title: 'Scrolly',
  },
  icons: {
    icon: [
      { url: '/favicon.ico?v=20261119', sizes: '48x48', type: 'image/x-icon' },
      { url: '/icon.svg?v=20261119', type: 'image/svg+xml' },
      { url: '/icon-192.png?v=20261119', sizes: '192x192', type: 'image/png' },
      { url: '/icon-512.png?v=20261119', sizes: '512x512', type: 'image/png' },
    ],
    shortcut: ['/favicon.ico?v=20261119'],
    apple: [{ url: '/apple-touch-icon.png?v=20261119', sizes: '180x180', type: 'image/png' }],
    other: [{ rel: 'mask-icon', url: '/icons/mask-icon.svg?v=20261119', color: '#4F46E5' }],
  },
  openGraph: {
    title: 'Scrolly — Kaydır, Öğren, Şaşır | Mikro Öğrenme & Quiz',
    siteName: 'Scrolly',
    url: 'https://scrolly.live',
    description:
      'Discover verified science, space, nature, history, and human body facts in Turkish & English, play instant quizzes, and compete in Scrolla 1v1 duels.',
    type: 'website',
    images: [BRAND_OG_IMAGE],
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Scrolly — Kaydır, Öğren, Şaşır | Mikro Öğrenme & Quiz',
    description:
      'Uzay, doğa, insan vücudu, tarih, bilim ve B1–C2 İngilizce kelime kartlarını kaydır; Hızlı Tahmin, 5 soruluk Quiz ve Scrolla 1v1 düellosunda yarış!',
    images: [BRAND_OG_IMAGE.url],
  },
  other: {
    'google-adsense-account': 'ca-pub-1368005726792126',
  },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#F8FAFC' },
    { media: '(prefers-color-scheme: dark)', color: '#090D16' },
  ],
};

function buildRootSchemaJsonLd(inLanguage: AppLocale[]) {
  const activeLanguages: AppLocale[] =
    inLanguage.length > 0 ? inLanguage : ['tr', 'en'];
  return {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'WebSite',
        '@id': 'https://scrolly.live/#website',
        name: 'Scrolly',
        alternateName: 'scrolly.live',
        url: 'https://scrolly.live',
        description:
          `Scrolly (https://scrolly.live) is a free multilingual (${activeLanguages.length} active fact languages) reels-style micro-learning platform featuring verified science fact cards, Quick Guess challenges, Language Lab 2.0, quizzes, and Scrolla 1v1 duels.`,
        inLanguage: activeLanguages,
        potentialAction: {
          '@type': 'SearchAction',
          target: {
            '@type': 'EntryPoint',
            urlTemplate: 'https://scrolly.live/?q={search_term_string}',
          },
          'query-input': 'required name=search_term_string',
        },
        publisher: {
          '@id': 'https://scrolly.live/#organization',
        },
      },
      {
        '@type': 'Organization',
        '@id': 'https://scrolly.live/#organization',
        name: 'Scrolly',
        url: 'https://scrolly.live',
        email: 'contact@scrolly.live',
        publishingPrinciples: 'https://scrolly.live/about',
        sameAs: ['https://scrolly.live/about', 'https://scrolly.live/llms.txt'],
        logo: {
          '@type': 'ImageObject',
          url: 'https://scrolly.live/icon-512.png?v=20261119',
          width: 512,
          height: 512,
        },
        contactPoint: {
          '@type': 'ContactPoint',
          email: 'contact@scrolly.live',
          contactType: 'customer support',
          availableLanguage: ['English', 'Turkish'],
        },
      },
      {
        '@type': 'WebApplication',
        '@id': 'https://scrolly.live/#webapp',
        name: 'Scrolly',
        url: 'https://scrolly.live',
        applicationCategory: 'EducationalApplication',
        operatingSystem: 'Any',
        browserRequirements: 'Requires JavaScript, HTML5',
        inLanguage: activeLanguages,
        isAccessibleForFree: true,
        offers: {
          '@type': 'Offer',
          price: '0',
          priceCurrency: 'USD',
        },
        description:
          'Multilingual reels-style micro-learning platform with verified scientific facts, Quick Guess estimation challenges, B1–C2 Word Lab, Daily/Memory Quizzes, and Scrolla 1v1 knowledge duels.',
        featureList: [
          'Verified Multilingual Fact Cards',
          'Quick Guess Interactive Sliders & Daily Shared Guess',
          'Word Lab B1–C2 English Vocabulary Cards',
          'Daily Sprint, Weekly Marathon & Memory Quizzes',
          'Async Quiz Challenges (/challenge/[code])',
          'Scrolla 1v1 Live Multiplayer Knowledge Arena',
          'Private Friend & Class Mini Leagues',
          'Offline-Ready Progressive Web App (PWA)',
        ],
        publisher: {
          '@id': 'https://scrolly.live/#organization',
        },
      },
    ],
  };
}

async function documentLang(): Promise<AppLocale> {
  const headerList = await headers();
  const requested =
    headerList.get('x-scrolly-lang') || headerList.get('x-middleware-request-x-scrolly-lang');
  return normalizeAppLocale(requested) ?? 'tr';
}

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const [lang, allFacts] = await Promise.all([documentLang(), getAllFactsServer()]);
  const dir = getDirectionForLocale(lang);
  const activeFactLangs = getIndexableFactLanguages(allFacts);
  const rootSchemaJsonLd = buildRootSchemaJsonLd(activeFactLangs);
  return (
    <RootHtmlShell lang={lang} dir={dir} jsonLd={rootSchemaJsonLd}>
      <DocScrollFrame>{children}</DocScrollFrame>
    </RootHtmlShell>
  );
}
