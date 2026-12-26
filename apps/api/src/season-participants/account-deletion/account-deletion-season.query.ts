import { Inject, Injectable } from '@nestjs/common';
import type { Prisma } from '@repo/database/client';
import type {
  AccountDeletionParticipation,
  AccountDeletionSeason,
  AccountDeletionSeasonPort,
} from '#user/account-lifecycle/ports/account-deletion-season.port.js';
import {
  SEASON_CONTEXT_PORT,
  type SeasonContextPort,
} from '../../seasons/ports/season-context.port.js';
import { isParticipantRegistered } from '../policies/index.js';

const participationSelect = {
  participationIntent: true,
  registeredAt: true,
  declinedAt: true,
  dormitoryId: true,
  dormitorySelectionState: true,
  participantStatus: true,
  hiddenByAdminAt: true,
  deactivatedAt: true,
  withdrawnAt: true,
} as const satisfies Prisma.SeasonParticipantSelect;

/** What a withdrawal asks about the season: the one running now and whether the member is registered in it. */
@Injectable()
export class AccountDeletionSeasonQuery implements AccountDeletionSeasonPort {
  constructor(@Inject(SEASON_CONTEXT_PORT) private readonly seasonContext: SeasonContextPort) {}

  async findCurrentSeason(
    ...[campus, now]: Parameters<AccountDeletionSeasonPort['findCurrentSeason']>
  ): Promise<AccountDeletionSeason | null> {
    const context = await this.seasonContext.getCurrentSeasonContext(campus, now);
    return (
      context && {
        id: context.season.id,
        state: context.state,
        endDate: context.schedule.seasonEnd,
      }
    );
  }

  async findParticipation(
    ...[client, input]: Parameters<AccountDeletionSeasonPort['findParticipation']>
  ): Promise<AccountDeletionParticipation | null> {
    const participant = await client.seasonParticipant.findUnique({
      where: { seasonId_userId: input },
      select: participationSelect,
    });
    return (
      participant && {
        registered: isParticipantRegistered(participant),
        withdrawnAt: participant.withdrawnAt,
      }
    );
  }
}
