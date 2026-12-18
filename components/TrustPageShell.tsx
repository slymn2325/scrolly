import React from 'react';
import Link from 'next/link';
import { ChevronLeft, ChevronRight, Home } from 'lucide-react';
import HtmlLangSync from '@/components/HtmlLangSync';
import MainLandmark from '@/components/cikartma/MainLandmark';
import ProfileReturnControl from '@/components/ProfileReturnControl';
import SiteTrustFooter from '@/components/SiteTrustFooter';
import type { Language } from '@/i18n/translations';
import { safeJsonLdStringify } from '@/lib/originPolicy';

type TrustRoutePath =
  | '/about'
  | '/privacy'
  | '/cookies'
  | '/terms'
  | '/contact'
  | '/hakkimizda'
  | '/gizlilik-politikasi'
  | '/cerez-politikasi'
  | '/kullanim-kosullari'
  | '/iletisim';

const ENGLISH_EQUIVALENT_PATH: Record<
  TrustRoutePath,
  '/about' | '/privacy' | '/cookies' | '/terms' | '/contact'
> = {
  '/about': '/about',
  '/privacy': '/privacy',
  '/cookies': '/cookies',
  '/terms': '/terms',
  '/contact': '/contact',
  '/hakkimizda': '/about',
  '/gizlilik-politikasi': '/privacy',
  '/cerez-politikasi': '/cookies',
  '/kullanim-kosullari': '/terms',
  '/iletisim': '/contact',
};

const TURKISH_EQUIVALENT_PATH: Record<
  TrustRoutePath,
  '/hakkimizda' | '/gizlilik-politikasi' | '/cerez-politikasi' | '/kullanim-kosullari' | '/iletisim'
> = {
  '/about': '/hakkimizda',
  '/privacy': '/gizlilik-politikasi',
  '/cookies': '/cerez-politikasi',
  '/terms': '/kullanim-kosullari',
  '/contact': '/iletisim',
  '/hakkimizda': '/hakkimizda',
  '/gizlilik-politikasi': '/gizlilik-politikasi',
  '/cerez-politikasi': '/cerez-politikasi',
  '/kullanim-kosullari': '/kullanim-kosullari',
  '/iletisim': '/iletisim',
};

interface TrustPageShellProps {
  routePath: TrustRoutePath;
  lang: Language;
  badge: string;
  title: string;
  updatedLabel: string;
  breadcrumbLabel: string;
  returnToProfile?: boolean;
  jsonLd: Record<string, unknown>;
  children: React.ReactNode;
}

export default function TrustPageShell({
  routePath,
  lang,
  badge,
  title,
  updatedLabel,
  breadcrumbLabel,
  returnToProfile = false,
  jsonLd,
  children,
}: TrustPageShellProps) {
  const isEn = lang === 'en';
  const langHref = (code: 'tr' | 'en') => {
    if (code === 'tr') {
      const target = TURKISH_EQUIVALENT_PATH[routePath];
      return returnToProfile ? `${target}?from=profile` : target;
    }
    const target = ENGLISH_EQUIVALENT_PATH[routePath];
    const params = new URLSearchParams({ lang: 'en' });
    if (returnToProfile) params.set('from', 'profile');
    return `${target}?${params.toString()}`;
  };

  return (
    <>
      <HtmlLangSync lang={lang} />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: safeJsonLdStringify(jsonLd),
        }}
      />
      <div lang={isEn ? 'en-US' : 'tr-TR'} className="min-h-dvh w-full overflow-x-clip bg-cik-bg text-cik-text">
        <header className="material-thin sticky top-0 z-hud border-b border-cik-line">
          <div className="mx-auto flex max-w-[42.5rem] items-center justify-between gap-3 px-4 py-3">
            <ProfileReturnControl
              returnToProfile={returnToProfile}
              href={isEn ? '/en' : '/'}
              className="cik-footnote inline-flex h-11 items-center gap-2 rounded-pill border border-cik-line bg-cik-surface px-4 text-cik-text"
            >
              <ChevronLeft className="h-5 w-5" aria-hidden="true" />
              <span>
                {returnToProfile
                  ? isEn
                    ? 'Back to Profile'
                    : 'Profile dön'
                  : isEn
                    ? 'Back to feed'
                    : 'Akışa dön'}
              </span>
            </ProfileReturnControl>

            <div
              role="group"
              aria-label={isEn ? 'Language' : 'Dil'}
              className="inline-flex items-center gap-1 rounded-pill border border-cik-line bg-cik-surface p-1"
            >
              <Link
                href={langHref('tr')}
                aria-current={lang === 'tr' ? 'page' : undefined}
                data-testid="trust-lang-tr"
                className={`cik-footnote inline-flex h-11 min-w-11 items-center justify-center rounded-pill px-3 ${
                  lang === 'tr' ? 'bg-cik-berry text-cik-on-berry' : 'text-cik-text-2'
                }`}
              >
                TR
              </Link>
              <Link
                href={langHref('en')}
                aria-current={lang === 'en' ? 'page' : undefined}
                data-testid="trust-lang-en"
                className={`cik-footnote inline-flex h-11 min-w-11 items-center justify-center rounded-pill px-3 ${
                  lang === 'en' ? 'bg-cik-berry text-cik-on-berry' : 'text-cik-text-2'
                }`}
              >
                EN
              </Link>
            </div>
          </div>
        </header>

        <MainLandmark className="mx-auto max-w-[42.5rem] px-4 pb-8 pt-6">
          <nav aria-label="Breadcrumb" className="cik-footnote mb-4 flex items-center gap-2 text-cik-text-2">
            <ProfileReturnControl
              returnToProfile={returnToProfile}
              href={isEn ? '/en' : '/'}
              className="inline-flex items-center gap-1 text-cik-text"
            >
              <Home className="h-4 w-4" aria-hidden="true" />
              <span>{isEn ? 'Home' : 'Ana sayfa'}</span>
            </ProfileReturnControl>
            <ChevronRight className="h-4 w-4" aria-hidden="true" />
            <span className="text-cik-text">{breadcrumbLabel}</span>
          </nav>

          <article className="rounded-sticker border border-cik-line bg-cik-surface p-5 shadow-e1">
            <p className="cik-footnote inline-flex rounded-pill bg-cik-pink px-3 py-1 text-cik-text">{badge}</p>
            <h1 className="cik-title-1 mt-3 text-cik-text">{title}</h1>
            <p className="cik-caption-1 mt-2 text-cik-text-2">{updatedLabel}</p>
            <div className="cik-body mt-6 space-y-6 text-cik-text">{children}</div>
          </article>
        </MainLandmark>

        <SiteTrustFooter lang={lang} />
      </div>
    </>
  );
}
