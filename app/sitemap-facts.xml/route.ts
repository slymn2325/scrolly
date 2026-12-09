import { getAllFactsWithTimestampsServer } from '@/lib/db';
import {
  buildFactCanonicalUrlForLang,
  buildThinGuardedFactHreflang,
  hasFactTranslatedContent,
} from '@/lib/factMultilingual';
import { indexableFactSlug } from '@/lib/indexableFacts';
import { ENABLED_LANG_CODES } from '@/lib/languages';
import { buildSitemapXmlResponse, type XmlSitemapUrlEntry } from '@/lib/sitemapXml';
import { getIndexableTurkishFacts } from '@/lib/turkishSeoServer';

export const revalidate = 3600;

export async function GET() {
  const [entries, trFactEntries] = await Promise.all([
    getAllFactsWithTimestampsServer(),
    getIndexableTurkishFacts(),
  ]);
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

  return buildSitemapXmlResponse(urls);
}
