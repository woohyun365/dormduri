import { SafetyStateError, type SafetyStateErrorCode } from '@repo/safety-data-access';
import { BackofficeApiError } from '../platform/http/api-error.js';

const NOT_FOUND: ReadonlySet<SafetyStateErrorCode> = new Set([
  'REPORT_NOT_FOUND',
  'SANCTION_NOT_FOUND',
  'CONTENT_MEASURE_NOT_FOUND',
]);

/** What another operator handled first and a measure that reaches nothing any more are the same answer: `conflict`. */
export function refuseSafetyState(error: unknown): never {
  if (error instanceof SafetyStateError) {
    throw new BackofficeApiError(
      NOT_FOUND.has(error.code) ? 'not_found' : 'conflict',
      error.message,
    );
  }
  throw error;
}
