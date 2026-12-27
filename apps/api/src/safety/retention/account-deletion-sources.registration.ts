import { Injectable } from '@nestjs/common';
import { SafetyCarryoverSourceRegistry } from '#user/account-lifecycle/ports/account-carryover-source.port.js';
import {
  LedgerEnforcementHoldSourceRegistry,
  OpenReportHoldSourceRegistry,
  RegistrationBlockSourceRegistry,
} from '#user/account-lifecycle/ports/account-deletion-hold-source.port.js';
import { ledgerEnforcementDeletionHoldSource } from '../enforcements/retention/ledger-enforcement-record.query.js';
import { safetyRegistrationBlockSource } from '../enforcements/retention/withdrawal-registration-block.query.js';
import { openReportDeletionHoldSource } from '../reports/retention/open-report-target.query.js';
import { safetyAccountCarryoverSource } from './account-carryover.source.js';

/**
 * Hands the reports, sanctions and blocks of a withdrawing member to the retention decision, the registration block and
 * the account they may sign up with again.
 */
@Injectable()
export class SafetyAccountDeletionSourcesRegistration {
  constructor(
    openReport: OpenReportHoldSourceRegistry,
    ledgerEnforcement: LedgerEnforcementHoldSourceRegistry,
    registrationBlock: RegistrationBlockSourceRegistry,
    carryover: SafetyCarryoverSourceRegistry,
  ) {
    openReport.register(openReportDeletionHoldSource);
    ledgerEnforcement.register(ledgerEnforcementDeletionHoldSource);
    registrationBlock.register(safetyRegistrationBlockSource);
    carryover.register(safetyAccountCarryoverSource);
  }
}
