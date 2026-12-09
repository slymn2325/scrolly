import { getAllLearnPageEntries } from '@/lib/learnPages';
import {
  buildLearnSitemapEntries,
  buildTurkishKelimeSitemapEntries,
} from '@/lib/sitemapEntries';
import { buildSitemapXmlResponse } from '@/lib/sitemapXml';
import { getAllTurkishWordEntries } from '@/lib/turkishSeoServer';

export const revalidate = 3600;

export async function GET() {
  const [entries, trWordEntries] = await Promise.all([
    getAllLearnPageEntries(),
    getAllTurkishWordEntries(),
  ]);
  return buildSitemapXmlResponse([
    ...buildTurkishKelimeSitemapEntries(trWordEntries),
    ...buildLearnSitemapEntries(entries),
  ]);
}
