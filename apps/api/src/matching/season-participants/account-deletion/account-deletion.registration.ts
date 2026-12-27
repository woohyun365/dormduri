import { Injectable } from '@nestjs/common';
import { SeasonCarryoverSourceRegistry } from '#user/account-lifecycle/ports/account-carryover-source.port.js';
import { ParticipantEnforcementHoldSourceRegistry } from '#user/account-lifecycle/ports/account-deletion-hold-source.port.js';
import { AccountDeletionSeasonRegistry } from '#user/account-lifecycle/ports/account-deletion-season.port.js';
import { seasonWithdrawalCarryoverSource } from '../account-rejoin/season-withdrawal-carryover.source.js';
import { participantEnforcementDeletionHoldSource } from '../retention/participant-enforcement-record.query.js';
import { AccountDeletionSeasonQuery } from './account-deletion-season.query.js';

/**
 * Hands the withdrawal its season side, the participations an operator hid or deactivated and the season withdrawals the
 * account signed up with again keeps.
 */
@Injectable()
export class SeasonParticipantAccountDeletionRegistration {
  constructor(
    season: AccountDeletionSeasonRegistry,
    seasonQuery: AccountDeletionSeasonQuery,
    enforcement: ParticipantEnforcementHoldSourceRegistry,
    carryover: SeasonCarryoverSourceRegistry,
  ) {
    season.register(seasonQuery);
    enforcement.register(participantEnforcementDeletionHoldSource);
    carryover.register(seasonWithdrawalCarryoverSource);
  }
}
