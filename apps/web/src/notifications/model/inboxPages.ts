import type {
  ReceivedNotification,
  ReceivedNotificationListResponse,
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

/** A notification that arrived, on top unless the list holds it already. */
export function withArrival(
  read: ReceivedNotificationListResponse,
  arrived: ReceivedNotification,
): ReceivedNotificationListResponse {
  if (read.items.some(({ id }) => id === arrived.id)) return read;
  return { ...read, items: [arrived, ...read.items] };
}

/** The next page under the list, left out when the list was read again meanwhile and the page no longer follows it. */
export function withNextPage(
  read: ReceivedNotificationListResponse,
  cursor: string,
  { items, pageInfo }: ReceivedNotificationListResponse,
): ReceivedNotificationListResponse {
  if (read.pageInfo.nextCursor !== cursor) return read;
  const listed = new Set(read.items.map(({ id }) => id));
  return { items: [...read.items, ...items.filter(({ id }) => !listed.has(id))], pageInfo };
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
  const older = read.items.filter((item) => isOlder(item, last));
  return older.length === 0 ? top : { items: [...top.items, ...older], pageInfo: read.pageInfo };
}
