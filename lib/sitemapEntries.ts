import type { MetadataRoute } from 'next';
import {
  HOMEPAGE_COPY_UPDATED,
  categoryPageCount,
  latestContentDate,
} from '@/lib/categoryPages';
import { THEMATIC_COLLECTIONS, type ThematicCollectionMeta } from '@/lib/collections';
import type { ServerFactEntry } from '@/lib/db';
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
import type { LearnPageEntry } from '@/lib/learnPages';
import type { XmlSitemapUrlEntry } from '@/lib/sitemapXml';
import type {
  IndexableTurkishFactEntry,
  IndexableTurkishWordEntry,
} from '@/lib/turkishSeoServer';
import {
  CATEGORY_ROUTE_SLUGS,
  categoryIdToRouteSlug,
  categoryRouteSlugToId,
} from '@/utils/factsData';
import { TURKISH_CATEGORY_HUBS } from '@/utils/turkishSeo';

export const SITEMAP_STATIC_UPDATED = new Date('2026-11-29T00:00:00.000Z');

const CATEGORY_LASTMOD_FALLBACK = new Date('2026-01-01T00:00:00.000Z');

export interface BuildFactSitemapOptions {
  trFactEntries?: readonly Pick<IndexableTurkishFactEntry, 'primarySlug' | 'kartSlug'>[];
  includeTurkish?: boolean;
}

function groupIndexableCategoryEntries(
  entries: readonly ServerFactEntry[]
): Map<string, ServerFactEntry[]> {
  const bySlug = new Map<string, ServerFactEntry[]>();

  for (const slug of CATEGORY_ROUTE_SLUGS) {
    const categoryId = categoryRouteSlugToId(slug);
    const seenSlugs = new Set<string>();
    const categoryEntries = entries.filter((entry) => {
      if (entry.fact.category !== categoryId) return false;
      const factSlug = indexableFactSlug(entry.fact);
      if (!factSlug || seenSlugs.has(factSlug)) return false;
      seenSlugs.add(factSlug);
      return true;
    });
    bySlug.set(slug, categoryEntries);
  }

  return bySlug;
}

export function buildCollectionSitemapEntries(
  collections: readonly Pick<ThematicCollectionMeta, 'slug' | 'updatedAt'>[] = THEMATIC_COLLECTIONS
): XmlSitemapUrlEntry[] {
  return collections.map((collection) => ({
    url: `${CANONICAL_ORIGIN}/collections/${collection.slug}`,
    lastModified: new Date(collection.updatedAt),
    changeFrequency: 'weekly',
    priority: 0.8,
    alternates: {
      tr: `${CANONICAL_ORIGIN}/collections/${collection.slug}?lang=tr`,
      en: `${CANONICAL_ORIGIN}/collections/${collection.slug}?lang=en`,
      'x-default': `${CANONICAL_ORIGIN}/collections/${collection.slug}`,
    },
  }));
}

export function buildLearnSitemapEntries(
  entries: readonly Pick<LearnPageEntry, 'pair' | 'wordSlug' | 'nativeLang' | 'isShowcase'>[]
): XmlSitemapUrlEntry[] {
  return entries
    .filter((entry) => entry.pair !== 'tr-en')
    .map((entry) => {
      const url = `${CANONICAL_ORIGIN}/learn/${encodeURIComponent(entry.pair)}/${encodeURIComponent(entry.wordSlug)}`;
      return {
        url,
        lastModified: SITEMAP_STATIC_UPDATED,
        changeFrequency: 'weekly',
        priority: entry.isShowcase ? 0.8 : 0.6,
        alternates: {
          [entry.nativeLang]: url,
          'x-default': url,
        },
      };
    });
}

export function buildTurkishKelimeSitemapEntries(
  trWordEntries: readonly Pick<IndexableTurkishWordEntry, 'slug'>[]
): XmlSitemapUrlEntry[] {
  return trWordEntries.map((entry) => {
    const url = `${CANONICAL_ORIGIN}/kelime/${encodeURIComponent(entry.slug)}`;
    return {
      url,
      lastModified: SITEMAP_STATIC_UPDATED,
      changeFrequency: 'weekly',
      priority: 0.75,
      alternates: {
        tr: url,
        'x-default': url,
      },
    };
  });
}

