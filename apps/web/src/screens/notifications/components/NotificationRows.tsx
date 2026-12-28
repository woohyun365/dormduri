import { Bell, Info, LifeBuoy, MessagesSquare, ShieldAlert, type LucideIcon } from 'lucide-react';
import Link from 'next/link';
import { quietButton } from '@/screens/ui/controls/buttons';
import { FormMessage } from '@/screens/ui/form';
import { serviceRoute } from '@/screens/ui/nav';
import { notificationCopy, notificationSentence } from '../model/notificationCopy';
import type { NotificationRow, NotificationRowKind } from '../model/notificationRows';

type Mark = { readonly icon: LucideIcon; readonly color: string };

// The small mark on the sender's circle: an inquiry blue, a report or a measure orange, a chat green, a guide grey. The
// sentence says the same, so the mark is not read out.
const inquiry: Mark = { icon: LifeBuoy, color: 'bg-brand-solid text-fg-on-brand' };
const safety: Mark = { icon: ShieldAlert, color: 'bg-caution-stroke text-layer-default' };
const chat: Mark = { icon: MessagesSquare, color: 'bg-positive-stroke text-layer-default' };
const guide: Mark = { icon: Info, color: 'bg-fg-muted text-layer-default' };

const kindMarks: Record<NotificationRowKind, Mark> = {
  SUPPORT_TICKET_CREATED: inquiry,
  SUPPORT_TICKET_REPLIED: inquiry,
  SUPPORT_TICKET_RESOLVED: inquiry,
  SUPPORT_APPEAL_RESOLVED: inquiry,
  REPORT_RECEIVED: safety,
  REPORT_RESOLVED: safety,
  ENFORCEMENT_APPLIED: safety,
  ENFORCEMENT_LIFTED: safety,
  NICKNAME_ENFORCED: safety,
  NICKNAME_RESTORED: safety,
  PROFILE_FEEDBACK: guide,
  CHAT_THREAD_CREATED: chat,
  UNKNOWN: { ...guide, icon: Bell },
};

export type RowReading = {
  /** The row whose read mark failed. */
  readFailed?: string;
  /** An unread row was opened or pressed. */
  onRead?: (id: string) => void;
};

// The rows of the inbox and of the window under the bell (Owner 2026-12-28): who it is from in a circle, the sentence, and
// when. An unread row has a weak brand face, a dot and a brand-colored time. No boxes and no lines between the rows. A row
// that opens a page is one link; one that opens nothing yet is a button that marks it read.
export function NotificationRows({
  rows,
  label,
  place = 'page',
  readFailed,
  onRead,
}: {
  rows: readonly NotificationRow[];
  label: string;
  /** The page's rows reach past its column by the page's own margin; the window's end at its sides. */
  place?: keyof typeof places;
} & RowReading) {
  return (
    <ul aria-label={label} className={`flex flex-col ${places[place].list}`}>
      {rows.map((row) => (
        <Row key={row.id} row={row} place={place} failed={row.id === readFailed} onRead={onRead} />
      ))}
    </ul>
  );
}

// brand-weak is as dark as the window's own surface in the dark palette, so the window mixes its own.
const places = {
  page: { list: '-mx-gutter', row: 'px-gutter', unread: 'bg-brand-weak' },
  window: { list: '', row: 'px-4', unread: 'bg-brand-stroke/10' },
} as const;

function Row({
  row,
  place,
  failed,
  onRead,
}: {
  row: NotificationRow;
  place: keyof typeof places;
  failed: boolean;
  onRead?: (id: string) => void;
}) {
  const { unread, path, sender, fromMember, at } = row;
  const { name, rest } = notificationSentence(row);
  const className = `flex w-full items-start gap-3 py-3 text-left focus-visible:focus-ring-inset ${places[place].row}`;
  const press = unread ? () => onRead?.(row.id) : undefined;
  const body = (
    <>
      <SenderMark row={row} />
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="text-body-sm break-words text-fg-neutral">
          {unread ? <span className="sr-only">{notificationCopy.unread} </span> : null}
          {name ? <strong className="font-bold">{name}</strong> : null}
          {rest}
        </span>
        <span className={`text-label ${unread ? 'font-bold text-fg-brand' : 'text-fg-muted'}`}>
          {/* The circle draws who it is from; a member is in the sentence. */}
          {sender && !fromMember ? <span className="sr-only">{sender} · </span> : null}
          {at}
        </span>
      </span>
      <span
        aria-hidden="true"
        className={`size-2 shrink-0 self-center rounded-full ${unread ? 'bg-brand-stroke' : ''}`}
      />
    </>
  );
  return (
    <li className={unread ? places[place].unread : ''}>
      {path ? (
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
        <div className={`pb-3 ${places[place].row}`}>
          <FormMessage detail={notificationCopy.readFailed.detail}>
            {notificationCopy.readFailed.title}
          </FormMessage>
        </div>
      ) : null}
    </li>
  );
}

/** Who sent it: the service and its operators are the bear house, a member the first letter of their nickname. */
function SenderMark({ row: { kind, sender, fromMember } }: { row: NotificationRow }) {
  const { icon: Icon, color } = kindMarks[kind];
  const letter = fromMember && sender ? [...sender][0] : undefined;
  return (
    <span aria-hidden="true" className="relative mt-0.5 shrink-0">
      <span
        className={`flex size-10 items-center justify-center rounded-full ${
          letter
            ? 'bg-positive-weak text-body font-bold text-fg-positive'
            : 'border border-stroke-subtle bg-layer-default'
        }`}
      >
        {letter ?? <span className="brand-mark size-7" />}
      </span>
      <span
        className={`absolute -right-1 -bottom-1 flex size-5 items-center justify-center rounded-full border-2 border-layer-default ${color}`}
      >
        <Icon className="size-3" />
      </span>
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
  className = '',
}: {
  anyUnread: boolean;
  state: MarkAllState;
  onMarkAll?: () => void;
  className?: string;
}) {
  const pending = state === 'pending';
  const markable = anyUnread && !pending;
  return (
    <button
      type="button"
      onClick={markable ? onMarkAll : undefined}
      aria-disabled={markable ? undefined : 'true'}
      className={`${quietButton} ${className} aria-disabled:text-fg-muted aria-disabled:no-underline`}
    >
      {pending ? notificationCopy.marking : notificationCopy.markAllRead}
    </button>
  );
}

export function MarkAllFailed() {
  return (
    <FormMessage detail={notificationCopy.markFailed.detail}>
      {notificationCopy.markFailed.title}
    </FormMessage>
  );
}
