import { CANONICAL_ORIGIN } from '@/lib/factMultilingual';
import { getAllLearnPageEntries } from '@/lib/learnPages';
import { buildSitemapXmlResponse, type XmlSitemapUrlEntry } from '@/lib/sitemapXml';
import { getAllTurkishWordEntries } from '@/lib/turkishSeoServer';

export const revalidate = 3600;

const LEARN_UPDATED = new Date('2026-11-29T00:00:00.000Z');

export async function GET() {
  const [entries, trWordEntries] = await Promise.all([
    getAllLearnPageEntries(),
    getAllTurkishWordEntries(),
  ]);

  const kelimeUrls: XmlSitemapUrlEntry[] = trWordEntries.map((entry) => {
    const url = `${CANONICAL_ORIGIN}/kelime/${encodeURIComponent(entry.slug)}`;
    return {
      url,
      lastModified: LEARN_UPDATED,
      changeFrequency: 'weekly',
      priority: 0.75,
      alternates: {
        tr: url,
        'x-default': url,
      },
    };
  });

  const learnUrls: XmlSitemapUrlEntry[] = entries
    .filter((entry) => entry.pair !== 'tr-en')
    .map((entry) => {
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

  return buildSitemapXmlResponse([...kelimeUrls, ...learnUrls]);
}
