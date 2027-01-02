import type { Route } from 'next';
import { ChevronRight } from 'lucide-react';
import Link from 'next/link';
import type { ReactNode } from 'react';

// Rows with no box around them (Owner 2026-12-28): the name on the left with a line under it when it has one, the value on
// the right and an arrow on a row that opens a page. Space parts the rows and a thin line parts the sections. A row that
// opens a page is one link.

/** A group of rows, under a line that parts it from the group before. */
export function PlainSection({
  id,
  title,
  titleHidden = false,
  children,
}: {
  /** The title's, which names the section. */
  id: string;
  title: string;
  /** The title is for a screen reader only: the rows, or from lg the page's title beside its menu, say it to the eye. */
  titleHidden?: boolean | 'beside-menu';
  children: ReactNode;
}) {
  return (
    <section
      aria-labelledby={id}
      className="border-t border-stroke-subtle pt-6 pb-4 first:border-t-0 first:pt-0 last:pb-0"
    >
      <h2
        id={id}
        className={
          titleHidden === true
            ? 'sr-only'
            : `text-body-sm font-semibold text-fg-quiet ${titleHidden ? 'lg:sr-only' : ''}`
        }
      >
        {title}
      </h2>
      {children}
    </section>
  );
}

export function PlainList({ label, children }: { label?: string; children: ReactNode }) {
  return (
    <ul aria-label={label} className="flex flex-col">
      {children}
    </ul>
  );
}

export type PlainRowParts = {
  label: ReactNode;
  /** A line about the row under its name. */
  note?: ReactNode;
  /** The value now, at the row's end. */
  value?: ReactNode;
  /**
   * `quiet` for a value that only goes with the name (a version), not what the page is read for; `beside-menu` for one
   * that is quiet in a list of ways and is what the page is read for from lg, where a menu holds the ways.
   */
  valueTone?: PlainRowValueTone;
  /** Closer rows, for a long list that is looked up and not chosen from. */
  dense?: boolean;
  /** `panel`: a row on a panel (panel-surface), a little lower, and its value smaller than its name. */
  size?: 'plain' | 'panel';
};

type PlainRowWay =
  | {
      href: Route;
      /** `from-md` where a phone's row ends in its value, a word in its tone, with no room to spare for an arrow. */
      arrow?: 'always' | 'from-md';
    }
  | { href?: undefined; arrow?: never };

const valueTones = {
  strong: 'font-semibold',
  quiet: 'text-fg-quiet',
  'beside-menu': 'text-fg-quiet lg:font-semibold lg:text-fg-neutral',
};

export type PlainRowValueTone = keyof typeof valueTones;

export const row = 'flex w-full items-center text-left text-body';
const heights = {
  usual: 'min-h-15 gap-3.5',
  noted: 'min-h-15 gap-3.5 py-3.5',
  dense: 'min-h-12.5 gap-3.5',
  denseNoted: 'min-h-15 gap-3.5 py-2.75',
  panel: 'min-h-14 gap-3 py-1',
  panelNoted: 'min-h-19 gap-3 py-2.5',
};

export function Parts({
  label,
  note,
  value,
  valueTone = 'strong',
  size = 'plain',
}: Omit<PlainRowParts, 'dense'>) {
  // On a panel a long value gives way first, so the name keeps its line up to 3/5 of the row.
  const inPanel = size === 'panel';
  return (
    <>
      <span
        className={`flex flex-col gap-0.5 ${inPanel && value ? 'max-w-3/5 shrink-0' : 'min-w-0 flex-1'}`}
      >
        <span className={`wrap-anywhere ${note ? 'font-semibold' : 'font-medium'}`}>{label}</span>
        {note ? <span className="text-body-sm text-fg-quiet">{note}</span> : null}
      </span>
      {value ? (
        <span
          className={`text-right wrap-anywhere ${valueTones[valueTone]} ${inPanel ? 'min-w-0 flex-1 text-body-sm' : 'max-w-2/3 min-w-0'}`}
        >
          {value}
        </span>
      ) : null}
    </>
  );
}

export const heightOf = ({ note, dense, size }: Pick<PlainRowParts, 'note' | 'dense' | 'size'>) => {
  if (size === 'panel') return heights[note ? 'panelNoted' : 'panel'];
  return note ? heights[dense ? 'denseNoted' : 'noted'] : heights[dense ? 'dense' : 'usual'];
};

export function PlainRow({
  href,
  arrow = 'always',
  tone,
  ...parts
}: PlainRowParts & PlainRowWay & { tone?: 'danger' }) {
  const look = `${row} ${heightOf(parts)} ${tone === 'danger' ? 'text-fg-danger' : ''}`;
  return (
    <li>
      {href ? (
        <Link href={href} className={`${look} rounded-control focus-visible:focus-ring`}>
          <Parts {...parts} />
          <ChevronRight
            aria-hidden="true"
            className={`size-5 shrink-0 ${parts.size === 'panel' ? 'text-fg-quiet' : 'text-fg-subtle-large'} ${arrow === 'from-md' ? 'max-md:hidden' : ''}`}
          />
        </Link>
      ) : (
        <div className={look}>
          <Parts {...parts} />
        </div>
      )}
    </li>
  );
}

/** A row still blank: bars for its parts and, for one that opens a page, the room of its arrow. */
export function BlankPlainRow({ opens = false, ...parts }: PlainRowParts & { opens?: boolean }) {
  return (
    <li className={`${row} ${heightOf(parts)}`}>
      <Parts {...parts} />
      {opens ? <span className="size-5 shrink-0" /> : null}
    </li>
  );
}
