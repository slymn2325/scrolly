import { getAllFactsWithTimestampsServer } from '@/lib/db';
import { buildFactSitemapEntries } from '@/lib/sitemapEntries';
import { buildSitemapXmlResponse } from '@/lib/sitemapXml';
import { getIndexableTurkishFacts } from '@/lib/turkishSeoServer';

export const revalidate = 3600;

export async function GET() {
  const [entries, trFactEntries] = await Promise.all([
    getAllFactsWithTimestampsServer(),
    getIndexableTurkishFacts(),
  ]);
  return buildSitemapXmlResponse(buildFactSitemapEntries(entries, { trFactEntries }));
}
