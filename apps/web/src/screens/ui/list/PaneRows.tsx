import type { Route } from 'next';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { Bar, Skeleton } from '../feedback/Skeleton';

// The rows of the list beside a detail page (ListPane): no box around them, closer and smaller than the list's own, and the
// row of the open page on a grey face, marked as the current page.
export function PaneList({ label, children }: { label?: string; children: ReactNode }) {
  return (
    <ul aria-label={label} className="flex flex-col gap-1">
      {children}
    </ul>
  );
}

const row = 'flex flex-col gap-0.5 rounded-panel px-3 py-2.5 text-body-sm';

export function PaneRow({
  href,
  title,
  note,
  current = false,
}: {
  href: Route;
  title: ReactNode;
  /** The line under the title. */
  note: ReactNode;
  /** The row of the page open beside the list. */
  current?: boolean;
}) {
  return (
    <li>
      <Link
        href={href}
        aria-current={current ? 'page' : undefined}
        className={`${row} focus-visible:focus-ring ${current ? 'bg-control-fill font-bold' : 'font-semibold'}`}
      >
        <span className="wrap-anywhere">{title}</span>
        <span className="font-normal text-fg-quiet">{note}</span>
      </Link>
    </li>
  );
}

/** The rows while the list is read. */
export function BlankPaneRows({ rows }: { rows: number }) {
  return (
    <Skeleton>
      <PaneList>
        {Array.from({ length: rows }, (_, at) => (
          <li key={at} className={row}>
            <Bar className={at % 2 ? 'w-36' : 'w-52'} />
            <Bar className="w-24" />
          </li>
        ))}
      </PaneList>
    </Skeleton>
  );
}
