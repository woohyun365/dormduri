import {
  NOTIFICATION_LINE_TARGET_TYPES,
  UNKNOWN_NOTIFICATION_KIND,
  type NotificationTargetType,
  type ReceivedNotification,
  type ReceivedNotificationListItem,
  type ReceivedNotificationListResponse,
} from '@repo/notifications-contract';

/** The most one list read answers with (notification contract). */
const MOST = 50;
const FIRST_PAGE = 20;

/** How many to ask for when the list is read again: as many as it shows, within one read. */
export const rereadLimit = ({ items }: ReceivedNotificationListResponse) =>
  Math.min(Math.max(items.length, FIRST_PAGE), MOST);

/** Newest first, the order the service lists in; its times are all UTC in one format. */
const isOlder = (one: ReceivedNotification, other: ReceivedNotification) =>
  one.createdAt === other.createdAt ? one.id < other.id : one.createdAt < other.createdAt;

const lineTargetTypes: ReadonlySet<NotificationTargetType> = new Set(
  NOTIFICATION_LINE_TARGET_TYPES,
);

/** What the list holds one row for: the inquiry or the report, or else the notification (notification-inbox.md NI-R18). */
function lineKey(notification: ReceivedNotification): string {
  const target = notification.kind === UNKNOWN_NOTIFICATION_KIND ? null : notification.target;
  return target && lineTargetTypes.has(target.type)
    ? `${target.type}:${target.id}`
    : notification.id;
}

/** The items the list has no row for yet. */
function withoutLinesOf(
  items: readonly ReceivedNotificationListItem[],
  listed: readonly ReceivedNotificationListItem[],
) {
  const keys = new Set(listed.map(lineKey));
  return items.filter((item) => !keys.has(lineKey(item)));
}

const none: ReadonlySet<string> = new Set();

/**
 * A notification that arrived, on top in place of its line's row. Its count goes on from that row, unless the member just
 * pressed it (`pressed`): the service reads the line up to it. One the list holds already, or that an event sent again
 * brings after a newer one of its line, changes nothing.
 */
export function withArrival(
  read: ReceivedNotificationListResponse,
  arrived: ReceivedNotification,
  pressed = none,
): ReceivedNotificationListResponse {
  const row = read.items.find((item) => lineKey(item) === lineKey(arrived));
  if (!row) return { ...read, items: [arrived, ...read.items] };
  // A kind this build does not know has no target: its row holds this very notification.
  if (row.kind === UNKNOWN_NOTIFICATION_KIND || arrived.kind === UNKNOWN_NOTIFICATION_KIND)
    return read;
  if (!isOlder(row, arrived)) return read;
  const again = row.kind === arrived.kind && row.readAt === null && !pressed.has(row.id);
  const line = {
    count: again ? (row.line?.count ?? 1) + 1 : 1,
    report: row.line?.report ?? null,
  };
  return { ...read, items: [{ ...arrived, line }, ...read.items.filter((item) => item !== row)] };
}

/**
 * Whether only the service can say the arrival's line in full: which report it is about, or how many it holds. A row not
 * listed may be on a later page, and an unread one may have been read in another tab or stand over others. Only a row
 * that was read, or that the member just pressed (`pressed`), starts from one.
 */
export function needsReread(
  read: ReceivedNotificationListResponse,
  arrived: ReceivedNotification,
  pressed = none,
): boolean {
  if (arrived.kind === UNKNOWN_NOTIFICATION_KIND || !lineTargetTypes.has(arrived.target.type))
    return false;
  const row = read.items.find((item) => lineKey(item) === lineKey(arrived));
  // An event sent again tells nothing the list does not hold.
  if (row && !isOlder(row, arrived)) return false;
  const report = row && row.kind !== UNKNOWN_NOTIFICATION_KIND ? row.line?.report : undefined;
  if (arrived.target.type === 'REPORT' && !report) return true;
  return row ? row.readAt === null && !pressed.has(row.id) : read.pageInfo.nextCursor !== null;
}

/** The next page under the list, left out when the list was read again meanwhile and the page no longer follows it. */
export function withNextPage(
  read: ReceivedNotificationListResponse,
  cursor: string,
  { items, pageInfo }: ReceivedNotificationListResponse,
): ReceivedNotificationListResponse {
  if (read.pageInfo.nextCursor !== cursor) return read;
  return { items: [...read.items, ...withoutLinesOf(items, read.items)], pageInfo };
}

/** One row the service marked. */
export const withRead = (
  read: ReceivedNotificationListResponse,
  id: string,
  readAt: string,
): ReceivedNotificationListResponse => ({
  ...read,
  items: read.items.map((item) =>
    item.id === id && item.readAt === null ? { ...item, readAt } : item,
  ),
});

/** The list without the rows the member deleted. */
export const withoutRows = (
  read: ReceivedNotificationListResponse,
  ids: readonly string[],
): ReceivedNotificationListResponse => ({
  ...read,
  items: read.items.filter(({ id }) => !ids.includes(id)),
});

/** What the next visit starts with after the list was read again: its first page, not all the page shows. */
export const firstOf = (
  read: ReceivedNotificationListResponse,
  shown: ReceivedNotificationListResponse,
): ReceivedNotificationListResponse => ({
  ...read,
  items: shown.items.slice(0, Math.max(read.items.length, FIRST_PAGE)),
});

/** Every row the service marked at `readAt`, also those a read again does not reach. A later arrival stays unread. */
export const withAllRead = (
  read: ReceivedNotificationListResponse,
  readAt: string,
): ReceivedNotificationListResponse => ({
  ...read,
  items: read.items.map((item) =>
    item.readAt === null && item.createdAt <= readAt ? { ...item, readAt } : item,
  ),
});

/**
 * The top of the list read again, over what the page shows. The older rows stay only when the new read reaches them;
 * with a gap between the two the list starts over from the new read, so nothing is skipped without a sign.
 */
export function withReread(
  read: ReceivedNotificationListResponse,
  top: ReceivedNotificationListResponse,
): ReceivedNotificationListResponse {
  const last = top.items.at(-1);
  const newest = read.items[0];
  if (!last || !newest || top.pageInfo.nextCursor === null || isOlder(newest, last)) return top;
  const older = withoutLinesOf(
    read.items.filter((item) => isOlder(item, last)),
    top.items,
  );
  return older.length === 0 ? top : { items: [...top.items, ...older], pageInfo: read.pageInfo };
}
