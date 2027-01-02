import type { Prisma } from '@repo/database/client';
import { findMemberWithIdentities } from '#user/members/context/member-context.reader.js';
import type {
  SeasonParticipantUseCaseDeps,
  DbClient,
} from '../application/season-participant-use-case.deps.js';
import {
  currentSeasonParticipantSelect,
  mapCurrentSeasonParticipantRecord,
  type CurrentSeasonParticipantRecord,
  type SeasonParticipantEnsureInput,
} from './season-participant-records.js';
import { followGenderTx } from './unregistered-participation.writer.js';

export function buildSeasonParticipantCreateData(
  user: SeasonParticipantEnsureInput,
  seasonId: string,
  now: Date,
): Prisma.SeasonParticipantCreateManyInput {
  return {
    seasonId,
    userId: user.id,
    dormitoryId: null,
    dormitorySelectionState: 'NOT_SELECTED',
    participationIntent: 'UNDECIDED',
    participantStatus: 'NOT_STARTED',
    campusCodeSnapshot: user.campus,
    genderSnapshot: user.gender,
    joinedAt: now,
    createdAt: now,
    updatedAt: now,
  };
}

export function createSeasonParticipantContainerOwner(deps: SeasonParticipantUseCaseDeps) {
  async function ensureCurrentSeasonParticipant(
    user: SeasonParticipantEnsureInput,
    now: Date,
    tx?: Prisma.TransactionClient,
  ): Promise<CurrentSeasonParticipantRecord | null> {
    if (!user.emailVerifiedAt) {
      return null;
    }

    const seasonContext = await deps.seasonsService.getCurrentSeasonContext(user.campus, now);
    if (!seasonContext) {
      return null;
    }

    return ensureSeasonParticipantForSeason(user, seasonContext.season.id, now, tx);
  }

  async function ensureSeasonParticipantForSeason(
    user: SeasonParticipantEnsureInput,
    seasonId: string,
    now: Date,
    tx?: Prisma.TransactionClient,
  ): Promise<CurrentSeasonParticipantRecord | null> {
    if (!user.emailVerifiedAt) {
      return null;
    }

    const client = tx ?? deps.prisma;
    const participant = await client.seasonParticipant.upsert({
      where: {
        seasonId_userId: {
          seasonId,
          userId: user.id,
        },
      },
      create: buildSeasonParticipantCreateData(user, seasonId, now),
      update: {},
      select: currentSeasonParticipantSelect,
    });

    const record = mapCurrentSeasonParticipantRecord(participant);
    if (record.registeredAt || record.genderSnapshot === user.gender) return record;
    return followCorrectedGender(user.id, seasonId, now, tx);
  }

  /**
   * A participation made while the member corrected the gender can hold the one before, which the correction did not see.
   * The next read or write of it finds the two apart and takes what the account has now (profile-model.md PM-R172).
   */
  async function followCorrectedGender(
    userId: string,
    seasonId: string,
    now: Date,
    tx?: Prisma.TransactionClient,
  ): Promise<CurrentSeasonParticipantRecord | null> {
    const follow = async (client: Prisma.TransactionClient) => {
      const member = await findMemberWithIdentities(client, userId);
      if (member) await followGenderTx(client, { userId, gender: member.gender, now });
      return findCurrentSeasonParticipant(userId, seasonId, client);
    };
    return tx ? follow(tx) : deps.prisma.runSerializableTransaction(follow);
  }

  async function findCurrentSeasonParticipant(
    userId: string,
    seasonId: string,
    client: DbClient = deps.prisma,
  ): Promise<CurrentSeasonParticipantRecord | null> {
    const participant = await client.seasonParticipant.findUnique({
      where: {
        seasonId_userId: {
          seasonId,
          userId,
        },
      },
      select: currentSeasonParticipantSelect,
    });

    return participant ? mapCurrentSeasonParticipantRecord(participant) : null;
  }

  return {
    ensureCurrentSeasonParticipant,
    ensureSeasonParticipantForSeason,
    findCurrentSeasonParticipant,
  };
}

export type SeasonParticipantContainerOwner = ReturnType<
  typeof createSeasonParticipantContainerOwner
>;
