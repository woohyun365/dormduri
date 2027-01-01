import { CircleCheck } from 'lucide-react';
import type { ReactNode } from 'react';

// A value the screen states, not a field: the address a code was asked for, the verified email. A verified value
// carries a check and the words beside the label (Owner 2026-12-09), so the state is in an icon and words rather than
// color alone. It is a row with no box, as the values of the settings' lists are (Owner 2026-12-28). Where large text leaves
// the value a line of its own, a value of two lines starts where its name does.
export function AuthValue({
  label,
  value,
  badge,
}: {
  label: ReactNode;
  value: ReactNode;
  badge?: string;
}) {
  return (
    <div className="@container">
      <dl className="flex min-h-15 flex-wrap content-center items-center justify-between gap-x-3.5 gap-y-1 text-body">
        <dt className="flex max-w-full shrink-0 flex-wrap items-center gap-2 font-medium">
          {label}
          {badge ? (
            <span className="inline-flex shrink-0 items-center gap-1 rounded-control bg-positive-weak px-2 py-0.5 text-label font-medium text-fg-positive">
              <CircleCheck aria-hidden="true" className="size-3.5" />
              {badge}
            </span>
          ) : null}
        </dt>
        <dd className="min-w-0 text-right font-semibold wrap-anywhere cramped:text-left">
          {value}
        </dd>
      </dl>
    </div>
  );
}
