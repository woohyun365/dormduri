import { Inject, Injectable } from '@nestjs/common';
import {
  IdentityEditLockRegistry,
  type IdentityEditLockPort,
} from '#user/profiles/ports/identity-edit-lock.port.js';
import {
  SEASON_CONTEXT_PORT,
  type SeasonContextPort,
} from '../../seasons/ports/season-context.port.js';
import {
  currentSeasonParticipantSelect,
  mapCurrentSeasonParticipantRecord,
} from '../participants/season-participant-records.js';
import {
  IDENTITY_LOCK_SEASON_STATES,
  isIdentityLockedByRegistration,
  isParticipantRegistered,
} from '../policies/index.js';

/** Whether the current season registration locks the member's identity, read with the client the caller writes with. */
@Injectable()
export class SeasonIdentityEditLock implements IdentityEditLockPort {
  constructor(@Inject(SEASON_CONTEXT_PORT) private readonly seasonContext: SeasonContextPort) {}

  async isLockedBySeason(
    ...[client, user, now]: Parameters<IdentityEditLockPort['isLockedBySeason']>
  ): Promise<boolean> {
    const season = await this.seasonContext.getCurrentSeasonContext(user.campus, now);
    if (!season || !IDENTITY_LOCK_SEASON_STATES.has(season.state)) {
      return false;
    }

    const participant = await client.seasonParticipant.findUnique({
      where: { seasonId_userId: { seasonId: season.season.id, userId: user.id } },
      select: currentSeasonParticipantSelect,
    });
    return isIdentityLockedByRegistration({
      seasonState: season.state,
      participantRegistered: isParticipantRegistered(
        participant ? mapCurrentSeasonParticipantRecord(participant) : null,
      ),
    });
  }
}

@Injectable()
export class SeasonIdentityEditLockRegistration {
  constructor(registry: IdentityEditLockRegistry, lock: SeasonIdentityEditLock) {
    registry.register(lock);
  }
}
