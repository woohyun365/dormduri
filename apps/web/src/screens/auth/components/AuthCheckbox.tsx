import { Check } from 'lucide-react';
import { useId, type ReactNode, type Ref } from 'react';

// A square checkbox: input radius, one-pixel edge, the brand fill and a
// line check when on. The whole label row is the target; a hint under it is tied to the box.
export function AuthCheckbox({
  label,
  hint,
  checked,
  onChange,
  disabled,
  strong = false,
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
  /** Ids of other elements that describe the box (the summary of what is agreed to). */
  describedBy?: string;
  inputRef?: Ref<HTMLInputElement>;
}) {
  const hintId = useId();
  const description = [hint ? hintId : null, describedBy ?? null].filter(Boolean).join(' ');
  return (
    <div className="flex flex-col">
      <label
        className={`flex min-h-target-min cursor-pointer items-center gap-3 has-disabled:cursor-not-allowed ${strong ? 'text-body font-medium' : 'text-body-sm'}`}
      >
        <span className="relative flex size-5 shrink-0">
          <input
            ref={inputRef}
            type="checkbox"
            checked={checked}
            onChange={(event) => onChange(event.target.checked)}
            disabled={disabled}
            aria-describedby={description || undefined}
            className="peer size-5 appearance-none rounded-input border border-stroke-neutral bg-layer-default checked:border-brand-solid checked:bg-brand-solid focus-visible:focus-ring disabled:cursor-not-allowed"
          />
          <Check
            aria-hidden="true"
            strokeWidth={3}
            className="pointer-events-none invisible absolute inset-0 m-auto size-3.5 text-fg-on-brand peer-checked:visible"
          />
        </span>
        {label}
      </label>
      {hint ? (
        <p id={hintId} className="pl-8 text-label text-fg-muted">
          {hint}
        </p>
      ) : null}
    </div>
  );
}
