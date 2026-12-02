import type { Metadata } from 'next';
import { notFound, permanentRedirect } from 'next/navigation';
import FactDetailPageContent, { buildFactMetadata } from '@/components/FactDetailPageContent';
import { getAllFactsServer } from '@/lib/db';
import { hasFactTranslatedContent } from '@/lib/factMultilingual';
import { indexableFactSlug } from '@/lib/indexableFacts';
import { ENABLED_LANG_CODES, isEnabledLanguage } from '@/lib/languages';

export const revalidate = 3600;

interface MultilingualFactPageProps {
  params: Promise<{ lang: string; slug: string }>;
}

export async function generateStaticParams() {
  const allFacts = await getAllFactsServer();
  const paramsList: Array<{ lang: string; slug: string }> = [];

  for (const fact of allFacts) {
    const primarySlug = indexableFactSlug(fact);
    if (!primarySlug) continue;
    for (const code of ENABLED_LANG_CODES) {
      if (code === 'tr' || code === 'en') continue;
      if (hasFactTranslatedContent(fact, code)) {
        paramsList.push({ lang: code, slug: primarySlug });
      }
    }
  }

  return paramsList;
}

export async function generateMetadata({
  params,
}: MultilingualFactPageProps): Promise<Metadata> {
  const { lang: rawLang, slug } = await params;
  const cleanLang = rawLang.trim().toLowerCase();
  if (!isEnabledLanguage(cleanLang)) {
    return {
      title: 'Fact Not Found | Scrolly',
      robots: { index: false, follow: false },
    };
  }
  return buildFactMetadata(slug, cleanLang);
}

export default async function MultilingualFactPage({
  params,
}: MultilingualFactPageProps) {
  const { lang: rawLang, slug } = await params;
  const cleanLang = rawLang.trim().toLowerCase();
  if (!isEnabledLanguage(cleanLang)) {
    notFound();
  }
  if (cleanLang === 'tr') {
    permanentRedirect(`/fact/${encodeURIComponent(slug)}`);
  }
  if (cleanLang === 'en') {
    permanentRedirect(`/en/fact/${encodeURIComponent(slug)}`);
  }

  return <FactDetailPageContent slug={slug} lang={cleanLang} />;
}