export function buildCategorySitemapEntries(
  entries: readonly ServerFactEntry[]
): XmlSitemapUrlEntry[] {
  const urls: XmlSitemapUrlEntry[] = [];
  const entriesBySlug = groupIndexableCategoryEntries(entries);

  for (const slug of CATEGORY_ROUTE_SLUGS) {
    const categoryEntries = entriesBySlug.get(slug) ?? [];
    if (categoryEntries.length === 0) continue;

    const categoryFacts = categoryEntries.map((entry) => entry.fact);
    const lastModified =
      latestContentDate(categoryEntries.map((entry) => entry.updatedAt)) ??
      CATEGORY_LASTMOD_FALLBACK;
    const pages = categoryPageCount(categoryEntries.length);

    for (let page = 1; page <= pages; page += 1) {
      const alternates = buildThinGuardedCategoryHreflang(categoryFacts, slug, page);
      for (const code of ENABLED_LANG_CODES) {
        if (code === 'tr') continue;
        if (!hasCategoryTranslatedContent(categoryFacts, code)) continue;
        urls.push({
          url: buildCategoryCanonicalUrlForLang(slug, code, page),
          lastModified,
          changeFrequency: 'weekly',
          priority: page === 1 ? 0.8 : 0.6,
          ...(alternates ? { alternates } : {}),
        });
      }
    }
  }

  return urls;
}

export function buildTurkishCategorySitemapEntries(
  entries: readonly ServerFactEntry[],
  defaultLastModified?: Date
): XmlSitemapUrlEntry[] {
  const fallbackLastModified =
    defaultLastModified ??
    latestContentDate([HOMEPAGE_COPY_UPDATED, ...entries.map((entry) => entry.updatedAt)]) ??
    HOMEPAGE_COPY_UPDATED;

  const entriesBySlug = groupIndexableCategoryEntries(entries);
  const categoryEntriesById = new Map<string, ServerFactEntry[]>();
  for (const slug of CATEGORY_ROUTE_SLUGS) {
    const categoryId = categoryRouteSlugToId(slug);
    if (categoryId) {
      categoryEntriesById.set(categoryId, entriesBySlug.get(slug) ?? []);
    }
  }

  return TURKISH_CATEGORY_HUBS.map((hub) => {
    const url = `${CANONICAL_ORIGIN}/kategori/${encodeURIComponent(hub.slug)}`;
    let alternates: Record<string, string> = {
      tr: url,
      'x-default': url,
    };
    let lastModified = fallbackLastModified;

    if (hub.kind === 'topic' && hub.categoryIds.length === 1) {
      const topicCatId = hub.categoryIds[0];
      const topicEntries = categoryEntriesById.get(topicCatId) ?? [];
      if (topicEntries.length > 0) {
        lastModified =
          latestContentDate(topicEntries.map((entry) => entry.updatedAt)) ?? fallbackLastModified;
        const englishSlug = categoryIdToRouteSlug(topicCatId);
        const reciprocal = buildThinGuardedCategoryHreflang(
          topicEntries.map((entry) => entry.fact),
          englishSlug,
          1
        );
        if (reciprocal) {
          alternates = reciprocal;
        }
      }
    }

    return {
      url,
      lastModified,
      changeFrequency: 'weekly',
      priority: hub.kind === 'supergroup' || hub.kind === 'vocabulary' ? 0.85 : 0.8,
      alternates,
    };
  });
}

export function buildFactSitemapEntries(
  entries: readonly ServerFactEntry[],
  options: BuildFactSitemapOptions = {}
): XmlSitemapUrlEntry[] {
  const { trFactEntries = [], includeTurkish = true } = options;
  const kartSlugByPrimarySlug = new Map(
    trFactEntries.map((entry) => [entry.primarySlug, entry.kartSlug])
  );
  const seenUrls = new Set<string>();
  const urls: XmlSitemapUrlEntry[] = [];

  for (const { fact, updatedAt } of entries) {
    const primarySlug = indexableFactSlug(fact);
    if (!primarySlug) continue;
    const kartSlug = kartSlugByPrimarySlug.get(primarySlug);
    const alternates = buildThinGuardedFactHreflang(fact, primarySlug, kartSlug);

    for (const code of ENABLED_LANG_CODES) {
      if (!includeTurkish && code === 'tr') continue;
      if (!hasFactTranslatedContent(fact, code)) continue;
      const url = buildFactCanonicalUrlForLang(primarySlug, code, kartSlug);
      if (seenUrls.has(url)) continue;
      seenUrls.add(url);
      urls.push({
        url,
        lastModified: updatedAt,
        changeFrequency: 'weekly',
        priority: code === 'tr' ? 0.8 : code === 'en' ? 0.7 : 0.6,
        ...(alternates ? { alternates } : {}),
      });
    }
  }

  return urls;
}

export function buildTurkishKartSitemapEntries(
  trFactEntries: readonly IndexableTurkishFactEntry[]
): XmlSitemapUrlEntry[] {
  return trFactEntries.map((entry) => {
    const url = `${CANONICAL_ORIGIN}/kart/${encodeURIComponent(entry.kartSlug)}`;
    const alternates = buildThinGuardedFactHreflang(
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
      alternates,
    };
  });
}

export function toNextSitemapEntries(
  entries: readonly XmlSitemapUrlEntry[]
): MetadataRoute.Sitemap {
  return entries.map(({ alternates, ...entry }) => ({
    ...entry,
    ...(alternates && Object.keys(alternates).length > 0
      ? { alternates: { languages: alternates } }
      : {}),
  }));
}
