import type { Route } from 'next';
import { ChevronRight, type LucideIcon } from 'lucide-react';
import Link from 'next/link';
import type { ReactNode } from 'react';

// Rows of one bordered list (the shadcn Item shape): an optional icon, a title, a line under it and a small meta
// line, and on the right a status or an action. A row that opens a page is one link with an arrow. An unread row
// says so in words for screen readers and shows a dot and a bold title, never color alone. The row of the page open
// beside the list (the list beside a detail page) is marked as the current page, with a bar on its left and a weak
// brand face.
export function ItemList({ label, children }: { label?: string; children: ReactNode }) {
  return (
    <ul
      aria-label={label}
      className="flex flex-col divide-y divide-stroke-subtle rounded-panel border border-stroke-subtle bg-layer-default"
    >
      {children}
    </ul>
  );
}

export function ItemRow({
  href,
  icon: Icon,
  title,
  description,
  meta,
  trailing,
  unread = false,
  unreadLabel,
  below,
  after,
  current = false,
}: {
  href?: string;
  icon?: LucideIcon;
  title: ReactNode;
  description?: ReactNode;
  meta?: ReactNode;
  /** A status badge or an action button at the row's end. */
  trailing?: ReactNode;
  unread?: boolean;
  /** Read before the title of an unread row ('안 읽음'). */
  unreadLabel?: string;
  /** An action under the lines of a row that does not open a page (an appeal link). */
  below?: ReactNode;
  /** A part under the whole row, as wide as the row (a question asked in the row before an action). */
  after?: ReactNode;
  /** The row of the page open beside the list. */
  current?: boolean;
}) {
  const body = (
    <>
      {Icon ? (
        <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-full border border-stroke-subtle bg-layer-basement">
          <Icon aria-hidden="true" className="size-4 text-fg-muted" />
        </span>
      ) : null}
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className={`text-body-sm text-fg-neutral ${unread ? 'font-bold' : 'font-medium'}`}>
          {unread && unreadLabel ? <span className="sr-only">{unreadLabel} </span> : null}
          {title}
        </span>
        {description ? <span className="text-body-sm text-fg-muted">{description}</span> : null}
        {meta ? <span className="text-label text-fg-muted">{meta}</span> : null}
        {below ? <span className="pt-1.5">{below}</span> : null}
      </span>
      {trailing || unread ? (
        <span className="flex shrink-0 items-center gap-2 self-center">
          {trailing}
          {unread ? (
            <span aria-hidden="true" className="size-2 rounded-full bg-brand-solid" />
          ) : null}
        </span>
      ) : null}
      {href ? (
        <ChevronRight aria-hidden="true" className="size-4 shrink-0 self-center text-fg-muted" />
      ) : null}
    </>
  );
  const row = 'flex items-start gap-3 px-4 py-3.5';
  const here = current
    ? 'relative bg-brand-weak before:absolute before:inset-y-2 before:left-0 before:w-1 before:rounded-full before:bg-brand-solid'
    : '';
  return (
    <li className={`first:rounded-t-panel last:rounded-b-panel ${here}`}>
      {href ? (
        <Link
          href={href as Route}
          aria-current={current ? 'page' : undefined}
          className={`${row} rounded-panel focus-visible:focus-ring`}
        >
          {body}
        </Link>
      ) : (
        <div className={row}>{body}</div>
      )}
      {after ? <div className="px-4 pb-4">{after}</div> : null}
    </li>
  );
}
