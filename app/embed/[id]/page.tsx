import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { preload } from 'react-dom';
import EmbedStoryClient from '@/components/stories/EmbedStoryClient';
import { isUserPro } from '@/lib/billing';
import { getStoryById } from '@/lib/stories';

export const dynamic = 'force-dynamic';

interface EmbedPageProps {
  params: Promise<{ id: string }>;
}

async function safeLoadEmbedStory(id: string, incrementViews: boolean) {
  try {
    const story = await getStoryById(id, { incrementViews, publicOnly: true });
    if (!story || story.allowEmbed === false) return null;
    const ownerIsPro = await isUserPro(story.ownerUserId);
    if (!ownerIsPro && story.brandTheme?.hideBranding) {
      return {
        story: {
          ...story,
          brandTheme: { ...story.brandTheme, hideBranding: false },
        },
        ownerIsPro,
      };
    }
    return { story, ownerIsPro };
  } catch {
    return null;
  }
}

export async function generateMetadata({ params }: EmbedPageProps): Promise<Metadata> {
  const { id } = await params;
  const loaded = await safeLoadEmbedStory(id, false);
  if (!loaded) {
    return {
      title: 'Story Not Found | Scrolly',
      robots: { index: false, follow: false },
    };
  }
  return {
    title: `${loaded.story.title} | Scrolly Embed`,
    robots: { index: false, follow: true },
  };
}

export default async function EmbedStoryPage({ params }: EmbedPageProps) {
  const { id } = await params;
  const loaded = await safeLoadEmbedStory(id, true);
  if (!loaded) {
    notFound();
  }
  const { story, ownerIsPro } = loaded;
  const firstMedia = story.cards[0]?.mediaUrl || '';
  if (firstMedia.startsWith('https://') && !/\.(mp4|webm|mov)(?:$|[?#])/i.test(firstMedia)) {
    preload(firstMedia, {
      as: 'image',
      fetchPriority: 'high',
      referrerPolicy: 'no-referrer',
    });
  }
  return <EmbedStoryClient story={story} canHideBranding={ownerIsPro} />;
}
