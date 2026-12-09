'use client';

import React, { useId } from 'react';

export interface FormFieldControlProps {
  id: string;
  'aria-invalid': true | undefined;
  'aria-describedby': string | undefined;
}

export interface FormFieldProps {
  label: React.ReactNode;
  srOnlyLabel?: boolean;
  id?: string;
  hint?: React.ReactNode;
  error?: string | null;
  invalid?: boolean;
  describedBy?: string;
  labelTrailing?: React.ReactNode;
  className?: string;
  labelClassName?: string;
  hintClassName?: string;
  errorClassName?: string;
  children: (controlProps: FormFieldControlProps) => React.ReactNode;
}

export default function FormField({
  label,
  srOnlyLabel = false,
  id: idOverride,
  hint,
  error,
  invalid,
  describedBy,
  labelTrailing,
  className = '',
  labelClassName = '',
  hintClassName = '',
  errorClassName = '',
  children,
}: FormFieldProps) {
  const generatedId = useId();
  const controlId = idOverride ?? generatedId;
  const hintId = `${controlId}-hint`;
  const errorId = `${controlId}-error`;

  const hasError = Boolean(error);
  const isInvalid = Boolean(invalid || hasError);

  const describedByIds = [
    hint ? hintId : null,
    hasError ? errorId : null,
    describedBy?.trim() ? describedBy.trim() : null,
  ]
    .filter(Boolean)
    .join(' ');

  const controlProps: FormFieldControlProps = {
    id: controlId,
    'aria-invalid': isInvalid ? true : undefined,
    'aria-describedby': describedByIds || undefined,
  };

  return (
    <div className={`min-w-0 ${srOnlyLabel ? '' : 'space-y-1.5'} ${className}`.trim()}>
      {srOnlyLabel ? (
        <label htmlFor={controlId} className="sr-only">
          {label}
        </label>
      ) : labelTrailing ? (
        <div className="flex items-center justify-between gap-2">
          <label
            htmlFor={controlId}
            className={`block text-xs font-extrabold text-cik-text-2 ${labelClassName}`.trim()}
          >
            {label}
          </label>
          {labelTrailing}
        </div>
      ) : (
        <label
          htmlFor={controlId}
          className={`block text-xs font-extrabold text-cik-text-2 ${labelClassName}`.trim()}
        >
          {label}
        </label>
      )}

      {children(controlProps)}

      {hint ? (
        <p
          id={hintId}
          className={`text-[11px] font-semibold text-cik-text-3 ${hintClassName}`.trim()}
        >
          {hint}
        </p>
      ) : null}

      {hasError ? (
        <p
          id={errorId}
          className={`text-xs font-bold text-cik-rose-text ${errorClassName}`.trim()}
        >
          {error}
        </p>
      ) : null}
    </div>
  );
}
