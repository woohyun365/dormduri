import type {
  InputHTMLAttributes,
  ReactNode,
  SelectHTMLAttributes,
  TextareaHTMLAttributes,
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

export function TextField({
  id,
  label,
  hint,
  ...props
}: InputHTMLAttributes<HTMLInputElement> & {
  readonly id: string;
  readonly label: string;
  readonly hint?: string;
}) {
  return (
    <FieldFrame id={id} label={label} hint={hint}>
      <input
        id={id}
        aria-describedby={hint ? `${id}-hint` : undefined}
        className={CONTROL}
        {...props}
      />
    </FieldFrame>
  );
}

export function TextAreaField({
  id,
  label,
  hint,
  ...props
}: TextareaHTMLAttributes<HTMLTextAreaElement> & {
  readonly id: string;
  readonly label: string;
  readonly hint?: string;
}) {
  return (
    <FieldFrame id={id} label={label} hint={hint}>
      <textarea
        id={id}
        rows={3}
        aria-describedby={hint ? `${id}-hint` : undefined}
        className={CONTROL}
        {...props}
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
