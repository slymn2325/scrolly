'use client';

import { useEffect } from 'react';
import { getDirectionForLocale, type AppLocale } from '@/lib/locale';

interface HtmlLangSyncProps {
  lang: AppLocale;
}

export default function HtmlLangSync({ lang }: HtmlLangSyncProps) {
  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.documentElement.lang = lang;
      document.documentElement.dir = getDirectionForLocale(lang);
    }
  }, [lang]);

  return null;
}
