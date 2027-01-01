'use client';

import { useId, type ReactNode, type Ref } from 'react';
import { FieldError } from './FieldError';
import { fieldEdge, LabelLine, tallEdge, tallFace } from './FormField';

// A labeled box for several lines (an inquiry, an answer) in FormField's `tall` look: the label over it, the error under
// it and the hint at its end. It grows with what is written up to a height and scrolls then.
// For a few words beside other choices (`short`) it is lower, with the hint under its start and the count under its end.
// With the one button of its form (`action`) it is a chat's box at every width (Owner 2026-12-29): one line in a faint
// pill, up to about seven, with the round button inside its end beside the last line. The box stays the same element when
// the button goes away, with its words, the focus and the place in them.
const areaSize = {
  form: 'max-h-96 min-h-36 rounded-panel px-4 py-3.5 md:min-h-48',
  short: 'max-h-52 min-h-26 rounded-panel px-4 py-3.5',
  composer: 'composer-box rounded-composer pr-13 pl-5',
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
  short = false,
  action,
  composer = Boolean(action),
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  maxLength?: number;
  rows?: number;
  placeholder?: string;
  hint?: string;
  /** How much is written of what fits, at the end of the label's line, or under the box of `short`. */
  count?: string;
  error?: string;
  disabled?: boolean;
  areaRef?: Ref<HTMLTextAreaElement>;
  /** For a box whose heading says what it is (the answer under a thread). */
  labelHidden?: boolean;
  short?: boolean;
  /** The button that sends the box, when the form is nothing else. */
  action?: ReactNode;
  /** The box of `action` also while that button is away, so it keeps its size under what is written. */
  composer?: boolean;
}) {
  const id = useId();
  const errorId = `${id}-error`;
  const hintId = `${id}-hint`;
  const countId = `${id}-count`;
  const description = [error ? errorId : null, hint ? hintId : null, count ? countId : null]
    .filter(Boolean)
    .join(' ');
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
      className={`${tallFace} ${error ? fieldEdge.invalid : tallEdge} grows-with-words ${composer ? `${areaSize.composer} col-start-1 row-start-1` : short ? areaSize.short : areaSize.form}`}
    />
  );
  const said = (
    <>
      {error ? <FieldError id={errorId}>{error}</FieldError> : null}
      {short ? (
        <div className="flex justify-between gap-4 text-label text-fg-quiet">
          <p id={hintId}>{hint}</p>
          <p id={countId} className="shrink-0 tabular-nums">
            {count}
          </p>
        </div>
      ) : hint ? (
        <p id={hintId} className="text-right text-label text-fg-quiet tabular-nums">
          {hint}
        </p>
      ) : null}
    </>
  );
  return (
    <div className="flex flex-col gap-2">
      <LabelLine count={short ? undefined : count} countId={countId}>
        <label htmlFor={id} className={labelHidden ? 'sr-only' : 'text-body-sm font-semibold'}>
          {label}
        </label>
      </LabelLine>
      <div className={action ? 'grid grid-cols-1' : 'flex flex-col'}>
        {area}
        {error || hint ? <div className="row-start-2 flex flex-col gap-2 pt-2">{said}</div> : null}
        {action ? (
          // relative: WebKit draws a box that scrolls over what only follows it, and the button would be under the words.
          <div className="relative col-start-1 row-start-1 self-end justify-self-end p-1.25">
            {action}
          </div>
        ) : null}
      </div>
    </div>
  );
}
