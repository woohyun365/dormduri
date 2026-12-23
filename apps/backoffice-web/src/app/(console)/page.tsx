import { HomeDashboard } from '@/screens/home/HomeDashboard';
import { readOperationsOverview } from '@/server/operations-overview';
import {
  readPendingLegalRequests,
  readPendingRequests,
  readPendingRetentionRequests,
} from '@/server/pending-requests';
import { requireFullSession } from '@/server/session';

export default async function HomePage() {
  const { session } = await requireFullSession();
  const [pending, legalPending, retentionPending, operations] = await Promise.all([
    readPendingRequests(session),
    readPendingLegalRequests(session),
    readPendingRetentionRequests(session),
    readOperationsOverview(session),
  ]);
  return (
    <HomeDashboard
      session={session}
      pending={pending}
      legalPending={legalPending}
      retentionPending={retentionPending}
      operations={operations}
    />
  );
}
