import { Check } from 'lucide-react';
import { useId, type ReactNode, type Ref } from 'react';

// A square checkbox: input radius, one-pixel edge, the brand fill and a
// line check when on. The whole label row is the target; a hint under it is tied to the box.
// `plain` is the square one on a page without boxes (Owner 2026-12-29): a little larger, beside words of the body's size.
// `round` is a row of its own on a page without boxes (Owner 2026-12-28): a larger circle beside the label and its hint,
// all of it the target. The hint stays out of the box's name.
export function Checkbox({
  label,
  hint,
  checked,
  onChange,
  disabled,
  strong = false,
  look = 'square',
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
  /** Ids of other elements that describe the box (the summary of what is agreed to). */
  describedBy?: string;
  inputRef?: Ref<HTMLInputElement>;
}) {
  const hintId = useId();
  const labelId = useId();
  const round = look === 'round';
  const box = { square: 'size-5', plain: 'size-5.5', round: 'size-6.5' }[look];
  const description = [hint ? hintId : null, describedBy ?? null].filter(Boolean).join(' ');
  return (
    <div className="flex flex-col">
      <label
        className={`flex cursor-pointer items-center ${round ? 'min-h-16 gap-3.5 py-2' : 'min-h-target-min gap-3'} ${strong || round ? 'text-body font-medium' : look === 'plain' ? 'text-body' : 'text-body-sm'}`}
      >
        <span className={`relative flex shrink-0 ${box}`}>
          <input
            ref={inputRef}
            type="checkbox"
            checked={checked}
            onChange={(event) => onChange(event.target.checked)}
            disabled={disabled}
            aria-labelledby={round ? labelId : undefined}
            aria-describedby={description || undefined}
            className={`peer appearance-none border ${box} ${round ? 'rounded-full' : 'rounded-input'} border-stroke-neutral bg-layer-default checked:border-brand-solid checked:bg-brand-solid focus-visible:focus-ring`}
          />
          <Check
            aria-hidden="true"
            strokeWidth={3}
            className={`pointer-events-none invisible absolute inset-0 m-auto text-fg-on-brand peer-checked:visible ${round ? 'size-4' : 'size-3.5'}`}
          />
        </span>
        {round ? (
          <span className="flex min-w-0 flex-col gap-0.5">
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
      {hint && !round ? (
        <p id={hintId} className="pl-8 text-label text-fg-quiet">
          {hint}
        </p>
      ) : null}
    </div>
  );
}
