'use client';

import { Check } from 'lucide-react';
import { useEffect, useId, useRef, type Ref } from 'react';
import type { Choice } from '@/screens/ui/form/ChoiceGroup';
import { FieldError } from '@/screens/ui/form/FieldError';
import { isHandPress } from '@/screens/ui/form/handPress';

/** How long a pressed choice shows as picked before the next question comes. */
const PICK_SHOWN_MS = 220;

/** A choice with what picking it means, said under its name. */
export type RowChoice<Value extends string> = Choice<Value> & { readonly hint?: string };

// The choices that answer a question, one to a row (Owner 2026-12-28): native radios, so the arrow keys move the choice
// and a screen reader hears a group named by the question. The radio lies clear over its whole row. Pressing it picks the
// row and goes on (`onPress`); a choice moved by the keyboard or set by a screen reader (`isHandPress`) stays, as the
// member may still be going over them, and '다음' goes on. In forced colors, where the faint check of a row not picked
// would look like the picked one's, that row has none.
export function ChoiceRows<Value extends string>({
  labelledBy,
  options,
  value,
  onChange,
  onPress,
  error,
  describedBy,
  firstRef,
}: {
  /** The id of the question's title. */
  labelledBy: string;
  options: readonly RowChoice<Value>[];
  value: Value | null;
  onChange: (value: Value) => void;
  /** A row was pressed with a pointer, picked before or not. */
  onPress: (value: Value) => void;
  error?: string;
  describedBy?: string;
  /** The first choice, which takes the focus when no answer is given. */
  firstRef?: Ref<HTMLInputElement>;
}) {
  const id = useId();
  const errorId = `${id}-error`;
  const pressRef = useRef<number>(undefined);
  const downRef = useRef<PointerEvent | null>(null);
  useEffect(() => () => window.clearTimeout(pressRef.current), []);
  return (
    <div
      role="radiogroup"
      aria-labelledby={labelledBy}
      aria-invalid={error ? true : undefined}
      aria-describedby={
        [error ? errorId : null, describedBy].filter(Boolean).join(' ') || undefined
      }
      className="flex flex-col gap-2"
    >
      <div className="flex flex-col">
        {options.map((option, at) => (
          <label
            key={option.value}
            className="relative flex min-h-16 airy:min-h-17.75 items-center justify-between gap-3 border-b border-stroke-subtle text-title-3 font-semibold has-checked:text-fg-brand has-focus-visible:focus-ring"
          >
            <input
              ref={at === 0 ? firstRef : undefined}
              type="radio"
              name={id}
              value={option.value}
              checked={option.value === value}
              onChange={() => onChange(option.value)}
              onPointerDown={(event) => {
                downRef.current = event.nativeEvent;
              }}
              onPointerCancel={() => {
                downRef.current = null;
              }}
              onClick={(event) => {
                const down = downRef.current;
                downRef.current = null;
                if (!isHandPress(down, event.nativeEvent)) return;
                window.clearTimeout(pressRef.current);
                pressRef.current = window.setTimeout(() => onPress(option.value), PICK_SHOWN_MS);
              }}
              className="peer absolute inset-0 size-full cursor-pointer opacity-0"
            />
            {option.hint ? (
              <span className="flex flex-col gap-0.5 py-3.5">
                <span>{option.label}</span>{' '}
                <span className="text-body-sm font-normal text-fg-quiet">{option.hint}</span>
              </span>
            ) : (
              option.label
            )}
            <Check
              aria-hidden="true"
              strokeWidth={2.6}
              className="size-6.5 shrink-0 text-fg-subtle-large/45 peer-checked:text-fg-brand forced-colors:invisible forced-colors:peer-checked:visible"
            />
          </label>
        ))}
      </div>
      {error ? <FieldError id={errorId}>{error}</FieldError> : null}
    </div>
  );
}
