import { useId } from 'react';

// One setting turned on or off where it stands: its name on the left, the switch on the right. The state is in the
// knob's place as well as the color. While the change is saved it shows the side asked for and takes no other press, and
// it is never disabled, so it keeps the keyboard focus. The transparent edges are drawn where the system replaces colors
// (forced colors).
export function Switch({
  label,
  checked,
  onChange,
  pending = false,
}: {
  label: string;
  checked: boolean;
  onChange?: (checked: boolean) => void;
  pending?: boolean;
}) {
  const id = useId();
  return (
    <div className="flex items-center justify-between gap-4">
      <span id={id} className="min-w-0 text-body-sm font-medium">
        {label}
      </span>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-labelledby={id}
        aria-disabled={pending ? 'true' : undefined}
        onClick={pending ? undefined : () => onChange?.(!checked)}
        className="flex min-h-target-primary w-12 shrink-0 items-center rounded-control focus-visible:focus-ring aria-disabled:cursor-not-allowed"
      >
        <span
          aria-hidden="true"
          className={`flex h-7 w-full items-center rounded-full border border-transparent px-0.5 ${
            checked ? 'justify-end bg-brand-solid' : 'justify-start bg-stroke-neutral'
          }`}
        >
          <span className="size-5.5 rounded-full border border-transparent bg-fg-on-brand" />
        </span>
      </button>
    </div>
  );
}
