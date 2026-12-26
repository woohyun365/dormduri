'use client';

import { useId, type ReactNode, type Ref } from 'react';
import { FieldError } from './FieldError';
import { fieldControl, fieldEdge } from './FormField';

// A labeled box for several lines (an inquiry, an answer) in FormField's look: the label over it, the error under it
// with the count of what was written beside the hint. It grows with what is written up to its rows and scrolls then.
// With the one button of its form (`action`) it is a chat's box on a phone: one line at first, up to about seven, the
// button beside its last line. From sm it is the same large box as without, the button under it. A browser that cannot
// size a box by its words (no field-sizing) keeps the large box at every width.
const areaSize = {
  usual: 'max-h-96 min-h-36 py-2.5',
  withAction:
    'max-h-96 min-h-36 py-2.5 supports-[field-sizing:content]:max-sm:max-h-50 supports-[field-sizing:content]:max-sm:min-h-target-primary supports-[field-sizing:content]:max-sm:resize-none supports-[field-sizing:content]:max-sm:py-2 max-sm:rounded-panel',
};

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
  action,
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
  /** The button that sends the box, when the form is nothing else. */
  action?: ReactNode;
}) {
  const id = useId();
  const errorId = `${id}-error`;
  const hintId = `${id}-hint`;
  const description = [error ? errorId : null, hint ? hintId : null].filter(Boolean).join(' ');
  const area = (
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
      className={`${fieldControl} ${error ? fieldEdge.invalid : fieldEdge.normal} field-sizing-content ${action ? areaSize.withAction : areaSize.usual}`}
    />
  );
  const said = (
    <>
      {error ? <FieldError id={errorId}>{error}</FieldError> : null}
      {hint ? (
        <p id={hintId} className="text-right text-label text-fg-muted tabular-nums">
          {hint}
        </p>
      ) : null}
    </>
  );
  return (
    <div className="flex flex-col gap-2">
      <label htmlFor={id} className={labelHidden ? 'sr-only' : 'text-body-sm font-medium'}>
        {label}
      </label>
      {action ? (
        <div className="grid grid-cols-[minmax(0,1fr)_auto] sm:grid-cols-1">
          {area}
          {error || hint ? (
            <div className="col-span-full row-start-2 flex flex-col gap-2 pt-2">{said}</div>
          ) : null}
          <div className="col-start-2 row-start-1 self-end pl-2 sm:col-start-1 sm:row-start-3 sm:justify-self-end sm:pt-3 sm:pl-0">
            {action}
          </div>
        </div>
      ) : (
        <>
          {area}
          {said}
        </>
      )}
    </div>
  );
}
