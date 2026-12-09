'use client';

import React from 'react';

export interface FormLiveRegionProps {
  message?: string | null;
  politeness?: 'polite' | 'assertive';
  tone?: 'error' | 'success' | 'info';
  id?: string;
  srOnly?: boolean;
  icon?: React.ReactNode;
  children?: React.ReactNode;
  className?: string;
  testId?: string;
}

const TONE_CLASSES: Record<'error' | 'success' | 'info', string> = {
  error:
    'border border-cik-rose-text/25 bg-cik-rose text-cik-rose-text',
  success:
    'border border-cik-mint-text/20 bg-cik-mint text-cik-mint-text',
  info: 'border border-cik-line bg-cik-surface-2 text-cik-text',
};

export default function FormLiveRegion({
  message,
  politeness = 'polite',
  tone,
  id,
  srOnly = false,
  icon,
  children,
  className = '',
  testId,
}: FormLiveRegionProps) {
  const resolvedTone = tone ?? (politeness === 'assertive' ? 'error' : 'success');
  const role = politeness === 'assertive' ? 'alert' : 'status';
  const hasContent = Boolean(message || children);

  if (srOnly) {
    return (
      <div
        id={id}
        role={role}
        aria-live={politeness}
        aria-atomic="true"
        className="sr-only"
      >
        {message ?? children ?? ''}
      </div>
    );
  }

  return (
    <div
      id={id}
      role={role}
      aria-live={politeness}
      aria-atomic="true"
      className={hasContent ? undefined : 'sr-only'}
    >
      {hasContent ? (
        <div
          data-testid={testId}
          className={`flex items-start gap-2 rounded-xl px-3.5 py-2.5 text-xs font-bold ${TONE_CLASSES[resolvedTone]} ${className}`.trim()}
        >
          {icon}
          <div className="min-w-0 flex-1">
            {message ? <span>{message}</span> : null}
            {children}
          </div>
        </div>
      ) : null}
    </div>
  );
}
