import { ServiceUnavailableException } from '@nestjs/common';
import { createApiErrorBody } from '../http/api-error.js';

// PostgreSQL cancels the losing transaction while the winner is still writing its commit, so a retry that
// starts right away can meet the same winner again and spend every attempt inside that one commit (#703).
// The wait outlasts a slow commit, and its random half separates losers that failed at the same moment.
const RETRY_BACKOFF_BASE_MS = 50;

export const TRANSACTION_RETRY_EXHAUSTED_CODE = 'TRANSACTION_RETRY_EXHAUSTED';
const RETRY_AFTER_SECONDS = 1;

/**
 * Wait before the attempt that follows the `failedAttempts`-th conflict: a random time in the upper half of a
 * bound that doubles from 50 ms (25-50 ms, 50-100 ms, 100-200 ms).
 */
export function serializableRetryDelayMs(failedAttempts: number): number {
  const upperBound = RETRY_BACKOFF_BASE_MS * 2 ** (failedAttempts - 1);
  return (upperBound * (1 + Math.random())) / 2;
}

/**
 * Every attempt of a Serializable transaction met a conflict, so the transaction saved nothing. Callers let it
 * through: over HTTP it is a 503 that asks the client to try again. `cause` is the last conflict.
 */
export class SerializableTransactionRetryExhaustedError extends ServiceUnavailableException {
  constructor(cause: unknown) {
    super(
      createApiErrorBody(
        TRANSACTION_RETRY_EXHAUSTED_CODE,
        '요청이 겹쳐 처리하지 못했습니다. 잠시 후 다시 시도해주세요.',
        { retryAfterSeconds: RETRY_AFTER_SECONDS },
      ),
      { cause },
    );
    this.name = 'SerializableTransactionRetryExhaustedError';
  }
}
