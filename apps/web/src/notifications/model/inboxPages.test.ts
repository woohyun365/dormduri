import type {
  ReceivedNotificationListItem,
  ReceivedNotificationListResponse,
} from '@repo/notifications-contract';
import { describe, expect, it } from 'vitest';
import {
  needsReread,
  rereadLimit,
  withAllRead,
  withArrival,
  withNextPage,
  withoutRows,
  withReread,
} from './inboxPages';

// Item n was made at minute n, so a list goes from a high number to a low one.
const item = (minute: number, id = `n${minute}`) => ({
  id,
  kind: 'UNKNOWN' as const,
  readAt: null,
  createdAt: `2026-12-22T01:${String(minute).padStart(2, '0')}:00.000Z`,
});
const list = (minutes: number[], nextCursor: string | null): ReceivedNotificationListResponse => ({
  items: minutes.map((minute) => item(minute)),
  pageInfo: { hasNextPage: nextCursor !== null, nextCursor },
});
// An answer to the inquiry `ticket`, one line with its other notifications.
const answer = (minute: number, ticket: string) => ({
  ...item(minute),
  kind: 'SUPPORT_TICKET_REPLIED' as const,
  target: { type: 'SUPPORT_TICKET' as const, id: ticket },
  payload: { status: 'WAITING_USER' as const, occurredAt: item(minute).createdAt },
  sender: { type: 'OPERATOR' as const, displayName: '돔두리 운영팀' },
  subject: '질문',
});
const lines = (
  items: ReceivedNotificationListItem[],
  nextCursor: string | null = null,
): ReceivedNotificationListResponse => ({ ...list([], nextCursor), items });
const ids = ({ items }: ReceivedNotificationListResponse) => items.map(({ id }) => id).join(' ');

