import { CANONICAL_ORIGIN } from '@/lib/factMultilingual';
import { getAllLearnPageEntries } from '@/lib/learnPages';
import { buildSitemapXmlResponse, type XmlSitemapUrlEntry } from '@/lib/sitemapXml';

export const revalidate = 3600;

const LEARN_UPDATED = new Date('2026-11-29T00:00:00.000Z');

export async function GET() {
  const entries = await getAllLearnPageEntries();
  const urls: XmlSitemapUrlEntry[] = entries.map((entry) => {
    const url = `${CANONICAL_ORIGIN}/learn/${encodeURIComponent(entry.pair)}/${encodeURIComponent(entry.wordSlug)}`;
    return {
      url,
      lastModified: LEARN_UPDATED,
      changeFrequency: 'weekly',
      priority: entry.isShowcase ? 0.8 : 0.6,
      alternates: {
        [entry.nativeLang]: url,
        'x-default': url,
      },
    };
  });

  return buildSitemapXmlResponse(urls);
}
