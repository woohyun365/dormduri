import type { Route } from 'next';
import { ChevronRight, type LucideIcon } from 'lucide-react';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { Spot } from '../feedback/Skeleton';

// Rows of one bordered list (the shadcn Item shape): an optional icon, a title, a line under it and a small meta
// line, and on the right a status or an action. A row that opens a page is one link with an arrow; a row that acts in
// place (marking itself read) is one button without it. An unread row says so in words for screen readers and shows a
// dot and a bold title, never color alone. The row of the page open beside the list (the list beside a detail page) is
// marked as the current page, with a bar on its left and a weak brand face.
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

type ItemRowParts = {
  icon?: LucideIcon;
  title: ReactNode;
  description?: ReactNode;
  meta?: ReactNode;
  /** A status badge at the row's end; an action button only on a row that opens no page. */
  trailing?: ReactNode;
  unread?: boolean;
  /** Read before the title of an unread row ('안 읽음'). */
  unreadLabel?: string;
  /** A part under the whole row, outside its link, as wide as the row (a question asked before an action). */
  after?: ReactNode;
  /** The row of the page open beside the list. */
  current?: boolean;
};

// A row that opens a page is one link, so it holds no control: a control inside the link would be nested in it.
type ItemRowOpensPage = {
  href: Route;
  /** Runs beside opening the page (marking the row read). */
  onPress?: () => void;
  pressLabel?: never;
  below?: never;
};

// The button stays when there is nothing left to do (no `onPress`), so the focus on it is not lost.
type ItemRowActs = {
  href?: undefined;
  /** What pressing the row does, read after its lines. */
  pressLabel: string;
  onPress?: () => void;
  below?: never;
};

type ItemRowOpensNothing = {
  href?: undefined;
  pressLabel?: undefined;
  onPress?: never;
  /** An action under the lines (an appeal link). */
  below?: ReactNode;
};

const row = 'flex items-start gap-3 px-4 py-3.5';
const edges = 'first:rounded-t-panel last:rounded-b-panel';

function Lines({
  title,
  description,
  meta,
  bold = false,
  children,
}: Pick<ItemRowParts, 'title' | 'description' | 'meta'> & {
  bold?: boolean;
  children?: ReactNode;
}) {
  return (
    <span className="flex min-w-0 flex-1 flex-col gap-0.5">
      <span className={`text-body-sm text-fg-neutral ${bold ? 'font-bold' : 'font-medium'}`}>
        {title}
      </span>
      {description ? <span className="text-body-sm text-fg-muted">{description}</span> : null}
      {meta ? <span className="text-label text-fg-muted">{meta}</span> : null}
      {children}
    </span>
  );
}

/** A row still blank: bars for its lines, a spot for its icon and room for its arrow. */
export function BlankRow({
  icon = false,
  trailing,
  ...lines
}: Pick<ItemRowParts, 'title' | 'description' | 'meta' | 'trailing'> & { icon?: boolean }) {
  return (
    <li className={`${edges} ${row}`}>
      {icon ? <Spot className="mt-0.5 size-8" /> : null}
      <Lines {...lines} />
      {trailing ? <span className="shrink-0 self-center">{trailing}</span> : null}
      <span className="size-4 shrink-0" />
    </li>
  );
}

export function ItemRow({
  href,
  pressLabel,
  onPress,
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
}: ItemRowParts & (ItemRowOpensPage | ItemRowActs | ItemRowOpensNothing)) {
  const body = (
    <>
      {Icon ? (
        <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-full border border-stroke-subtle bg-layer-basement">
          <Icon aria-hidden="true" className="size-4 text-fg-muted" />
        </span>
      ) : null}
      <Lines
        bold={unread}
        title={
          <>
            {unread && unreadLabel ? <span className="sr-only">{unreadLabel} </span> : null}
            {title}
          </>
        }
        description={description}
        meta={meta}
      >
        {below ? <span className="pt-1.5">{below}</span> : null}
      </Lines>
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
  const here = current
    ? 'relative bg-brand-weak before:absolute before:inset-y-2 before:left-0 before:w-1 before:rounded-full before:bg-brand-solid'
    : '';
  return (
    <li className={`${edges} ${here}`}>
      {href ? (
        <Link
          href={href}
          onClick={onPress}
          aria-current={current ? 'page' : undefined}
          className={`${row} rounded-panel focus-visible:focus-ring`}
        >
          {body}
        </Link>
      ) : pressLabel ? (
        <button
          type="button"
          onClick={onPress}
          aria-disabled={onPress ? undefined : 'true'}
          className={`${row} w-full rounded-panel text-left focus-visible:focus-ring aria-disabled:cursor-default`}
        >
          {body}
          {onPress ? <span className="sr-only">{pressLabel}</span> : null}
        </button>
      ) : (
        <div className={row}>{body}</div>
      )}
      {after ? <div className="px-4 pb-4">{after}</div> : null}
    </li>
  );
}
