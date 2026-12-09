'use client';

import React, { useEffect, useState, type CSSProperties, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { useModalSurface } from '@/components/cikartma/useModalSurface';
import { sheetTransition } from '@/lib/motion';

type AccessibleNameProps =
  | { 'aria-labelledby': string; 'aria-label'?: string }
  | { 'aria-label': string; 'aria-labelledby'?: string };

export type ModalDialogProps = AccessibleNameProps & {
  open: boolean;
  onClose: () => void;
  role?: 'dialog' | 'alertdialog';
  dismissible?: boolean;
  initialFocusRef?: RefObject<HTMLElement | null>;
  restoreFocus?: boolean;
  'aria-describedby'?: string;
  dir?: 'ltr' | 'rtl' | 'auto';
  layerName?: string;
  layerClassName?: string;
  scrimClassName?: string;
  panelClassName?: string;
  panelStyle?: CSSProperties;
  backdropTestId?: string;
  panelTestId?: string;
  presentation?: string;
  scrollContain?: boolean;
  onBackdropWheel?: React.WheelEventHandler<HTMLDivElement>;
  onBackdropTouchMove?: React.TouchEventHandler<HTMLDivElement>;
  onPanelWheel?: React.WheelEventHandler<HTMLDivElement>;
  onPanelTouchMove?: React.TouchEventHandler<HTMLDivElement>;
  children: React.ReactNode;
};

export default function ModalDialog({
  open,
  onClose,
  role = 'dialog',
  dismissible = true,
  initialFocusRef,
  restoreFocus = true,
  'aria-labelledby': ariaLabelledBy,
  'aria-label': ariaLabel,
  'aria-describedby': ariaDescribedBy,
  dir,
  layerName = 'modal',
  layerClassName = 'fixed inset-0 z-modal flex items-center justify-center p-4',
  scrimClassName = 'cik-scrim absolute inset-0',
  panelClassName = 'relative z-10 w-full max-w-md rounded-2xl border border-cik-line bg-cik-surface p-6 text-cik-text shadow-e3 outline-none',
  panelStyle,
  backdropTestId,
  panelTestId,
  presentation,
  scrollContain = false,
  onBackdropWheel,
  onBackdropTouchMove,
  onPanelWheel,
  onPanelTouchMove,
  children,
}: ModalDialogProps) {
  const [mounted, setMounted] = useState(false);
  const reduced = useReducedMotion() === true;

  useEffect(() => {
    setMounted(true);
  }, []);

  const { panelRef, layerRef } = useModalSurface(open && mounted, onClose, {
    dismissible,
    initialFocusRef,
    restoreFocus,
  });

  if (!mounted) return null;

  return createPortal(
    <AnimatePresence>
      {open ? (
        <div
          ref={layerRef}
          data-cik-layer={layerName}
          role="presentation"
          onWheel={onBackdropWheel}
          onTouchMove={onBackdropTouchMove}
          className={layerClassName}
        >
          <motion.div
            aria-hidden="true"
            data-testid={backdropTestId}
            className={scrimClassName}
            onClick={(event) => {
              event.stopPropagation();
              if (dismissible) {
                onClose();
              }
            }}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0, transition: sheetTransition(reduced, 'close') }}
            transition={{ duration: reduced ? 0.08 : 0.16 }}
          />
          <motion.div
            ref={panelRef}
            role={role}
            aria-modal="true"
            aria-labelledby={ariaLabelledBy}
            aria-label={ariaLabel}
            aria-describedby={ariaDescribedBy}
            tabIndex={-1}
            dir={dir}
            data-testid={panelTestId}
            data-presentation={presentation}
            data-scroll-contain={scrollContain ? 'true' : undefined}
            initial={{ opacity: 0, scale: reduced ? 1 : 0.96 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: reduced ? 1 : 0.96 }}
            transition={{ duration: reduced ? 0.08 : 0.18, ease: [0.22, 1, 0.36, 1] }}
            onClick={(event) => event.stopPropagation()}
            onWheel={onPanelWheel}
            onTouchMove={onPanelTouchMove}
            className={panelClassName}
            style={panelStyle}
          >
            {children}
          </motion.div>
        </div>
      ) : null}
    </AnimatePresence>,
    document.body,
  );
}
