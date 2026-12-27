import { Module } from '@nestjs/common';
import { AccessRolesModule } from '#operator/access-control/roles/access-roles.module.js';
import { RoleAssignmentStore } from '#operator/access-control/roles/role-assignment.store.js';
import { AdminAuditWriter } from '#operator/audit/admin-audit-writer.js';
import { AuditModule } from '#operator/audit/audit.module.js';
import {
  BACKOFFICE_SETTINGS,
  type BackofficeSettings,
} from '#platform/config/backoffice-settings.js';
import {
  BackofficeDisclosurePrisma,
  BackofficeRuntimePrisma,
} from '#platform/database/backoffice-prisma.js';
import { BackofficeLogger } from '#platform/observability/backoffice-logger.js';
import { BackofficeMetrics } from '#platform/observability/backoffice-metrics.js';
import { IntervalJob } from '#platform/observability/interval-job.js';
import { Clock } from '#platform/time/clock.js';
import {
  DISCLOSURE_RECORDS_FIRST_RUN_DELAY_MS,
  DISCLOSURE_RECORDS_INTERVAL_MS,
  DisclosureDenials,
} from './disclosure-denials.js';
import {
  HOLD_EXECUTIONS_FIRST_RUN_DELAY_MS,
  HOLD_EXECUTIONS_INTERVAL_MS,
  HoldExecutions,
} from './hold-executions.js';
import { HoldRequestDrafts } from './hold-request-drafts.js';
import { RETAINED_DATA_ACCESS, type RetainedDataAccess } from './retained-data-access.js';
import { RetentionController } from './retention.controller.js';
import { RetentionDisclosureService } from './retention-disclosure.service.js';
import { RetentionHoldsService } from './retention-holds.service.js';
import { RetentionLookupService } from './retention-lookup.service.js';
import { RetentionRequestsService } from './retention-requests.service.js';

class DisclosureRecordsJob extends IntervalJob {}
class HoldExecutionsJob extends IntervalJob {}

/**
 * Lookups, requests, the one opening of retained personal data and its holds (README §12). The routes always exist; the
 * parts that reach retained data and the two timers work only where the disclosure settings do.
 */
@Module({
  imports: [AuditModule, AccessRolesModule],
  controllers: [RetentionController],
  providers: [
    {
      provide: RETAINED_DATA_ACCESS,
      useFactory: (
        settings: BackofficeSettings,
        prisma?: BackofficeDisclosurePrisma,
      ): RetainedDataAccess | null =>
        settings.disclosure && prisma
          ? {
              prisma,
              openKeyrings: settings.disclosure.openKeyrings,
              identityHmacKey: settings.disclosure.identityHmacKey,
            }
          : null,
      inject: [BACKOFFICE_SETTINGS, { token: BackofficeDisclosurePrisma, optional: true }],
    },
    {
      provide: DisclosureDenials,
      useFactory: (
        prisma: BackofficeRuntimePrisma,
        audit: AdminAuditWriter,
        retained: RetainedDataAccess | null,
        metrics: BackofficeMetrics,
        logger: BackofficeLogger,
        clock: Clock,
      ) => new DisclosureDenials(prisma, audit, retained, metrics, logger, clock),
      inject: [
        BackofficeRuntimePrisma,
        AdminAuditWriter,
        RETAINED_DATA_ACCESS,
        BackofficeMetrics,
        BackofficeLogger,
        Clock,
      ],
    },
    {
      provide: RetentionLookupService,
      useFactory: (
        prisma: BackofficeRuntimePrisma,
        audit: AdminAuditWriter,
        retained: RetainedDataAccess | null,
      ) => new RetentionLookupService(prisma, audit, retained),
      inject: [BackofficeRuntimePrisma, AdminAuditWriter, RETAINED_DATA_ACCESS],
    },
    {
      provide: HoldRequestDrafts,
      useFactory: (retained: RetainedDataAccess | null) => new HoldRequestDrafts(retained),
      inject: [RETAINED_DATA_ACCESS],
    },
    {
      provide: HoldExecutions,
      useFactory: (
        prisma: BackofficeRuntimePrisma,
        audit: AdminAuditWriter,
        retained: RetainedDataAccess | null,
        metrics: BackofficeMetrics,
        logger: BackofficeLogger,
        clock: Clock,
      ) => new HoldExecutions(prisma, audit, retained, metrics, logger, clock),
      inject: [
        BackofficeRuntimePrisma,
        AdminAuditWriter,
        RETAINED_DATA_ACCESS,
        BackofficeMetrics,
        BackofficeLogger,
        Clock,
      ],
    },
    {
      provide: RetentionHoldsService,
      useFactory: (
        prisma: BackofficeRuntimePrisma,
        retained: RetainedDataAccess | null,
        clock: Clock,
      ) => new RetentionHoldsService(prisma, retained, clock),
      inject: [BackofficeRuntimePrisma, RETAINED_DATA_ACCESS, Clock],
    },
    {
      provide: RetentionRequestsService,
      useFactory: (
        prisma: BackofficeRuntimePrisma,
        audit: AdminAuditWriter,
        roles: RoleAssignmentStore,
        retained: RetainedDataAccess | null,
        denials: DisclosureDenials,
        holdDrafts: HoldRequestDrafts,
        holdExecutions: HoldExecutions,
        metrics: BackofficeMetrics,
        clock: Clock,
      ) =>
        new RetentionRequestsService(
          prisma,
          audit,
          roles,
          retained,
          denials,
          holdDrafts,
          holdExecutions,
          metrics,
          clock,
        ),
      inject: [
        BackofficeRuntimePrisma,
        AdminAuditWriter,
        RoleAssignmentStore,
        RETAINED_DATA_ACCESS,
        DisclosureDenials,
        HoldRequestDrafts,
        HoldExecutions,
        BackofficeMetrics,
        Clock,
      ],
    },
    {
      provide: RetentionDisclosureService,
      useFactory: (
        prisma: BackofficeRuntimePrisma,
        audit: AdminAuditWriter,
        retained: RetainedDataAccess | null,
        denials: DisclosureDenials,
        metrics: BackofficeMetrics,
        logger: BackofficeLogger,
        clock: Clock,
      ) => new RetentionDisclosureService(prisma, audit, retained, denials, metrics, logger, clock),
      inject: [
        BackofficeRuntimePrisma,
        AdminAuditWriter,
        RETAINED_DATA_ACCESS,
        DisclosureDenials,
        BackofficeMetrics,
        BackofficeLogger,
        Clock,
      ],
    },
    {
      provide: DisclosureRecordsJob,
      useFactory: (denials: DisclosureDenials, retained: RetainedDataAccess | null) =>
        new DisclosureRecordsJob(() => denials.collectOnce(), {
          enabled: retained !== null,
          intervalMs: DISCLOSURE_RECORDS_INTERVAL_MS,
          firstRunDelayMs: DISCLOSURE_RECORDS_FIRST_RUN_DELAY_MS,
        }),
      inject: [DisclosureDenials, RETAINED_DATA_ACCESS],
    },
    {
      provide: HoldExecutionsJob,
      useFactory: (executions: HoldExecutions, retained: RetainedDataAccess | null) =>
        new HoldExecutionsJob(() => executions.collectOnce(), {
          enabled: retained !== null,
          intervalMs: HOLD_EXECUTIONS_INTERVAL_MS,
          firstRunDelayMs: HOLD_EXECUTIONS_FIRST_RUN_DELAY_MS,
        }),
      inject: [HoldExecutions, RETAINED_DATA_ACCESS],
    },
  ],
})
export class RetentionModule {}
