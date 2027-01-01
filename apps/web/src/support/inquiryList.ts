import type { SupportTicketListResponse, SupportTicketResponse } from '@repo/shared/support';
import { createContext } from 'react';

/** What an open inquiry tells the page of the member's inquiries around it (InquiriesPageClient). */
export const InquiryList = createContext<{
  /** Something changed that the list shows. */
  readonly refresh: () => void;
  /** The inquiry as it was read last, for its row. */
  readonly show: (ticket: SupportTicketResponse) => void;
}>({ refresh: () => undefined, show: () => undefined });

/**
 * The list's first page read again, with the rows under it that were read before: an inquiry that got a message moved to the
 * top, and the next page still goes on from the last row. A first page that is the whole list takes the place of all.
 */
export function joinInquiries(
  shown: SupportTicketListResponse,
  now: SupportTicketListResponse,
): SupportTicketListResponse {
  if (now.pageInfo.nextCursor === null) return now;
  const listed = new Set(now.items.map(({ id }) => id));
  const under = shown.items.filter(({ id }) => !listed.has(id));
  return under.length === 0 ? now : { items: [...now.items, ...under], pageInfo: shown.pageInfo };
}
