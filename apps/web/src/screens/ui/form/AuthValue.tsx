import { CircleCheck } from 'lucide-react';
import type { ReactNode } from 'react';

// A value the screen states, not a field: the address a code was asked for, the verified email. A verified value
// carries a check and the words beside the label (Owner 2026-12-09); the card stays quiet, so it does not read as a
// field that passed a check, and the state is in an icon and words rather than color alone.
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
    <dl className="flex flex-col gap-0.5 rounded-control border border-stroke-subtle bg-layer-floating px-3 py-2.5">
      <dt className="flex items-center justify-between gap-2 text-body-sm text-fg-muted">
        {label}
        {badge ? (
          <span className="inline-flex shrink-0 items-center gap-1 rounded-control bg-positive-weak px-2 py-0.5 text-label font-medium text-fg-positive">
            <CircleCheck aria-hidden="true" className="size-3.5" />
            {badge}
          </span>
        ) : null}
      </dt>
      <dd className="text-body font-medium break-all">{value}</dd>
    </dl>
  );
}
