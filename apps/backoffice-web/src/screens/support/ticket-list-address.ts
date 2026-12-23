import type { Route } from 'next';
import { z } from 'zod';
import type { BackofficeSupportTicketQueueQuery } from '@repo/shared/backoffice';
import { supportTicketCategorySchema } from '@repo/shared/support';

/**
 * What the ticket list keeps in its address. Without a status it shows the tickets an operator has to answer; for privacy
 * requests it shows every open one, because their deadline also runs while the member is asked (README §10).
 */
const listAddressSchema = z.object({
  status: z.enum(['WAITING_USER', 'RESOLVED', 'CLOSED']).optional(),
  category: supportTicketCategorySchema.optional(),
  cursor: z.string().min(1).optional(),
});

export type TicketListAddress = z.infer<typeof listAddressSchema>;

/** An address the list does not know opens the default list. */
export function readTicketListAddress(params: Record<string, string>): TicketListAddress {
  const parsed = listAddressSchema.safeParse(params);
  if (!parsed.success) return {};
  const { status, ...address } = parsed.data;
  // The open privacy requests already include the ones waiting for the member.
  if (address.category === 'PRIVACY_REQUEST' && status === 'WAITING_USER') return address;
  return { ...address, ...(status ? { status } : {}) };
}

/** The API query of an address: the longest wait first, the nearest deadline first, or the newest first once handled. */
export function ticketQueueQuery({
  status,
  category,
  cursor,
}: TicketListAddress): Partial<BackofficeSupportTicketQueueQuery> {
  const filters = { ...(category ? { category } : {}), ...(cursor ? { cursor } : {}) };
  if (status === undefined) {
    return category === 'PRIVACY_REQUEST'
      ? { ...filters, sort: 'PRIVACY_REQUEST_DUE' }
      : { ...filters, awaitingOperator: true, sort: 'LONGEST_WAIT' };
  }
  return { ...filters, status, sort: status === 'WAITING_USER' ? 'LONGEST_WAIT' : 'NEWEST' };
}

export function ticketListHref({ status, category, cursor }: TicketListAddress): Route {
  const query = new URLSearchParams({
    ...(status ? { status } : {}),
    ...(category ? { category } : {}),
    ...(cursor ? { cursor } : {}),
  }).toString();
  return (query ? `/support?${query}` : '/support') as Route;
}
