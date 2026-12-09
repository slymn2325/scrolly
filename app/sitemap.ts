import type { MetadataRoute } from 'next';
import { HOMEPAGE_COPY_UPDATED, latestContentDate } from '@/lib/categoryPages';
import { getAllFactsWithTimestampsServer } from '@/lib/db';
import { CANONICAL_ORIGIN } from '@/lib/factMultilingual';
import { getAllLearnPageEntries } from '@/lib/learnPages';
import {
  SITEMAP_STATIC_UPDATED,
  buildCategorySitemapEntries,
  buildCollectionSitemapEntries,
  buildFactSitemapEntries,
  buildLearnSitemapEntries,
  toNextSitemapEntries,
} from '@/lib/sitemapEntries';
import {
  getAllTurkishWordEntries,
  getIndexableTurkishFacts,
} from '@/lib/turkishSeoServer';
import { TURKISH_CATEGORY_HUBS } from '@/utils/turkishSeo';

export const revalidate = 3600;

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const [entries, learnEntries, trFactEntries, trWordEntries] = await Promise.all([
    getAllFactsWithTimestampsServer(),
    getAllLearnPageEntries(),
    getIndexableTurkishFacts(),
    getAllTurkishWordEntries(),
  ]);

  const homeLastModified =
    latestContentDate([
      HOMEPAGE_COPY_UPDATED,
      ...entries.map((entry) => entry.updatedAt),
    ]) ?? HOMEPAGE_COPY_UPDATED;
  const homeLanguages = {
    tr: CANONICAL_ORIGIN,
    en: `${CANONICAL_ORIGIN}/en`,
    'x-default': CANONICAL_ORIGIN,
  };

  const staticRoutes: MetadataRoute.Sitemap = [
    {
      url: CANONICAL_ORIGIN,
      lastModified: homeLastModified,
      changeFrequency: 'daily',
      priority: 1.0,
      alternates: { languages: homeLanguages },
    },
    {
      url: `${CANONICAL_ORIGIN}/en`,
      lastModified: homeLastModified,
      changeFrequency: 'daily',
      priority: 1.0,
      alternates: { languages: homeLanguages },
    },
    {
      url: `${CANONICAL_ORIGIN}/studio`,
      lastModified: SITEMAP_STATIC_UPDATED,
      changeFrequency: 'weekly',
      priority: 0.7,
    },
    {
      url: `${CANONICAL_ORIGIN}/about`,
      lastModified: SITEMAP_STATIC_UPDATED,
      changeFrequency: 'monthly',
      priority: 0.4,
      alternates: {
        languages: {
          tr: `${CANONICAL_ORIGIN}/about?lang=tr`,
          en: `${CANONICAL_ORIGIN}/about?lang=en`,
          'x-default': `${CANONICAL_ORIGIN}/about`,
        },
      },
    },
    {
      url: `${CANONICAL_ORIGIN}/privacy`,
      lastModified: SITEMAP_STATIC_UPDATED,
      changeFrequency: 'monthly',
      priority: 0.4,
      alternates: {
        languages: {
          tr: `${CANONICAL_ORIGIN}/privacy?lang=tr`,
          en: `${CANONICAL_ORIGIN}/privacy?lang=en`,
          'x-default': `${CANONICAL_ORIGIN}/privacy`,
        },
      },
    },
    {
      url: `${CANONICAL_ORIGIN}/terms`,
      lastModified: SITEMAP_STATIC_UPDATED,
      changeFrequency: 'monthly',
      priority: 0.4,
      alternates: {
        languages: {
          tr: `${CANONICAL_ORIGIN}/terms?lang=tr`,
          en: `${CANONICAL_ORIGIN}/terms?lang=en`,
          'x-default': `${CANONICAL_ORIGIN}/terms`,
        },
      },
    },
    {
      url: `${CANONICAL_ORIGIN}/contact`,
      lastModified: SITEMAP_STATIC_UPDATED,
      changeFrequency: 'monthly',
      priority: 0.4,
      alternates: {
        languages: {
          tr: `${CANONICAL_ORIGIN}/contact?lang=tr`,
          en: `${CANONICAL_ORIGIN}/contact?lang=en`,
          'x-default': `${CANONICAL_ORIGIN}/contact`,
        },
      },
    },
    {
      url: `${CANONICAL_ORIGIN}/hakkimizda`,
      lastModified: SITEMAP_STATIC_UPDATED,
      changeFrequency: 'monthly',
      priority: 0.5,
    },
    {
      url: `${CANONICAL_ORIGIN}/gizlilik-politikasi`,
      lastModified: SITEMAP_STATIC_UPDATED,
      changeFrequency: 'monthly',
      priority: 0.5,
    },
    {
      url: `${CANONICAL_ORIGIN}/kullanim-kosullari`,
      lastModified: SITEMAP_STATIC_UPDATED,
      changeFrequency: 'monthly',
      priority: 0.5,
    },
    {
      url: `${CANONICAL_ORIGIN}/iletisim`,
      lastModified: SITEMAP_STATIC_UPDATED,
      changeFrequency: 'monthly',
      priority: 0.5,
    },
  ];

  const collectionRoutes = toNextSitemapEntries(buildCollectionSitemapEntries());
  const learnRoutes = toNextSitemapEntries(buildLearnSitemapEntries(learnEntries));
  const categoryRoutes = toNextSitemapEntries(buildCategorySitemapEntries(entries));
  const factRoutes = toNextSitemapEntries(buildFactSitemapEntries(entries));

  const turkishCategoryRoutes: MetadataRoute.Sitemap = TURKISH_CATEGORY_HUBS.map((hub) => ({
    url: `${CANONICAL_ORIGIN}/kategori/${encodeURIComponent(hub.slug)}`,
    lastModified: homeLastModified,
    changeFrequency: 'weekly',
    priority: hub.kind === 'supergroup' || hub.kind === 'vocabulary' ? 0.85 : 0.8,
  }));

  const turkishKartRoutes: MetadataRoute.Sitemap = trFactEntries.map((entry) => ({
    url: `${CANONICAL_ORIGIN}/kart/${encodeURIComponent(entry.kartSlug)}`,
    lastModified: entry.updatedAt,
    changeFrequency: 'weekly',
    priority: 0.8,
  }));

  const turkishKelimeRoutes: MetadataRoute.Sitemap = trWordEntries.map((entry) => ({
    url: `${CANONICAL_ORIGIN}/kelime/${encodeURIComponent(entry.slug)}`,
    lastModified: SITEMAP_STATIC_UPDATED,
    changeFrequency: 'weekly',
    priority: 0.75,
  }));

  return [
    ...staticRoutes,
    ...turkishCategoryRoutes,
    ...turkishKartRoutes,
    ...turkishKelimeRoutes,
    ...collectionRoutes,
    ...categoryRoutes,
    ...factRoutes,
    ...learnRoutes,
  ];
}
