import { backofficeSupportTicketQueueResponseSchema } from '@repo/shared/backoffice';
import { readTicketListAddress, ticketQueueQuery } from '@/screens/support/ticket-list-address';
import { TicketsScreen } from '@/screens/support/TicketsScreen';
import { readBackoffice } from '@/server/backoffice-read';
import { flatSearchParams, toSearchParams } from '@/server/page-query';
import { hasPermission, requireFullSession } from '@/server/session';
import { Forbidden } from '@/ui/Forbidden';

export default async function SupportTicketsPage({
  searchParams,
}: {
  readonly searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { session } = await requireFullSession();
  if (!hasPermission(session, 'admin:support:read')) {
    return <Forbidden title="문의" />;
  }
  const address = readTicketListAddress(flatSearchParams(await searchParams));
  const tickets = await readBackoffice(
    '/support/tickets',
    backofficeSupportTicketQueueResponseSchema,
    toSearchParams(ticketQueueQuery(address)),
  );
  if (tickets.kind === 'forbidden') {
    return <Forbidden title="문의" />;
  }
  return (
    <TicketsScreen
      tickets={tickets.data.items}
      address={address}
      nextCursor={tickets.data.pageInfo.nextCursor}
      renderedAt={new Date().toISOString()}
    />
  );
}
