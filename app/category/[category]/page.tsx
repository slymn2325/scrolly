import { notFound, permanentRedirect } from 'next/navigation';
import { categoryRouteSlugToId } from '@/utils/factsData';
import { categoryIdToTurkishSlug, findTurkishCategoryHub } from '@/utils/turkishSeo';

export const dynamic = 'force-dynamic';

interface CategoryPageProps {
  params: Promise<{ category: string }>;
}

export default async function CategoryPage({ params }: CategoryPageProps) {
  const { category } = await params;
  const categoryId = categoryRouteSlugToId(category);
  const matchedHub = findTurkishCategoryHub(category);
  if (!categoryId && !matchedHub) {
    notFound();
  }
  const turkishSlug = matchedHub
    ? matchedHub.hub.slug
    : categoryIdToTurkishSlug(categoryId!);
  permanentRedirect(`/kategori/${encodeURIComponent(turkishSlug)}`);
}
