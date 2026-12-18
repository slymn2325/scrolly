import type { MetadataRoute } from 'next';
import {
  HOMEPAGE_COPY_UPDATED,
  categoryPageCount,
  latestContentDate,
} from '@/lib/categoryPages';
import { THEMATIC_COLLECTIONS } from '@/lib/collections';
import { getAllFactsWithTimestampsServer } from '@/lib/db';
import {
  CANONICAL_ORIGIN,
  buildCategoryCanonicalUrlForLang,
  buildFactCanonicalUrlForLang,
  buildThinGuardedCategoryHreflang,
  buildThinGuardedFactHreflang,
  getIndexableFactLanguages,
  hasCategoryTranslatedContent,
  hasFactTranslatedContent,
} from '@/lib/factMultilingual';
import { buildHomeCanonicalUrl, buildHomeHreflangMap } from '@/lib/homeMetadata';
import { indexableFactSlug } from '@/lib/indexableFacts';
import { ENABLED_LANG_CODES } from '@/lib/languages';
import { getAllLearnPageEntries } from '@/lib/learnPages';
import {
  getAllTurkishWordEntries,
  getIndexableTurkishFacts,
} from '@/lib/turkishSeoServer';
import {
  CATEGORY_ROUTE_SLUGS,
  categoryIdToRouteSlug,
  categoryRouteSlugToId,
} from '@/utils/factsData';
import { TURKISH_CATEGORY_HUBS } from '@/utils/turkishSeo';

export const revalidate = 3600;

