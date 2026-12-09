import type { Metadata } from 'next';
import { notFound, permanentRedirect } from 'next/navigation';
import { preload } from 'react-dom';
import { getImageProps } from 'next/image';
import HomeScreen from '@/components/HomeScreen';
import { getAllFactsServer } from '@/lib/db';
import { resolveFactLocalizedContent } from '@/lib/factMultilingual';
import { buildFeedRouteMetadata } from '@/lib/homeMetadata';
import { resolveInitialHomeTab } from '@/lib/homeTab';
import { isEnabledLanguage } from '@/lib/languages';
import { staticPosterUrl } from '@/utils/cardMediaUrl';
import { getFactPrimarySlug, interleaveFactsByCategory } from '@/utils/factsData';

export const dynamic = 'force-dynamic';

interface LocalizedHomePageProps {
  params: Promise<{ lang: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

export async function generateMetadata({
  params,
  searchParams,
}: LocalizedHomePageProps): Promise<Metadata> {
  const { lang: rawLang } = await params;
  const cleanLang = rawLang.trim().toLowerCase();
  if (!isEnabledLanguage(cleanLang)) {
    return {
      title: 'Page Not Found | Scrolly',
      robots: { index: false, follow: false },
    };
  }
  const [resolvedSearchParams, facts] = await Promise.all([
    searchParams,
    getAllFactsServer(),
  ]);
  return buildFeedRouteMetadata(cleanLang, resolvedSearchParams, facts);
}

const CARD_IMAGE_SIZES =
  '(min-width: 1280px) 560px, (min-width: 1024px) 520px, (min-width: 768px) 720px, 390px';

function preloadFirstPoster(src: string | null, alt: string) {
  if (!src || src.includes('magnifying-glass')) return;
  try {
    const { props } = getImageProps({
      src,
      alt,
      fill: true,
      preload: true,
      fetchPriority: 'high',
      sizes: CARD_IMAGE_SIZES,
    });
    preload(props.src, {
      as: 'image',
      fetchPriority: 'high',
      imageSrcSet: props.srcSet,
      imageSizes: props.sizes,
    });
  } catch {
    // A poster the image optimizer cannot accept still renders in the card.
  }
}

export default async function LocalizedHomePage({
  params,
  searchParams,
}: LocalizedHomePageProps) {
  const { lang: rawLang } = await params;
  const cleanLang = rawLang.trim().toLowerCase();
  if (!isEnabledLanguage(cleanLang)) {
    notFound();
  }
  if (cleanLang === 'tr') {
    permanentRedirect('/');
  }
  if (cleanLang === 'en') {
    permanentRedirect('/en');
  }

  const query = await searchParams.catch(
    () => ({} as Record<string, string | string[] | undefined>)
  );
  const { tab: initialTab } = resolveInitialHomeTab(query);
  if (initialTab === 'explore') {
    const facts = interleaveFactsByCategory(await getAllFactsServer());
    const first = facts[0];
    const firstAlt = first
      ? resolveFactLocalizedContent(first, cleanLang, getFactPrimarySlug(first)).content.title
      : '';
    preloadFirstPoster(
      first ? staticPosterUrl(first.gifUrl, first.posterUrl) : null,
      firstAlt
    );
  }
  return <HomeScreen lang={cleanLang} initialTab={initialTab} />;
}
