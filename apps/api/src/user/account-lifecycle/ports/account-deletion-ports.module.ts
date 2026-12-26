import { Module } from '@nestjs/common';
import {
  ACCOUNT_DELETION_HOLD_SOURCES,
  RegistrationBlockSourceRegistry,
} from './account-deletion-hold-source.port.js';
import { AccountDeletionSeasonRegistry } from './account-deletion-season.port.js';

const PORTS = [
  ...ACCOUNT_DELETION_HOLD_SOURCES,
  RegistrationBlockSourceRegistry,
  AccountDeletionSeasonRegistry,
];

// The ports of the withdrawal on their own, so the modules that implement them do not load AccountLifecycleModule.
@Module({ providers: PORTS, exports: PORTS })
export class AccountDeletionPortsModule {}
