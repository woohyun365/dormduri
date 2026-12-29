import { CircleCheck } from 'lucide-react';
import type { ReactNode } from 'react';

const looks = {
  box: {
    list: 'flex flex-col gap-0.5 rounded-control border border-stroke-subtle bg-layer-floating px-3 py-2.5',
    label: 'flex items-center justify-between gap-2 text-body-sm text-fg-quiet',
    value: 'text-body font-medium break-all',
  },
  row: {
    list: 'flex min-h-15 flex-wrap content-center items-center justify-between gap-x-3.5 gap-y-1 text-body',
    label: 'flex shrink-0 flex-wrap items-center gap-2 font-medium',
    value: 'min-w-0 text-right font-semibold wrap-anywhere',
  },
};

// A value the screen states, not a field: the address a code was asked for, the verified email. A verified value
// carries a check and the words beside the label (Owner 2026-12-09); the card stays quiet, so it does not read as a
// field that passed a check, and the state is in an icon and words rather than color alone. In the settings it is a row
// with no box, as the values of their lists are (`row`, Owner 2026-12-28).
export function AuthValue({
  label,
  value,
  badge,
  look = 'box',
}: {
  label: ReactNode;
  value: ReactNode;
  badge?: string;
  look?: keyof typeof looks;
}) {
  return (
    <dl className={looks[look].list}>
      <dt className={looks[look].label}>
        {label}
        {badge ? (
          <span className="inline-flex shrink-0 items-center gap-1 rounded-control bg-positive-weak px-2 py-0.5 text-label font-medium text-fg-positive">
            <CircleCheck aria-hidden="true" className="size-3.5" />
            {badge}
          </span>
        ) : null}
      </dt>
      <dd className={looks[look].value}>{value}</dd>
    </dl>
  );
}
