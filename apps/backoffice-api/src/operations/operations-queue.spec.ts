import { operationsOverviewResponseSchema } from '@repo/shared/backoffice';
import { describe, expect, it } from 'vitest';
import {
  toOperationsOverview,
  waitSeconds,
  type OperationsQueueSnapshot,
  type ReportTierQueue,
} from './operations-queue.js';
import { OPERATIONS_THRESHOLDS } from './operations-thresholds.js';

const NOW = new Date('2026-12-20T12:00:00.000Z');
const ago = (seconds: number) => new Date(NOW.getTime() - seconds * 1_000);
const empty: ReportTierQueue = { unreviewed: 0, oldestReceivedAt: null, newestReceivedAt: null };

function snapshot(overrides: Partial<OperationsQueueSnapshot> = {}): OperationsQueueSnapshot {
  return {
    measuredAt: NOW,
    supportTickets: { waiting: 0, oldestLastMessageAt: null },
    reportCases: { LOW: empty, MEDIUM: empty, HIGH: empty },
    ...overrides,
  };
}

describe('operations overview', () => {
  it('reports an empty queue as zero counts, null waits and nothing over the line', () => {
    const overview = toOperationsOverview(snapshot());
    expect(operationsOverviewResponseSchema.parse(overview)).toEqual(overview);
    expect(overview).toEqual({
      measuredAt: NOW.toISOString(),
      supportTickets: { waiting: 0, oldestWaitSeconds: null },
      reportCases: [
        { riskTier: 'LOW', unreviewed: 0, oldestWaitSeconds: null },
        { riskTier: 'MEDIUM', unreviewed: 0, oldestWaitSeconds: null },
        { riskTier: 'HIGH', unreviewed: 0, oldestWaitSeconds: null },
      ],
      thresholds: {
        supportTicketWaitSeconds: 86_400,
        reportCaseWaitSeconds: 86_400,
        highRiskReportWaitSeconds: 14_400,
      },
      exceeded: [],
    });
  });

  it('counts waits from the database time and marks each crossed threshold once', () => {
    const overview = toOperationsOverview(
      snapshot({
        supportTickets: { waiting: 3, oldestLastMessageAt: ago(86_401) },
        reportCases: {
          LOW: { unreviewed: 2, oldestReceivedAt: ago(86_401), newestReceivedAt: ago(10) },
          MEDIUM: empty,
          HIGH: { unreviewed: 1, oldestReceivedAt: ago(14_401), newestReceivedAt: ago(14_401) },
        },
      }),
    );
    expect(operationsOverviewResponseSchema.parse(overview)).toEqual(overview);
    expect(overview.supportTickets).toEqual({ waiting: 3, oldestWaitSeconds: 86_401 });
    expect(overview.reportCases).toEqual([
      { riskTier: 'LOW', unreviewed: 2, oldestWaitSeconds: 86_401 },
      { riskTier: 'MEDIUM', unreviewed: 0, oldestWaitSeconds: null },
      { riskTier: 'HIGH', unreviewed: 1, oldestWaitSeconds: 14_401 },
    ]);
    expect(overview.exceeded).toEqual([
      'SUPPORT_TICKET_WAIT',
      'REPORT_CASE_WAIT',
      'HIGH_RISK_REPORT_UNREVIEWED',
      'HIGH_RISK_REPORT_WAIT',
    ]);
  });

  it('keeps a wait exactly at a threshold under the line, as the alert rules compare with >', () => {
    const overview = toOperationsOverview(
      snapshot({
        supportTickets: {
          waiting: 1,
          oldestLastMessageAt: ago(OPERATIONS_THRESHOLDS.supportTicketWaitSeconds),
        },
        reportCases: {
          LOW: empty,
          MEDIUM: {
            unreviewed: 1,
            oldestReceivedAt: ago(OPERATIONS_THRESHOLDS.reportCaseWaitSeconds),
            newestReceivedAt: ago(OPERATIONS_THRESHOLDS.reportCaseWaitSeconds),
          },
          HIGH: {
            unreviewed: 1,
            oldestReceivedAt: ago(OPERATIONS_THRESHOLDS.highRiskReportWaitSeconds),
            newestReceivedAt: ago(OPERATIONS_THRESHOLDS.highRiskReportWaitSeconds),
          },
        },
      }),
    );
    // Any unreviewed high-risk report is over its line at once (BO-Q10); the waits are not.
    expect(overview.exceeded).toEqual(['HIGH_RISK_REPORT_UNREVIEWED']);
  });

  it('reads a row newer than the transaction clock as a zero wait, never negative', () => {
    expect(waitSeconds(NOW, new Date(NOW.getTime() + 2_000))).toBe(0);
    expect(waitSeconds(NOW, ago(1.9))).toBe(1);
    expect(waitSeconds(NOW, null)).toBeNull();
    const overview = toOperationsOverview(
      snapshot({
        supportTickets: { waiting: 1, oldestLastMessageAt: new Date(NOW.getTime() + 500) },
      }),
    );
    expect(overview.supportTickets).toEqual({ waiting: 1, oldestWaitSeconds: 0 });
    expect(operationsOverviewResponseSchema.parse(overview)).toEqual(overview);
  });
});
