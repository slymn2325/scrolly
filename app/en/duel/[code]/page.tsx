import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import DuelInviteLanding from '@/components/DuelInviteLanding';
import { loadDuelInvite, resolveDuelInviteCopy } from '@/lib/duelInvite';
import { isShortRoomCode } from '@/lib/duelStore';
import { fitDocumentTitle } from '@/utils/factSeo';
import { duelInvitePath, PUBLIC_SITE_ORIGIN } from '@/utils/viralShare';

export const dynamic = 'force-dynamic';

interface PageProps {
  params: Promise<{ code: string }>;
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { code } = await params;
  if (!isShortRoomCode(code)) {
    return { title: 'Scrolly duel', robots: { index: false, follow: true } };
  }
  const invite = await loadDuelInvite(code);
  const copy = resolveDuelInviteCopy(invite, 'en');
  const title = fitDocumentTitle(copy.title);
  const description = copy.description;
  const url = `${PUBLIC_SITE_ORIGIN}${duelInvitePath(invite?.code || code, 'en')}`;
  return {
    title,
    description,
    robots: { index: false, follow: true },
    openGraph: {
      title,
      description,
      url,
      siteName: 'Scrolly',
      type: 'website',
    },
    twitter: {
      card: 'summary_large_image',
      title,
      description,
      images: [`${url}/opengraph-image`],
    },
  };
}

export default async function EnglishDuelInvitePage({ params }: PageProps) {
  const { code } = await params;
  const invite = await loadDuelInvite(code);
  if (!invite) notFound();
  return (
    <DuelInviteLanding
      code={invite.code}
      status={invite.status}
      hostName={invite.hostName}
      questionCount={invite.questionCount}
      roomState={invite.roomState}
      mode={invite.mode}
      maxPlayers={invite.maxPlayers}
      playerCount={invite.playerCount}
      roundSeconds={invite.roundSeconds}
      category={invite.category}
      roomStatus={invite.roomStatus}
      lang="en"
    />
  );
}
