'use client';

import { useEffect } from 'react';
import { getUiDirection } from '@/i18n/lazyLoader';
import type { EnabledLanguageCode } from '@/lib/languages';

interface HtmlLangSyncProps {
  lang: EnabledLanguageCode;
}

export default function HtmlLangSync({ lang }: HtmlLangSyncProps) {
  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.documentElement.lang = lang;
      document.documentElement.dir = getUiDirection(lang);
    }
  }, [lang]);

  return null;
}
