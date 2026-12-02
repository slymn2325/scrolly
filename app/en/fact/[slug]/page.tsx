import type { Metadata } from 'next';
import FactDetailPageContent, { buildFactMetadata } from '@/components/FactDetailPageContent';
import { getAllFactsServer } from '@/lib/db';
import { indexableFactSlug } from '@/lib/indexableFacts';
import { factHasLocale } from '@/utils/factsData';

export const revalidate = 3600;

interface PageProps {
  params: Promise<{ slug: string }>;
}

export async function generateStaticParams() {
  const allFacts = await getAllFactsServer();
  const seen = new Set<string>();
  const paramsList: Array<{ slug: string }> = [];
  for (const fact of allFacts) {
    const slug = indexableFactSlug(fact);
    if (!slug || !factHasLocale(fact, 'en') || seen.has(slug)) continue;
    seen.add(slug);
    paramsList.push({ slug });
  }
  return paramsList;
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { slug } = await params;
  return buildFactMetadata(slug, 'en');
}

export default async function EnglishFactPage({ params }: PageProps) {
  const { slug } = await params;
  return <FactDetailPageContent slug={slug} lang="en" />;
}
