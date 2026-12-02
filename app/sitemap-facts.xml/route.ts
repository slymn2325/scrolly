import { getAllFactsWithTimestampsServer } from '@/lib/db';
import {
  buildFactCanonicalUrlForLang,
  buildThinGuardedFactHreflang,
  hasFactTranslatedContent,
} from '@/lib/factMultilingual';
import { indexableFactSlug } from '@/lib/indexableFacts';
import { ENABLED_LANG_CODES } from '@/lib/languages';
import { buildSitemapXmlResponse, type XmlSitemapUrlEntry } from '@/lib/sitemapXml';

export const revalidate = 3600;

export async function GET() {
  const entries = await getAllFactsWithTimestampsServer();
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

  return buildSitemapXmlResponse(urls);
}
