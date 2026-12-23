import { HomeDashboard } from '@/screens/home/HomeDashboard';
import { readOperationsOverview } from '@/server/operations-overview';
import {
  readPendingHoldRequests,
  readPendingLegalRequests,
  readPendingRequests,
  readPendingRetentionRequests,
} from '@/server/pending-requests';
import { requireFullSession } from '@/server/session';

export default async function HomePage() {
  const { session } = await requireFullSession();
  const [pending, legalPending, retentionPending, holdPending, operations] = await Promise.all([
    readPendingRequests(session),
    readPendingLegalRequests(session),
    readPendingRetentionRequests(session),
    readPendingHoldRequests(session),
    readOperationsOverview(session),
  ]);
  return (
    <HomeDashboard
      session={session}
      pending={pending}
      legalPending={legalPending}
      retentionPending={retentionPending}
      holdPending={holdPending}
      operations={operations}
    />
  );
}
