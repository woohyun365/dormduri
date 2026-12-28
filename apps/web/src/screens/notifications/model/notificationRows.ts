import {
  UNKNOWN_NOTIFICATION_KIND,
  type NotificationKind,
  type ReceivedNotificationListItem,
  type RestoredNickname,
} from '@repo/notifications-contract';
import { reportTitle } from '../../ui/model/reportNames';
import { formatSince } from '../../ui/model/seoulTime';
import { inquiryPath, measurePath, reportPath } from '../../ui/model/servicePaths';

/** The inbox's day groups, newest first (Owner OUX-Q21): today, yesterday, earlier this week, and before. */
export const notificationDays = ['today', 'yesterday', 'week', 'earlier'] as const;
export type NotificationDay = (typeof notificationDays)[number];

/** A kind of the contract, or the one a build gives a kind it does not know. */
export type NotificationRowKind = NotificationKind | typeof UNKNOWN_NOTIFICATION_KIND;

/** One line of the inbox: its newest notification, and how many it stands for. */
export type NotificationRow = {
  readonly id: string;
  readonly kind: NotificationRowKind;
  /** The inquiry's subject, or what the member's own report list calls the report; none for the other kinds. */
  readonly subject?: string;
  /** How many of this kind the line stands for, from two on. */
  readonly count?: number;
  /** Which nickname the member has after a change was taken back. */
  readonly nickname?: RestoredNickname;
  /** Who it is from, as the member sees it (the service, its operators, the other member). */
  readonly sender?: string;
  readonly fromMember?: boolean;
  readonly at: string;
  readonly day: NotificationDay;
  readonly unread: boolean;
  /** The page it opens; a kind whose page does not exist yet has none, and its row only marks itself read. */
  readonly path?: string;
};

/** The notifications read so far, twenty more at a time (Owner OUX-Q23). */
export type NotificationPage = {
  readonly rows: readonly NotificationRow[];
  readonly hasMore: boolean;
};

const seoulDate = new Intl.DateTimeFormat('en-US', {
  timeZone: 'Asia/Seoul',
  year: 'numeric',
  month: 'numeric',
  day: 'numeric',
});
const DAY_MS = 86_400_000;

/** The calendar day in Korea that holds `at`, counted in days from 1970-01-01. */
function seoulDayNumber(at: Date): number {
  const parts = seoulDate.formatToParts(at);
  const part = (type: 'year' | 'month' | 'day') =>
    Number(parts.find((item) => item.type === type)?.value);
  return Date.UTC(part('year'), part('month') - 1, part('day')) / DAY_MS;
}

/**
 * The day group of a notification made at `createdAt` when the inbox is drawn at `now`, in Korean calendar days: the
 * same day, the day before, earlier in the same week (weeks start on Monday, as KS X ISO 8601 counts them), or before
 * that. A time ahead of the device's clock counts as today.
 */
export function notificationDay(createdAt: string, now: Date): NotificationDay {
  const today = seoulDayNumber(now);
  const since = today - seoulDayNumber(new Date(createdAt));
  if (since <= 0) return 'today';
  if (since === 1) return 'yesterday';
  const sinceMonday = (new Date(today * DAY_MS).getUTCDay() + 6) % 7;
  return since <= sinceMonday ? 'week' : 'earlier';
}

/** The rows under their day groups, newest group first, without the empty groups. */
export function byDay(rows: readonly NotificationRow[]) {
  return notificationDays
    .map((day) => ({ day, rows: rows.filter((row) => row.day === day) }))
    .filter((group) => group.rows.length > 0);
}

function pathOf(notification: ReceivedNotificationListItem): string | undefined {
  switch (notification.kind) {
    case 'SUPPORT_TICKET_CREATED':
    case 'SUPPORT_TICKET_REPLIED':
    case 'SUPPORT_TICKET_RESOLVED':
    case 'SUPPORT_APPEAL_RESOLVED':
      return inquiryPath(notification.target.id);
    case 'REPORT_RECEIVED':
    case 'REPORT_RESOLVED':
      return reportPath(notification.target.id);
    case 'ENFORCEMENT_APPLIED':
    case 'ENFORCEMENT_LIFTED':
    case 'NICKNAME_ENFORCED':
    case 'NICKNAME_RESTORED':
    case 'PROFILE_FEEDBACK':
      return measurePath(notification.target.id);
    // The chat is not open yet; the change that opens it adds its path here.
    case 'CHAT_THREAD_CREATED':
    case UNKNOWN_NOTIFICATION_KIND:
      return undefined;
  }
}

export function toNotificationRow(
  notification: ReceivedNotificationListItem,
  now: Date,
): NotificationRow {
  const { id, kind, createdAt, readAt } = notification;
  const row = {
    id,
    kind,
    at: formatSince(createdAt, now),
    day: notificationDay(createdAt, now),
    unread: readAt === null,
  };
  if (notification.kind === UNKNOWN_NOTIFICATION_KIND) return row;
  const { sender, subject, line } = notification;
  return {
    ...row,
    sender: sender.displayName,
    fromMember: sender.type === 'USER' || undefined,
    subject: line?.report
      ? reportTitle(line.report.targetType, line.report.targetLabel)
      : (subject ?? undefined),
    count: line && line.count > 1 ? line.count : undefined,
    nickname: notification.kind === 'NICKNAME_RESTORED' ? notification.payload.nickname : undefined,
    path: pathOf(notification),
  };
}
