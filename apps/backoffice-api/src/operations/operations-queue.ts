import { Prisma } from '@repo/database/client';
import type { ReportRiskTier } from '@repo/database/enums';
import { getCurrentTimestamp } from '@repo/database/sql';
import type {
  OperationsOverviewExceeded,
  OperationsOverviewResponse,
  OperationsReportRiskTier,
} from '@repo/shared/backoffice';
import { OPEN_SUPPORT_TICKET_STATUSES } from '@repo/support-data-access';
import type { BackofficeRuntimePrisma } from '../platform/database/backoffice-prisma.js';
import { OPERATIONS_THRESHOLDS } from './operations-thresholds.js';

/**
 * Every DB risk tier maps to one overview tier. The key set is the DB enum, so a new DB tier fails
 * the typecheck here until the shared contract widens first (D-BOF2 order).
 */
const RISK_TIERS: Readonly<Record<ReportRiskTier, OperationsReportRiskTier>> = {
  LOW: 'LOW',
  MEDIUM: 'MEDIUM',
  HIGH: 'HIGH',
};

/** Ticket states waiting for an operator; the user is not the one to answer. */
const WAITING_TICKET_STATES = ['OPEN', 'WAITING_OPERATOR'] as const;
/** A report is unreviewed until an operator moves it out of SUBMITTED. */
const UNREVIEWED_REPORT_STATE = 'SUBMITTED';

export interface ReportTierQueue {
  readonly unreviewed: number;
  readonly oldestReceivedAt: Date | null;
  readonly newestReceivedAt: Date | null;
}

/** One read of the two queues. Times are database times; nothing here names a ticket, report or user. */
export interface OperationsQueueSnapshot {
  readonly measuredAt: Date;
  readonly supportTickets: { readonly waiting: number; readonly oldestLastMessageAt: Date | null };
  /** When the oldest privacy request still open came in; absent when none is open. */
  readonly oldestOpenPrivacyRequestAt?: Date;
  readonly reportCases: Readonly<Record<OperationsReportRiskTier, ReportTierQueue>>;
}

const EMPTY_TIER: ReportTierQueue = {
  unreviewed: 0,
  oldestReceivedAt: null,
  newestReceivedAt: null,
};

/**
 * Reads the queues with the column grants only (`SupportTicket`: status, lastMessageAt, category, createdAt;
 * `ReportCase`: status, riskTier, receivedAt, D-BOF4). One repeatable-read transaction gives the
 * counts and the database clock the same snapshot.
 */
