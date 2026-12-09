import { buildCollectionSitemapEntries } from '@/lib/sitemapEntries';
import { buildSitemapXmlResponse } from '@/lib/sitemapXml';

export const revalidate = 3600;

export async function GET() {
  return buildSitemapXmlResponse(buildCollectionSitemapEntries());
}
