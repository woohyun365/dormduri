import { Injectable } from '@nestjs/common';
import { ParticipantEnforcementHoldSourceRegistry } from '../../account-lifecycle/ports/account-deletion-hold-source.port.js';
import { AccountDeletionSeasonRegistry } from '../../account-lifecycle/ports/account-deletion-season.port.js';
import { participantEnforcementDeletionHoldSource } from '../retention/participant-enforcement-record.query.js';
import { AccountDeletionSeasonQuery } from './account-deletion-season.query.js';

/** Hands the withdrawal its season side and the participations an operator hid or deactivated. */
@Injectable()
export class SeasonParticipantAccountDeletionRegistration {
  constructor(
    season: AccountDeletionSeasonRegistry,
    seasonQuery: AccountDeletionSeasonQuery,
    enforcement: ParticipantEnforcementHoldSourceRegistry,
  ) {
    season.register(seasonQuery);
    enforcement.register(participantEnforcementDeletionHoldSource);
  }
}
