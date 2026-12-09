import { getAllFactsWithTimestampsServer } from '@/lib/db';
import { buildFactSitemapEntries } from '@/lib/sitemapEntries';
import { buildSitemapXmlResponse } from '@/lib/sitemapXml';

export const revalidate = 3600;

export async function GET() {
  const entries = await getAllFactsWithTimestampsServer();
  return buildSitemapXmlResponse(buildFactSitemapEntries(entries));
}
