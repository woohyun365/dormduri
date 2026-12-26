import { Injectable } from '@nestjs/common';
import { findAccountIdentifiers } from '../../accounts/records/account-records.reader.js';
import { AccountIdentifierSourceRegistry } from '#compliance/retention/retained-identities/account-identifier-source.port.js';

// The account row that the withdrawal snapshot seals. accounts owns the read but has no Nest module and does not import
// retention, so the withdrawal owner above both registers it.
@Injectable()
export class AccountIdentifierSourceRegistration {
  constructor(registry: AccountIdentifierSourceRegistry) {
    registry.register({ findAccountIdentifiers });
  }
}
