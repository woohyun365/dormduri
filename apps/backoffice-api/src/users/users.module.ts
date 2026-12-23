import { Module } from '@nestjs/common';
import { accountSessionEndChannel, accountSessionEndSignal } from '@repo/account-data-access';
import { AdminAuditWriter } from '../audit/admin-audit-writer.js';
import { AuditModule } from '../audit/audit.module.js';
import { TargetViewAudit } from '../audit/target-view-audit.js';
import {
  BACKOFFICE_SETTINGS,
  type BackofficeSettings,
} from '../platform/config/backoffice-settings.js';
import {
  BackofficeRuntimePrisma,
  splitConnectionUrl,
} from '../platform/database/backoffice-prisma.js';
import { AuthEventsController } from './auth-events.controller.js';
import { UsersController } from './users.controller.js';
import { UsersService } from './users.service.js';

/** Members for operators: the search, the recorded detail, the code mail lookup, the session end and the auth events (README §11). */
@Module({
  imports: [AuditModule],
  // The fixed paths come first: `GET /users/:userId` would take `/users/auth-events` for a member.
  controllers: [AuthEventsController, UsersController],
  providers: [
    {
      provide: UsersService,
      useFactory: (
        prisma: BackofficeRuntimePrisma,
        audit: AdminAuditWriter,
        targetViews: TargetViewAudit,
        settings: BackofficeSettings,
      ) =>
        new UsersService(
          prisma,
          audit,
          targetViews,
          settings.codeMail,
          accountSessionEndSignal(
            accountSessionEndChannel(splitConnectionUrl(settings.database.runtimeUrl).schema),
          ),
        ),
      inject: [BackofficeRuntimePrisma, AdminAuditWriter, TargetViewAudit, BACKOFFICE_SETTINGS],
    },
  ],
})
export class UsersModule {}
