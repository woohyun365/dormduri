import { Check } from 'lucide-react';
import { useId, type ReactNode, type Ref } from 'react';

// A square checkbox: input radius, one-pixel edge, the brand fill and a
// line check when on. The whole label row is the target; a hint under it is tied to the box.
// `plain` is the square one on a page without boxes (Owner 2026-12-29): beside words of the body's size.
// `round` is a row of its own on a page without boxes (Owner 2026-12-28): a larger circle beside the label and its hint,
// all of it the target. The hint stays out of the box's name. `dense` is that row, of either box, where it has to fit a
// phone's first screen with a button: as low as a target may be, with the hint on the label's line where it fits.
// From lg, on a window of some height, it has its room and the hint its line.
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
  look?: 'square' | 'plain' | 'round';
  /** A lower row with the hint on the label's line. */
  dense?: boolean;
  /** Ids of other elements that describe the box (the summary of what is agreed to). */
  describedBy?: string;
  inputRef?: Ref<HTMLInputElement>;
}) {
  const hintId = useId();
  const labelId = useId();
  const round = look === 'round';
  const row = round || dense;
  const box = round ? 'size-6.5' : 'size-5.5';
  const description = [hint ? hintId : null, describedBy ?? null].filter(Boolean).join(' ');
  return (
    <div className="flex flex-col">
      <label
        className={`flex cursor-pointer items-center ${dense ? `min-h-target-primary py-1 ${round ? (strong ? 'lg:airy:min-h-17.5' : 'lg:airy:min-h-14') : 'lg:airy:items-start'}` : round ? 'min-h-16 py-2' : 'min-h-target-min'} ${round ? 'gap-3.5' : 'gap-3'} ${round && strong ? 'text-title-3 font-bold' : strong ? 'text-body font-medium' : round && hint ? 'text-body font-semibold' : row || look === 'plain' ? 'text-body' : 'text-body-sm'}`}
      >
        <span className={`relative flex shrink-0 ${box}`}>
          <input
            ref={inputRef}
            type="checkbox"
            checked={checked}
            onChange={(event) => onChange(event.target.checked)}
            disabled={disabled}
            aria-labelledby={row ? labelId : undefined}
            aria-describedby={description || undefined}
            className={`peer appearance-none border ${box} ${round ? 'rounded-full' : 'rounded-input'} border-stroke-neutral bg-layer-default checked:border-brand-solid checked:bg-brand-solid focus-visible:focus-ring`}
          />
          <Check
            aria-hidden="true"
            strokeWidth={3}
            className={`pointer-events-none invisible absolute inset-0 m-auto text-fg-on-brand peer-checked:visible ${round ? 'size-4' : 'size-3.5'}`}
          />
        </span>
        {row ? (
          <span
            className={`flex min-w-0 ${dense ? 'flex-wrap items-baseline gap-x-2 lg:airy:flex-col lg:airy:gap-0.5' : 'flex-col gap-0.5'}`}
          >
            <span id={labelId}>{label}</span>
            {hint ? (
              <span id={hintId} className="text-body-sm font-normal text-fg-quiet">
                {hint}
              </span>
            ) : null}
          </span>
        ) : (
          label
        )}
      </label>
      {hint && !row ? (
        <p id={hintId} className="pl-8.5 text-label text-fg-quiet">
          {hint}
        </p>
      ) : null}
    </div>
  );
}
