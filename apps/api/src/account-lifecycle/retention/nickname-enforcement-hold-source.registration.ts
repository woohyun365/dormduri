import { Injectable } from '@nestjs/common';
import { hasNicknameEnforcementRecordSinceTx } from '../../profiles/identity/retention/nickname-enforcement-record.query.js';
import { NicknameEnforcementHoldSourceRegistry } from '../ports/account-deletion-hold-source.port.js';

// A nickname that policy enforcement changed. profiles owns the read but sits below the withdrawal in the module order,
// so the withdrawal owner registers it.
@Injectable()
export class NicknameEnforcementHoldSourceRegistration {
  constructor(registry: NicknameEnforcementHoldSourceRegistry) {
    registry.register({ hasHoldRecordTx: hasNicknameEnforcementRecordSinceTx });
  }
}
