import type { ReceivedNotificationListResponse } from '@repo/notifications-contract';
import { describe, expect, it } from 'vitest';
import { rereadLimit, withAllRead, withArrival, withNextPage, withReread } from './inboxPages';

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
const ids = ({ items }: ReceivedNotificationListResponse) => items.map(({ id }) => id).join(' ');

describe('the inbox pages', () => {
  it('puts an arrival on top once', () => {
    const once = withArrival(list([2, 1], null), item(3));
    expect(ids(once)).toBe('n3 n2 n1');
    expect(withArrival(once, item(3))).toBe(once);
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
