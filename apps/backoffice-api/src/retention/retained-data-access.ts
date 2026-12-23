import type { RetentionIdentityHmacKey, RetentionOpenKeyrings } from '@repo/retention-data-access';
import type { BackofficeDisclosurePrisma } from '../platform/database/backoffice-prisma.js';
import { BackofficeApiError } from '../platform/http/api-error.js';

/** Provider token of {@link RetainedDataAccess}; its value is null where the disclosure settings do not exist. */
export const RETAINED_DATA_ACCESS = Symbol('RETAINED_DATA_ACCESS');

/** The disclosure connection and the keys that find and open retained data (OA-R11). */
export interface RetainedDataAccess {
  readonly prisma: BackofficeDisclosurePrisma;
  readonly openKeyrings: RetentionOpenKeyrings;
  readonly identityHmacKey: RetentionIdentityHmacKey;
}

/** The routes exist without the disclosure settings (outside production) and answer `internal_error` there. */
export function requireRetainedData(access: RetainedDataAccess | null): RetainedDataAccess {
  if (!access) {
    throw new BackofficeApiError('internal_error', 'retained data disclosure is not configured');
  }
  return access;
}
