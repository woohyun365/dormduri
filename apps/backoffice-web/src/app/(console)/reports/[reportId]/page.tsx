import { notFound } from 'next/navigation';
import { backofficeReportDetailResponseSchema } from '@repo/shared/backoffice';
import { ReportScreen } from '@/screens/reports/ReportScreen';
import { readBackofficeTarget } from '@/server/backoffice-read';
import { isWordId } from '@/server/page-query';
import { hasPermission, requireFullSession } from '@/server/session';
import { Forbidden } from '@/ui/Forbidden';

export default async function ReportPage({
  params,
}: {
  readonly params: Promise<{ reportId: string }>;
}) {
  const { session } = await requireFullSession();
  if (!hasPermission(session, 'admin:report:read')) {
    return <Forbidden title="신고" />;
  }
  const { reportId } = await params;
  if (!isWordId(reportId)) notFound();
  // Each read is recorded as a view of this report (operator-access.md OA-R12): read it once a page.
  const detail = await readBackofficeTarget(
    `/reports/${reportId}`,
    backofficeReportDetailResponseSchema,
  );
  if (detail.kind === 'forbidden') {
    return <Forbidden title="신고" />;
  }
  const readId = crypto.randomUUID();
  return (
    <ReportScreen
      key={readId}
      readId={readId}
      detail={detail.data}
      canDecide={hasPermission(session, 'admin:report:decide')}
      canOpenMember={hasPermission(session, 'admin:user:read')}
      renderedAt={new Date().toISOString()}
    />
  );
}
