'use client';

import { useId, type ReactNode, type Ref } from 'react';
import { FieldError } from './FieldError';
import { fieldControl, fieldEdge, LabelLine, tallEdge, tallFace } from './FormField';

// A labeled box for several lines (an inquiry, an answer) in FormField's look: the label over it, the error under it
// with the count of what was written beside the hint. It grows with what is written up to its rows and scrolls then.
// With the one button of its form (`action`) it is a chat's box on a phone (Owner 2026-12-29): one line in a faint pill,
// up to about seven, with the round button inside its end beside the last line. From sm it is the same large box as
// without, the button under it (Owner PC9-Q51). A browser that cannot size a box by its words (no field-sizing) keeps the
// large box's height at every width. The box stays the same element when the
// button goes away, with its words, the focus and the place in them.
const areaSize = {
  usual: 'max-h-96 min-h-36 py-2.5',
  composer: 'composer-box max-sm:rounded-composer max-sm:bg-control-fill max-sm:pr-13 max-sm:pl-5',
  tall: 'max-h-96 min-h-36 py-3.5 md:min-h-48',
};

export function TextAreaField({
  label,
  value,
  onChange,
  maxLength,
  rows = 6,
  placeholder,
  hint,
  count,
  error,
  disabled,
  areaRef,
  labelHidden = false,
  action,
  composer = Boolean(action),
  look = 'box',
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  maxLength?: number;
  rows?: number;
  placeholder?: string;
  hint?: string;
  /** How much is written of what fits, at the end of the label's line. */
  count?: string;
  error?: string;
  disabled?: boolean;
  areaRef?: Ref<HTMLTextAreaElement>;
  /** For a box whose heading says what it is (the answer under a thread). */
  labelHidden?: boolean;
  /** The button that sends the box, when the form is nothing else. */
  action?: ReactNode;
  /** The box of `action` also while that button is away, so it keeps its size under what is written. */
  composer?: boolean;
  /** FormField's looks; `tall` is for a form's own box, not a composer. */
  look?: 'box' | 'tall';
}) {
  const id = useId();
  const errorId = `${id}-error`;
  const hintId = `${id}-hint`;
  const countId = `${id}-count`;
  const description = [error ? errorId : null, hint ? hintId : null, count ? countId : null]
    .filter(Boolean)
    .join(' ');
  const tall = look === 'tall';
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
      className={`${tall ? tallFace : fieldControl} ${error ? fieldEdge.invalid : tall ? tallEdge : fieldEdge.normal} field-sizing-content ${tall ? areaSize.tall : composer ? areaSize.composer : areaSize.usual} ${composer ? 'col-start-1 row-start-1' : ''} ${composer && !error ? 'max-sm:not-focus-visible:border-transparent' : ''}`}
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
      <LabelLine count={count} countId={countId}>
        <label htmlFor={id} className={labelHidden ? 'sr-only' : 'text-body-sm font-medium'}>
          {label}
        </label>
      </LabelLine>
      <div className={action ? 'grid grid-cols-1' : 'flex flex-col'}>
        {area}
        {error || hint ? <div className="row-start-2 flex flex-col gap-2 pt-2">{said}</div> : null}
        {action ? (
          <div className="col-start-1 justify-self-end max-sm:row-start-1 max-sm:self-end max-sm:p-1.25 sm:row-start-3 sm:pt-3">
            {action}
          </div>
        ) : null}
      </div>
    </div>
  );
}
