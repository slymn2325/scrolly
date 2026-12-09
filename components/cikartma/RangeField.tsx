'use client';

import React, { useId } from 'react';

export interface RangeFieldProps {
  label: React.ReactNode;
  value: number;
  min: number;
  max: number;
  step?: number;
  onChange: (value: number) => void;
  formatValue?: (value: number) => string;
  formatValueText?: (value: number) => string;
  id?: string;
  hint?: React.ReactNode;
  error?: string | null;
  beforeInput?: React.ReactNode;
  className?: string;
  labelClassName?: string;
  valueClassName?: string;
  inputClassName?: string;
  'data-testid'?: string;
}

export default function RangeField({
  label,
  value,
  min,
  max,
  step = 1,
  onChange,
  formatValue,
  formatValueText,
  id: idOverride,
  hint,
  error,
  beforeInput,
  className = '',
  labelClassName = '',
  valueClassName = '',
  inputClassName = '',
  'data-testid': testId,
}: RangeFieldProps) {
  const generatedId = useId();
  const inputId = idOverride ?? generatedId;
  const hintId = `${inputId}-hint`;
  const errorId = `${inputId}-error`;

  const displayValue = formatValue ? formatValue(value) : String(value);
  const valueText = formatValueText ? formatValueText(value) : displayValue;
  const hasError = Boolean(error);

  const describedByIds = [hint ? hintId : null, hasError ? errorId : null]
    .filter(Boolean)
    .join(' ');

  return (
    <div className={`min-w-0 space-y-1.5 ${className}`.trim()}>
      <div className="flex items-center justify-between gap-2 text-xs font-extrabold text-cik-text-2">
        <label htmlFor={inputId} className={labelClassName || undefined}>
          {label}
        </label>
        <output
          htmlFor={inputId}
          aria-hidden="true"
          className={`font-mono text-cik-cta ${valueClassName}`.trim()}
        >
          {displayValue}
        </output>
      </div>

      {beforeInput}

      <input
        id={inputId}
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        data-testid={testId}
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuenow={value}
        aria-valuetext={valueText}
        aria-invalid={hasError ? true : undefined}
        aria-describedby={describedByIds || undefined}
        onChange={(e) => onChange(Number(e.target.value))}
        className={`w-full accent-cik-cta focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cik-focus ${inputClassName}`.trim()}
      />

      {hint ? (
        <p id={hintId} className="text-[11px] font-semibold text-cik-text-3">
          {hint}
        </p>
      ) : null}

      {hasError ? (
        <p id={errorId} className="text-xs font-bold text-cik-rose-text">
          {error}
        </p>
      ) : null}
    </div>
  );
}
