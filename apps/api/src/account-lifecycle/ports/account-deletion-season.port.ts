import { Injectable } from '@nestjs/common';
import type { Prisma } from '@repo/database/client';
import type { Campus } from '@repo/database/enums';
import type { LocalDateString } from '@repo/shared/date';
import type { SeasonState } from '@repo/shared/season/runtime';
import { RequiredPort } from '../../platform/composition/required-port.js';

export interface AccountDeletionSeason {
  readonly id: string;
  readonly state: SeasonState;
  readonly endDate: LocalDateString;
}

export interface AccountDeletionParticipation {
  /** A registered member withdraws from the season first, or after it ends. */
  readonly registered: boolean;
  readonly withdrawnAt: Date | null;
}

/** The season side of a withdrawal. Matching owns what counts as registered. */
export interface AccountDeletionSeasonPort {
  findCurrentSeason(campus: Campus, now: Date): Promise<AccountDeletionSeason | null>;
  /** Reads with the client the caller passes, so the check inside the deletion transaction belongs to it. */
  findParticipation(
    client: Pick<Prisma.TransactionClient, 'seasonParticipant'>,
    input: { seasonId: string; userId: string },
  ): Promise<AccountDeletionParticipation | null>;
}

@Injectable()
export class AccountDeletionSeasonRegistry
  extends RequiredPort<AccountDeletionSeasonPort>
  implements AccountDeletionSeasonPort
{
  findCurrentSeason(...args: Parameters<AccountDeletionSeasonPort['findCurrentSeason']>) {
    return this.implementation.findCurrentSeason(...args);
  }

  findParticipation(...args: Parameters<AccountDeletionSeasonPort['findParticipation']>) {
    return this.implementation.findParticipation(...args);
  }
}
