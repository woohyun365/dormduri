import type { SupportTicketListResponse, SupportTicketResponse } from '@repo/shared/support';
import { createContext } from 'react';
import type { InquiryGroup } from '@/screens/support';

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

/** The member's list as its two groups, each read a page at a time. */
export type Inquiries = Readonly<Record<InquiryGroup, SupportTicketListResponse>>;

const without = (
  { items, pageInfo }: SupportTicketListResponse,
  ids: ReadonlySet<string>,
): SupportTicketListResponse => ({ items: items.filter(({ id }) => !ids.has(id)), pageInfo });
const idsOf = ({ items }: SupportTicketListResponse) => new Set(items.map(({ id }) => id));

/** The two groups as they were read beside each other: one closed between the two reads is a closed one. */
export const groupInquiries = (
  active: SupportTicketListResponse,
  closed: SupportTicketListResponse,
): Inquiries => ({ active: without(active, idsOf(closed)), closed });

/** Both first pages read again (joinInquiries). A row now in the other group leaves the one it stood in. */
export const joinGroups = (shown: Inquiries, now: Inquiries): Inquiries => ({
  active: joinInquiries(without(shown.active, idsOf(now.closed)), now.active),
  closed: joinInquiries(shown.closed, now.closed),
});

/**
 * The next page under its group. An inquiry that got a message since the first page moved to the top; it stays where it was
 * listed first.
 */
export function withMore(
  read: Inquiries,
  group: InquiryGroup,
  { items, pageInfo }: SupportTicketListResponse,
): Inquiries {
  const listed = idsOf(read[group]);
  const under = items.filter(({ id }) => !listed.has(id));
  return { ...read, [group]: { items: [...read[group].items, ...under], pageInfo } };
}

/** The list without the closed ones the member deleted from it. */
export const withoutClosed = (read: Inquiries, ids: readonly string[]): Inquiries => ({
  ...read,
  closed: without(read.closed, new Set(ids)),
});
