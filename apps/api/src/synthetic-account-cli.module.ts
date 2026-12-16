import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { SyntheticAccountService } from './account-lifecycle/synthetic-accounts/synthetic-account.service.js';
import { API_CONFIG_MODULE_OPTIONS } from './config/composition/api-config.registry.js';
import { PrismaModule } from './platform/database/prisma.module.js';
import { DisplayIdentityModule } from './profiles/identity/display/display-identity.module.js';

/**
 * The synthetic account one-off's Nest module: the API configuration, the database and the nickname policy, not the HTTP
 * app or its jobs. ConfigModule.forRoot validates the API environment when this file loads, so the CLI entry
 * (synthetic-account-cli.ts) imports it only after the runtime environment is prepared.
 */
@Module({
  imports: [ConfigModule.forRoot(API_CONFIG_MODULE_OPTIONS), PrismaModule, DisplayIdentityModule],
  providers: [SyntheticAccountService],
})
export class SyntheticAccountCliModule {}
