'use client';

import {
  Bell,
  BellOff,
  LifeBuoy,
  MessagesSquare,
  ShieldAlert,
  type LucideIcon,
} from 'lucide-react';
import { useLayoutEffect, useRef } from 'react';
import { AUTH_ARRIVAL_PATH } from '@/screens/auth';
import { Tabs } from '@/screens/ui/controls';
import { quietButton, secondaryButton } from '@/screens/ui/controls/buttons';
import { EmptyState, LoadAnnouncement, LoadStatus } from '@/screens/ui/feedback';
import { FormMessage, type AuthPalette } from '@/screens/ui/form';
import { PageSection } from '@/screens/ui/frame';
import { ItemList, ItemRow, ListSkeleton } from '@/screens/ui/list';
import { phaseOf, type LoadState } from '@/screens/ui/model/loadState';
import { ActivityPage, serviceRoute } from '@/screens/ui/nav';
import { notificationCopy, notificationKindLines, rowMeta } from '../model/notificationCopy';
import {
  byDay,
  type NotificationPage,
  type NotificationRow,
  type NotificationRowKind,
} from '../model/notificationRows';

const kindIcons: Record<NotificationRowKind, LucideIcon> = {
  SUPPORT_TICKET_CREATED: LifeBuoy,
  SUPPORT_TICKET_REPLIED: LifeBuoy,
  SUPPORT_TICKET_RESOLVED: LifeBuoy,
  SUPPORT_APPEAL_RESOLVED: LifeBuoy,
  REPORT_RECEIVED: ShieldAlert,
  REPORT_RESOLVED: ShieldAlert,
  ENFORCEMENT_APPLIED: ShieldAlert,
  ENFORCEMENT_LIFTED: ShieldAlert,
  NICKNAME_ENFORCED: ShieldAlert,
  NICKNAME_RESTORED: ShieldAlert,
  PROFILE_FEEDBACK: ShieldAlert,
  CHAT_THREAD_CREATED: MessagesSquare,
  UNKNOWN: Bell,
};

export type InboxTab = 'all' | 'unread';

/** Marking every notification read: nothing asked, running, or failed (the rows keep their marks). */
export type MarkAllState = 'idle' | 'pending' | 'failed';

/** One tab's list: its read, and the read of its next page (the button asks again after a failure). */
export type InboxList = {
  readonly read: LoadState<NotificationPage>;
  readonly more: 'idle' | 'pending' | 'failed';
  readonly onMore?: () => void;
  readonly onRetry?: () => void;
};

/** A line read out without moving the focus; a new `id` reads the same words again. */
export type InboxAnnouncement = { readonly id: string; readonly text: string };

// The notification inbox (/notifications): every notification newest first under a day heading (Owner OUX-Q21), a tab
// for the unread ones, one action that marks them all read, and twenty more at a time (Owner OUX-Q23). The unread tab is
// a list of its own that the service filters, read when it is opened, and its number is the service's count (the bar's
// number). A row opens the page of what it is about, or only marks itself read while that page does not exist, and
// says under itself when the mark failed. The tabs stand from the start, over the rows' places while they are read. A
// notification that comes while the inbox is open is read out and never takes the focus.
export function NotificationsScreen({
  all,
  unread,
  unreadCount,
  readFailed,
  markAll = 'idle',
  announcement,
  onMarkAll,
  onRead,
  onTab,
  palette = 'auto',
}: {
  all: InboxList;
  unread: InboxList;
  /** Null while the service's count is not known: the tab shows no number instead of a wrong one. */
  unreadCount: number | null;
  /** The row whose read mark failed. */
  readFailed?: string;
  markAll?: MarkAllState;
  announcement?: InboxAnnouncement;
  onMarkAll?: () => void;
  /** An unread row was opened or pressed. */
  onRead?: (id: string) => void;
  onTab?: (tab: InboxTab) => void;
  palette?: AuthPalette;
}) {
  const rows = all.read.status === 'ready' ? all.read.value.rows : [];
  const listed = rows.length > 0;
  const phase = phaseOf(all.read);
  const pending = markAll === 'pending';
  const anyUnread = unreadCount === null ? rows.some((row) => row.unread) : unreadCount > 0;
  const markable = anyUnread && !pending;
  return (
    <ActivityPage
      current="notifications"
      viewer={{ signedIn: true, unreadCount: unreadCount ?? 0 }}
      homeHref={AUTH_ARRIVAL_PATH}
      palette={palette}
      title={notificationCopy.title}
      headerAction={
        listed ? (
          <button
            type="button"
            onClick={markable ? onMarkAll : undefined}
            aria-disabled={markable ? undefined : 'true'}
            className={`${quietButton} -mr-3 aria-disabled:text-fg-muted aria-disabled:no-underline`}
          >
            {pending ? notificationCopy.marking : notificationCopy.markAllRead}
          </button>
        ) : (
          // The button's height from the start, so the title does not move when it comes.
          <span aria-hidden="true" className="min-h-target-primary" />
        )
      }
    >
      <p role="status" className="sr-only">
        {announcement ? <span key={announcement.id}>{announcement.text}</span> : null}
      </p>
      {/* Here and not in the tab: an inbox without a notification has no tabs. */}
      <LoadAnnouncement
        status={phase}
        words={{
          loading: notificationCopy.load.loading.title,
          slow: notificationCopy.load.slow,
          done: notificationCopy.load.done,
        }}
      />
      {/* A list with rows says it in its tab. */}
      {(phase === 'unavailable' || phase === 'retrying') && !listed ? (
        <LoadStatus status={phase} copy={notificationCopy.load} silent onRetry={all.onRetry} />
      ) : null}
      {all.read.status === 'unavailable' ? null : all.read.status === 'ready' && !listed ? (
        <EmptyState
          icon={BellOff}
          title={notificationCopy.empty.title}
          description={notificationCopy.empty.detail}
        />
      ) : (
        <>
          {markAll === 'failed' ? (
            <FormMessage detail={notificationCopy.markFailed.detail}>
              {notificationCopy.markFailed.title}
            </FormMessage>
          ) : null}
          <Tabs
            label={notificationCopy.tabsName}
            onSelect={(id) => onTab?.(id === 'unread' ? 'unread' : 'all')}
            items={[
              {
                id: 'all',
                label: notificationCopy.all,
                panel: <ListPanel list={all} silent readFailed={readFailed} onRead={onRead} />,
              },
              {
                id: 'unread',
                label: notificationCopy.unread,
                count: unreadCount ?? undefined,
                panel: <ListPanel list={unread} readFailed={readFailed} onRead={onRead} />,
              },
            ]}
          />
        </>
      )}
    </ActivityPage>
  );
}

