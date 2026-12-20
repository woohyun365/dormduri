import 'server-only';
import {
  operationsOverviewResponseSchema,
  type SessionInfoResponse,
} from '@repo/shared/backoffice';
import type { OperationsOverview } from '@/screens/home/OperationsSummary';
import { readBackoffice } from './backoffice-read';
import { BackofficeUnavailableError, hasPermission } from './session';

/**
 * The home's operations summary (waiting support tickets and unreviewed reports, and what is past its threshold), read
 * as the pending requests are: only a session with `admin:operations:read` reads it, a refusal or a read the home
 * cannot use leaves the card saying so, and an ended session still goes to the login.
 */
export async function readOperationsOverview(
  session: SessionInfoResponse,
): Promise<OperationsOverview> {
  if (!hasPermission(session, 'admin:operations:read')) return null;
  try {
    const read = await readBackoffice('/operations/overview', operationsOverviewResponseSchema);
    if (read.kind === 'forbidden') return 'unavailable';
    return read.data;
  } catch (error) {
    if (error instanceof BackofficeUnavailableError) return 'unavailable';
    throw error;
  }
}
