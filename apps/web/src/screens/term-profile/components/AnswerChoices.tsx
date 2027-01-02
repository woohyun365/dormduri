'use client';

import { Check } from 'lucide-react';
import { useEffect, useId, useRef, type Ref } from 'react';
import { isHandPress } from '@/screens/ui/form/handPress';

/** How long a pressed answer shows as picked before the next question comes. */
const PICK_SHOWN_MS = 220;

export type AnswerChoice = {
  readonly value: string;
  readonly label: string;
  /** Said at the end of the row (how many share a room). */
  readonly detail?: string;
};

// The answers of a question, one of them picked: a box to a row, or `tiles` four to a row where they are many and short.
// Native radios, so the arrow keys move the choice and a screen reader hears a group named by the question. Pressing an
// answer with a hand picks it and goes on (`onPress`); one moved by the keyboard or set by a screen reader stays
// (ui/form/handPress), as the member may still be going over them. In forced colors, which take the fills away, a picked
// tile has a thick edge and a picked row its check.
export function AnswerChoices({
  labelledBy,
  describedBy,
  options,
  value,
  onChange,
  onPressStart,
  onPress,
  look = 'rows',
  firstRef,
}: {
  /** The id of the question's title. */
  labelledBy: string;
  describedBy?: string;
  options: readonly AnswerChoice[];
  value: string | null;
  onChange: (value: string) => void;
  /** An answer was pressed with a hand, and the next question is about to come. */
  onPressStart?: () => void;
  onPress?: (value: string) => void;
  look?: 'rows' | 'tiles';
  firstRef?: Ref<HTMLInputElement>;
}) {
  const name = useId();
  const pressRef = useRef<number>(undefined);
  const downRef = useRef<PointerEvent | null>(null);
  useEffect(() => () => window.clearTimeout(pressRef.current), []);
  return (
    <div
      role="radiogroup"
      aria-labelledby={labelledBy}
      aria-describedby={describedBy}
      className={look === 'rows' ? 'mt-6 flex flex-col gap-2.5' : 'mt-6 tile-grid'}
    >
      {options.map((option, at) => (
        <label
          key={option.value}
          className={`relative flex scroll-my-16 items-center has-focus-visible:focus-ring forced-colors:border ${
            look === 'rows'
              ? 'min-h-15.5 gap-3 rounded-choice bg-layer-default px-5 py-3 text-choice font-semibold depth-panel has-checked:picked-panel has-checked:text-fg-brand'
              : tile
          }`}
        >
          <input
            ref={at === 0 ? firstRef : undefined}
            type="radio"
            name={name}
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
              if (!onPress || !isHandPress(down, event.nativeEvent)) return;
              onPressStart?.();
              window.clearTimeout(pressRef.current);
              pressRef.current = window.setTimeout(() => onPress(option.value), PICK_SHOWN_MS);
            }}
            className="peer absolute inset-0 size-full cursor-pointer opacity-0"
          />
          {look === 'tiles' ? (
            option.label
          ) : (
            <>
              <span className="min-w-0 flex-1">{option.label}</span>{' '}
              {option.detail ? (
                <span className="text-body-sm font-normal text-fg-quiet">{option.detail}</span>
              ) : null}
              <Check
                aria-hidden="true"
                className="invisible size-5 shrink-0 text-fg-brand peer-checked:visible"
              />
            </>
          )}
        </label>
      ))}
    </div>
  );
}

/** A short answer among many, picked by its fill. */
export const tile =
  'min-h-12 justify-center rounded-action bg-layer-default text-chip font-medium depth-panel has-checked:bg-brand-solid has-checked:font-bold has-checked:text-fg-on-brand has-checked:shadow-none forced-colors:has-checked:border-4';
