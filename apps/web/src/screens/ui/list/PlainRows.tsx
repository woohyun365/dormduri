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

export const row = 'flex w-full items-center gap-3.5 text-left text-body';
const heights = {
  usual: 'min-h-15',
  noted: 'min-h-15 py-3.5',
  dense: 'min-h-12.5',
  denseNoted: 'min-h-15 py-2.75',
};

export function Parts({ label, note, value, valueTone = 'strong' }: Omit<PlainRowParts, 'dense'>) {
  return (
    <>
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className={`wrap-anywhere ${note ? 'font-semibold' : 'font-medium'}`}>{label}</span>
        {note ? <span className="text-body-sm text-fg-quiet">{note}</span> : null}
      </span>
      {value ? (
        <span className={`max-w-2/3 min-w-0 text-right wrap-anywhere ${valueTones[valueTone]}`}>
          {value}
        </span>
      ) : null}
    </>
  );
}

export const heightOf = ({ note, dense }: Pick<PlainRowParts, 'note' | 'dense'>) =>
  note ? heights[dense ? 'denseNoted' : 'noted'] : heights[dense ? 'dense' : 'usual'];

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
            className={`size-5 shrink-0 text-fg-subtle-large ${arrow === 'from-md' ? 'max-md:hidden' : ''}`}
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
