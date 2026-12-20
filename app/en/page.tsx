import type { Metadata } from 'next';
import { preload } from 'react-dom';
import { getImageProps } from 'next/image';
import HomeScreen from '@/components/HomeScreen';
import { buildFeedRouteMetadata } from '@/lib/homeMetadata';
import { resolveInitialHomeTab } from '@/lib/homeTab';
import { fetchPaginatedFactsWithSourceServer, getActiveFactLanguagesServer } from '@/lib/db';
import { staticPosterUrl } from '@/utils/cardMediaUrl';

export const dynamic = 'force-dynamic';

export async function generateMetadata({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}): Promise<Metadata> {
  const [query, activeLangs] = await Promise.all([
    searchParams.catch(() => ({} as Record<string, string | string[] | undefined>)),
    getActiveFactLanguagesServer().catch(() => undefined),
  ]);
  return buildFeedRouteMetadata('en', query, activeLangs);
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

export default async function EnglishHomePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const query = await searchParams.catch(
    () => ({} as Record<string, string | string[] | undefined>)
  );
  const { tab: initialTab } = resolveInitialHomeTab(query);
  if (initialTab === 'explore') {
    const { facts } = await fetchPaginatedFactsWithSourceServer({ offset: 0, limit: 18 });
    const first = facts[0];
    preloadFirstPoster(
      first ? staticPosterUrl(first.gifUrl, first.posterUrl) : null,
      first?.en.title ?? ''
    );
  }
  return <HomeScreen lang="en" initialTab={initialTab} />;
}
