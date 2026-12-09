'use client';

import { usePathname } from 'next/navigation';
import ErrorFallbackView from '@/components/ErrorFallbackView';
import { resolveClientErrorLocale } from '@/lib/locale';

interface ErrorPageProps {
  error: Error & { digest?: string };
  reset: () => void;
}

export default function ErrorPage({ error, reset }: ErrorPageProps) {
  const pathname = usePathname();
  const lang = resolveClientErrorLocale({ pathname });

  return <ErrorFallbackView error={error} reset={reset} lang={lang} />;
}
