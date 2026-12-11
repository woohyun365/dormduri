import { Check } from 'lucide-react';
import { useId } from 'react';

// A square checkbox (C-explore r4, confirm-screens.md): input radius, one-pixel edge, the brand fill and a
// line check when on. The whole label row is the target; a hint under it is tied to the box.
export function AuthCheckbox({
  label,
  hint,
  checked,
  onChange,
  disabled,
}: {
  label: string;
  hint?: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
}) {
  const hintId = useId();
  return (
    <div className="flex flex-col">
      <label className="flex min-h-target-min cursor-pointer items-center gap-3 text-body-sm has-disabled:cursor-not-allowed">
        <span className="relative flex size-5 shrink-0">
          <input
            type="checkbox"
            checked={checked}
            onChange={(event) => onChange(event.target.checked)}
            disabled={disabled}
            aria-describedby={hint ? hintId : undefined}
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
