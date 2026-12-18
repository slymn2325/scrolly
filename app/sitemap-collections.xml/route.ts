import { THEMATIC_COLLECTIONS } from '@/lib/collections';
import { CANONICAL_ORIGIN } from '@/lib/factMultilingual';
import { buildSitemapXmlResponse, type XmlSitemapUrlEntry } from '@/lib/sitemapXml';

export const revalidate = 3600;

export async function GET() {
  const urls: XmlSitemapUrlEntry[] = THEMATIC_COLLECTIONS.flatMap((collection) => {
    const trUrl = `${CANONICAL_ORIGIN}/collections/${collection.slug}`;
    const enUrl = `${trUrl}?lang=en`;
    const alternates = {
      tr: trUrl,
      en: enUrl,
      'x-default': trUrl,
    };
    return [
      {
        url: trUrl,
        lastModified: new Date(collection.updatedAt),
        changeFrequency: 'weekly' as const,
        priority: 0.8,
        alternates,
      },
      {
        url: enUrl,
        lastModified: new Date(collection.updatedAt),
        changeFrequency: 'weekly' as const,
        priority: 0.8,
        alternates,
      },
    ];
  });

  return buildSitemapXmlResponse(urls);
}
