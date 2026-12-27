import { Module } from '@nestjs/common';
import { AdminAuditWriter } from '#operator/audit/admin-audit-writer.js';
import { AuditModule } from '#operator/audit/audit.module.js';
import { BackofficeRuntimePrisma } from '#platform/database/backoffice-prisma.js';
import { BackofficeLogger } from '#platform/observability/backoffice-logger.js';
import { ModerationController } from './moderation.controller.js';
import { ModerationTermsService } from './moderation-terms.service.js';
import { NicknameRecheckRunner } from './nickname-recheck.js';
import { NicknameReviewsService } from './nickname-reviews.service.js';

/** The word list, the check of every nickname against it and the review list (README §14). */
@Module({
  imports: [AuditModule],
  controllers: [ModerationController],
  providers: [
    {
      provide: NicknameRecheckRunner,
      useFactory: (prisma: BackofficeRuntimePrisma, audit: AdminAuditWriter) =>
        new NicknameRecheckRunner(prisma, audit),
      inject: [BackofficeRuntimePrisma, AdminAuditWriter],
    },
    {
      provide: ModerationTermsService,
      useFactory: (
        prisma: BackofficeRuntimePrisma,
        audit: AdminAuditWriter,
        recheckRunner: NicknameRecheckRunner,
        logger: BackofficeLogger,
      ) => new ModerationTermsService(prisma, audit, recheckRunner, logger),
      inject: [BackofficeRuntimePrisma, AdminAuditWriter, NicknameRecheckRunner, BackofficeLogger],
    },
    {
      provide: NicknameReviewsService,
      useFactory: (
        prisma: BackofficeRuntimePrisma,
        audit: AdminAuditWriter,
        recheckRunner: NicknameRecheckRunner,
      ) => new NicknameReviewsService(prisma, audit, recheckRunner),
      inject: [BackofficeRuntimePrisma, AdminAuditWriter, NicknameRecheckRunner],
    },
  ],
})
export class ModerationModule {}
