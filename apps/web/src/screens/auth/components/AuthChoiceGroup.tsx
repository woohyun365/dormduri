'use client';

import { useId, type ReactNode, type Ref } from 'react';
import { FieldError } from './FieldError';

export type Choice<Value extends string> = { readonly value: Value; readonly label: string };

// A few choices side by side, one of them picked (campus, gender): native radios, so the arrow keys move the choice.
// On a phone too narrow for all of them (the three campuses under 375px) the last ones take the next row.
// The picked one has the brand edge, fill and a heavier name besides its dot.
export function AuthChoiceGroup<Value extends string>({
  label,
  options,
  value,
  onChange,
  error,
  note,
  disabled = false,
  firstRef,
}: {
  label: string;
  options: readonly Choice<Value>[];
  value: Value | null;
  onChange: (value: Value) => void;
  error?: string;
  /** A line about the picked choice, read with the group. */
  note?: ReactNode;
  disabled?: boolean;
  /** The first choice, which takes the focus when the group is missing an answer. */
  firstRef?: Ref<HTMLInputElement>;
}) {
  const id = useId();
  const errorId = `${id}-error`;
  const noteId = `${id}-note`;
  const description = [error ? errorId : null, note ? noteId : null].filter(Boolean).join(' ');
  return (
    <fieldset
      role="radiogroup"
      aria-labelledby={`${id}-label`}
      aria-invalid={error ? true : undefined}
      aria-describedby={description || undefined}
      disabled={disabled}
      className="flex min-w-0 flex-col gap-2"
    >
      <legend id={`${id}-label`} className="mb-2 text-body-sm font-medium">
        {label}
      </legend>
      <div className="flex flex-wrap gap-2">
        {options.map((option, at) => (
          <label
            key={option.value}
            className={`flex min-h-target-primary flex-1 cursor-pointer items-center gap-2 rounded-control border bg-layer-default px-3 text-body-sm has-checked:border-brand-stroke has-checked:bg-brand-weak has-checked:font-medium has-disabled:cursor-not-allowed ${error ? 'border-danger-stroke' : 'border-stroke-neutral'}`}
          >
            <input
              ref={at === 0 ? firstRef : undefined}
              type="radio"
              name={id}
              value={option.value}
              checked={option.value === value}
              onChange={() => onChange(option.value)}
              className="size-4 shrink-0 appearance-none rounded-full border border-stroke-neutral bg-layer-default checked:border-4 checked:border-brand-solid focus-visible:focus-ring"
            />
            {option.label}
          </label>
        ))}
      </div>
      {error ? <FieldError id={errorId}>{error}</FieldError> : null}
      {note ? <div id={noteId}>{note}</div> : null}
    </fieldset>
  );
}
