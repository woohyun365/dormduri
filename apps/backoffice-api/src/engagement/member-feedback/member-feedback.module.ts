import { Module } from '@nestjs/common';
import { AdminAuditWriter } from '#operator/audit/admin-audit-writer.js';
import { AuditModule } from '#operator/audit/audit.module.js';
import { BackofficeRuntimePrisma } from '#platform/database/backoffice-prisma.js';
import { Clock } from '#platform/time/clock.js';
import { MemberFeedbackController } from './member-feedback.controller.js';
import { MemberFeedbackService } from './member-feedback.service.js';

@Module({
  imports: [AuditModule],
  controllers: [MemberFeedbackController],
  providers: [
    {
      provide: MemberFeedbackService,
      useFactory: (prisma: BackofficeRuntimePrisma, audit: AdminAuditWriter, clock: Clock) =>
        new MemberFeedbackService(prisma, audit, clock),
      inject: [BackofficeRuntimePrisma, AdminAuditWriter, Clock],
    },
  ],
})
export class MemberFeedbackModule {}
