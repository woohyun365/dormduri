import { Module } from '@nestjs/common';
import {
  SafetyCarryoverSourceRegistry,
  SeasonCarryoverSourceRegistry,
} from './account-carryover-source.port.js';
import {
  ACCOUNT_DELETION_HOLD_SOURCES,
  RegistrationBlockSourceRegistry,
} from './account-deletion-hold-source.port.js';
import { AccountDeletionReasonRegistry } from './account-deletion-reason.port.js';
import { AccountDeletionSeasonRegistry } from './account-deletion-season.port.js';
import { WithdrawalRequestRegistry } from './withdrawal-request.port.js';
import { SignupSourceEraseRegistry, SignupSourceRecordRegistry } from './signup-source.port.js';

const PORTS = [
  ...ACCOUNT_DELETION_HOLD_SOURCES,
  RegistrationBlockSourceRegistry,
  AccountDeletionSeasonRegistry,
  AccountDeletionReasonRegistry,
  SafetyCarryoverSourceRegistry,
  SeasonCarryoverSourceRegistry,
  WithdrawalRequestRegistry,
  SignupSourceRecordRegistry,
  SignupSourceEraseRegistry,
];

// The ports of the sign-up and the withdrawal on their own, so the modules that implement them do not load AccountLifecycleModule.
@Module({ providers: PORTS, exports: PORTS })
export class AccountDeletionPortsModule {}
