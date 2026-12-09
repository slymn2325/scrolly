import type { Metadata } from 'next';
import { notFound, permanentRedirect } from 'next/navigation';
import FactDetailPageContent, { buildFactMetadata } from '@/components/FactDetailPageContent';
import { isEnabledLanguage } from '@/lib/languages';
import { resolveFactByKartSlug } from '@/lib/turkishSeoServer';

export const dynamic = 'force-dynamic';

interface MultilingualFactPageProps {
  params: Promise<{ lang: string; slug: string }>;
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
    const resolved = await resolveFactByKartSlug(slug);
    if (!resolved) {
      notFound();
    }
    permanentRedirect(`/kart/${encodeURIComponent(resolved.entry.kartSlug)}`);
  }
  if (cleanLang === 'en') {
    permanentRedirect(`/en/fact/${encodeURIComponent(slug)}`);
  }

  return <FactDetailPageContent slug={slug} lang={cleanLang} />;
}
