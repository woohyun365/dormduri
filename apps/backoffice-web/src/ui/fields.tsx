'use client';

import {
  useRef,
  type ChangeEvent,
  type ChangeEventHandler,
  type CompositionEvent,
  type InputHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
} from 'react';
import { Icon } from './icons';

// Form fields: a real <label> above the control and an optional hint the control describes itself with (role and label
// queries, axe). The control boundary keeps 3:1 against the card (WCAG 2.2 SC 1.4.11).
const CONTROL =
  'w-full rounded-control border border-stroke-control bg-layer-default px-control-x py-control-y text-body text-fg-neutral focus-ring';

function FieldFrame({
  id,
  label,
  hint,
  children,
}: {
  readonly id: string;
  readonly label: string;
  readonly hint?: string;
  readonly children: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-label font-semibold text-fg-label">
        {label}
      </label>
      {children}
      {hint ? (
        <p id={`${id}-hint`} className="text-caption text-fg-muted">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

/**
 * A browser lets a Korean syllable go past `maxLength` while it is composed and throws it away when it is done, so the
 * field would show a letter that is never saved. What is past it is taken out at once, before the caret. A text that was
 * already longer stays, and can only get shorter.
 */
function useComposedLength<Box extends HTMLInputElement | HTMLTextAreaElement>(
  onChange: ChangeEventHandler<Box> | undefined,
) {
  const before = useRef<number | null>(null);
  return {
    // Comes before the letter is in the text.
    onCompositionUpdate: ({ currentTarget: box }: CompositionEvent<Box>) => {
      before.current = box.value.length;
    },
    onChange: (event: ChangeEvent<Box>) => {
      const box = event.currentTarget;
      const { value, maxLength, selectionEnd } = box;
      const had = before.current;
      before.current = null;
      const over = had === null || maxLength < 0 ? 0 : value.length - Math.max(maxLength, had);
      if (over > 0) {
        // Null in a field that has no caret to set (`type="email"`).
        const caret = selectionEnd ?? value.length;
        const kept = Math.max(0, caret - over);
        box.value = value.slice(0, kept) + value.slice(caret);
        if (selectionEnd !== null) box.setSelectionRange(kept, kept);
      }
      onChange?.(event);
    },
  };
}

export function TextField({
  id,
  label,
  hint,
  onChange,
  ...props
}: InputHTMLAttributes<HTMLInputElement> & {
  readonly id: string;
  readonly label: string;
  readonly hint?: string;
}) {
  const length = useComposedLength(onChange);
  return (
    <FieldFrame id={id} label={label} hint={hint}>
      <input
        id={id}
        aria-describedby={hint ? `${id}-hint` : undefined}
        className={CONTROL}
        {...props}
        {...length}
      />
    </FieldFrame>
  );
}

export function TextAreaField({
  id,
  label,
  hint,
  onChange,
  ...props
}: TextareaHTMLAttributes<HTMLTextAreaElement> & {
  readonly id: string;
  readonly label: string;
  readonly hint?: string;
}) {
  const length = useComposedLength(onChange);
  return (
    <FieldFrame id={id} label={label} hint={hint}>
      <textarea
        id={id}
        rows={3}
        aria-describedby={hint ? `${id}-hint` : undefined}
        className={CONTROL}
        {...props}
        {...length}
      />
    </FieldFrame>
  );
}

/**
 * A choice from a list. The browser's own arrow sits at the edge and its text starts further in than an input's, so the
 * control draws its arrow itself: the text starts and the arrow ends at the padding every field shares.
 */
export function SelectField({
  id,
  label,
  hint,
  children,
  ...props
}: SelectHTMLAttributes<HTMLSelectElement> & {
  readonly id: string;
  readonly label: string;
  readonly hint?: string;
}) {
  return (
    <FieldFrame id={id} label={label} hint={hint}>
      <div className="grid items-center">
        <select
          id={id}
          aria-describedby={hint ? `${id}-hint` : undefined}
          className={`${CONTROL} col-start-1 row-start-1 appearance-none pr-10`}
          {...props}
        >
          {children}
        </select>
        <span className="pointer-events-none col-start-1 row-start-1 mr-control-x justify-self-end text-fg-muted">
          <Icon name="chevron" className="size-4" />
        </span>
      </div>
    </FieldFrame>
  );
}
