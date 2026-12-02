import type { MetadataRoute } from 'next';

const AI_AND_SEARCH_BOTS = [
  'Googlebot',
  'Applebot',
  'OAI-SearchBot',
  'ChatGPT-User',
  'PerplexityBot',
  'ClaudeBot',
  'Bingbot',
] as const;

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      ...AI_AND_SEARCH_BOTS.map((userAgent) => ({
        userAgent,
        allow: ['/', '/api/indexnow-key', '/api/public/', '/api/og/'],
        disallow: '/api/',
      })),
      {
        userAgent: '*',
        allow: ['/', '/api/indexnow-key', '/api/public/', '/api/og/'],
        disallow: '/api/',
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
