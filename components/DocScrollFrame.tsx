'use client';

import React, { useEffect } from 'react';
import { MotionConfig } from 'framer-motion';
import { usePathname } from 'next/navigation';

const DOCUMENT_SCROLL_ROUTES = new Set([
  '/contact',
  '/about',
  '/privacy',
  '/terms',
  '/hakkimizda',
  '/gizlilik-politikasi',
  '/kullanim-kosullari',
  '/iletisim',
  '/create',
  '/studio',
  '/publishers',
  '/daily',
]);

export default function DocScrollFrame({ children }: { children: React.ReactNode }) {
  const pathname = usePathname() || '/';
  const documentScroll =
    DOCUMENT_SCROLL_ROUTES.has(pathname) ||
    pathname.startsWith('/create/') ||
    pathname.startsWith('/studio/') ||
    pathname.startsWith('/kart/') ||
    pathname.startsWith('/kategori/') ||
    pathname.startsWith('/kelime/');

  useEffect(() => {
    const root = document.documentElement;
    if (!documentScroll) {
      root.classList.remove('scrolly-doc-scroll');
      return;
    }
    root.classList.add('scrolly-doc-scroll');
    return () => root.classList.remove('scrolly-doc-scroll');
  }, [documentScroll]);

  return (
    <MotionConfig reducedMotion="user">
      <div
        data-doc-scroll={documentScroll ? 'true' : 'false'}
        className="min-h-[100dvh] w-full"
      >
        {children}
      </div>
    </MotionConfig>
  );
}
