import { describe, expect, it, vi } from 'vitest';
import type { BackofficeRuntimePrisma } from '../platform/database/backoffice-prisma.js';
import type { BackofficeLogger } from '../platform/observability/backoffice-logger.js';
import { BackofficeMetrics } from '../platform/observability/backoffice-metrics.js';
import { OperationsCollector, toQueueReading } from './operations-collector.js';
import type { OperationsQueueSnapshot } from './operations-queue.js';

const NOW = new Date('2026-12-20T12:00:00.000Z');
const ago = (seconds: number) => new Date(NOW.getTime() - seconds * 1_000);

function sample(metrics: string, name: string, labels = ''): number | undefined {
  const line = metrics
    .split('\n')
    .find((row) => row.startsWith(`${name}{`) && (labels === '' || row.includes(labels)));
  return line === undefined ? undefined : Number(line.slice(line.lastIndexOf(' ') + 1));
}

/** A runtime client whose transaction runs the reads against canned group rows. */
function fakePrisma(read: () => { tickets: unknown[]; reports: unknown[] } | Error) {
  const tx = {
    $queryRawTyped: vi.fn(() => Promise.resolve([{ epochSeconds: NOW.getTime() / 1_000 }])),
    supportTicket: {
      groupBy: vi.fn(() => {
        const rows = read();
        return rows instanceof Error ? Promise.reject(rows) : Promise.resolve(rows.tickets);
      }),
    },
    reportCase: {
      groupBy: vi.fn(() => {
        const rows = read();
        return rows instanceof Error ? Promise.reject(rows) : Promise.resolve(rows.reports);
      }),
    },
  };
  const prisma = {
    $transaction: vi.fn((work: (client: typeof tx) => Promise<unknown>) => work(tx)),
  };
  return { prisma: prisma as unknown as BackofficeRuntimePrisma, tx };
}

const logger = { event: vi.fn() } as unknown as BackofficeLogger;

