import { Module } from '@nestjs/common';
import { notificationOutboxChannel } from '@repo/notifications-data-access';
import { AdminAuditWriter } from '#operator/audit/admin-audit-writer.js';
import { AuditModule } from '#operator/audit/audit.module.js';
import { TargetViewAudit } from '#operator/audit/target-view-audit.js';
import {
  BACKOFFICE_SETTINGS,
  type BackofficeSettings,
} from '#platform/config/backoffice-settings.js';
import {
  BackofficeRuntimePrisma,
  splitConnectionUrl,
} from '#platform/database/backoffice-prisma.js';
import { SupportTicketsController } from './support-tickets.controller.js';
import { SupportTicketsService } from './support-tickets.service.js';

/** Member support tickets: the queue, the recorded thread, answers, resolutions and closes (README §10). */
@Module({
  imports: [AuditModule],
  controllers: [SupportTicketsController],
  providers: [
    {
      provide: SupportTicketsService,
      useFactory: (
        prisma: BackofficeRuntimePrisma,
        audit: AdminAuditWriter,
        targetViews: TargetViewAudit,
        settings: BackofficeSettings,
      ) =>
        new SupportTicketsService(
          prisma,
          audit,
          targetViews,
          notificationOutboxChannel(splitConnectionUrl(settings.database.runtimeUrl).schema),
        ),
      inject: [BackofficeRuntimePrisma, AdminAuditWriter, TargetViewAudit, BACKOFFICE_SETTINGS],
    },
  ],
})
export class SupportModule {}
