'use client';

import React, { useEffect, useId, useRef } from 'react';

export interface DisclosureTriggerProps {
  ref: React.RefObject<HTMLButtonElement | null>;
  'aria-expanded': boolean;
  'aria-controls': string;
  onClick: () => void;
}

interface DisclosurePopoverProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  label: string;
  renderTrigger: (props: DisclosureTriggerProps) => React.ReactNode;
  children: React.ReactNode | ((context: { panelId: string; close: (restoreFocus?: boolean) => void }) => React.ReactNode);
  className?: string;
  panelClassName?: string;
  panelTestId?: string;
  panelPresentation?: string;
  showMobileBackdrop?: boolean;
  backdropClassName?: string;
}

export default function DisclosurePopover({
  open,
  onOpenChange,
  label,
  renderTrigger,
  children,
  className = 'relative shrink-0',
  panelClassName = '',
  panelTestId,
  panelPresentation,
  showMobileBackdrop = false,
  backdropClassName = 'fixed inset-0 z-[80] lg:hidden',
}: DisclosurePopoverProps) {
  const panelId = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const onOpenChangeRef = useRef(onOpenChange);
  onOpenChangeRef.current = onOpenChange;

  useEffect(() => {
    if (!open) return;

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      onOpenChangeRef.current(false);
      triggerRef.current?.focus();
    };

    const onPointerDown = (event: PointerEvent) => {
      const root = rootRef.current;
      if (root && event.target instanceof Node && root.contains(event.target)) return;
      onOpenChangeRef.current(false);
    };

    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('pointerdown', onPointerDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('pointerdown', onPointerDown);
    };
  }, [open]);

  const close = (restoreFocus = false) => {
    onOpenChange(false);
    if (restoreFocus) {
      triggerRef.current?.focus();
    }
  };

  return (
    <div ref={rootRef} className={className}>
      {renderTrigger({
        ref: triggerRef,
        'aria-expanded': open,
        'aria-controls': panelId,
        onClick: () => onOpenChange(!open),
      })}

      {open ? (
        <>
          {showMobileBackdrop ? (
            <div
              aria-hidden="true"
              className={backdropClassName}
              onClick={() => onOpenChange(false)}
              onWheel={(e) => {
                e.preventDefault();
                e.stopPropagation();
              }}
              onTouchMove={(e) => {
                e.preventDefault();
                e.stopPropagation();
              }}
            />
          ) : null}
          <div
            id={panelId}
            aria-label={label}
            data-cik-popover="true"
            data-testid={panelTestId}
            data-presentation={panelPresentation}
            data-scroll-contain="true"
            onWheel={(e) => e.stopPropagation()}
            onTouchStart={(e) => e.stopPropagation()}
            onTouchMove={(e) => e.stopPropagation()}
            className={panelClassName}
          >
            {typeof children === 'function' ? children({ panelId, close }) : children}
          </div>
        </>
      ) : null}
    </div>
  );
}
