import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module.js';
import { TargetViewAudit } from '../audit/target-view-audit.js';
import {
  BACKOFFICE_SETTINGS,
  type BackofficeSettings,
} from '../platform/config/backoffice-settings.js';
import { BackofficeRuntimePrisma } from '../platform/database/backoffice-prisma.js';
import { UsersController } from './users.controller.js';
import { UsersService } from './users.service.js';

/** Members for operators: the exact search, the recorded detail and the code mail lookup (README §11). */
@Module({
  imports: [AuditModule],
  controllers: [UsersController],
  providers: [
    {
      provide: UsersService,
      useFactory: (
        prisma: BackofficeRuntimePrisma,
        targetViews: TargetViewAudit,
        settings: BackofficeSettings,
      ) => new UsersService(prisma, targetViews, settings.codeMail),
      inject: [BackofficeRuntimePrisma, TargetViewAudit, BACKOFFICE_SETTINGS],
    },
  ],
})
export class UsersModule {}