describe('operations collector', () => {
  it('turns an empty tier into zero seconds and zero receipt time', () => {
    const empty = { unreviewed: 0, oldestReceivedAt: null, newestReceivedAt: null };
    const snapshot: OperationsQueueSnapshot = {
      measuredAt: NOW,
      supportTickets: { waiting: 0, oldestLastMessageAt: null },
      reportCases: { LOW: empty, MEDIUM: empty, HIGH: empty },
    };
    expect(toQueueReading(snapshot)).toEqual({
      supportTicketWaitOldestSeconds: 0,
      reportCases: {
        low: { unreviewed: 0, oldestSeconds: 0, newestReceivedEpochSeconds: 0 },
        medium: { unreviewed: 0, oldestSeconds: 0, newestReceivedEpochSeconds: 0 },
        high: { unreviewed: 0, oldestSeconds: 0, newestReceivedEpochSeconds: 0 },
      },
    });
  });

  it('reads waiting tickets and unreviewed reports only, and sets the gauges from the database clock', async () => {
    const metrics = new BackofficeMetrics('test');
    const { prisma, tx } = fakePrisma(() => ({
      tickets: [
        { status: 'OPEN', _count: { _all: 2 }, _min: { lastMessageAt: ago(600) } },
        { status: 'WAITING_OPERATOR', _count: { _all: 1 }, _min: { lastMessageAt: ago(900) } },
      ],
      reports: [
        {
          riskTier: 'HIGH',
          _count: { _all: 2 },
          _min: { receivedAt: ago(300) },
          _max: { receivedAt: ago(60) },
        },
      ],
    }));
    await new OperationsCollector(prisma, metrics, logger).collectOnce();

    expect(tx.supportTicket.groupBy).toHaveBeenCalledWith(
      expect.objectContaining({ where: { status: { in: ['OPEN', 'WAITING_OPERATOR'] } } }),
    );
    expect(tx.reportCase.groupBy).toHaveBeenCalledWith(
      expect.objectContaining({ by: ['riskTier'], where: { status: 'SUBMITTED' } }),
    );
    const text = await metrics.render();
    expect(sample(text, 'backoffice_support_ticket_wait_oldest_seconds')).toBe(900);
    expect(sample(text, 'backoffice_report_case_unreviewed', 'risk_tier="high"')).toBe(2);
    expect(sample(text, 'backoffice_report_case_unreviewed', 'risk_tier="low"')).toBe(0);
    expect(
      sample(text, 'backoffice_report_case_unreviewed_oldest_seconds', 'risk_tier="high"'),
    ).toBe(300);
    expect(
      sample(
        text,
        'backoffice_report_case_unreviewed_newest_received_timestamp_seconds',
        'risk_tier="high"',
      ),
    ).toBe(NOW.getTime() / 1_000 - 60);
    expect(sample(text, 'backoffice_operations_collector_last_success_timestamp_seconds')).toBe(
      NOW.getTime() / 1_000,
    );
  });

  it.each([
    // Came in on 11 December in Korea, so it is due by the end of the 21st, a day and three hours from now.
    ['ahead', '2026-12-10T15:00:00.000Z', 97_199],
    // One moment earlier is still the 10th: due by the end of the 20th, three hours from now.
    ['ahead on the day it falls', '2026-12-10T14:59:59.999Z', 10_799],
    ['past', '2026-12-09T14:59:59.999Z', -75_601],
  ])('shows the earliest privacy request deadline, %s', async (_when, createdAt, seconds) => {
    const metrics = new BackofficeMetrics('test');
    const { prisma, tx } = fakePrisma(() => ({ tickets: [], reports: [] }));
    tx.supportTicket.groupBy.mockImplementation((...args: unknown[]) => {
      const { by } = args[0] as { by: string[] };
      return Promise.resolve(
        by.includes('category')
          ? [{ category: 'PRIVACY_REQUEST', _min: { createdAt: new Date(createdAt) } }]
          : [],
      );
    });
    await new OperationsCollector(prisma, metrics, logger).collectOnce();

    expect(tx.supportTicket.groupBy).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          category: 'PRIVACY_REQUEST',
          status: { in: ['OPEN', 'WAITING_USER', 'WAITING_OPERATOR'] },
        },
      }),
    );
    expect(sample(await metrics.render(), 'backoffice_support_privacy_request_due_seconds')).toBe(
      seconds,
    );
  });

  it('drops the deadline gauge once no privacy request is open, so its alert ends', async () => {
    const metrics = new BackofficeMetrics('test');
    let open = true;
    const { prisma, tx } = fakePrisma(() => ({ tickets: [], reports: [] }));
    tx.supportTicket.groupBy.mockImplementation((...args: unknown[]) => {
      const { by } = args[0] as { by: string[] };
      return Promise.resolve(
        open && by.includes('category')
          ? [{ category: 'PRIVACY_REQUEST', _min: { createdAt: ago(60) } }]
          : [],
      );
    });
    const collector = new OperationsCollector(prisma, metrics, logger);
    expect(await metrics.render()).not.toContain('backoffice_support_privacy_request_due_seconds');
    await collector.collectOnce();
    expect(
      sample(await metrics.render(), 'backoffice_support_privacy_request_due_seconds'),
    ).toBeGreaterThan(0);
    open = false;
    await collector.collectOnce();
    expect(await metrics.render()).not.toContain('backoffice_support_privacy_request_due_seconds');
  });

  it('keeps every gauge and the last success time when a read fails, logging the error type only', async () => {
    const metrics = new BackofficeMetrics('test');
    let fail = false;
    const { prisma } = fakePrisma(() =>
      fail
        ? new Error('connect to postgresql://user:secret@db failed')
        : {
            tickets: [{ status: 'OPEN', _count: { _all: 1 }, _min: { lastMessageAt: ago(120) } }],
            reports: [],
          },
    );
    const event = vi.fn();
    const collector = new OperationsCollector(prisma, metrics, {
      event,
    } as unknown as BackofficeLogger);
    await collector.collectOnce();
    const before = await metrics.render();
    fail = true;
    await expect(collector.collectOnce()).rejects.toThrow();
    const after = await metrics.render();
    for (const name of [
      'backoffice_support_ticket_wait_oldest_seconds',
      'backoffice_operations_collector_last_success_timestamp_seconds',
    ]) {
      expect(sample(after, name), name).toBe(sample(before, name));
    }
    expect(event).toHaveBeenCalledWith('error', 'backoffice_operations_collector_failed', {
      error: 'Error',
    });
    expect(JSON.stringify(event.mock.calls)).not.toContain('secret');
  });

  it('starts the last success time at process start so a collector that never succeeds goes stale', async () => {
    const before = Date.now() / 1_000;
    const text = await new BackofficeMetrics('test').render();
    const start = sample(text, 'backoffice_operations_collector_last_success_timestamp_seconds');
    expect(start).toBeGreaterThanOrEqual(Math.floor(before));
    expect(start).toBeLessThanOrEqual(Date.now() / 1_000);
  });
});
