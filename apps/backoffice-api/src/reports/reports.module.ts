import { Module } from '@nestjs/common';
import {
  accountSessionEndChannel,
  accountSessionEndSignal,
  type SessionEndSignal,
} from '@repo/account-data-access';
import { notificationOutboxChannel } from '@repo/notifications-data-access';
import { AdminAuditWriter } from '../audit/admin-audit-writer.js';
import { AuditModule } from '../audit/audit.module.js';
import { TargetViewAudit } from '../audit/target-view-audit.js';
import {
  BACKOFFICE_SETTINGS,
  type BackofficeSettings,
} from '../platform/config/backoffice-settings.js';
import {
  BackofficeRuntimePrisma,
  splitConnectionUrl,
} from '../platform/database/backoffice-prisma.js';
import { BackofficeLogger } from '../platform/observability/backoffice-logger.js';
import { BackofficeMetrics } from '../platform/observability/backoffice-metrics.js';
import { IntervalJob } from '../platform/observability/interval-job.js';
import { Clock } from '../platform/time/clock.js';
import { DUE_CONTENT_DELETIONS_INTERVAL_MS, DueContentDeletions } from './due-content-deletions.js';
import { ENDED_SUSPENSIONS_INTERVAL_MS, EndedSuspensions } from './ended-suspensions.js';
import { EnforcementJobReporter } from './enforcement-job-reporter.js';
import { ReportsController } from './reports.controller.js';
import { ReportsService } from './reports.service.js';

const FIRST_RUN_DELAY_MS = 30_000;

class EndedSuspensionsJob extends IntervalJob {}
class DueContentDeletionsJob extends IntervalJob {}

/**
 * Member reports: the queue, the recorded detail, the review and the decision, and the two jobs that end what a decision
 * started (README §15). Sanctions are written with the backoffice role only, so the jobs run here; a test runs them
 * itself.
 */
@Module({
  imports: [AuditModule],
  controllers: [ReportsController],
  providers: [
    {
      provide: ReportsService,
      useFactory: (
        prisma: BackofficeRuntimePrisma,
        audit: AdminAuditWriter,
        targetViews: TargetViewAudit,
        clock: Clock,
        settings: BackofficeSettings,
      ) =>
        new ReportsService(prisma, audit, targetViews, clock, {
          sessionEnd: sessionEndSignal(settings),
          outboxChannel: notificationOutboxChannel(
            splitConnectionUrl(settings.database.runtimeUrl).schema,
          ),
        }),
      inject: [
        BackofficeRuntimePrisma,
        AdminAuditWriter,
        TargetViewAudit,
        Clock,
        BACKOFFICE_SETTINGS,
      ],
    },
    {
      provide: EnforcementJobReporter,
      useFactory: (metrics: BackofficeMetrics, logger: BackofficeLogger) =>
        new EnforcementJobReporter(metrics, logger),
      inject: [BackofficeMetrics, BackofficeLogger],
    },
    {
      provide: EndedSuspensions,
      useFactory: (
        prisma: BackofficeRuntimePrisma,
        reporter: EnforcementJobReporter,
        settings: BackofficeSettings,
      ) => new EndedSuspensions(prisma, sessionEndSignal(settings), reporter),
      inject: [BackofficeRuntimePrisma, EnforcementJobReporter, BACKOFFICE_SETTINGS],
    },
    {
      provide: DueContentDeletions,
      useFactory: (prisma: BackofficeRuntimePrisma, reporter: EnforcementJobReporter) =>
        new DueContentDeletions(prisma, reporter),
      inject: [BackofficeRuntimePrisma, EnforcementJobReporter],
    },
    {
      provide: EndedSuspensionsJob,
      useFactory: (suspensions: EndedSuspensions, settings: BackofficeSettings) =>
        new EndedSuspensionsJob(() => suspensions.runOnce(), {
          enabled: settings.env !== 'test',
          intervalMs: ENDED_SUSPENSIONS_INTERVAL_MS,
          firstRunDelayMs: FIRST_RUN_DELAY_MS,
        }),
      inject: [EndedSuspensions, BACKOFFICE_SETTINGS],
    },
    {
      provide: DueContentDeletionsJob,
      useFactory: (deletions: DueContentDeletions, settings: BackofficeSettings) =>
        new DueContentDeletionsJob(() => deletions.runOnce(), {
          enabled: settings.env !== 'test',
          intervalMs: DUE_CONTENT_DELETIONS_INTERVAL_MS,
          firstRunDelayMs: FIRST_RUN_DELAY_MS,
        }),
      inject: [DueContentDeletions, BACKOFFICE_SETTINGS],
    },
  ],
})
export class ReportsModule {}

/** Where the user API that holds the member's open connections listens, by the schema of this database. */
function sessionEndSignal(settings: BackofficeSettings): SessionEndSignal {
  return accountSessionEndSignal(
    accountSessionEndChannel(splitConnectionUrl(settings.database.runtimeUrl).schema),
  );
}
