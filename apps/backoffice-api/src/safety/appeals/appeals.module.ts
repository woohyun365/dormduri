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
import { memberSignals } from '../sanctions/member-notices.js';
import { AppealsController } from './appeals.controller.js';
import { AppealsService } from './appeals.service.js';

/** Appeals and their final decision (README §17). */
@Module({
  imports: [AuditModule],
  controllers: [AppealsController],
  providers: [
    {
      provide: AppealsService,
      useFactory: (
        prisma: BackofficeRuntimePrisma,
        audit: AdminAuditWriter,
        targetViews: TargetViewAudit,
        clock: Clock,
        settings: BackofficeSettings,
      ) => new AppealsService(prisma, audit, targetViews, clock, memberSignals(settings)),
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
export class AppealsModule {}
