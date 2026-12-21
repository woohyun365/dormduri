import { Module } from '@nestjs/common';
import {
  BACKOFFICE_SETTINGS,
  type BackofficeSettings,
} from '../platform/config/backoffice-settings.js';
import { BackofficeRuntimePrisma } from '../platform/database/backoffice-prisma.js';
import { BackofficeLogger } from '../platform/observability/backoffice-logger.js';
import { BackofficeMetrics } from '../platform/observability/backoffice-metrics.js';
import {
  BACKOFFICE_TABLE_STATS_INTERVAL_MS,
  BackofficeTableStats,
} from '../platform/observability/backoffice-table-stats.js';
import { IntervalJob } from '../platform/observability/interval-job.js';
import { OperationsCollector } from './operations-collector.js';
import { OPERATIONS_COLLECTOR_INTERVAL_MS } from './operations-thresholds.js';
import { OperationsController } from './operations.controller.js';
import {
  OUT_OF_BAND_OWNER_ACTIONS_INTERVAL_MS,
  OutOfBandOwnerActions,
} from './out-of-band-owner-actions.js';

const COLLECTOR_FIRST_RUN_DELAY_MS = 5_000;
const OUT_OF_BAND_FIRST_RUN_DELAY_MS = 5_000;
const TABLE_STATS_FIRST_RUN_DELAY_MS = 60_000;

class OperationsCollectorJob extends IntervalJob {}
class OutOfBandOwnerActionsJob extends IntervalJob {}
class TableStatsJob extends IntervalJob {}

/**
 * Operations overview API, the support and report queue collector, the out-of-band owner action
 * count (OA-R14), and the admin table statistics. The jobs run in the one backoffice API instance while the collector setting is on.
 */
@Module({
  controllers: [OperationsController],
  providers: [
    {
      provide: OperationsCollector,
      useFactory: (
        prisma: BackofficeRuntimePrisma,
        metrics: BackofficeMetrics,
        logger: BackofficeLogger,
      ) => new OperationsCollector(prisma, metrics, logger),
      inject: [BackofficeRuntimePrisma, BackofficeMetrics, BackofficeLogger],
    },
    {
      provide: OutOfBandOwnerActions,
      useFactory: (
        prisma: BackofficeRuntimePrisma,
        metrics: BackofficeMetrics,
        logger: BackofficeLogger,
      ) => new OutOfBandOwnerActions(prisma, metrics, logger),
      inject: [BackofficeRuntimePrisma, BackofficeMetrics, BackofficeLogger],
    },
    {
      provide: BackofficeTableStats,
      useFactory: (
        prisma: BackofficeRuntimePrisma,
        metrics: BackofficeMetrics,
        logger: BackofficeLogger,
      ) => new BackofficeTableStats(prisma, metrics, logger),
      inject: [BackofficeRuntimePrisma, BackofficeMetrics, BackofficeLogger],
    },
    {
      provide: OperationsCollectorJob,
      useFactory: (collector: OperationsCollector, settings: BackofficeSettings) =>
        new OperationsCollectorJob(() => collector.collectOnce(), {
          enabled: settings.operationsCollector.enabled,
          intervalMs: OPERATIONS_COLLECTOR_INTERVAL_MS,
          firstRunDelayMs: COLLECTOR_FIRST_RUN_DELAY_MS,
        }),
      inject: [OperationsCollector, BACKOFFICE_SETTINGS],
    },
    {
      provide: OutOfBandOwnerActionsJob,
      useFactory: (actions: OutOfBandOwnerActions, settings: BackofficeSettings) =>
        new OutOfBandOwnerActionsJob(() => actions.collectOnce(), {
          enabled: settings.operationsCollector.enabled,
          intervalMs: OUT_OF_BAND_OWNER_ACTIONS_INTERVAL_MS,
          firstRunDelayMs: OUT_OF_BAND_FIRST_RUN_DELAY_MS,
        }),
      inject: [OutOfBandOwnerActions, BACKOFFICE_SETTINGS],
    },
    {
      provide: TableStatsJob,
      useFactory: (stats: BackofficeTableStats, settings: BackofficeSettings) =>
        new TableStatsJob(() => stats.collectOnce(), {
          enabled: settings.operationsCollector.enabled,
          intervalMs: BACKOFFICE_TABLE_STATS_INTERVAL_MS,
          firstRunDelayMs: TABLE_STATS_FIRST_RUN_DELAY_MS,
        }),
      inject: [BackofficeTableStats, BACKOFFICE_SETTINGS],
    },
  ],
  exports: [OperationsCollector, OutOfBandOwnerActions, BackofficeTableStats],
})
export class OperationsModule {}
