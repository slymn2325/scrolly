import { categoryPageCount, latestContentDate } from '@/lib/categoryPages';
import { getAllFactsWithTimestampsServer } from '@/lib/db';
import {
  buildCategoryCanonicalUrlForLang,
  buildThinGuardedCategoryHreflang,
  hasCategoryTranslatedContent,
} from '@/lib/factMultilingual';
import { indexableFactSlug } from '@/lib/indexableFacts';
import { ENABLED_LANG_CODES } from '@/lib/languages';
import { buildSitemapXmlResponse, type XmlSitemapUrlEntry } from '@/lib/sitemapXml';
import { CATEGORY_ROUTE_SLUGS, categoryRouteSlugToId } from '@/utils/factsData';

export const revalidate = 3600;

export async function GET() {
  const entries = await getAllFactsWithTimestampsServer();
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

    const categoryFacts = categoryEntries.map((e) => e.fact);
    const lastModified =
      latestContentDate(categoryEntries.map((entry) => entry.updatedAt)) ??
      new Date('2026-01-01T00:00:00.000Z');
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

  return buildSitemapXmlResponse(urls);
}
