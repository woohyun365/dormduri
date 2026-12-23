import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module.js';
import { TargetViewAudit } from '../audit/target-view-audit.js';
import { BackofficeRuntimePrisma } from '../platform/database/backoffice-prisma.js';
import { UsersController } from './users.controller.js';
import { UsersService } from './users.service.js';

/** Members for operators: the exact search and the recorded detail (README §11). */
@Module({
  imports: [AuditModule],
  controllers: [UsersController],
  providers: [
    {
      provide: UsersService,
      useFactory: (prisma: BackofficeRuntimePrisma, targetViews: TargetViewAudit) =>
        new UsersService(prisma, targetViews),
      inject: [BackofficeRuntimePrisma, TargetViewAudit],
    },
  ],
})
export class UsersModule {}
