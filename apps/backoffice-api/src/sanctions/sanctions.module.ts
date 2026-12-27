import { Module } from '@nestjs/common';
import { AdminAuditWriter } from '#operator/audit/admin-audit-writer.js';
import { AuditModule } from '#operator/audit/audit.module.js';
import { TargetViewAudit } from '#operator/audit/target-view-audit.js';
import {
  BACKOFFICE_SETTINGS,
  type BackofficeSettings,
} from '#platform/config/backoffice-settings.js';
import { BackofficeRuntimePrisma } from '#platform/database/backoffice-prisma.js';
import { Clock } from '#platform/time/clock.js';
import { memberSignals } from './member-notices.js';
import { SanctionsController } from './sanctions.controller.js';
import { SanctionsService } from './sanctions.service.js';

/** Measures on members without a report decision (README §16). */
@Module({
  imports: [AuditModule],
  controllers: [SanctionsController],
  providers: [
    {
      provide: SanctionsService,
      useFactory: (
        prisma: BackofficeRuntimePrisma,
        audit: AdminAuditWriter,
        targetViews: TargetViewAudit,
        clock: Clock,
        settings: BackofficeSettings,
      ) => new SanctionsService(prisma, audit, targetViews, clock, memberSignals(settings)),
      inject: [
        BackofficeRuntimePrisma,
        AdminAuditWriter,
        TargetViewAudit,
        Clock,
        BACKOFFICE_SETTINGS,
      ],
    },
  ],
})
export class SanctionsModule {}