type RowReading = { readFailed?: string; onRead?: (id: string) => void };

function ListPanel({
  list,
  silent,
  ...reading
}: { list: InboxList; /** The page tells of this read. */ silent?: boolean } & RowReading) {
  const { read, more, onMore, onRetry } = list;
  return (
    <>
      <LoadStatus
        status={phaseOf(read)}
        copy={notificationCopy.load}
        silent={silent}
        onRetry={onRetry}
      >
        <ListSkeleton icon heading rows={5} meta />
      </LoadStatus>
      {read.status !== 'ready' ? null : read.value.rows.length === 0 ? (
        <EmptyState icon={BellOff} title={notificationCopy.emptyUnread.title} />
      ) : (
        <Pages page={read.value} more={more} onMore={onMore} {...reading} />
      )}
    </>
  );
}

// The more button goes away with the last page, so the first row the next page brought takes the focus. A row that
// came on its own at the top never does.
function Pages({
  page,
  more,
  onMore,
  readFailed,
  onRead,
}: {
  page: NotificationPage;
  more: InboxList['more'];
  onMore?: () => void;
} & RowReading) {
  const listRef = useRef<HTMLDivElement>(null);
  const lastBefore = useRef<string | null>(null);
  const { rows, hasMore } = page;
  useLayoutEffect(() => {
    if (lastBefore.current === null || more === 'pending') return;
    const next = rows.findIndex(({ id }) => id === lastBefore.current) + 1;
    lastBefore.current = null;
    if (more === 'idle' && next > 0) {
      listRef.current?.querySelectorAll<HTMLElement>('li > a, li > button')[next]?.focus();
    }
  }, [more, rows]);
  const pending = more === 'pending';
  return (
    <div className="flex flex-col gap-4">
      <div ref={listRef} className="flex flex-col gap-6">
        {byDay(rows).map((group) => (
          <PageSection key={group.day} title={notificationCopy.days[group.day]}>
            <ItemList label={notificationCopy.days[group.day]}>
              {group.rows.map((row) => (
                <Row key={row.id} row={row} failed={row.id === readFailed} onRead={onRead} />
              ))}
            </ItemList>
          </PageSection>
        ))}
      </div>
      {more === 'failed' ? (
        <FormMessage detail={notificationCopy.moreFailed.detail}>
          {notificationCopy.moreFailed.title}
        </FormMessage>
      ) : null}
      {hasMore ? (
        <button
          type="button"
          onClick={
            pending
              ? undefined
              : () => {
                  lastBefore.current = rows.at(-1)?.id ?? null;
                  onMore?.();
                }
          }
          aria-disabled={pending ? 'true' : undefined}
          className={`${secondaryButton} self-center`}
        >
          {pending ? notificationCopy.loadingMore : notificationCopy.more}
        </button>
      ) : null}
    </div>
  );
}

function Row({
  row,
  failed,
  onRead,
}: {
  row: NotificationRow;
  failed: boolean;
  onRead?: (id: string) => void;
}) {
  const lines = {
    icon: kindIcons[row.kind],
    title: notificationKindLines[row.kind],
    description: row.subject,
    meta: rowMeta(row),
    unread: row.unread,
    unreadLabel: notificationCopy.unread,
    onPress: row.unread ? () => onRead?.(row.id) : undefined,
    after: failed ? (
      <FormMessage detail={notificationCopy.readFailed.detail}>
        {notificationCopy.readFailed.title}
      </FormMessage>
    ) : undefined,
  };
  return row.path ? (
    <ItemRow href={serviceRoute(row.path)} {...lines} />
  ) : (
    <ItemRow pressLabel={notificationCopy.markRead} {...lines} />
  );
}
