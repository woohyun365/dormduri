import type { SupportTicketListResponse, SupportTicketResponse } from '@repo/shared/support';
import { describe, expect, it } from 'vitest';
import {
  groupInquiries,
  joinGroups,
  joinInquiries,
  withMore,
  withoutClosed,
  type Inquiries,
} from './inquiryList';

const list = (ids: string, nextCursor: string | null): SupportTicketListResponse => ({
  items: [...ids].map((id) => ({ id }) as SupportTicketResponse),
  pageInfo: { hasNextPage: nextCursor !== null, nextCursor },
});
const idsOf = ({ items }: SupportTicketListResponse) => items.map(({ id }) => id).join('');

// The first page is read again while more pages stand under it.
describe('joinInquiries', () => {
  it('keeps the rows read under the first page, and goes on from the last of them', () => {
    const joined = joinInquiries(list('abcdef', 'after f'), list('eab', 'after b'));
    expect(idsOf(joined)).toBe('eabcdf');
    expect(joined.pageInfo.nextCursor).toBe('after f');
  });

  it('goes on from the first page when nothing was read under it', () => {
    const now = list('cab', 'after b');
    expect(joinInquiries(list('abc', 'after c'), now)).toBe(now);
  });

  it('is the first page alone once that is the whole list', () => {
    const now = list('ab', null);
    expect(joinInquiries(list('abcdef', 'after f'), now)).toBe(now);
  });
});

const groups = (active: string, closed: string, next: string | null = null): Inquiries => ({
  active: list(active, next),
  closed: list(closed, next),
});
const both = ({ active, closed }: Inquiries) => `${idsOf(active)}|${idsOf(closed)}`;

describe('the two groups of the list', () => {
  it('has an inquiry closed between the two reads among the closed ones alone', () => {
    expect(both(groupInquiries(list('abc', null), list('bd', null)))).toBe('ac|bd');
  });

  it('takes an inquiry that was closed since out from under the first page of the open ones', () => {
    const joined = joinGroups(groups('abcd', 'xy', 'later'), groups('ab', 'cx', 'next'));
    expect(both(joined)).toBe('abd|cxy');
  });

  it('puts the next page under its own group, once each', () => {
    const read = withMore(groups('ab', 'xy', 'next'), 'closed', list('yz', 'after z'));
    expect(both(read)).toBe('ab|xyz');
    expect(read.closed.pageInfo.nextCursor).toBe('after z');
    expect(read.active.pageInfo.nextCursor).toBe('next');
  });

  it('goes on from the same place without the ones that were deleted', () => {
    const read = withoutClosed(groups('ab', 'xyz', 'next'), ['x', 'z', 'a']);
    expect(both(read)).toBe('ab|y');
    expect(read.closed.pageInfo.nextCursor).toBe('next');
  });
});
