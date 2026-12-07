import { permanentRedirect } from 'next/navigation';

interface CreateStoryRedirectPageProps {
  searchParams: Promise<{ lang?: string | string[] }>;
}

export default async function CreateStoryRedirectPage({
  searchParams,
}: CreateStoryRedirectPageProps) {
  const params = await searchParams;
  const rawLang = Array.isArray(params.lang) ? params.lang[0] : params.lang;
  if (rawLang === 'en') {
    permanentRedirect('/studio?lang=en');
  }
  permanentRedirect('/studio');
}
