import type { MetadataRoute } from 'next';
import { categoryPageCount, latestContentDate } from '@/lib/categoryPages';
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
import { CATEGORY_ROUTE_SLUGS, categoryRouteSlugToId } from '@/utils/factsData';

export const SITEMAP_STATIC_UPDATED = new Date('2026-11-29T00:00:00.000Z');

const CATEGORY_LASTMOD_FALLBACK = new Date('2026-01-01T00:00:00.000Z');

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
  return entries.map((entry) => {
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

export function buildCategorySitemapEntries(
  entries: readonly ServerFactEntry[]
): XmlSitemapUrlEntry[] {
  const urls: XmlSitemapUrlEntry[] = [];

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
    if (categoryEntries.length === 0) continue;

    const categoryFacts = categoryEntries.map((entry) => entry.fact);
    const lastModified =
      latestContentDate(categoryEntries.map((entry) => entry.updatedAt)) ??
      CATEGORY_LASTMOD_FALLBACK;
    const pages = categoryPageCount(categoryEntries.length);

    for (let page = 1; page <= pages; page += 1) {
      const alternates = buildThinGuardedCategoryHreflang(categoryFacts, slug, page);
      for (const code of ENABLED_LANG_CODES) {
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

export function buildFactSitemapEntries(
  entries: readonly ServerFactEntry[]
): XmlSitemapUrlEntry[] {
  const seenUrls = new Set<string>();
  const urls: XmlSitemapUrlEntry[] = [];

  for (const { fact, updatedAt } of entries) {
    const primarySlug = indexableFactSlug(fact);
    if (!primarySlug) continue;
    const alternates = buildThinGuardedFactHreflang(fact, primarySlug);

    for (const code of ENABLED_LANG_CODES) {
      if (!hasFactTranslatedContent(fact, code)) continue;
      const url = buildFactCanonicalUrlForLang(primarySlug, code);
      if (seenUrls.has(url)) continue;
      seenUrls.add(url);
      urls.push({
        url,
        lastModified: updatedAt,
        changeFrequency: 'weekly',
        priority: code === 'tr' || code === 'en' ? 0.7 : 0.6,
        ...(alternates ? { alternates } : {}),
      });
    }
  }

  return urls;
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
