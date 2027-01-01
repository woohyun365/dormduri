import type { SupportTicketListResponse, SupportTicketResponse } from '@repo/shared/support';
import { describe, expect, it } from 'vitest';
import { joinInquiries } from './inquiryList';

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
