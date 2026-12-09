import { getAllLearnPageEntries } from '@/lib/learnPages';
import { buildLearnSitemapEntries } from '@/lib/sitemapEntries';
import { buildSitemapXmlResponse } from '@/lib/sitemapXml';

export const revalidate = 3600;

export async function GET() {
  const entries = await getAllLearnPageEntries();
  return buildSitemapXmlResponse(buildLearnSitemapEntries(entries));
}