export async function readOperationsQueues(
  prisma: BackofficeRuntimePrisma,
): Promise<OperationsQueueSnapshot> {
  return prisma.$transaction(
    async (tx) => {
      const [clock] = await tx.$queryRawTyped(getCurrentTimestamp());
      if (typeof clock?.epochSeconds !== 'number' || !Number.isFinite(clock.epochSeconds)) {
        throw new Error('database clock is unavailable');
      }
      const tickets = await tx.supportTicket.groupBy({
        by: ['status'],
        where: { status: { in: [...WAITING_TICKET_STATES] } },
        _count: { _all: true },
        _min: { lastMessageAt: true },
      });
      // Every state before resolved counts: the deadline runs on while the member is asked for more.
      const privacyRequests = await tx.supportTicket.groupBy({
        by: ['category'],
        where: {
          category: 'PRIVACY_REQUEST',
          status: { in: [...OPEN_SUPPORT_TICKET_STATUSES] },
        },
        _min: { createdAt: true },
      });
      const oldestOpenPrivacyRequestAt = privacyRequests[0]?._min.createdAt;
      const reports = await tx.reportCase.groupBy({
        by: ['riskTier'],
        where: { status: UNREVIEWED_REPORT_STATE },
        _count: { _all: true },
        _min: { receivedAt: true },
        _max: { receivedAt: true },
      });
      const reportCases: Record<OperationsReportRiskTier, ReportTierQueue> = {
        LOW: EMPTY_TIER,
        MEDIUM: EMPTY_TIER,
        HIGH: EMPTY_TIER,
      };
      for (const row of reports) {
        reportCases[RISK_TIERS[row.riskTier]] = {
          unreviewed: row._count._all,
          oldestReceivedAt: row._min.receivedAt,
          newestReceivedAt: row._max.receivedAt,
        };
      }
      return {
        measuredAt: new Date(clock.epochSeconds * 1_000),
        supportTickets: {
          waiting: tickets.reduce((sum, row) => sum + row._count._all, 0),
          oldestLastMessageAt: earliest(tickets.map((row) => row._min.lastMessageAt)),
        },
        ...(oldestOpenPrivacyRequestAt ? { oldestOpenPrivacyRequestAt } : {}),
        reportCases,
      };
    },
    { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
  );
}

function earliest(values: readonly (Date | null)[]): Date | null {
  let result: Date | null = null;
  for (const value of values) {
    if (value && (result === null || value < result)) result = value;
  }
  return result;
}

/**
 * Whole seconds from `since` to the measurement, or `null` when nothing waits. A row committed after
 * the transaction's clock was read can be a little newer than it; that wait is 0, never negative.
 */
export function waitSeconds(measuredAt: Date, since: Date | null): number | null {
  if (since === null) return null;
  return Math.max(0, Math.floor((measuredAt.getTime() - since.getTime()) / 1_000));
}

/** The overview response: counts, oldest waits, the thresholds and which of them are crossed now. */
export function toOperationsOverview(
  snapshot: OperationsQueueSnapshot,
): OperationsOverviewResponse {
  const ticketWait = waitSeconds(snapshot.measuredAt, snapshot.supportTickets.oldestLastMessageAt);
  const reportCases = (['LOW', 'MEDIUM', 'HIGH'] as const).map((riskTier) => {
    const tier = snapshot.reportCases[riskTier];
    return {
      riskTier,
      unreviewed: tier.unreviewed,
      oldestWaitSeconds:
        tier.unreviewed === 0 ? null : waitSeconds(snapshot.measuredAt, tier.oldestReceivedAt),
    };
  });
  const high = reportCases.find((line) => line.riskTier === 'HIGH');
  const exceeded: OperationsOverviewExceeded[] = [];
  if (
    snapshot.supportTickets.waiting > 0 &&
    (ticketWait ?? 0) > OPERATIONS_THRESHOLDS.supportTicketWaitSeconds
  ) {
    exceeded.push('SUPPORT_TICKET_WAIT');
  }
  if (
    reportCases.some(
      (line) => (line.oldestWaitSeconds ?? 0) > OPERATIONS_THRESHOLDS.reportCaseWaitSeconds,
    )
  ) {
    exceeded.push('REPORT_CASE_WAIT');
  }
  if ((high?.unreviewed ?? 0) > OPERATIONS_THRESHOLDS.highRiskReportUnreviewedAbove) {
    exceeded.push('HIGH_RISK_REPORT_UNREVIEWED');
  }
  if ((high?.oldestWaitSeconds ?? 0) > OPERATIONS_THRESHOLDS.highRiskReportWaitSeconds) {
    exceeded.push('HIGH_RISK_REPORT_WAIT');
  }
  return {
    measuredAt: snapshot.measuredAt.toISOString(),
    supportTickets: {
      waiting: snapshot.supportTickets.waiting,
      oldestWaitSeconds: snapshot.supportTickets.waiting === 0 ? null : ticketWait,
    },
    reportCases,
    thresholds: {
      supportTicketWaitSeconds: OPERATIONS_THRESHOLDS.supportTicketWaitSeconds,
      reportCaseWaitSeconds: OPERATIONS_THRESHOLDS.reportCaseWaitSeconds,
      highRiskReportWaitSeconds: OPERATIONS_THRESHOLDS.highRiskReportWaitSeconds,
    },
    exceeded,
  };
}
