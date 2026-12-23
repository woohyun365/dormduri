import type { Prisma } from '@repo/database/client';
import type {
  BackofficeSupportTicketQueueQuery,
  BackofficeSupportTicketQueueResponse,
} from '@repo/shared/backoffice';
import {
  OPEN_SUPPORT_TICKET_STATUSES,
  OPERATOR_WAITING_SUPPORT_TICKET_STATUSES,
} from '@repo/support-data-access';
import { privacyRequestDueAt, privacyRequestDueWithinBound } from './privacy-request-deadline.js';
import {
  decodeSupportTicketCursor,
  encodeSupportTicketCursor,
  type SupportTicketCursor,
  type SupportTicketQueueSort,
} from './support-ticket-cursor.js';

/** What a queue row shows: no subject, body or requester (operator-access.md OA-R12). */
export const SUPPORT_TICKET_QUEUE_SELECT = {
  id: true,
  category: true,
  status: true,
  createdAt: true,
  lastMessageAt: true,
  appealCategory: true,
} as const satisfies Prisma.SupportTicketSelect;

type SupportTicketQueueRow = Prisma.SupportTicketGetPayload<{
  select: typeof SUPPORT_TICKET_QUEUE_SELECT;
}>;

/** A privacy request's deadline moves with the time it came in, so its order is the creation order. */
const ORDERS = {
  LONGEST_WAIT: { column: 'lastMessageAt', direction: 'asc' },
  NEWEST: { column: 'createdAt', direction: 'desc' },
  PRIVACY_REQUEST_DUE: { column: 'createdAt', direction: 'asc' },
} as const satisfies Record<
  SupportTicketQueueSort,
  { column: 'lastMessageAt' | 'createdAt'; direction: 'asc' | 'desc' }
>;

export function supportTicketQueueOrder(
  sort: SupportTicketQueueSort,
): Prisma.SupportTicketOrderByWithRelationInput[] {
  const { column, direction } = ORDERS[sort];
  return [{ [column]: direction }, { id: direction }];
}

export function supportTicketQueueWhere(
  query: BackofficeSupportTicketQueueQuery,
  now: Date,
): Prisma.SupportTicketWhereInput {
  const conditions: Prisma.SupportTicketWhereInput[] = [];
  if (query.status) {
    conditions.push({ status: query.status });
  } else if (query.awaitingOperator) {
    conditions.push({ status: { in: [...OPERATOR_WAITING_SUPPORT_TICKET_STATUSES] } });
  } else if (asksWhoWaits(query)) {
    conditions.push({ status: { in: [...OPEN_SUPPORT_TICKET_STATUSES] } });
  }
  if (query.category) conditions.push({ category: query.category });
  if (query.appealCategory) conditions.push({ appealCategory: query.appealCategory });
  if (query.minWaitSeconds !== undefined) {
    // The contract has no upper bound; a wait longer than the clock's own age has no time to compare with.
    const since = Math.max(0, now.getTime() - query.minWaitSeconds * 1_000);
    conditions.push({ lastMessageAt: { lte: new Date(since) } });
  }
  if (query.dueWithinDays !== undefined) {
    conditions.push({ createdAt: { lt: privacyRequestDueWithinBound(now, query.dueWithinDays) } });
  }
  if (query.cursor !== undefined) {
    conditions.push(after(query.sort, decodeSupportTicketCursor(query.sort, query.cursor)));
  }
  return { AND: conditions };
}

/** A resolved or closed ticket waits for nobody, so a wait or a deadline without a status reads the open ones only. */
function asksWhoWaits(query: BackofficeSupportTicketQueueQuery): boolean {
  return (
    query.sort !== 'NEWEST' ||
    query.minWaitSeconds !== undefined ||
    query.dueWithinDays !== undefined
  );
}

/** The bound on the time alone repeats the cursor as a range, so the scan starts at the cursor on the index. */
function after(
  sort: SupportTicketQueueSort,
  cursor: SupportTicketCursor,
): Prisma.SupportTicketWhereInput {
  const { column, direction } = ORDERS[sort];
  const [past, orAt] = direction === 'asc' ? (['gt', 'gte'] as const) : (['lt', 'lte'] as const);
  return {
    [column]: { [orAt]: cursor.at },
    OR: [{ [column]: { [past]: cursor.at } }, { [column]: cursor.at, id: { [past]: cursor.id } }],
  };
}

export function toSupportTicketQueueResponse(
  rows: readonly SupportTicketQueueRow[],
  query: Pick<BackofficeSupportTicketQueueQuery, 'sort' | 'limit'>,
): BackofficeSupportTicketQueueResponse {
  const page = rows.slice(0, query.limit);
  const last = page.at(-1);
  const hasNextPage = rows.length > query.limit;
  return {
    items: page.map(serializeQueueRow),
    pageInfo: {
      hasNextPage,
      nextCursor:
        hasNextPage && last
          ? encodeSupportTicketCursor(query.sort, {
              at: last[ORDERS[query.sort].column],
              id: last.id,
            })
          : null,
    },
  };
}

export function serializeQueueRow(row: SupportTicketQueueRow) {
  return {
    id: row.id,
    category: row.category,
    status: row.status,
    createdAt: row.createdAt.toISOString(),
    lastMessageAt: row.lastMessageAt.toISOString(),
    appealCategory: row.appealCategory,
    privacyRequestDueAt:
      row.category === 'PRIVACY_REQUEST' ? privacyRequestDueAt(row.createdAt).toISOString() : null,
  };
}
