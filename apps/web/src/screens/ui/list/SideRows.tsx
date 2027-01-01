import type { Route } from 'next';
import { ChevronRight } from 'lucide-react';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { LoadStatus } from '../feedback/LoadStatus';
import { Bar, Skeleton } from '../feedback/Skeleton';
import { activityCopy } from '../model/activityCopy';
import { phaseOf, type LoadState } from '../model/loadState';
import { PickBox, type RowPick } from './Picking';
import { PlainList } from './PlainRows';

// The rows of a list that has what it opens beside it (PanesPage): a page's rows (PlainRow) until then, and from there closer
// ones with the open one on a grey face, marked as the current page. Both are one element, so a list keeps its place and its
// focus while the window changes. Nothing but space parts them beside the pane.

const row =
  'flex min-h-15 w-full items-center gap-x-3.5 rounded-control text-left text-body focus-visible:focus-ring panes:min-h-0 panes:rounded-panel panes:px-3 panes:py-2.5';

export function SideRow({
  href,
  label,
  note,
  value,
  valueFirst = false,
  dense = false,
  current = false,
  pick,
}: {
  href: Route;
  label: ReactNode;
  /** The line under the name. */
  note: ReactNode;
  /** The state, at the row's end. */
  value?: ReactNode;
  /** Beside the pane the state opens the line under the name, where a long name needs the whole width. */
  valueFirst?: boolean;
  /** Closer rows, for a long list that is looked up and not chosen from. */
  dense?: boolean;
  /** The row of what is open beside the list. */
  current?: boolean;
  /** While rows are picked the whole row ticks its box and opens nothing. */
  pick?: RowPick;
}) {
  const look = `${row} ${dense ? 'py-2.75' : 'py-3.5'} ${current ? 'panes:bg-control-fill' : ''}`;
  const parts = (
    <span
      className={`flex min-w-0 flex-1 items-center gap-x-3.5 ${valueFirst ? 'panes:flex-wrap panes:gap-x-0 panes:gap-y-0.5' : ''}`}
    >
      <span
        className={`flex min-w-0 flex-1 flex-col gap-0.5 ${valueFirst ? 'panes:contents' : ''}`}
      >
        <span className={`font-semibold wrap-anywhere ${valueFirst ? 'panes:w-full' : ''}`}>
          {label}
        </span>
        <span className={`text-body-sm text-fg-quiet ${valueFirst ? 'panes:order-1' : ''}`}>
          {valueFirst && value ? (
            <span aria-hidden="true" className="hidden whitespace-pre panes:inline">
              {' · '}
            </span>
          ) : null}
          {note}
        </span>
      </span>
      {value ? (
        <span
          className={`max-w-2/3 min-w-0 text-right font-semibold wrap-anywhere ${valueFirst ? 'panes:text-body-sm' : ''}`}
        >
          {value}
        </span>
      ) : null}
    </span>
  );
  if (pick)
    return (
      <li>
        <label className={`${look} cursor-pointer panes:gap-x-4`}>
          <PickBox {...pick} />
          {parts}
        </label>
      </li>
    );
  return (
    <li>
      <Link href={href} aria-current={current ? 'page' : undefined} className={look}>
        {parts}
        <ChevronRight
          aria-hidden="true"
          className="size-5 shrink-0 text-fg-subtle-large max-md:hidden panes:hidden"
        />
      </Link>
    </li>
  );
}

/** A group of the rows: under a line that parts it from the one before, and beside the pane under its name alone. */
export function SideSection({
  id,
  title,
  children,
}: {
  /** The title's, which names the section. */
  id: string;
  title: string;
  children: ReactNode;
}) {
  return (
    <section
      aria-labelledby={id}
      className="border-t border-stroke-subtle pt-6 pb-4 first:border-t-0 first:pt-0 last:pb-0 panes:border-t-0 panes:pt-0 panes:pb-3.5"
    >
      <h2
        id={id}
        className="text-body-sm font-semibold text-fg-quiet panes:flex panes:min-h-target-primary panes:items-center panes:px-3"
      >
        {title}
      </h2>
      {children}
    </section>
  );
}

/**
 * How the read of a list beside what is open goes. The list only helps what is open: when it cannot load it says so in one
 * line, over its last rows if it has them, and the page goes on (fe.ds.windows-and-notices).
 */
export function SideListStatus({ list }: { list: LoadState<unknown> }) {
  const copy = activityCopy.pane;
  const phase = phaseOf(list);
  return (
    <>
      <LoadStatus side status={phase} copy={copy.load}>
        <BlankSideRows rows={6} />
      </LoadStatus>
      {phase === 'unavailable' || phase === 'outdated' || phase === 'retrying' ? (
        <p className="px-3 py-2.5 text-body-sm text-fg-quiet">{copy.failed}</p>
      ) : null}
    </>
  );
}

/** The rows beside what is open while the list is read. */
function BlankSideRows({ rows }: { rows: number }) {
  return (
    <Skeleton>
      <PlainList>
        {Array.from({ length: rows }, (_, at) => (
          <li key={at} className="flex flex-col gap-0.5 px-3 py-2.5 text-body">
            <Bar className={at % 2 ? 'w-36' : 'w-52'} />
            <span className="text-body-sm">
              <Bar className="w-24" />
            </span>
          </li>
        ))}
      </PlainList>
    </Skeleton>
  );
}
