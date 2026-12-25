import { MemberNicknameChangeError } from '@repo/account-data-access';
import { BackofficeApiError } from '../platform/http/api-error.js';
import { refuseSafetyState } from './safety-state.js';

/** A nickname that changed or was taken meanwhile is the same answer as a measure another operator handled first. */
export function refuseMeasure(error: unknown): never {
  if (error instanceof MemberNicknameChangeError) {
    throw new BackofficeApiError('conflict', error.message);
  }
  return refuseSafetyState(error);
}
