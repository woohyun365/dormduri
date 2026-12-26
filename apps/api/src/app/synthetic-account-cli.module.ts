import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { SyntheticAccountService } from '#user/account-lifecycle/synthetic-accounts/synthetic-account.service.js';
import { AccountSessionEndSignal } from '#user/auth/sessions/account-session-end-signal.js';
import { API_CONFIG_MODULE_OPTIONS } from './config/composition/api-config.registry.js';
import { PrismaModule } from '#platform/database/prisma.module.js';
import { DisplayIdentityModule } from '#user/profiles/identity/display/display-identity.module.js';
import { RealtimeListenChannelNames } from '#platform/realtime/listen/realtime-listen-channel-names.js';

/**
 * The synthetic account one-off's Nest module: the API configuration, the database, the nickname policy and the session
 * end signal (a password reset ends the account's sessions), not the HTTP app, its jobs or its LISTEN connection.
 * ConfigModule.forRoot validates the API environment when this file loads, so the CLI entry (synthetic-account-cli.ts)
 * imports it only after the runtime environment is prepared.
 */
@Module({
  imports: [ConfigModule.forRoot(API_CONFIG_MODULE_OPTIONS), PrismaModule, DisplayIdentityModule],
  providers: [SyntheticAccountService, AccountSessionEndSignal, RealtimeListenChannelNames],
})
export class SyntheticAccountCliModule {}
