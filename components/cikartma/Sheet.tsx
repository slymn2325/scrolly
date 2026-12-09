'use client';

import React, { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion, useDragControls, useReducedMotion } from 'framer-motion';
import { X } from 'lucide-react';
import IconButton from '@/components/cikartma/IconButton';
import { useModalSurface } from '@/components/cikartma/useModalSurface';
import { translations, type Language } from '@/i18n/translations';
import { sheetDismiss, sheetTransition } from '@/lib/motion';

interface SheetProps {
  open: boolean;
  title: string;
  onClose: () => void;
  children: React.ReactNode;
  closeLabel?: string;
}

export default function Sheet({ open, title, onClose, children, closeLabel }: SheetProps) {
  const titleId = useId();
  const scrollBodyRef = useRef<HTMLDivElement>(null);
  const touchStartYRef = useRef<number | null>(null);
  const startedOnHandleRef = useRef(false);
  const dragControls = useDragControls();
  const reduced = useReducedMotion() === true;
  const [mounted, setMounted] = useState(false);
  const [lang, setLang] = useState<Language>('tr');
  const [dragY, setDragY] = useState(0);
  const [isTouchDragging, setIsTouchDragging] = useState(false);
  const [isDesktop, setIsDesktop] = useState(false);
  const { panelRef, layerRef } = useModalSurface(open && mounted, onClose);

  useEffect(() => {
    setMounted(true);
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(min-width: 768px)');
    const syncDesktop = () => setIsDesktop(mq.matches);
    syncDesktop();
    mq.addEventListener('change', syncDesktop);
    return () => mq.removeEventListener('change', syncDesktop);
  }, []);

  useEffect(() => {
    if (!open) {
      setDragY(0);
      setIsTouchDragging(false);
      touchStartYRef.current = null;
      startedOnHandleRef.current = false;
      return;
    }
    setLang(document.documentElement.lang === 'en' ? 'en' : 'tr');
  }, [open]);

  if (!mounted) return null;

  const resolvedClose = closeLabel ?? translations[lang].sheetClose;

  const beginSwipe = (clientY: number, fromHandle: boolean) => {
    const scrollTop = scrollBodyRef.current?.scrollTop ?? 0;
    if (!fromHandle && scrollTop > 0) return;
    touchStartYRef.current = clientY;
    startedOnHandleRef.current = fromHandle;
    setIsTouchDragging(true);
  };

  const moveSwipe = (clientY: number) => {
    if (touchStartYRef.current === null) return;
    const deltaY = clientY - touchStartYRef.current;
    const scrollTop = scrollBodyRef.current?.scrollTop ?? 0;
    if (deltaY <= 0) {
      setDragY(0);
      if (!startedOnHandleRef.current && deltaY < -8) {
        touchStartYRef.current = null;
        setIsTouchDragging(false);
      }
      return;
    }
    if (!startedOnHandleRef.current && scrollTop > 0) {
      touchStartYRef.current = null;
      setDragY(0);
      setIsTouchDragging(false);
      return;
    }
    setDragY(Math.min(deltaY, 280));
  };

  const endSwipe = () => {
    if (touchStartYRef.current === null) return;
    const shouldClose = dragY > 70;
    touchStartYRef.current = null;
    startedOnHandleRef.current = false;
    setIsTouchDragging(false);
    setDragY(0);
    if (shouldClose) {
      onClose();
    }
  };

  return createPortal(
    <AnimatePresence>
      {open ? (
        <div
          ref={layerRef}
          data-cik-layer="sheet"
          className="fixed inset-0 z-sheet flex items-end justify-center md:items-center md:p-6"
          role="presentation"
        >
          <motion.div
            className="cik-scrim absolute inset-0"
            aria-hidden="true"
            onClick={onClose}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0, transition: sheetTransition(reduced, 'close') }}
            transition={sheetTransition(reduced, 'open')}
          />
          <motion.div
            ref={panelRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby={titleId}
            tabIndex={-1}
            drag={reduced || isDesktop ? false : 'y'}
            dragControls={dragControls}
            dragListener={false}
            dragConstraints={{ top: 0 }}
            dragElastic={0.2}
            dragMomentum={false}
            onDragEnd={(_, info) => {
              const height = panelRef.current?.getBoundingClientRect().height ?? 1;
              const pulled = info.offset.y > Math.max(70, height * sheetDismiss.distanceRatio);
              const flung = info.velocity.y > sheetDismiss.velocityPxPerSec;
              if (pulled || flung) onClose();
            }}
            onTouchStart={(event) => {
              if (isDesktop || event.touches.length !== 1) return;
              const target = event.target as HTMLElement | null;
              if (target?.closest('input, textarea, select, button, a, label')) return;
              const fromHandle = Boolean(target?.closest('[data-sheet-drag-handle="true"]'));
              beginSwipe(event.touches[0].clientY, fromHandle);
            }}
            onTouchMove={(event) => {
              if (isDesktop || event.touches.length !== 1) return;
              moveSwipe(event.touches[0].clientY);
            }}
            onTouchEnd={endSwipe}
            onTouchCancel={endSwipe}
            initial={
              reduced
                ? { opacity: 0 }
                : isDesktop
                  ? { opacity: 0, scale: 0.96 }
                  : { y: '100%' }
            }
            animate={
              reduced
                ? { opacity: 1 }
                : isDesktop
                  ? { opacity: 1, scale: 1 }
                  : { y: dragY }
            }
            exit={
              reduced
                ? { opacity: 0, transition: sheetTransition(true, 'close') }
                : isDesktop
                  ? { opacity: 0, scale: 0.96, transition: sheetTransition(false, 'close') }
                  : { y: '100%', transition: sheetTransition(false, 'close') }
            }
            transition={isTouchDragging ? { duration: 0 } : sheetTransition(reduced, 'open')}
            className="cik-sheet relative flex max-h-[85dvh] w-full max-w-lg flex-col overflow-hidden rounded-t-2xl border border-cik-line bg-cik-surface text-cik-text shadow-e3 outline-none ring-0 focus:outline-none focus:ring-0 focus-visible:outline-none md:max-h-[85vh] md:rounded-2xl"
          >
            <div
              data-sheet-drag-handle="true"
              className="flex h-11 w-full shrink-0 cursor-grab items-center justify-center active:cursor-grabbing md:hidden"
              style={{ touchAction: 'none' }}
              onPointerDown={(event) => {
                if (reduced || isDesktop) return;
                const target = event.target as HTMLElement | null;
                if (target?.closest('input, textarea, select, button, a, label')) return;
                dragControls.start(event);
              }}
            >
              <span aria-hidden="true" className="h-1 w-9 rounded-pill bg-cik-line" />
            </div>
            <div
              data-sheet-drag-handle="true"
              className="flex shrink-0 items-center justify-between gap-3 px-5 pb-2 md:pt-4"
            >
              <h2 id={titleId} className="cik-title-3 text-cik-text">
                {title}
              </h2>
              <IconButton label={resolvedClose} onClick={onClose}>
                <X size={20} strokeWidth={2} aria-hidden="true" />
              </IconButton>
            </div>
            <div
              ref={scrollBodyRef}
              className="min-h-0 flex-1 overflow-y-auto px-5 pb-6"
            >
              {children}
            </div>
          </motion.div>
        </div>
      ) : null}
    </AnimatePresence>,
    document.body,
  );
}
