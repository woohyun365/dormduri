import { Injectable } from '@nestjs/common';
import {
  LedgerEnforcementHoldSourceRegistry,
  OpenReportHoldSourceRegistry,
  RegistrationBlockSourceRegistry,
} from '../../account-lifecycle/ports/account-deletion-hold-source.port.js';
import { ledgerEnforcementDeletionHoldSource } from '../enforcements/retention/ledger-enforcement-record.query.js';
import { safetyRegistrationBlockSource } from '../enforcements/retention/withdrawal-registration-block.query.js';
import { openReportDeletionHoldSource } from '../reports/retention/open-report-target.query.js';

/** Hands the reports and sanctions of a withdrawing member to the retention decision and the registration block. */
@Injectable()
export class SafetyAccountDeletionSourcesRegistration {
  constructor(
    openReport: OpenReportHoldSourceRegistry,
    ledgerEnforcement: LedgerEnforcementHoldSourceRegistry,
    registrationBlock: RegistrationBlockSourceRegistry,
  ) {
    openReport.register(openReportDeletionHoldSource);
    ledgerEnforcement.register(ledgerEnforcementDeletionHoldSource);
    registrationBlock.register(safetyRegistrationBlockSource);
  }
}
