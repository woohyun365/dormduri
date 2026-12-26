import { ReportRiskTier, type Prisma } from '@repo/database/client';
import { OPEN_REPORT_STATUSES } from '@repo/safety-util';
import type {
  BackofficeReportQueueQuery,
  BackofficeReportQueueResponse,
} from '@repo/shared/backoffice';
import { z } from 'zod';
import { BackofficeApiError } from '../platform/http/api-error.js';

/** What a queue row shows: no member, detail or snapshot (operator-access.md OA-R12). */
export const REPORT_QUEUE_SELECT = {
  id: true,
  targetType: true,
  reason: true,
  riskTier: true,
  status: true,
  receivedAt: true,
  reviewStartedAt: true,
  closedAt: true,
  resolution: true,
} as const satisfies Prisma.ReportCaseSelect;

type ReportQueueRow = Prisma.ReportCaseGetPayload<{ select: typeof REPORT_QUEUE_SELECT }>;

/** The highest risk first (the database orders the tiers as the enum lists them), then the longest wait. */
export const REPORT_QUEUE_ORDER = [
  { riskTier: 'desc' },
  { receivedAt: 'asc' },
  { id: 'asc' },
] as const satisfies Prisma.ReportCaseOrderByWithRelationInput[];

const RISK_TIERS_LOW_TO_HIGH = Object.values(ReportRiskTier);

export function reportQueueWhere(query: BackofficeReportQueueQuery): Prisma.ReportCaseWhereInput {
  const conditions: Prisma.ReportCaseWhereInput[] = [
    { status: query.status ?? { in: [...OPEN_REPORT_STATUSES] } },
  ];
  if (query.riskTier) conditions.push({ riskTier: query.riskTier });
  if (query.cursor !== undefined) conditions.push(after(decodeReportCursor(query.cursor)));
  return { AND: conditions };
}

interface ReportCursor {
  readonly riskTier: ReportRiskTier;
  readonly receivedAt: Date;
  readonly id: string;
}

function after({ riskTier, receivedAt, id }: ReportCursor): Prisma.ReportCaseWhereInput {
  const lower = RISK_TIERS_LOW_TO_HIGH.slice(0, RISK_TIERS_LOW_TO_HIGH.indexOf(riskTier));
  return {
    OR: [
      { riskTier: { in: lower } },
      { riskTier, receivedAt: { gt: receivedAt } },
      { riskTier, receivedAt, id: { gt: id } },
    ],
  };
}

const cursorSchema = z.strictObject({
  riskTier: z.enum(ReportRiskTier),
  receivedAt: z.iso.datetime(),
  id: z.string().min(1).max(128),
});

function encodeReportCursor({ riskTier, receivedAt, id }: ReportCursor): string {
  return Buffer.from(
    JSON.stringify({ riskTier, receivedAt: receivedAt.toISOString(), id }),
    'utf8',
  ).toString('base64url');
}

/** A value this API did not write is `invalid_request`, never the first page. */
function decodeReportCursor(cursor: string): ReportCursor {
  try {
    const value = cursorSchema.parse(JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8')));
    return { ...value, receivedAt: new Date(value.receivedAt) };
  } catch {
    throw new BackofficeApiError('invalid_request', 'the queue cursor cannot be read');
  }
}

/** `rows` holds one row more than the page when another page follows. */
export function toReportQueueResponse(
  rows: readonly ReportQueueRow[],
  limit: number,
): BackofficeReportQueueResponse {
  const page = rows.slice(0, limit);
  const last = page.at(-1);
  const hasNextPage = rows.length > limit;
  return {
    items: page.map(serializeReportRow),
    pageInfo: { hasNextPage, nextCursor: hasNextPage && last ? encodeReportCursor(last) : null },
  };
}

export function serializeReportRow(row: ReportQueueRow) {
  return {
    id: row.id,
    targetType: row.targetType,
    reason: row.reason,
    riskTier: row.riskTier,
    receivedAt: row.receivedAt.toISOString(),
    ...serializeReportStage(row),
  };
}

export function serializeReportStage(
  row: Pick<ReportQueueRow, 'status' | 'reviewStartedAt' | 'closedAt' | 'resolution'>,
) {
  return {
    status: row.status,
    reviewStartedAt: row.reviewStartedAt?.toISOString() ?? null,
    closedAt: row.closedAt?.toISOString() ?? null,
    resolution: row.resolution,
  };
}
