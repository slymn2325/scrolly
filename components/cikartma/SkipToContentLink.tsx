'use client';

import React, { useEffect, useState } from 'react';
import type { Language } from '@/i18n/translations';

export interface SkipToContentLinkProps {
  lang?: Language | string;
  targetId?: string;
  className?: string;
}

const SKIP_TO_CONTENT_LABELS: Record<'tr' | 'en', string> = {
  tr: 'İçeriğe geç',
  en: 'Skip to content',
};

function resolveSkipLang(raw?: string | null): 'tr' | 'en' {
  if (raw && raw.trim().toLowerCase().startsWith('tr')) {
    return 'tr';
  }
  return 'en';
}

export default function SkipToContentLink({
  lang = 'tr',
  targetId = 'main-content',
  className = '',
}: SkipToContentLinkProps) {
  const [activeLang, setActiveLang] = useState<'tr' | 'en'>(() => resolveSkipLang(lang));

  useEffect(() => {
    setActiveLang(resolveSkipLang(lang));
  }, [lang]);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    const html = document.documentElement;
    const syncFromHtml = () => {
      if (html.lang) {
        setActiveLang(resolveSkipLang(html.lang));
      }
    };

    syncFromHtml();

    if (typeof MutationObserver === 'undefined') return;
    const observer = new MutationObserver((mutations) => {
      for (const mutation of mutations) {
        if (mutation.type === 'attributes' && mutation.attributeName === 'lang') {
          syncFromHtml();
          break;
        }
      }
    });
    observer.observe(html, { attributes: true, attributeFilter: ['lang'] });
    return () => observer.disconnect();
  }, []);

  const label = SKIP_TO_CONTENT_LABELS[activeLang];

  const handleClick = (event: React.MouseEvent<HTMLAnchorElement>) => {
    if (typeof document === 'undefined') return;
    const target = document.getElementById(targetId);
    if (!target) return;

    event.preventDefault();
    if (!target.hasAttribute('tabindex')) {
      target.setAttribute('tabindex', '-1');
    }
    target.scrollIntoView({ block: 'start' });
    target.focus({ preventScroll: true });

    if (typeof window !== 'undefined' && window.location.hash !== `#${targetId}`) {
      window.history.replaceState(null, '', `#${targetId}`);
    }
  };

  return (
    <a
      href={`#${targetId}`}
      onClick={handleClick}
      data-testid="skip-to-content-link"
      className={`sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-toast focus:inline-flex focus:min-h-11 focus:items-center focus:rounded-xl focus:bg-cik-cta focus:px-4 focus:py-2 focus:text-sm focus:font-extrabold focus:text-cik-on-cta focus:shadow-e3 focus:outline focus:outline-2 focus:outline-offset-2 focus:outline-cik-focus ${className}`.trim()}
    >
      {label}
    </a>
  );
}
