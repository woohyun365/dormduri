import { backofficeReportQueueResponseSchema } from '@repo/shared/backoffice';
import { readReportListAddress, reportQueueQuery } from '@/screens/reports/report-list-address';
import { ReportsScreen } from '@/screens/reports/ReportsScreen';
import { readBackoffice } from '@/server/backoffice-read';
import { flatSearchParams, toSearchParams } from '@/server/page-query';
import { hasPermission, requireFullSession } from '@/server/session';
import { Forbidden } from '@/ui/Forbidden';

export default async function ReportsPage({
  searchParams,
}: {
  readonly searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { session } = await requireFullSession();
  if (!hasPermission(session, 'admin:report:read')) {
    return <Forbidden title="신고" />;
  }
  const address = readReportListAddress(flatSearchParams(await searchParams));
  const reports = await readBackoffice(
    '/reports',
    backofficeReportQueueResponseSchema,
    toSearchParams(reportQueueQuery(address)),
  );
  if (reports.kind === 'forbidden') {
    return <Forbidden title="신고" />;
  }
  return (
    <ReportsScreen
      reports={reports.data.items}
      address={address}
      nextCursor={reports.data.pageInfo.nextCursor}
      renderedAt={new Date().toISOString()}
    />
  );
}
