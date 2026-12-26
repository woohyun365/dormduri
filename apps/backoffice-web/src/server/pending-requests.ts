import 'server-only';
import type { z } from 'zod';
import {
  accessRequestListQuerySchema,
  accessRequestListResponseSchema,
  legalRequestListQuerySchema,
  legalRequestListResponseSchema,
  retentionRequestListQuerySchema,
  retentionRequestListResponseSchema,
  type BackofficePermission,
  type SessionInfoResponse,
} from '@repo/shared/backoffice';
import type { PendingRequests } from '@/screens/home/HomeDashboard';
import { readBackoffice } from './backoffice-read';
import { toSearchParams } from './page-query';
import { BackofficeUnavailableError, hasPermission } from './session';

/**
 * Pending requests of one kind for the home (design guide ④ dashboard, no new API). Only an approver has them to
 * decide: the first page of them (the API's default page size) gives the count, and a next page says there are more. A
 * refusal or a read the home cannot use leaves the line saying so, and the rest of the home and the console stay; an
 * ended session still goes to the login as every page read does (README §1).
 */
async function readPending(
  session: SessionInfoResponse,
  permission: BackofficePermission,
  path: string,
  schema: z.ZodType<{ requests: readonly unknown[]; nextPage: unknown }>,
  query: Record<string, string | number | boolean | undefined>,
): Promise<PendingRequests> {
  if (!hasPermission(session, permission)) return null;
  try {
    const read = await readBackoffice(path, schema, toSearchParams(query));
    if (read.kind === 'forbidden') return 'unavailable';
    return { count: read.data.requests.length, overflow: read.data.nextPage !== null };
  } catch (error) {
    if (error instanceof BackofficeUnavailableError) return 'unavailable';
    throw error;
  }
}

/** The home's pending access requests. */
export function readPendingRequests(session: SessionInfoResponse): Promise<PendingRequests> {
  return readPending(
    session,
    'admin:access:approve',
    '/access/requests',
    accessRequestListResponseSchema,
    accessRequestListQuerySchema.parse({ status: 'PENDING' }),
  );
}

/** The home's pending legal publish and withdraw requests (the owner role holds the approve permission too). */
export function readPendingLegalRequests(session: SessionInfoResponse): Promise<PendingRequests> {
  return readPending(
    session,
    'admin:legal:approve',
    '/legal/requests',
    legalRequestListResponseSchema,
    legalRequestListQuerySchema.parse({ status: 'PENDING' }),
  );
}

/** The home's pending requests to open retained personal data (operator-access OA-R11). */
export function readPendingRetentionRequests(
  session: SessionInfoResponse,
): Promise<PendingRequests> {
  return readPending(
    session,
    'admin:retention:approve',
    '/retention/requests',
    retentionRequestListResponseSchema,
    retentionRequestListQuerySchema.parse({ kind: 'RETENTION_DISCLOSURE', status: 'PENDING' }),
  );
}

/** The home's pending requests to place, continue or release a hold (operator-access OA-R11). */
export function readPendingHoldRequests(session: SessionInfoResponse): Promise<PendingRequests> {
  return readPending(
    session,
    'admin:retention:approve',
    '/retention/requests',
    retentionRequestListResponseSchema,
    retentionRequestListQuerySchema.parse({ holds: 'true', status: 'PENDING' }),
  );
}
