'use client';

import { BellOff } from 'lucide-react';
import { useLayoutEffect, useRef } from 'react';
import { AUTH_ARRIVAL_PATH } from '@/screens/auth';
import { Tabs } from '@/screens/ui/controls';
import { secondaryButton } from '@/screens/ui/controls/buttons';
import { EmptyState, LoadAnnouncement, LoadStatus, WaitingMark } from '@/screens/ui/feedback';
import { FormMessage, type AuthPalette } from '@/screens/ui/form';
import { phaseOf, type LoadState } from '@/screens/ui/model/loadState';
import { ActivityPage } from '@/screens/ui/nav';
import { notificationCopy } from '../model/notificationCopy';
import { byDay, type NotificationPage } from '../model/notificationRows';
import {
  MarkAllButton,
  MarkAllFailed,
  NotificationRows,
  type MarkAllState,
  type RowReading,
} from './NotificationRows';

export type InboxTab = 'all' | 'unread';

/** One tab's list: its read, and the read of its next page (the button asks again after a failure). */
export type InboxList = {
  readonly read: LoadState<NotificationPage>;
  readonly more: 'idle' | 'pending' | 'failed';
  readonly onMore?: () => void;
  readonly onRetry?: () => void;
};

/** A line read out without moving the focus; a new `id` reads the same words again. */
export type InboxAnnouncement = { readonly id: string; readonly text: string };

// The notification inbox (/notifications): one line for each inquiry, report or other thing, newest first under a day
// heading (Owner OUX-Q21), a tab for the unread ones, one action that marks them all read, and twenty more at a time (Owner
// OUX-Q23). The unread tab is a list of its own that the service filters, read when it is opened, and its number is the
// service's count (the bar's number). A row opens the page of what it is about, or only marks itself read while that page
// does not exist, and says under itself when the mark failed. The tabs come with the rows: an inbox without a notification
// has none. A notification that comes while the inbox is open is read out and never takes the focus.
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
  const anyUnread = unreadCount === null ? rows.some((row) => row.unread) : unreadCount > 0;
  return (
    <ActivityPage
      current="notifications"
      viewer={{ signedIn: true, unreadCount: unreadCount ?? 0 }}
      homeHref={AUTH_ARRIVAL_PATH}
      palette={palette}
      title={notificationCopy.title}
      headerAction={
        listed ? (
          <MarkAllButton
            anyUnread={anyUnread}
            state={markAll}
            onMarkAll={onMarkAll}
            className="-mr-3"
          />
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
      {listed ? null : (
        <LoadStatus status={phase} copy={notificationCopy.load} silent onRetry={all.onRetry}>
          <WaitingMark />
        </LoadStatus>
      )}
      {all.read.status !== 'ready' ? null : !listed ? (
        <EmptyState
          plain
          icon={BellOff}
          title={notificationCopy.empty.title}
          description={notificationCopy.empty.detail}
        />
      ) : (
        <>
          {markAll === 'failed' ? <MarkAllFailed /> : null}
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
        <WaitingMark />
      </LoadStatus>
      {read.status !== 'ready' ? null : read.value.rows.length === 0 ? (
        <EmptyState plain icon={BellOff} title={notificationCopy.emptyUnread.title} />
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
          <section key={group.day} className="flex flex-col gap-2">
            <h2 className="text-body-sm font-medium text-fg-muted">
              {notificationCopy.days[group.day]}
            </h2>
            <NotificationRows
              rows={group.rows}
              label={notificationCopy.days[group.day]}
              readFailed={readFailed}
              onRead={onRead}
            />
          </section>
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
