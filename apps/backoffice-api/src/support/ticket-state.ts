import { SupportTicketStateError } from '@repo/support-data-access';
import { BackofficeApiError } from '../platform/http/api-error.js';

/**
 * A closed ticket, one another operator handled first, one that moved after the operator read it and an appeal ended the
 * wrong way are the same answer: `conflict`, nothing written.
 */
export function refuseTicketState(error: unknown): never {
  if (error instanceof SupportTicketStateError) {
    throw new BackofficeApiError(
      error.code === 'TICKET_NOT_FOUND' ? 'not_found' : 'conflict',
      error.message,
    );
  }
  throw error;
}
