'use client';

import { CircleAlert, CircleCheck, Eye, EyeOff, type LucideIcon } from 'lucide-react';
import { useId, useState, type KeyboardEventHandler, type ReactNode, type Ref } from 'react';
import { passwordVisibilityCopy } from '../model/formCopy';

// A labeled text field the auth and account forms share: medium-weight label, one-pixel edge,
// control radius. Focus is one edge: the border takes the focus color and the ring sits on it with no gap, so
// the field never reads as a gray line inside a blue one (Owner 2026-12-09); an invalid field keeps its danger
// border under the ring. The error or passed check is an icon and words under the field, tied to it with
// aria-describedby. A password field has a show/hide button and the attributes password managers read
// (autocomplete, no autocapitalize or spellcheck); it never blocks paste. The height is each field's own: with a
// min-height here, the several-line box's own (TextAreaField) would lose to it by its place in the stylesheet.
export const fieldControl =
  'w-full min-w-0 rounded-control border bg-layer-default px-3 text-body text-fg-neutral placeholder:text-fg-placeholder focus-visible:focus-ring focus-visible:outline-offset-0 disabled:cursor-not-allowed disabled:text-fg-muted';

export const fieldEdge = {
  normal: 'border-stroke-neutral focus-visible:border-stroke-focus',
  invalid: 'border-danger-stroke',
};

export function FormField({
  label,
  value,
  onChange,
  type = 'text',
  name,
  autoComplete,
  inputMode,
  maxLength,
  placeholder,
  hint,
  error,
  done,
  disabled,
  describedBy,
  inputRef,
  onKeyDown,
  trailing,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  type?: 'text' | 'email' | 'password';
  name?: string;
  autoComplete?: string;
  inputMode?: 'text' | 'email' | 'numeric';
  maxLength?: number;
  placeholder?: string;
  hint?: ReactNode;
  /** The field's error: the field is marked invalid and the words show under it. */
  error?: string;
  /** A passed check (a nickname that is free): a check and words in the positive color. */
  done?: string;
  disabled?: boolean;
  /** Ids of other elements that describe the field (the password rules under it). */
  describedBy?: string;
  inputRef?: Ref<HTMLInputElement>;
  /** For a field whose Enter runs its own check instead of the form's submit (the nickname). */
  onKeyDown?: KeyboardEventHandler<HTMLInputElement>;
  /** A control beside the field (a check button). */
  trailing?: ReactNode;
}) {
  const id = useId();
  const resultId = `${id}-result`;
  const hintId = `${id}-hint`;
  const [shown, setShown] = useState(false);
  const isPassword = type === 'password';
  const description = [error || done ? resultId : null, hint ? hintId : null, describedBy ?? null]
    .filter(Boolean)
    .join(' ');

  return (
    <div className="flex flex-col gap-2">
      <label htmlFor={id} className="text-body-sm font-medium">
        {label}
      </label>
      <div className="flex gap-2">
        <div className="relative min-w-0 flex-1">
          <input
            ref={inputRef}
            id={id}
            name={name}
            type={isPassword && shown ? 'text' : type}
            value={value}
            onChange={(event) => onChange(event.target.value)}
            onKeyDown={onKeyDown}
            maxLength={maxLength}
            autoComplete={autoComplete}
            inputMode={inputMode}
            autoCapitalize={isPassword ? 'none' : undefined}
            autoCorrect={isPassword ? 'off' : undefined}
            spellCheck={isPassword ? false : undefined}
            placeholder={placeholder}
            disabled={disabled}
            aria-invalid={error ? true : undefined}
            aria-describedby={description || undefined}
            className={`${fieldControl} min-h-target-primary ${error ? fieldEdge.invalid : fieldEdge.normal} ${isPassword ? 'pr-12' : ''}`}
          />
          {isPassword ? (
            <button
              type="button"
              aria-label={shown ? passwordVisibilityCopy.hide : passwordVisibilityCopy.show}
              onClick={() => setShown((current) => !current)}
              disabled={disabled}
              className="absolute top-1/2 right-1 flex size-10 -translate-y-1/2 items-center justify-center rounded-control text-fg-muted focus-visible:focus-ring disabled:cursor-not-allowed"
            >
              {shown ? (
                <EyeOff aria-hidden="true" className="size-4" />
              ) : (
                <Eye aria-hidden="true" className="size-4" />
              )}
            </button>
          ) : null}
        </div>
        {trailing}
      </div>
      {error ? (
        <FieldResult id={resultId} icon={CircleAlert} tone="text-fg-danger">
          {error}
        </FieldResult>
      ) : done ? (
        <FieldResult id={resultId} icon={CircleCheck} tone="text-fg-positive">
          {done}
        </FieldResult>
      ) : null}
      {hint ? (
        <div id={hintId} className="text-body-sm text-fg-muted">
          {hint}
        </div>
      ) : null}
    </div>
  );
}

function FieldResult({
  id,
  icon: Icon,
  tone,
  children,
}: {
  id: string;
  icon: LucideIcon;
  tone: string;
  children: ReactNode;
}) {
  return (
    <p id={id} className={`flex items-start gap-1.5 text-body-sm ${tone}`}>
      <Icon aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
      {children}
    </p>
  );
}
