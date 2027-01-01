'use client';

import { AUTH_ARRIVAL_PATH } from '@/screens/auth';
import { Tabs } from '@/screens/ui/controls';
import { EmptyState, LoadAnnouncement, LoadStatus, WaitingMark } from '@/screens/ui/feedback';
import type { AuthPalette } from '@/screens/ui/form';
import { titleButton } from '@/screens/ui/controls/buttons';
import { TitleFocus } from '@/screens/ui/frame';
import {
  MoreRows,
  PickButtons,
  PickedAction,
  PickedQuestion,
  type Picking,
} from '@/screens/ui/list';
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
// has none. The member picks rows of the open tab to delete them, unread ones too (Owner 2027-01-01). A notification that
// comes while the inbox is open is read out and never takes the focus.
export function NotificationsScreen({
  all,
  unread,
  unreadCount,
  readFailed,
  markAll = 'idle',
  announcement,
  onMarkAll,
  onRead,
  tab,
  onTab,
  picking,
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
  /** The open tab. Without it the tabs keep it themselves. */
  tab?: InboxTab;
  onTab?: (tab: InboxTab) => void;
  /** Deleting rows of the open tab. */
  picking?: Picking;
  palette?: AuthPalette;
}) {
  const reading = { readFailed, onRead, picking };
  const rows = rowsOf(all);
  // Rows the service has more of are not gone when those read so far were deleted.
  const listed = all.read.status === 'ready' && hasRows(all.read.value);
  const picks = picking && rowsOf(tab === 'unread' ? unread : all).length > 0 ? picking : undefined;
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
          <div className="flex flex-wrap gap-x-5">
            {picking?.picked ? null : (
              <MarkAllButton
                anyUnread={anyUnread}
                state={markAll}
                onMarkAll={onMarkAll}
                look={titleButton}
              />
            )}
            {picks ? <PickButtons {...picks} /> : null}
          </div>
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
          picture="bell"
          title={notificationCopy.empty.title}
          description={notificationCopy.empty.detail}
        />
      ) : (
        <>
          {markAll === 'failed' ? <MarkAllFailed /> : null}
          <Tabs
            label={notificationCopy.tabsName}
            selected={tab}
            onSelect={(id) => onTab?.(id === 'unread' ? 'unread' : 'all')}
            items={[
              {
                id: 'all',
                label: notificationCopy.all,
                panel: <ListPanel list={all} silent {...reading} />,
              },
              {
                id: 'unread',
                label: notificationCopy.unread,
                count: unreadCount ?? undefined,
                panel: <ListPanel list={unread} {...reading} />,
              },
            ]}
          />
          {picking ? (
            <PickedAction
              picking={picking}
              unit="개"
              className="md:-mx-5 md:px-5 md:pt-4 md:pb-5"
            />
          ) : null}
        </>
      )}
      {picking ? (
        <>
          <PickedQuestion {...picking} />
          <TitleFocus request={picking.removals || null} />
        </>
      ) : null}
    </ActivityPage>
  );
}

const rowsOf = ({ read }: InboxList) => (read.status === 'ready' ? read.value.rows : []);
const hasRows = ({ rows, hasMore }: NotificationPage) => rows.length > 0 || hasMore;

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
      {read.status !== 'ready' ? null : !hasRows(read.value) ? (
        <EmptyState picture="bell" title={notificationCopy.emptyUnread.title} />
      ) : (
        <Pages page={read.value} more={more} onMore={onMore} {...reading} />
      )}
    </>
  );
}

// The rows read so far. A row that came on its own at the top never takes the focus.
function Pages({
  page,
  more,
  onMore,
  ...reading
}: {
  page: NotificationPage;
  more: InboxList['more'];
  onMore?: () => void;
} & RowReading) {
  return (
    <MoreRows hasMore={page.hasMore} more={more} copy={notificationCopy} onMore={onMore}>
      <div className="flex flex-col gap-6">
        {byDay(page.rows).map((group) => (
          <section key={group.day} className="flex flex-col gap-2">
            <h2 className="text-body-sm font-semibold text-fg-quiet">
              {notificationCopy.days[group.day]}
            </h2>
            <NotificationRows
              rows={group.rows}
              label={notificationCopy.days[group.day]}
              {...reading}
            />
          </section>
        ))}
      </div>
    </MoreRows>
  );
}
