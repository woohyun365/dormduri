import { notFound } from 'next/navigation';
import { backofficeAppealDetailResponseSchema } from '@repo/shared/backoffice';
import { AppealScreen } from '@/screens/appeals/AppealScreen';
import { readBackofficeTarget } from '@/server/backoffice-read';
import { isUuid } from '@/server/page-query';
import { hasPermission, requireFullSession } from '@/server/session';
import { Forbidden } from '@/ui/Forbidden';

export default async function AppealPage({
  params,
}: {
  readonly params: Promise<{ ticketId: string }>;
}) {
  const { session } = await requireFullSession();
  if (!hasPermission(session, 'admin:appeal:decide')) {
    return <Forbidden title="이의" />;
  }
  const { ticketId } = await params;
  if (!isUuid(ticketId)) notFound();
  // Each read is recorded as a view of this appeal (operator-access.md OA-R12): read it once a page.
  const detail = await readBackofficeTarget(
    `/appeals/${ticketId}`,
    backofficeAppealDetailResponseSchema,
  );
  if (detail.kind === 'forbidden') {
    return <Forbidden title="이의" />;
  }
  const readId = crypto.randomUUID();
  return (
    <AppealScreen
      key={readId}
      readId={readId}
      detail={detail.data}
      canOpenMember={hasPermission(session, 'admin:user:read')}
      canOpenInquiry={hasPermission(session, 'admin:support:read')}
      canOpenReport={hasPermission(session, 'admin:report:read')}
      operatorName={session.account.displayName}
      renderedAt={new Date().toISOString()}
    />
  );
}