describe('the inbox pages', () => {
  it('puts an arrival on top once', () => {
    const once = withArrival(list([2, 1], null), item(3));
    expect(ids(once)).toBe('n3 n2 n1');
    expect(withArrival(once, item(3))).toBe(once);
  });

  it('goes on from the same place without the rows that were deleted', () => {
    const read = withoutRows(list([3, 2, 1], 'next'), ['n3', 'n1', 'other']);
    expect(ids(read)).toBe('n2');
    expect(read.pageInfo.nextCursor).toBe('next');
  });

  it('moves the row of an inquiry to the top with its new notification, and counts the unread ones', () => {
    const line = { count: 2, report: null };
    const read = lines([answer(3, 'b'), { ...answer(2, 'a'), line }, item(1)]);
    const once = withArrival(read, answer(4, 'a'));
    expect(ids(once)).toBe('n4 n3 n1');
    expect(once.items[0]).toMatchObject({ readAt: null, line: { count: 3 } });
    // The same event sent again, and an older one of the line.
    expect(withArrival(once, answer(4, 'a'))).toBe(once);
    expect(withArrival(once, answer(2, 'a'))).toBe(once);
  });

  it('counts from one again after the line was read, or when something else happened', () => {
    const line = { count: 2, report: null };
    const readRow = { ...answer(2, 'a'), readAt: item(3).createdAt, line };
    const created = {
      ...answer(2, 'a'),
      kind: 'SUPPORT_TICKET_CREATED' as const,
      payload: { status: 'OPEN' as const, category: 'BUG', occurredAt: item(2).createdAt },
    };
    for (const row of [readRow, created])
      expect(withArrival(lines([row]), answer(4, 'a')).items).toEqual([
        { ...answer(4, 'a'), line: { count: 1, report: null } },
      ]);
  });

  it('counts from one again over a row the member just pressed', () => {
    const line = { count: 2, report: null };
    const read = lines([{ ...answer(2, 'a'), line }]);
    const [top] = withArrival(read, answer(4, 'a'), new Set(['n2'])).items;
    expect(top).toMatchObject({ id: 'n4', readAt: null, line: { count: 1 } });
  });

  it('asks the service again for what an arrival does not tell', () => {
    const received = {
      ...item(3),
      kind: 'REPORT_RECEIVED' as const,
      target: { type: 'REPORT' as const, id: 'r' },
      payload: { status: 'RECEIVED' as const, occurredAt: item(3).createdAt },
      sender: { type: 'SYSTEM' as const, displayName: '돔두리' },
      subject: null,
    };
    const resolved = {
      ...received,
      ...item(5),
      kind: 'REPORT_RESOLVED' as const,
      payload: {
        status: 'RESOLVED' as const,
        outcome: 'NO_ACTION' as const,
        occurredAt: item(5).createdAt,
      },
    };
    const report = { targetType: 'PROFILE', targetNickname: '바쁜 수달', targetWithdrawn: false };
    const readRow = { readAt: item(4).createdAt };
    // A report whose name no row has.
    expect(needsReread(lines([]), received)).toBe(true);
    expect(needsReread(lines([received]), resolved)).toBe(true);
    const named = { ...received, ...readRow, line: { count: 1, report } };
    expect(needsReread(lines([named]), resolved)).toBe(false);
    // Answers may be under a row that tells of something else.
    const closed = { ...answer(4, 'a'), kind: 'SUPPORT_TICKET_RESOLVED' as const };
    const other = lines([
      { ...closed, payload: { status: 'RESOLVED', occurredAt: closed.createdAt } },
    ]);
    expect(needsReread(other, answer(5, 'a'))).toBe(true);
    expect(needsReread(lines([{ ...other.items[0]!, ...readRow }]), answer(5, 'a'))).toBe(false);
    // Another tab or device may have read the row since.
    expect(needsReread(lines([answer(4, 'a')]), answer(5, 'a'))).toBe(true);
    expect(needsReread(lines([answer(4, 'a')]), answer(5, 'a'), new Set(['n4']))).toBe(false);
    // The line may be on a page the list does not show yet.
    expect(needsReread(lines([item(4)], 'c1'), answer(5, 'a'))).toBe(true);
    expect(needsReread(lines([]), answer(5, 'a'))).toBe(false);
    // The same event again.
    expect(needsReread(lines([answer(5, 'a')]), answer(5, 'a'))).toBe(false);
    expect(needsReread(lines([]), item(5))).toBe(false);
  });

  it('lists an inquiry once when its row moved up between two reads', () => {
    const next = withNextPage(
      lines([answer(5, 'a'), item(4)], 'c1'),
      'c1',
      lines([answer(3, 'a'), item(2)]),
    );
    expect(ids(next)).toBe('n5 n4 n2');
    const again = withReread(
      lines([item(4), answer(3, 'b'), answer(2, 'a'), item(1)], 'end'),
      lines([answer(5, 'a'), item(4)], 'c4'),
    );
    expect(ids(again)).toBe('n5 n4 n3 n1');
  });

  it('adds the next page without the rows it already lists', () => {
    const read = withNextPage(list([4, 3], 'c1'), 'c1', list([3, 2], 'c2'));
    expect(ids(read)).toBe('n4 n3 n2');
    expect(read.pageInfo.nextCursor).toBe('c2');
  });

  it('drops a next page the list no longer ends at', () => {
    const read = list([9, 8], 'other');
    expect(withNextPage(read, 'c1', list([3, 2], null))).toBe(read);
  });

  it('reads the top again over the older rows, and takes a deleted row out', () => {
    const read = withReread(list([5, 4, 3, 2, 1], 'end'), list([6, 5, 3], 'c3'));
    expect(ids(read)).toBe('n6 n5 n3 n2 n1');
    expect(read.pageInfo.nextCursor).toBe('end');
  });

  it('starts over when more came than one read holds', () => {
    const top = list([30, 29, 28], 'c28');
    expect(withReread(list([5, 4], 'c4'), top)).toBe(top);
  });

  it('takes a read that is the whole list as it is', () => {
    const top = list([3], null);
    expect(withReread(list([3, 2, 1], 'c1'), top)).toBe(top);
    const empty = list([], null);
    expect(withReread(list([3], null), empty)).toBe(empty);
    expect(withReread(empty, top)).toBe(top);
  });

  it('orders rows of the same moment by id, as the service does', () => {
    const at = (id: string) => item(5, id);
    const top = { items: [at('c'), at('b')], pageInfo: { hasNextPage: true, nextCursor: 'b' } };
    const read = { items: [at('b'), at('a')], pageInfo: { hasNextPage: false, nextCursor: null } };
    expect(ids(withReread(read, top))).toBe('c b a');
  });

  it('marks every row up to the moment all were marked read', () => {
    const marked = withAllRead(list([5, 4, 3], 'c'), item(4).createdAt);
    expect(marked.items.map(({ readAt }) => readAt !== null)).toEqual([false, true, true]);
    expect(marked.pageInfo.nextCursor).toBe('c');
  });

  it('asks for as many as it shows, from one page to what one read holds', () => {
    const many = (length: number) => ({ ...list([], null), items: Array(length).fill(item(1)) });
    expect([many(3), many(35), many(80)].map(rereadLimit)).toEqual([20, 35, 50]);
  });
});
