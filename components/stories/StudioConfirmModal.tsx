'use client';

import React, { useEffect, useId, useRef } from 'react';
import { AlertTriangle, X } from 'lucide-react';

export interface StudioConfirmModalProps {
  open: boolean;
  title: string;
  description: string;
  confirmLabel: string;
  cancelLabel: string;
  tone?: 'danger' | 'primary';
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export default function StudioConfirmModal({
  open,
  title,
  description,
  confirmLabel,
  cancelLabel,
  tone = 'danger',
  busy = false,
  onConfirm,
  onCancel,
}: StudioConfirmModalProps) {
  const titleId = useId();
  const descriptionId = useId();
  const cancelButtonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    cancelButtonRef.current?.focus();

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !busy) {
        event.preventDefault();
        onCancel();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, busy, onCancel]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-modal flex items-center justify-center bg-cik-text/45 p-4 backdrop-blur-sm"
      role="presentation"
      onClick={() => {
        if (!busy) onCancel();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descriptionId}
        data-testid="studio-confirm-modal"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md rounded-3xl border border-cik-line bg-cik-bg-elevated p-5 text-cik-text shadow-e3"
      >
        <div className="flex items-start gap-3">
          <div
            className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl ${
              tone === 'danger'
                ? 'bg-cik-rose text-cik-rose-text'
                : 'bg-cik-pink text-cik-cta'
            }`}
          >
            <AlertTriangle className="h-5 w-5" aria-hidden="true" />
          </div>
          <div className="min-w-0 flex-1">
            <h2 id={titleId} className="cik-headline text-cik-text">
              {title}
            </h2>
            <p
              id={descriptionId}
              className="mt-1.5 text-xs font-semibold leading-relaxed text-cik-text-2"
            >
              {description}
            </p>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={onCancel}
            aria-label={cancelLabel}
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-pill text-cik-text-2 hover:bg-cik-surface-2 hover:text-cik-text disabled:opacity-45"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="mt-5 flex flex-wrap items-center justify-end gap-2">
          <button
            ref={cancelButtonRef}
            type="button"
            data-testid="studio-confirm-cancel-btn"
            disabled={busy}
            onClick={onCancel}
            className="scrolly-tactile inline-flex min-h-10 items-center justify-center rounded-pill border border-cik-line bg-cik-surface px-4 text-xs font-extrabold text-cik-text hover:bg-cik-surface-2 disabled:opacity-45"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            data-testid="studio-confirm-accept-btn"
            disabled={busy}
            onClick={onConfirm}
            className={`scrolly-tactile inline-flex min-h-10 items-center justify-center rounded-pill px-4 text-xs font-extrabold disabled:opacity-45 ${
              tone === 'danger'
                ? 'bg-cik-rose text-cik-rose-text ring-1 ring-cik-rose-text/25 hover:opacity-95'
                : 'bg-cik-cta text-cik-on-cta shadow-sticker hover:opacity-95'
            }`}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
