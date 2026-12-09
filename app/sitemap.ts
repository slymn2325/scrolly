import type { MetadataRoute } from 'next';
import { HOMEPAGE_COPY_UPDATED, latestContentDate } from '@/lib/categoryPages';
import { getAllFactsWithTimestampsServer } from '@/lib/db';
import { CANONICAL_ORIGIN, getIndexableFactLanguages } from '@/lib/factMultilingual';
import { buildHomeCanonicalUrl, buildHomeHreflangMap } from '@/lib/homeMetadata';
import { getAllLearnPageEntries } from '@/lib/learnPages';
import {
  SITEMAP_STATIC_UPDATED,
  buildCategorySitemapEntries,
  buildCollectionSitemapEntries,
  buildFactSitemapEntries,
  buildLearnSitemapEntries,
  buildTurkishCategorySitemapEntries,
  buildTurkishKartSitemapEntries,
  buildTurkishKelimeSitemapEntries,
  toNextSitemapEntries,
} from '@/lib/sitemapEntries';
import {
  getAllTurkishWordEntries,
  getIndexableTurkishFacts,
} from '@/lib/turkishSeoServer';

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
  const activeHomeLangs = getIndexableFactLanguages(entries.map((entry) => entry.fact));
  const homeLanguages = buildHomeHreflangMap(activeHomeLangs);

  const localeHubRoutes: MetadataRoute.Sitemap = activeHomeLangs.map((code) => ({
    url: buildHomeCanonicalUrl(code),
    lastModified: homeLastModified,
    changeFrequency: 'daily',
    priority: code === 'tr' || code === 'en' ? 1.0 : 0.9,
    alternates: { languages: homeLanguages },
  }));

  const staticRoutes: MetadataRoute.Sitemap = [
    ...localeHubRoutes,
    {
      url: `${CANONICAL_ORIGIN}/studio`,
      lastModified: SITEMAP_STATIC_UPDATED,
      changeFrequency: 'weekly',
      priority: 0.7,
    },
    {
      url: `${CANONICAL_ORIGIN}/publishers`,
      lastModified: SITEMAP_STATIC_UPDATED,
      changeFrequency: 'monthly',
      priority: 0.6,
      alternates: {
        languages: {
          tr: `${CANONICAL_ORIGIN}/publishers?lang=tr`,
          en: `${CANONICAL_ORIGIN}/publishers?lang=en`,
          'x-default': `${CANONICAL_ORIGIN}/publishers`,
        },
      },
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
  const factRoutes = toNextSitemapEntries(
    buildFactSitemapEntries(entries, { trFactEntries, includeTurkish: false })
  );
  const turkishCategoryRoutes = toNextSitemapEntries(
    buildTurkishCategorySitemapEntries(entries, homeLastModified)
  );
  const turkishKartRoutes = toNextSitemapEntries(buildTurkishKartSitemapEntries(trFactEntries));
  const turkishKelimeRoutes = toNextSitemapEntries(buildTurkishKelimeSitemapEntries(trWordEntries));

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
