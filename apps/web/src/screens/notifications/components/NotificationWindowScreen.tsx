'use client';

import { BellOff } from 'lucide-react';
import { EmptyState, LoadStatus, WaitingMark } from '@/screens/ui/feedback';
import { phaseOf } from '@/screens/ui/model/loadState';
import { NotificationWindowFrame } from '@/screens/ui/nav';
import { notificationCopy } from '../model/notificationCopy';
import {
  MarkAllButton,
  MarkAllFailed,
  NotificationRows,
  type MarkAllState,
  type RowReading,
} from './NotificationRows';
import type { InboxAnnouncement, InboxList } from './NotificationsScreen';

/** The rows the window shows; the rest are on the page its last link opens. */
const NEWEST = 5;

// The window under the bell from lg (Owner 2026-12-28): the newest lines of the inbox with the same rows and words as its
// page, the action that marks all read, and the way to all of them. Opening it reads nothing as read.
export function NotificationWindowScreen({
  list,
  unreadCount,
  markAll = 'idle',
  announcement,
  onMarkAll,
  onClose,
  ...reading
}: {
  list: Pick<InboxList, 'read' | 'onRetry'>;
  /** Null while the service's count is not known. */
  unreadCount: number | null;
  markAll?: MarkAllState;
  announcement?: InboxAnnouncement;
  onMarkAll?: () => void;
  onClose: () => void;
} & RowReading) {
  const { read, onRetry } = list;
  const rows = read.status === 'ready' ? read.value.rows : [];
  const anyUnread = unreadCount === null ? rows.some((row) => row.unread) : unreadCount > 0;
  return (
    <NotificationWindowFrame
      onClose={onClose}
      action={
        rows.length > 0 ? (
          <MarkAllButton anyUnread={anyUnread} state={markAll} onMarkAll={onMarkAll} />
        ) : undefined
      }
    >
      <p role="status" className="sr-only">
        {announcement ? <span key={announcement.id}>{announcement.text}</span> : null}
      </p>
      <div className="px-4 empty:hidden">
        <LoadStatus status={phaseOf(read)} copy={notificationCopy.load} onRetry={onRetry}>
          <WaitingMark />
        </LoadStatus>
        {markAll === 'failed' ? <MarkAllFailed /> : null}
      </div>
      {read.status !== 'ready' ? null : rows.length === 0 ? (
        <EmptyState
          plain
          icon={BellOff}
          title={notificationCopy.empty.title}
          description={notificationCopy.empty.detail}
        />
      ) : (
        <NotificationRows
          place="window"
          rows={rows.slice(0, NEWEST)}
          label={notificationCopy.newest}
          {...reading}
        />
      )}
    </NotificationWindowFrame>
  );
}
