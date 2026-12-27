import { Module } from '@nestjs/common';
import { AdminAuditWriter } from '#operator/audit/admin-audit-writer.js';
import { AuditModule } from '#operator/audit/audit.module.js';
import { BackofficeRuntimePrisma } from '#platform/database/backoffice-prisma.js';
import { FaqController } from './faq.controller.js';
import { FaqService } from './faq.service.js';

/** FAQ articles of the landing page and the support center, and the inquiries written from them (README §13). */
@Module({
  imports: [AuditModule],
  controllers: [FaqController],
  providers: [
    {
      provide: FaqService,
      useFactory: (prisma: BackofficeRuntimePrisma, audit: AdminAuditWriter) =>
        new FaqService(prisma, audit),
      inject: [BackofficeRuntimePrisma, AdminAuditWriter],
    },
  ],
})
export class FaqModule {}
