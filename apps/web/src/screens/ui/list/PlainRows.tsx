import type { Route } from 'next';
import { ChevronRight } from 'lucide-react';
import Link from 'next/link';
import type { ReactNode } from 'react';

// Rows with no box around them (Owner 2026-12-28): the name on the left with a line under it when it has one, the value on
// the right and an arrow on a row that opens a page. Space parts the rows and a thin line parts the sections. A row that
// opens a page is one link, and one that acts in place (logging out) one button.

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
            : `pb-1 text-body-sm font-medium text-fg-muted ${titleHidden ? 'lg:sr-only' : ''}`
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

type PlainRowParts = {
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
  | { href: Route; onPress?: never; holding?: never }
  | {
      href?: undefined;
      onPress: () => void;
      /** What it does is running: it takes no press and keeps the focus. */
      holding?: boolean;
    }
  | { href?: undefined; onPress?: undefined; holding?: never };

const valueTones = {
  strong: 'font-bold',
  quiet: 'text-fg-muted',
  'beside-menu': 'text-fg-muted lg:font-bold lg:text-fg-neutral',
};

export type PlainRowValueTone = keyof typeof valueTones;

const row = 'flex w-full items-center gap-3.5 text-left text-body';
const heights = { usual: 'min-h-15', noted: 'min-h-15 py-3.5', dense: 'min-h-12.5' };

function Parts({ label, note, value, valueTone = 'strong' }: Omit<PlainRowParts, 'dense'>) {
  return (
    <>
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="font-medium wrap-anywhere">{label}</span>
        {note ? <span className="text-body-sm text-fg-muted">{note}</span> : null}
      </span>
      {value ? (
        <span className={`max-w-2/3 min-w-0 text-right wrap-anywhere ${valueTones[valueTone]}`}>
          {value}
        </span>
      ) : null}
    </>
  );
}

const heightOf = ({ note, dense }: Pick<PlainRowParts, 'note' | 'dense'>) =>
  dense ? heights.dense : note ? heights.noted : heights.usual;

export function PlainRow({
  href,
  onPress,
  holding = false,
  tone,
  ...parts
}: PlainRowParts & PlainRowWay & { tone?: 'danger' }) {
  const look = `${row} ${heightOf(parts)} ${tone === 'danger' ? 'text-fg-danger' : ''}`;
  const pressed = `${look} rounded-control focus-visible:focus-ring`;
  return (
    <li>
      {href ? (
        <Link href={href} className={pressed}>
          <Parts {...parts} />
          <ChevronRight aria-hidden="true" className="size-5 shrink-0 text-fg-muted" />
        </Link>
      ) : onPress ? (
        <button
          type="button"
          onClick={holding ? undefined : onPress}
          aria-disabled={holding ? 'true' : undefined}
          className={`${pressed} aria-disabled:text-fg-muted`}
        >
          <Parts {...parts} />
        </button>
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
