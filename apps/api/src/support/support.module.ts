import { Module } from '@nestjs/common';
import { AccountDeletionPortsModule } from '#user/account-lifecycle/ports/account-deletion-ports.module.js';
import { NotificationsModule } from '../notifications/notifications.module.js';
import { PrismaModule } from '#platform/database/prisma.module.js';
import { SUPPORT_EXPORTS } from './composition/support.exports.js';
import { SUPPORT_PROVIDERS } from './composition/support.providers.js';
import { OpenAppealHoldSourceRegistration } from './retention/open-appeal-hold-source.registration.js';
import { SupportController } from './support.controller.js';

@Module({
  imports: [PrismaModule, NotificationsModule, AccountDeletionPortsModule],
  controllers: [SupportController],
  providers: [...SUPPORT_PROVIDERS, OpenAppealHoldSourceRegistration],
  exports: SUPPORT_EXPORTS,
})
export class SupportModule {}
