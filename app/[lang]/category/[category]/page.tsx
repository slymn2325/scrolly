import type { Metadata } from 'next';
import { notFound, permanentRedirect } from 'next/navigation';
import MultilingualCategoryArchiveView, {
  buildMultilingualCategoryMetadata,
} from '@/components/MultilingualCategoryArchiveView';
import { parseCategoryPage } from '@/lib/categoryPages';
import { isEnabledLanguage } from '@/lib/languages';
import { categoryRouteSlugToId } from '@/utils/factsData';
import { categoryIdToTurkishSlug, findTurkishCategoryHub } from '@/utils/turkishSeo';

export const dynamic = 'force-dynamic';

interface MultilingualCategoryPageProps {
  params: Promise<{ lang: string; category: string }>;
  searchParams: Promise<{ page?: string | string[] }>;
}

export async function generateMetadata({
  params,
  searchParams,
}: MultilingualCategoryPageProps): Promise<Metadata> {
  const { lang: rawLang, category } = await params;
  const cleanLang = rawLang.trim().toLowerCase();
  if (!isEnabledLanguage(cleanLang)) {
    return {
      title: 'Category Not Found | Scrolly',
      robots: { index: false, follow: false },
    };
  }
  const page = parseCategoryPage((await searchParams).page);
  if (page === null) {
    return { title: 'Category Not Found | Scrolly', robots: { index: false, follow: false } };
  }
  return buildMultilingualCategoryMetadata(category, cleanLang, page);
}

export default async function MultilingualCategoryPage({
  params,
  searchParams,
}: MultilingualCategoryPageProps) {
  const { lang: rawLang, category } = await params;
  const cleanLang = rawLang.trim().toLowerCase();
  if (!isEnabledLanguage(cleanLang)) {
    notFound();
  }
  if (cleanLang === 'tr') {
    const trCategoryId = categoryRouteSlugToId(category);
    const matchedHub = findTurkishCategoryHub(category);
    if (!trCategoryId && !matchedHub) {
      notFound();
    }
    const turkishSlug = matchedHub
      ? matchedHub.hub.slug
      : categoryIdToTurkishSlug(trCategoryId!);
    permanentRedirect(`/kategori/${encodeURIComponent(turkishSlug)}`);
  }
  if (cleanLang === 'en') {
    permanentRedirect(`/en/category/${encodeURIComponent(category)}`);
  }

  const categoryId = categoryRouteSlugToId(category);
  if (!categoryId) {
    notFound();
  }

  const page = parseCategoryPage((await searchParams).page);
  if (page === null) {
    notFound();
  }

  return (
    <MultilingualCategoryArchiveView
      categorySlug={category}
      lang={cleanLang}
      page={page}
    />
  );
}
