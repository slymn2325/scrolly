import type { Metadata } from 'next';
import { notFound, permanentRedirect } from 'next/navigation';
import MultilingualCategoryArchiveView, {
  buildMultilingualCategoryMetadata,
} from '@/components/MultilingualCategoryArchiveView';
import { parseCategoryPage } from '@/lib/categoryPages';
import { getAllFactsServer } from '@/lib/db';
import { hasCategoryTranslatedContent } from '@/lib/factMultilingual';
import { ENABLED_LANG_CODES, isEnabledLanguage } from '@/lib/languages';
import {
  CATEGORY_ROUTE_SLUGS,
  categoryRouteSlugToId,
  isRetiredDuplicateFact,
} from '@/utils/factsData';

export const revalidate = 3600;

interface MultilingualCategoryPageProps {
  params: Promise<{ lang: string; category: string }>;
  searchParams: Promise<{ page?: string | string[] }>;
}

export async function generateStaticParams() {
  const allFacts = await getAllFactsServer();
  const paramsList: Array<{ lang: string; category: string }> = [];

  for (const slug of CATEGORY_ROUTE_SLUGS) {
    const categoryId = categoryRouteSlugToId(slug);
    if (!categoryId) continue;
    const categoryFacts = allFacts.filter(
      (fact) => fact.category === categoryId && !isRetiredDuplicateFact(fact)
    );
    for (const code of ENABLED_LANG_CODES) {
      if (code === 'tr' || code === 'en') continue;
      if (hasCategoryTranslatedContent(categoryFacts, code)) {
        paramsList.push({ lang: code, category: slug });
      }
    }
  }

  return paramsList;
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
    return { title: 'Category Not Found | Scrolly' };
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
    permanentRedirect(`/category/${encodeURIComponent(category)}`);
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
