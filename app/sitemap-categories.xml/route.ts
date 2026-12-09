import {
  HOMEPAGE_COPY_UPDATED,
  categoryPageCount,
  latestContentDate,
} from '@/lib/categoryPages';
import { getAllFactsWithTimestampsServer } from '@/lib/db';
import {
  CANONICAL_ORIGIN,
  buildCategoryCanonicalUrlForLang,
  buildThinGuardedCategoryHreflang,
  hasCategoryTranslatedContent,
} from '@/lib/factMultilingual';
import { indexableFactSlug } from '@/lib/indexableFacts';
import { ENABLED_LANG_CODES } from '@/lib/languages';
import { buildSitemapXmlResponse, type XmlSitemapUrlEntry } from '@/lib/sitemapXml';
import {
  CATEGORY_ROUTE_SLUGS,
  categoryIdToRouteSlug,
  categoryRouteSlugToId,
} from '@/utils/factsData';
import { TURKISH_CATEGORY_HUBS } from '@/utils/turkishSeo';

export const revalidate = 3600;

export async function GET() {
  const entries = await getAllFactsWithTimestampsServer();
  const urls: XmlSitemapUrlEntry[] = [];
  const categoryEntriesById = new Map<string, typeof entries>();

  const defaultLastModified =
    latestContentDate([HOMEPAGE_COPY_UPDATED, ...entries.map((entry) => entry.updatedAt)]) ??
    HOMEPAGE_COPY_UPDATED;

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
    if (categoryId) {
      categoryEntriesById.set(categoryId, categoryEntries);
    }
    if (categoryEntries.length === 0) continue;

    const categoryFacts = categoryEntries.map((e) => e.fact);
    const lastModified =
      latestContentDate(categoryEntries.map((entry) => entry.updatedAt)) ??
      new Date('2026-01-01T00:00:00.000Z');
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

  for (const hub of TURKISH_CATEGORY_HUBS) {
    const url = `${CANONICAL_ORIGIN}/kategori/${encodeURIComponent(hub.slug)}`;
    let alternates: Record<string, string> = {
      tr: url,
      'x-default': url,
    };
    let lastModified = defaultLastModified;
    if (hub.kind === 'topic' && hub.categoryIds.length === 1) {
      const topicCatId = hub.categoryIds[0];
      const topicEntries = categoryEntriesById.get(topicCatId) ?? [];
      if (topicEntries.length > 0) {
        lastModified =
          latestContentDate(topicEntries.map((entry) => entry.updatedAt)) ?? defaultLastModified;
        const englishSlug = categoryIdToRouteSlug(topicCatId);
        const reciprocal = buildThinGuardedCategoryHreflang(
          topicEntries.map((e) => e.fact),
          englishSlug,
          1
        );
        if (reciprocal) {
          alternates = reciprocal;
        }
      }
    }
    urls.push({
      url,
      lastModified,
      changeFrequency: 'weekly',
      priority: hub.kind === 'supergroup' || hub.kind === 'vocabulary' ? 0.85 : 0.8,
      alternates,
    });
  }

  return buildSitemapXmlResponse(urls);
}
