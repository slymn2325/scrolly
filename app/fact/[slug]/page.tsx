import { notFound, permanentRedirect } from 'next/navigation';
import { resolveFactByKartSlug } from '@/lib/turkishSeoServer';

export const dynamic = 'force-dynamic';

interface PageProps {
  params: Promise<{ slug: string }>;
}

export default async function FactPage({ params }: PageProps) {
  const { slug } = await params;
  const resolved = await resolveFactByKartSlug(slug);
  if (!resolved) {
    notFound();
  }
  permanentRedirect(`/kart/${encodeURIComponent(resolved.entry.kartSlug)}`);
}