const STATIC_COPY_UPDATED = new Date('2026-11-29T00:00:00.000Z');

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
      lastModified: STATIC_COPY_UPDATED,
      changeFrequency: 'weekly',
      priority: 0.7,
    },
    {
      url: `${CANONICAL_ORIGIN}/publishers`,
      lastModified: STATIC_COPY_UPDATED,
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
      lastModified: STATIC_COPY_UPDATED,
      changeFrequency: 'monthly',
      priority: 0.4,
      alternates: {
        languages: {
          tr: `${CANONICAL_ORIGIN}/hakkimizda`,
          en: `${CANONICAL_ORIGIN}/about?lang=en`,
          'x-default': `${CANONICAL_ORIGIN}/hakkimizda`,
        },
      },
    },
    {
      url: `${CANONICAL_ORIGIN}/privacy`,
      lastModified: STATIC_COPY_UPDATED,
      changeFrequency: 'monthly',
      priority: 0.4,
      alternates: {
        languages: {
          tr: `${CANONICAL_ORIGIN}/gizlilik-politikasi`,
          en: `${CANONICAL_ORIGIN}/privacy?lang=en`,
          'x-default': `${CANONICAL_ORIGIN}/gizlilik-politikasi`,
        },
      },
    },
    {
      url: `${CANONICAL_ORIGIN}/terms`,
      lastModified: STATIC_COPY_UPDATED,
      changeFrequency: 'monthly',
      priority: 0.4,
      alternates: {
        languages: {
          tr: `${CANONICAL_ORIGIN}/kullanim-kosullari`,
          en: `${CANONICAL_ORIGIN}/terms?lang=en`,
          'x-default': `${CANONICAL_ORIGIN}/kullanim-kosullari`,
        },
      },
    },
    {
      url: `${CANONICAL_ORIGIN}/cookies`,
      lastModified: STATIC_COPY_UPDATED,
      changeFrequency: 'monthly',
      priority: 0.4,
      alternates: {
        languages: {
          tr: `${CANONICAL_ORIGIN}/cerez-politikasi`,
          en: `${CANONICAL_ORIGIN}/cookies?lang=en`,
          'x-default': `${CANONICAL_ORIGIN}/cerez-politikasi`,
        },
      },
    },
    {
      url: `${CANONICAL_ORIGIN}/contact`,
      lastModified: STATIC_COPY_UPDATED,
      changeFrequency: 'monthly',
      priority: 0.4,
      alternates: {
        languages: {
          tr: `${CANONICAL_ORIGIN}/iletisim`,
          en: `${CANONICAL_ORIGIN}/contact?lang=en`,
          'x-default': `${CANONICAL_ORIGIN}/iletisim`,
        },
      },
    },
    {
      url: `${CANONICAL_ORIGIN}/hakkimizda`,
      lastModified: STATIC_COPY_UPDATED,
      changeFrequency: 'monthly',
      priority: 0.5,
      alternates: {
        languages: {
          tr: `${CANONICAL_ORIGIN}/hakkimizda`,
          en: `${CANONICAL_ORIGIN}/about?lang=en`,
          'x-default': `${CANONICAL_ORIGIN}/hakkimizda`,
        },
      },
    },
    {
      url: `${CANONICAL_ORIGIN}/gizlilik-politikasi`,
      lastModified: STATIC_COPY_UPDATED,
      changeFrequency: 'monthly',
      priority: 0.5,
      alternates: {
        languages: {
          tr: `${CANONICAL_ORIGIN}/gizlilik-politikasi`,
          en: `${CANONICAL_ORIGIN}/privacy?lang=en`,
          'x-default': `${CANONICAL_ORIGIN}/gizlilik-politikasi`,
        },
      },
    },
    {
      url: `${CANONICAL_ORIGIN}/kullanim-kosullari`,
      lastModified: STATIC_COPY_UPDATED,
      changeFrequency: 'monthly',
      priority: 0.5,
      alternates: {
        languages: {
          tr: `${CANONICAL_ORIGIN}/kullanim-kosullari`,
          en: `${CANONICAL_ORIGIN}/terms?lang=en`,
          'x-default': `${CANONICAL_ORIGIN}/kullanim-kosullari`,
        },
      },
    },
    {
      url: `${CANONICAL_ORIGIN}/cerez-politikasi`,
      lastModified: STATIC_COPY_UPDATED,
      changeFrequency: 'monthly',
      priority: 0.5,
      alternates: {
        languages: {
          tr: `${CANONICAL_ORIGIN}/cerez-politikasi`,
          en: `${CANONICAL_ORIGIN}/cookies?lang=en`,
          'x-default': `${CANONICAL_ORIGIN}/cerez-politikasi`,
        },
      },
    },
    {
      url: `${CANONICAL_ORIGIN}/iletisim`,
      lastModified: STATIC_COPY_UPDATED,
      changeFrequency: 'monthly',
      priority: 0.5,
      alternates: {
        languages: {
          tr: `${CANONICAL_ORIGIN}/iletisim`,
          en: `${CANONICAL_ORIGIN}/contact?lang=en`,
          'x-default': `${CANONICAL_ORIGIN}/iletisim`,
        },
      },
    },
  ];

  const collectionRoutes: MetadataRoute.Sitemap = THEMATIC_COLLECTIONS.map((collection) => ({
    url: `${CANONICAL_ORIGIN}/collections/${collection.slug}`,
    lastModified: new Date(collection.updatedAt),
    changeFrequency: 'weekly',
    priority: 0.8,
  }));

  const learnRoutes: MetadataRoute.Sitemap = learnEntries
    .filter((entry) => entry.pair !== 'tr-en')
    .map((entry) => {
      const url = `${CANONICAL_ORIGIN}/learn/${encodeURIComponent(entry.pair)}/${encodeURIComponent(entry.wordSlug)}`;
      return {
        url,
        lastModified: STATIC_COPY_UPDATED,
        changeFrequency: 'weekly',
        priority: entry.isShowcase ? 0.8 : 0.6,
        alternates: {
          languages: {
            [entry.nativeLang]: url,
            'x-default': url,
          },
        },
      };
    });

  const categoryFactsById = new Map<string, typeof entries>();
  const categoryRoutes: MetadataRoute.Sitemap = CATEGORY_ROUTE_SLUGS.flatMap((slug) => {
    const categoryId = categoryRouteSlugToId(slug);
    const seenSlugs = new Set<string>();
    const categoryEntries = entries.filter((entry) => {
      if (entry.fact.category !== categoryId) return false;
      const factSlug = indexableFactSlug(entry.fact);
      if (!factSlug || seenSlugs.has(factSlug)) return false;
      seenSlugs.add(factSlug);
      return true;
    });
    if (categoryId) {
      categoryFactsById.set(categoryId, categoryEntries);
    }
    if (categoryEntries.length === 0) return [];

    const categoryFacts = categoryEntries.map((e) => e.fact);
    const lastModified =
      latestContentDate(categoryEntries.map((entry) => entry.updatedAt)) ??
      new Date('2026-01-01T00:00:00.000Z');
    const pages = categoryPageCount(categoryEntries.length);
    const routes: MetadataRoute.Sitemap = [];

    for (let page = 1; page <= pages; page += 1) {
      const languages = buildThinGuardedCategoryHreflang(categoryFacts, slug, page);
      const alternates = languages ? { languages } : undefined;
      for (const code of ENABLED_LANG_CODES) {
        if (code === 'tr') continue;
        if (!hasCategoryTranslatedContent(categoryFacts, code)) continue;
        routes.push({
          url: buildCategoryCanonicalUrlForLang(slug, code, page),
          lastModified,
          changeFrequency: 'weekly',
          priority: page === 1 ? 0.8 : 0.6,
          ...(alternates ? { alternates } : {}),
        });
      }
    }
    return routes;
  });

  const kartSlugByPrimarySlug = new Map(
    trFactEntries.map((entry) => [entry.primarySlug, entry.kartSlug])
  );

  const seenFactUrls = new Set<string>();
  const factRoutes: MetadataRoute.Sitemap = [];

  for (const { fact, updatedAt } of entries) {
    const primarySlug = indexableFactSlug(fact);
    if (!primarySlug) continue;
    const kartSlug = kartSlugByPrimarySlug.get(primarySlug);
    const languages = buildThinGuardedFactHreflang(fact, primarySlug, kartSlug);
    const alternates = languages ? { languages } : undefined;

    for (const code of ENABLED_LANG_CODES) {
      if (code === 'tr') continue;
      if (!hasFactTranslatedContent(fact, code)) continue;
      const url = buildFactCanonicalUrlForLang(primarySlug, code, kartSlug);
      if (seenFactUrls.has(url)) continue;
      seenFactUrls.add(url);
      factRoutes.push({
        url,
        lastModified: updatedAt,
        changeFrequency: 'weekly',
        priority: code === 'en' ? 0.7 : 0.6,
        ...(alternates ? { alternates } : {}),
      });
    }
  }

  const turkishCategoryRoutes: MetadataRoute.Sitemap = TURKISH_CATEGORY_HUBS.map((hub) => {
    const url = `${CANONICAL_ORIGIN}/kategori/${encodeURIComponent(hub.slug)}`;
    let languages: Record<string, string> = {
      tr: url,
      'x-default': url,
    };
    let lastModified = homeLastModified;
    if (hub.kind === 'topic' && hub.categoryIds.length === 1) {
      const topicCatId = hub.categoryIds[0];
      const topicEntries = categoryFactsById.get(topicCatId) ?? [];
      if (topicEntries.length > 0) {
        lastModified =
          latestContentDate(topicEntries.map((entry) => entry.updatedAt)) ?? homeLastModified;
        const englishSlug = categoryIdToRouteSlug(topicCatId);
        const reciprocal = buildThinGuardedCategoryHreflang(
          topicEntries.map((e) => e.fact),
          englishSlug,
          1
        );
        if (reciprocal) {
          languages = reciprocal;
        }
      }
    }
    return {
      url,
      lastModified,
      changeFrequency: 'weekly',
      priority: hub.kind === 'supergroup' || hub.kind === 'vocabulary' ? 0.85 : 0.8,
      alternates: { languages },
    };
  });

  const turkishKartRoutes: MetadataRoute.Sitemap = trFactEntries.map((entry) => {
    const url = `${CANONICAL_ORIGIN}/kart/${encodeURIComponent(entry.kartSlug)}`;
    const languages = buildThinGuardedFactHreflang(
      entry.fact,
      entry.primarySlug,
      entry.kartSlug
    ) ?? {
      tr: url,
      'x-default': url,
    };
    return {
      url,
      lastModified: entry.updatedAt,
      changeFrequency: 'weekly',
      priority: 0.8,
      alternates: { languages },
    };
  });

  const turkishKelimeRoutes: MetadataRoute.Sitemap = trWordEntries.map((entry) => {
    const url = `${CANONICAL_ORIGIN}/kelime/${encodeURIComponent(entry.slug)}`;
    return {
      url,
      lastModified: STATIC_COPY_UPDATED,
      changeFrequency: 'weekly',
      priority: 0.75,
      alternates: {
        languages: {
          tr: url,
          'x-default': url,
        },
      },
    };
  });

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
