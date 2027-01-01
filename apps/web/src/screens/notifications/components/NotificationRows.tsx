import Link from 'next/link';
import { quietButton } from '@/screens/ui/controls/buttons';
import { PickBox, type Picking } from '@/screens/ui/list';
import { ResultNote } from '@/screens/ui/form';
import { serviceRoute } from '@/screens/ui/nav';
import { notificationCopy, notificationSentence } from '../model/notificationCopy';
import type { NotificationRow } from '../model/notificationRows';
import { kindMarks } from './kindMarks';

export type RowReading = {
  /** The row whose read mark failed. It says so while it is unread. */
  readFailed?: string;
  /** An unread row was opened or pressed. */
  onRead?: (id: string) => void;
  /** While rows are picked a row ticks its box, and is neither opened nor read. */
  picking?: Picking;
};

// The rows of the inbox and of the window under the bell (Owner 2026-12-28): what it is about in a circle, the sentence,
// and when. An unread row has a pale brand face, a dot and a brand-colored time. No boxes and no lines between the rows. A
// row that opens a page is one link; one that opens nothing yet is a button that marks it read.
export function NotificationRows({
  rows,
  label,
  place = 'page',
  readFailed,
  onRead,
  picking,
}: {
  rows: readonly NotificationRow[];
  label: string;
  /** The page's rows reach past its column by the page's own margin; the window's end at its sides. */
  place?: keyof typeof places;
} & RowReading) {
  return (
    <ul aria-label={label} className={`flex flex-col ${places[place].list}`}>
      {rows.map((row) => (
        <Row
          key={row.id}
          row={row}
          place={place}
          failed={row.unread && row.id === readFailed}
          onRead={onRead}
          picking={picking}
        />
      ))}
    </ul>
  );
}

// From md the page's column no longer reaches the screen's sides, so an unread face there is a round band of its own.
const places = {
  page: { list: '-mx-gutter md:gap-1', item: 'md:rounded-sheet', row: 'px-gutter' },
  window: { list: '', item: '', row: 'px-5' },
} as const;

function Row({
  row,
  place,
  failed,
  onRead,
  picking,
}: {
  row: NotificationRow;
  place: keyof typeof places;
  failed: boolean;
  onRead?: (id: string) => void;
  picking?: Picking;
}) {
  const { unread, path, sender, fromMember, at } = row;
  const { name, rest } = notificationSentence(row);
  const { item, row: sides } = places[place];
  const className = `flex w-full items-start gap-3.5 py-3 text-left focus-visible:focus-ring-inset ${item} ${sides}`;
  const press = unread ? () => onRead?.(row.id) : undefined;
  const body = (
    <>
      <KindMark row={row} />
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="text-body break-words text-fg-neutral">
          {unread ? <span className="sr-only">{notificationCopy.unread} </span> : null}
          {name ? <strong className="font-bold">{name}</strong> : null}
          {rest}
        </span>
        <span className={`text-body-sm ${unread ? 'font-bold text-fg-brand' : 'text-fg-quiet'}`}>
          {/* Who it is from is only read out; a member is in the sentence. */}
          {sender && !fromMember ? <span className="sr-only">{sender} · </span> : null}
          {at}
        </span>
      </span>
      <span
        aria-hidden="true"
        className={`size-2.5 shrink-0 self-center rounded-full ${unread ? 'bg-brand-stroke' : ''}`}
      />
    </>
  );
  return (
    <li className={`${item} ${unread ? 'bg-unread-weak' : ''}`}>
      {picking?.picked ? (
        <label className={`${className} cursor-pointer`}>
          <span className="flex self-center">
            <PickBox checked={picking.picked.has(row.id)} onChange={() => picking.onPick(row.id)} />
          </span>
          {body}
        </label>
      ) : path ? (
        <Link href={serviceRoute(path)} onClick={press} className={className}>
          {body}
        </Link>
      ) : (
        // It stays a button when there is nothing left to do, so the focus on it is not lost.
        <button
          type="button"
          onClick={press}
          aria-disabled={press ? undefined : 'true'}
          className={`${className} aria-disabled:cursor-default`}
        >
          {body}
          {press ? <span className="sr-only">{notificationCopy.markRead}</span> : null}
        </button>
      )}
      {failed ? (
        <div className={`pb-3 ${sides}`}>
          <ResultNote
            tone="danger"
            title={notificationCopy.readFailed.title}
            detail={notificationCopy.readFailed.detail}
          />
        </div>
      ) : null}
    </li>
  );
}

/** The picture of the row's kind, or the first letter of the other member's nickname. The sentence says the same. */
function KindMark({ row: { kind, sender, fromMember } }: { row: NotificationRow }) {
  const { picture, face } = kindMarks[kind];
  const letter = fromMember && sender ? [...sender][0] : undefined;
  return (
    <span
      aria-hidden="true"
      className={`flex size-12 shrink-0 items-center justify-center rounded-full ${face}`}
    >
      {letter ? (
        <span className="text-title-3 font-bold text-fg-on-mark-positive">{letter}</span>
      ) : (
        // eslint-disable-next-line @next/next/no-img-element -- a few KB at its final size; decoded with the words (fe.ds.picture-with-words).
        <img src={picture.src} alt="" decoding="sync" className="size-8.5" />
      )}
    </span>
  );
}

/** Marking every notification read: nothing asked, running, or failed (the rows keep their marks). */
export type MarkAllState = 'idle' | 'pending' | 'failed';

/** Marks every notification read. With none unread it stays, disabled, so the focus on it is not lost. */
export function MarkAllButton({
  anyUnread,
  state,
  onMarkAll,
  look = quietButton,
}: {
  anyUnread: boolean;
  state: MarkAllState;
  onMarkAll?: () => void;
  look?: string;
}) {
  const pending = state === 'pending';
  const markable = anyUnread && !pending;
  return (
    <button
      type="button"
      onClick={markable ? onMarkAll : undefined}
      aria-disabled={markable ? undefined : 'true'}
      className={`${look} aria-disabled:text-fg-muted aria-disabled:no-underline`}
    >
      {pending ? notificationCopy.marking : notificationCopy.markAllRead}
    </button>
  );
}

export function MarkAllFailed() {
  return (
    <ResultNote
      tone="danger"
      title={notificationCopy.markFailed.title}
      detail={notificationCopy.markFailed.detail}
    />
  );
}
