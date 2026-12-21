'use client';

import { useId, type Ref } from 'react';
import { FieldError } from './FieldError';
import { fieldControl, fieldEdge } from './FormField';

// A labeled box for several lines (an inquiry, an answer) in FormField's look: the label over it, the error under it
// with the count of what was written beside the hint. It grows with what is written up to its rows and scrolls then.
export function TextAreaField({
  label,
  value,
  onChange,
  maxLength,
  rows = 6,
  placeholder,
  hint,
  error,
  disabled,
  areaRef,
  labelHidden = false,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  maxLength?: number;
  rows?: number;
  placeholder?: string;
  hint?: string;
  error?: string;
  disabled?: boolean;
  areaRef?: Ref<HTMLTextAreaElement>;
  /** For a box whose heading says what it is (the answer under a thread). */
  labelHidden?: boolean;
}) {
  const id = useId();
  const errorId = `${id}-error`;
  const hintId = `${id}-hint`;
  const description = [error ? errorId : null, hint ? hintId : null].filter(Boolean).join(' ');
  return (
    <div className="flex flex-col gap-2">
      <label htmlFor={id} className={labelHidden ? 'sr-only' : 'text-body-sm font-medium'}>
        {label}
      </label>
      <textarea
        ref={areaRef}
        id={id}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        maxLength={maxLength}
        rows={rows}
        placeholder={placeholder}
        disabled={disabled}
        aria-invalid={error ? true : undefined}
        aria-describedby={description || undefined}
        className={`${fieldControl} ${error ? fieldEdge.invalid : fieldEdge.normal} field-sizing-content max-h-96 min-h-36 py-2.5`}
      />
      {error ? <FieldError id={errorId}>{error}</FieldError> : null}
      {hint ? (
        <p id={hintId} className="text-right text-label text-fg-muted tabular-nums">
          {hint}
        </p>
      ) : null}
    </div>
  );
}
