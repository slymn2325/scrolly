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
  hasCategoryTranslatedContent,
  hasFactTranslatedContent,
} from '@/lib/factMultilingual';
import { indexableFactSlug } from '@/lib/indexableFacts';
import { ENABLED_LANG_CODES } from '@/lib/languages';
import { getAllLearnPageEntries } from '@/lib/learnPages';
import { CATEGORY_ROUTE_SLUGS, categoryRouteSlugToId } from '@/utils/factsData';

export const revalidate = 3600;

const STATIC_COPY_UPDATED = new Date('2026-11-29T00:00:00.000Z');

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const [entries, learnEntries] = await Promise.all([
    getAllFactsWithTimestampsServer(),
    getAllLearnPageEntries(),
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
      lastModified: STATIC_COPY_UPDATED,
      changeFrequency: 'weekly',
      priority: 0.7,
    },
    {
      url: `${CANONICAL_ORIGIN}/about`,
      lastModified: STATIC_COPY_UPDATED,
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
      lastModified: STATIC_COPY_UPDATED,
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
      lastModified: STATIC_COPY_UPDATED,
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
      lastModified: STATIC_COPY_UPDATED,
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
  ];

  const collectionRoutes: MetadataRoute.Sitemap = THEMATIC_COLLECTIONS.map((collection) => ({
    url: `${CANONICAL_ORIGIN}/collections/${collection.slug}`,
    lastModified: new Date(collection.updatedAt),
    changeFrequency: 'weekly',
    priority: 0.8,
  }));

  const learnRoutes: MetadataRoute.Sitemap = learnEntries.map((entry) => {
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

  const seenFactUrls = new Set<string>();
  const factRoutes: MetadataRoute.Sitemap = [];

  for (const { fact, updatedAt } of entries) {
    const primarySlug = indexableFactSlug(fact);
    if (!primarySlug) continue;
    const languages = buildThinGuardedFactHreflang(fact, primarySlug);
    const alternates = languages ? { languages } : undefined;

    for (const code of ENABLED_LANG_CODES) {
      if (!hasFactTranslatedContent(fact, code)) continue;
      const url = buildFactCanonicalUrlForLang(primarySlug, code);
      if (seenFactUrls.has(url)) continue;
      seenFactUrls.add(url);
      factRoutes.push({
        url,
        lastModified: updatedAt,
        changeFrequency: 'weekly',
        priority: code === 'tr' || code === 'en' ? 0.7 : 0.6,
        ...(alternates ? { alternates } : {}),
      });
    }
  }

  return [
    ...staticRoutes,
    ...collectionRoutes,
    ...categoryRoutes,
    ...factRoutes,
    ...learnRoutes,
  ];
}
