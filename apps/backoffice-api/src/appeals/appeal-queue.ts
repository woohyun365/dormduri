import type { Prisma } from '@repo/database/client';
import {
  APPEAL_DUE_DAYS,
  type BackofficeAppealQueueQuery,
  type BackofficeAppealQueueResponse,
} from '@repo/shared/backoffice';
import type { SupportAppealCategory } from '@repo/shared/support';
import { OPEN_SUPPORT_TICKET_STATUSES } from '@repo/support-data-access';
import { z } from 'zod';
import { BackofficeApiError } from '../platform/http/api-error.js';

const DAY_MS = 24 * 60 * 60 * 1_000;

/** What a queue row shows: no subject, body or requester (operator-access.md OA-R12). */
export const APPEAL_QUEUE_SELECT = {
  id: true,
  appealCategory: true,
  status: true,
  createdAt: true,
  lastMessageAt: true,
} as const satisfies Prisma.SupportTicketSelect;

type AppealRow = Prisma.SupportTicketGetPayload<{ select: typeof APPEAL_QUEUE_SELECT }>;

/** The deadline moves with the time an appeal came in, so the earliest deadline first is the creation order. */
export const APPEAL_QUEUE_ORDER = [
  { createdAt: 'asc' },
  { id: 'asc' },
] as const satisfies Prisma.SupportTicketOrderByWithRelationInput[];

/** The appeals no operator has ended, also while the member is asked for more: the deadline runs on. */
export function appealQueueWhere({
  cursor,
}: Pick<BackofficeAppealQueueQuery, 'cursor'>): Prisma.SupportTicketWhereInput {
  const open = {
    category: 'APPEAL',
    appealCategory: { not: null },
    status: { in: [...OPEN_SUPPORT_TICKET_STATUSES] },
  } as const satisfies Prisma.SupportTicketWhereInput;
  if (cursor === undefined) return open;
  const { createdAt, id } = decodeCursor(cursor);
  return { ...open, OR: [{ createdAt: { gt: createdAt } }, { createdAt, id: { gt: id } }] };
}

export function toAppealQueueResponse(
  rows: readonly AppealRow[],
  { limit }: Pick<BackofficeAppealQueueQuery, 'limit'>,
): BackofficeAppealQueueResponse {
  const page = rows.slice(0, limit);
  const last = page.at(-1);
  const hasNextPage = rows.length > limit;
  return {
    items: page.map(serializeAppealRow),
    pageInfo: { hasNextPage, nextCursor: hasNextPage && last ? encodeCursor(last) : null },
  };
}

export function serializeAppealRow({ createdAt, lastMessageAt, ...row }: AppealRow) {
  return {
    id: row.id,
    appealCategory: appealKind(row.appealCategory),
    status: row.status,
    createdAt: createdAt.toISOString(),
    lastMessageAt: lastMessageAt.toISOString(),
    dueAt: new Date(createdAt.getTime() + APPEAL_DUE_DAYS * DAY_MS).toISOString(),
  };
}

/** Intake writes a kind on every appeal, so a ticket without one is none. */
function appealKind(category: SupportAppealCategory | null): SupportAppealCategory {
  if (category === null) throw new BackofficeApiError('not_found');
  return category;
}

const cursorSchema = z.strictObject({
  createdAt: z.iso.datetime(),
  id: z.string().min(1).max(128),
});

function encodeCursor({ createdAt, id }: Pick<AppealRow, 'createdAt' | 'id'>): string {
  return Buffer.from(JSON.stringify({ createdAt: createdAt.toISOString(), id }), 'utf8').toString(
    'base64url',
  );
}

/** A value this API did not write is `invalid_request`, never the first page. */
function decodeCursor(cursor: string): { readonly createdAt: Date; readonly id: string } {
  try {
    const value = cursorSchema.parse(JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8')));
    return { createdAt: new Date(value.createdAt), id: value.id };
  } catch {
    throw new BackofficeApiError('invalid_request', 'the queue cursor cannot be read');
  }
}
