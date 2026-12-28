import { Check } from 'lucide-react';
import { useId, type ReactNode, type Ref } from 'react';

// A square checkbox: input radius, one-pixel edge, the brand fill and a
// line check when on. The whole label row is the target; a hint under it is tied to the box.
// `round` is a row of its own on a page without boxes (Owner 2026-12-28): a larger circle beside the label and its hint,
// all of it the target. The hint stays out of the box's name. `dense` is the same row where several of them and a button
// have to fit a phone's first screen: as low as a target may be, with the hint on the label's line where it fits.
export function Checkbox({
  label,
  hint,
  checked,
  onChange,
  disabled,
  strong = false,
  look = 'square',
  dense = false,
  describedBy,
  inputRef,
}: {
  label: ReactNode;
  hint?: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
  /** The box that stands for the ones under it (agree to all). */
  strong?: boolean;
  look?: 'square' | 'round';
  /** A lower round row. */
  dense?: boolean;
  /** Ids of other elements that describe the box (the summary of what is agreed to). */
  describedBy?: string;
  inputRef?: Ref<HTMLInputElement>;
}) {
  const hintId = useId();
  const labelId = useId();
  const round = look === 'round';
  const description = [hint ? hintId : null, describedBy ?? null].filter(Boolean).join(' ');
  return (
    <div className="flex flex-col">
      <label
        className={`flex cursor-pointer items-center ${!round ? 'min-h-target-min gap-3' : dense ? 'min-h-target-primary gap-3.5 py-1' : 'min-h-16 gap-3.5 py-2'} ${round && strong ? 'text-title-3 font-bold' : strong || round ? 'text-body font-medium' : 'text-body-sm'}`}
      >
        <span className={`relative flex shrink-0 ${round ? 'size-6.5' : 'size-5'}`}>
          <input
            ref={inputRef}
            type="checkbox"
            checked={checked}
            onChange={(event) => onChange(event.target.checked)}
            disabled={disabled}
            aria-labelledby={round ? labelId : undefined}
            aria-describedby={description || undefined}
            className={`peer appearance-none border ${round ? 'size-6.5 rounded-full' : 'size-5 rounded-input'} border-stroke-neutral bg-layer-default checked:border-brand-solid checked:bg-brand-solid focus-visible:focus-ring`}
          />
          <Check
            aria-hidden="true"
            strokeWidth={3}
            className={`pointer-events-none invisible absolute inset-0 m-auto text-fg-on-brand peer-checked:visible ${round ? 'size-4' : 'size-3.5'}`}
          />
        </span>
        {round ? (
          <span
            className={`flex min-w-0 ${dense ? 'flex-wrap items-baseline gap-x-2' : 'flex-col gap-0.5'}`}
          >
            <span id={labelId}>{label}</span>
            {hint ? (
              <span id={hintId} className="text-body-sm font-normal text-fg-muted">
                {hint}
              </span>
            ) : null}
          </span>
        ) : (
          label
        )}
      </label>
      {hint && !round ? (
        <p id={hintId} className="pl-8 text-label text-fg-muted">
          {hint}
        </p>
      ) : null}
    </div>
  );
}
