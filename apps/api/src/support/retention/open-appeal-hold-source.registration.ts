import { Injectable } from '@nestjs/common';
import { OpenAppealHoldSourceRegistry } from '../../account-lifecycle/ports/account-deletion-hold-source.port.js';
import { openAppealDeletionHoldSource } from '../queries/open-appeal.query.js';

/** Hands the open appeals of a withdrawing member to the retention decision. */
@Injectable()
export class OpenAppealHoldSourceRegistration {
  constructor(registry: OpenAppealHoldSourceRegistry) {
    registry.register(openAppealDeletionHoldSource);
  }
}
