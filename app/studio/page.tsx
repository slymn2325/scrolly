import type { Metadata } from 'next';
import { headers } from 'next/headers';
import StudioGateClient from '@/components/stories/StudioGateClient';
import { extractCountryHeader } from '@/lib/locale';

export const metadata: Metadata = {
  title: 'Scrolly Creator Studio — Etkileşimli Hikâye & Embed Platformu | Scrolly',
  description:
    'Durağan makale URL’lerini veya metinleri 30 saniyede GIF destekli, Quick Guess etkileşimli hikâyelere dönüştürün ve sitenize tek satır <iframe> ile gömün.',
  alternates: {
    canonical: 'https://scrolly.live/studio',
  },
};

export default async function StudioPage() {
  let initialCountry: string | null;
  try {
    initialCountry = extractCountryHeader(await headers());
  } catch {
    initialCountry = null;
  }

  return <StudioGateClient initialCountry={initialCountry} />;
}
