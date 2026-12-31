import type { BackofficeRuntimePrisma } from '#platform/database/backoffice-prisma.js';
import type { BackofficeLogger } from '#platform/observability/backoffice-logger.js';
import type {
  BackofficeMetrics,
  OperationsQueueReading,
} from '#platform/observability/backoffice-metrics.js';
import { errorName } from '#platform/observability/error-name.js';
import { privacyRequestDueAt } from '#engagement/support/privacy-request-deadline.js';
import {
  readOperationsQueues,
  waitSeconds,
  type OperationsQueueSnapshot,
} from './operations-queue.js';

/** Gauge values of one snapshot: an empty queue reads 0 seconds and receipt time 0, and no deadline. */
export function toQueueReading(snapshot: OperationsQueueSnapshot): OperationsQueueReading {
  const tier = (line: OperationsQueueSnapshot['reportCases']['LOW']) => ({
    unreviewed: line.unreviewed,
    oldestSeconds: waitSeconds(snapshot.measuredAt, line.oldestReceivedAt) ?? 0,
    newestReceivedEpochSeconds:
      line.newestReceivedAt === null ? 0 : Math.floor(line.newestReceivedAt.getTime() / 1_000),
  });
  const oldestPrivacyRequestAt = snapshot.oldestOpenPrivacyRequestAt;
  return {
    ...(oldestPrivacyRequestAt
      ? {
          privacyRequestDueSeconds: Math.floor(
            (privacyRequestDueAt(oldestPrivacyRequestAt).getTime() -
              snapshot.measuredAt.getTime()) /
              1_000,
          ),
        }
      : {}),
    supportTicketWaitOldestSeconds:
      waitSeconds(snapshot.measuredAt, snapshot.supportTickets.oldestLastMessageAt) ?? 0,
    reportCases: {
      low: tier(snapshot.reportCases.LOW),
      medium: tier(snapshot.reportCases.MEDIUM),
      high: tier(snapshot.reportCases.HIGH),
    },
  };
}

/**
 * Reads the support and report queues every minute and sets the operations gauges the alert rules
 * read (D-BOF6). A failed read changes no gauge, so the last success time stays where it was and
 * `BackofficeOperationsCollectorStale` pages after ten minutes.
 */
export class OperationsCollector {
  constructor(
    private readonly prisma: BackofficeRuntimePrisma,
    private readonly metrics: BackofficeMetrics,
    private readonly logger: BackofficeLogger,
  ) {}

  async collectOnce(): Promise<void> {
    try {
      const snapshot = await readOperationsQueues(this.prisma);
      this.metrics.operationsQueueRead(toQueueReading(snapshot), snapshot.measuredAt);
    } catch (error) {
      // The driver message can carry connection details, so only the error type is logged.
      this.logger.event('error', 'backoffice_operations_collector_failed', {
        error: errorName(error),
      });
      throw error;
    }
  }
}
