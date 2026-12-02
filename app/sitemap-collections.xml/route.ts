import { THEMATIC_COLLECTIONS } from '@/lib/collections';
import { CANONICAL_ORIGIN } from '@/lib/factMultilingual';
import { buildSitemapXmlResponse, type XmlSitemapUrlEntry } from '@/lib/sitemapXml';

export const revalidate = 3600;

export async function GET() {
  const urls: XmlSitemapUrlEntry[] = THEMATIC_COLLECTIONS.map((collection) => ({
    url: `${CANONICAL_ORIGIN}/collections/${collection.slug}`,
    lastModified: new Date(collection.updatedAt),
    changeFrequency: 'weekly',
    priority: 0.8,
    alternates: {
      tr: `${CANONICAL_ORIGIN}/collections/${collection.slug}?lang=tr`,
      en: `${CANONICAL_ORIGIN}/collections/${collection.slug}?lang=en`,
      'x-default': `${CANONICAL_ORIGIN}/collections/${collection.slug}`,
    },
  }));

  return buildSitemapXmlResponse(urls);
}
