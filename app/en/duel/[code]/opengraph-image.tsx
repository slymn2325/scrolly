import { duelOgImage, VIRAL_OG_SIZE } from '@/lib/viralOgCard';
import { loadDuelInvite, resolveDuelInviteCopy } from '@/lib/duelInvite';

export const alt = 'Scrolly duel invite';
export const size = VIRAL_OG_SIZE;
export const contentType = 'image/png';

interface OgProps {
  params: Promise<{ code: string }>;
}

export default async function EnglishDuelOpenGraphImage({ params }: OgProps) {
  const { code } = await params;
  const invite = await loadDuelInvite(code);
  const copy = resolveDuelInviteCopy(invite, 'en');
  return duelOgImage(copy.title, 'en', {
    kicker: copy.ogKicker,
    subtitle: copy.ogSubtitle,
  });
}
