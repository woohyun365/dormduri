'use client';

import { CircleAlert, CircleCheck, Eye, EyeOff, X, type LucideIcon } from 'lucide-react';
import { useId, useState, type KeyboardEventHandler, type ReactNode, type Ref } from 'react';
import { passwordVisibilityCopy } from '../model/formCopy';

// A labeled text field the auth and account forms share: semibold label, one-pixel edge,
// control radius. Focus is one edge: the border takes the focus color and the ring sits on it with no gap, so
// the field never reads as a gray line inside a blue one (Owner 2026-12-09); an invalid field's border and ring are
// both the danger color, never red and blue together (Owner 2026-12-29). The error or passed check is an icon and words under the field, tied to it with
// aria-describedby. A password field has a show/hide button and the attributes password managers read
// (autocomplete, no autocapitalize or spellcheck); it never blocks paste. The height is each field's own: with a
// min-height here, the several-line box's own (TextAreaField) would lose to it by its place in the stylesheet.
export const fieldControl =
  'w-full min-w-0 rounded-control border bg-layer-default px-3 text-body text-fg-neutral placeholder:text-fg-subtle focus-visible:focus-ring focus-visible:outline-offset-0 disabled:text-fg-muted';

// The looks of a one-line field. `tall` is the settings' pages' (Owner 2026-12-29): a faint face with no edge on a white
// page, under a label that is always there; it has an edge only when it is focused or invalid, and in forced colors.
// `line` is for a page that asks one thing: large words on a line, which takes the focus color instead of a ring, and
// room for the control at its end; it is a little taller from md (Owner 2026-12-30). Its invalid line stays as thin and in the danger color with the focus, where the text cursor says the place.
export type FieldLook = 'box' | 'tall' | 'line';

/** The `tall` look without its height, corners and side room, for the box of several lines too. */
export const tallFace =
  'w-full min-w-0 border bg-control-fill text-body text-fg-neutral placeholder:text-fg-subtle focus-visible:focus-ring focus-visible:outline-offset-0 disabled:text-fg-muted';
export const tallEdge = 'border-transparent focus-visible:border-stroke-focus';

export const fieldLooks: Record<FieldLook, string> = {
  box: `${fieldControl} min-h-control`,
  tall: `${tallFace} min-h-control rounded-panel px-4`,
  line: 'min-h-control w-full min-w-0 border-b-2 bg-transparent text-title-2 font-semibold text-fg-neutral placeholder:font-medium placeholder:text-fg-subtle-large disabled:text-fg-muted md:min-h-15',
};

const eyeSizes: Record<FieldLook, string> = { box: 'size-4', tall: 'size-5', line: 'size-5.5' };

export const fieldEdge = {
  normal: 'border-stroke-neutral focus-visible:border-stroke-focus',
  invalid: 'border-danger-stroke focus-on-danger',
};

// The hidden outline of a line's focus still shows in forced colors, where every edge has one color.
export const lineEdge = {
  normal: `${fieldEdge.normal} focus-visible:outline-hidden`,
  invalid: `${fieldEdge.invalid} focus-visible:outline-hidden`,
};

const lookEdge: Record<FieldLook, { readonly normal: string; readonly invalid: string }> = {
  box: fieldEdge,
  tall: { ...fieldEdge, normal: tallEdge },
  line: lineEdge,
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
  count,
  error,
  done,
  disabled,
  describedBy,
  inputRef,
  onKeyDown,
  trailing,
  look = 'box',
  labelHidden = false,
  clear,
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
  /** How much is written of what fits, at the end of the label's line. */
  count?: string;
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
  look?: FieldLook;
  /** The page's title names the field to the eye; a screen reader still hears the label. */
  labelHidden?: boolean;
  /** A control at the field's end that empties it, while it holds something. */
  clear?: { readonly label: string; readonly onClear: () => void };
}) {
  const id = useId();
  const resultId = `${id}-result`;
  const hintId = `${id}-hint`;
  const countId = `${id}-count`;
  const [shown, setShown] = useState(false);
  const isPassword = type === 'password';
  const description = [
    error || done ? resultId : null,
    hint ? hintId : null,
    count ? countId : null,
    describedBy ?? null,
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <div className={`flex flex-col ${look === 'line' ? 'gap-3' : 'gap-2'}`}>
      <LabelLine count={count} countId={countId}>
        <label htmlFor={id} className={labelHidden ? 'sr-only' : 'text-body-sm font-semibold'}>
          {label}
        </label>
      </LabelLine>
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
            className={`${fieldLooks[look]} ${lookEdge[look][error ? 'invalid' : 'normal']} ${isPassword || clear ? 'pr-12' : ''}`}
          />
          {isPassword ? (
            <button
              type="button"
              aria-label={shown ? passwordVisibilityCopy.hide : passwordVisibilityCopy.show}
              onClick={() => setShown((current) => !current)}
              disabled={disabled}
              className={`absolute top-1/2 ${look === 'line' ? '-right-2.25' : 'right-1'} flex size-10 -translate-y-1/2 items-center justify-center rounded-control text-fg-quiet focus-visible:focus-ring`}
            >
              {shown ? (
                <EyeOff aria-hidden="true" className={eyeSizes[look]} />
              ) : (
                <Eye aria-hidden="true" className={eyeSizes[look]} />
              )}
            </button>
          ) : clear && value !== '' && !disabled ? (
            <button
              type="button"
              aria-label={clear.label}
              onClick={clear.onClear}
              className="absolute top-1/2 right-0 flex size-target-primary -translate-y-1/2 items-center justify-center rounded-control text-fg-subtle-large focus-visible:focus-ring"
            >
              <X aria-hidden="true" className="size-5.5" />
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
        <div id={hintId} className="text-body-sm text-fg-quiet">
          {hint}
        </div>
      ) : null}
    </div>
  );
}

/** A field's label with, at the end of its line, how much is written of what fits. */
export function LabelLine({
  count,
  countId,
  children,
}: {
  count?: string;
  countId: string;
  children: ReactNode;
}) {
  if (!count) return children;
  return (
    <div className="flex items-baseline justify-between gap-4">
      {children}
      <span id={countId} className="text-body-sm text-fg-quiet tabular-nums">
        {count}
      </span>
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
