import { globalNoticeIdSchema } from '@repo/shared/notices';
import { z } from 'zod';
import { BackofficeApiError } from '../platform/http/api-error.js';

/** The last row of a page: the list is ordered by creation time, then id, newest first. */
export interface NoticeCursor {
  readonly createdAt: Date;
  readonly id: string;
}

const cursorSchema = z.strictObject({ createdAt: z.iso.datetime(), id: globalNoticeIdSchema });

export function encodeNoticeCursor(row: NoticeCursor): string {
  return Buffer.from(
    JSON.stringify({ createdAt: row.createdAt.toISOString(), id: row.id }),
    'utf8',
  ).toString('base64url');
}

/** A value this API did not write is `invalid_request`, never the first page. */
export function decodeNoticeCursor(cursor: string): NoticeCursor {
  try {
    const { createdAt, id } = cursorSchema.parse(
      JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8')),
    );
    return { createdAt: new Date(createdAt), id };
  } catch {
    throw new BackofficeApiError('invalid_request', 'the list cursor cannot be read');
  }
}
