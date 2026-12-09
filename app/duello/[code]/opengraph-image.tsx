import { duelOgImage, VIRAL_OG_SIZE } from '@/lib/viralOgCard';
import { loadDuelInvite, resolveDuelInviteCopy } from '@/lib/duelInvite';

export const alt = 'Scrolly düello daveti';
export const size = VIRAL_OG_SIZE;
export const contentType = 'image/png';

interface OgProps {
  params: Promise<{ code: string }>;
}

export default async function DuelloOpenGraphImage({ params }: OgProps) {
  const { code } = await params;
  const invite = await loadDuelInvite(code);
  const copy = resolveDuelInviteCopy(invite, 'tr');
  return duelOgImage(copy.title, 'tr', {
    kicker: copy.ogKicker,
    subtitle: copy.ogSubtitle,
  });
}
