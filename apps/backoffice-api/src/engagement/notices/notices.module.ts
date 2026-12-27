import { Module } from '@nestjs/common';
import { AdminAuditWriter } from '#operator/audit/admin-audit-writer.js';
import { AuditModule } from '#operator/audit/audit.module.js';
import { BackofficeRuntimePrisma } from '#platform/database/backoffice-prisma.js';
import { NoticesController } from './notices.controller.js';
import { NoticesService } from './notices.service.js';

/** Notices for every member: drafts, schedules, publication and withdrawal (README §9). */
@Module({
  imports: [AuditModule],
  controllers: [NoticesController],
  providers: [
    {
      provide: NoticesService,
      useFactory: (prisma: BackofficeRuntimePrisma, audit: AdminAuditWriter) =>
        new NoticesService(prisma, audit),
      inject: [BackofficeRuntimePrisma, AdminAuditWriter],
    },
  ],
})
export class NoticesModule {}
