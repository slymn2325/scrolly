import type { MetadataRoute } from 'next';

const AI_AND_SEARCH_BOTS = [
  'Googlebot',
  'AdsBot-Google',
  'AdsBot-Google-Mobile',
  'Mediapartners-Google',
  'Google-Display-Ads-Bot',
  'Bingbot',
  'OAI-SearchBot',
  'ChatGPT-User',
  'GPTBot',
  'PerplexityBot',
  'ClaudeBot',
  'Applebot',
] as const;

const PUBLIC_ALLOW_PATHS = [
  '/',
  '/ads.txt',
  '/en/',
  '/kart/',
  '/kategori/',
  '/kelime/',
  '/hakkimizda',
  '/gizlilik-politikasi',
  '/cerez-politikasi',
  '/kullanim-kosullari',
  '/iletisim',
  '/about',
  '/privacy',
  '/cookies',
  '/terms',
  '/contact',
  '/publishers',
  '/daily',
  '/fact/',
  '/category/',
  '/collections/',
  '/learn/',
  '/llms.txt',
  '/llms-full.txt',
  '/api/public/',
  '/api/og/',
  '/api/facts',
  '/api/vocab',
  '/api/i18n/',
  '/api/indexnow-key',
];

const PRIVATE_DISALLOW_PATHS = [
  '/api/auth/',
  '/api/profile/',
  '/studio/edit/',
  '/api/',
  '/embed/',
  '/duello/',
  '/en/duel/',
  '/challenge/',
];

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      ...AI_AND_SEARCH_BOTS.map((userAgent) => ({
        userAgent,
        allow: PUBLIC_ALLOW_PATHS,
        disallow: PRIVATE_DISALLOW_PATHS,
      })),
      {
        userAgent: '*',
        allow: PUBLIC_ALLOW_PATHS,
        disallow: PRIVATE_DISALLOW_PATHS,
      },
    ],
    sitemap: [
      'https://scrolly.live/sitemap.xml',
      'https://scrolly.live/sitemap-facts.xml',
      'https://scrolly.live/sitemap-learn.xml',
      'https://scrolly.live/sitemap-categories.xml',
      'https://scrolly.live/sitemap-collections.xml',
    ],
  };
}
