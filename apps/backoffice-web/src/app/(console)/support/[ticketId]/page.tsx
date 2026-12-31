import { notFound } from 'next/navigation';
import { backofficeSupportTicketDetailResponseSchema } from '@repo/shared/backoffice';
import { TicketScreen } from '@/screens/support/TicketScreen';
import { readBackofficeTarget } from '@/server/backoffice-read';
import { isUuid } from '@/server/page-query';
import { hasPermission, requireFullSession } from '@/server/session';
import { Forbidden } from '@/ui/Forbidden';

export default async function SupportTicketPage({
  params,
}: {
  readonly params: Promise<{ ticketId: string }>;
}) {
  const { session } = await requireFullSession();
  if (!hasPermission(session, 'admin:support:read')) {
    return <Forbidden title="문의" />;
  }
  const { ticketId } = await params;
  if (!isUuid(ticketId)) notFound();
  // Each read is recorded as a view of this ticket (operator-access.md OA-R12): read it once a page.
  const detail = await readBackofficeTarget(
    `/support/tickets/${ticketId}`,
    backofficeSupportTicketDetailResponseSchema,
  );
  if (detail.kind === 'forbidden') {
    return <Forbidden title="문의" />;
  }
  return (
    <TicketScreen
      key={detail.data.ticket.id}
      detail={detail.data}
      canReply={hasPermission(session, 'admin:support:reply')}
      canDecideAppeal={hasPermission(session, 'admin:appeal:decide')}
      canRunWithdrawal={hasPermission(session, 'admin:sanction:decide')}
      operatorName={session.account.displayName}
    />
  );
}
