import type { BackofficeSupportTicketQueueQuery } from '@repo/shared/backoffice';
import { z } from 'zod';
import { BackofficeApiError } from '../platform/http/api-error.js';

export type SupportTicketQueueSort = BackofficeSupportTicketQueueQuery['sort'];

/** The last row of a page: the time the order reads, then the id. */
export interface SupportTicketCursor {
  readonly at: Date;
  readonly id: string;
}

const cursorSchema = z.strictObject({
  sort: z.enum(['LONGEST_WAIT', 'NEWEST', 'PRIVACY_REQUEST_DUE']),
  at: z.iso.datetime(),
  id: z.string().min(1).max(128),
});

export function encodeSupportTicketCursor(
  sort: SupportTicketQueueSort,
  cursor: SupportTicketCursor,
): string {
  return Buffer.from(
    JSON.stringify({ sort, at: cursor.at.toISOString(), id: cursor.id }),
    'utf8',
  ).toString('base64url');
}

/** A value this API did not write, or one of another order, is `invalid_request`, never the first page. */
export function decodeSupportTicketCursor(
  sort: SupportTicketQueueSort,
  cursor: string,
): SupportTicketCursor {
  try {
    const value = cursorSchema.parse(JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8')));
    if (value.sort !== sort) throw new Error('cursor of another order');
    return { at: new Date(value.at), id: value.id };
  } catch {
    throw new BackofficeApiError('invalid_request', 'the queue cursor cannot be read');
  }
}
