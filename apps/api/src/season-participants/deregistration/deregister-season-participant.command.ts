import type { Prisma } from '@repo/database/client';
import type { RestrictedMemberDeregistration } from '../../account-lifecycle/ports/restricted-member-deregistration.port.js';
import {
  findMemberWithIdentities,
  isMemberRestricted,
} from '../../members/context/member-context.reader.js';
import {
  currentSeasonParticipantSelect,
  mapCurrentSeasonParticipantRecord,
  type CurrentSeasonParticipantRecord,
} from '../participants/season-participant-records.js';
import { getVerifiedUserForSeasonAction } from '../application/season-action-user.query.js';
import type { SeasonParticipantUseCaseDeps } from '../application/season-participant-use-case.deps.js';
import { seasonParticipantsErrors } from '../errors/season-participants.errors.js';
import { isParticipantRegistered } from '../policies/index.js';
import {
  assertDeregistrationSeasonContext,
  assertNoLiveActiveMatch,
  assertParticipantAllowsDeregistration,
  isDeregistrationSeason,
} from './season-deregistration.policy.js';
import type {
  SeasonDeregistrationActor,
  SeasonParticipantLifecycleEventWriter,
} from '../lifecycle/season-participant-lifecycle-event.writer.js';

async function findParticipation(
  client: Pick<Prisma.TransactionClient, 'seasonParticipant'>,
  seasonId_userId: { seasonId: string; userId: string },
): Promise<CurrentSeasonParticipantRecord | null> {
  const participant = await client.seasonParticipant.findUnique({
    where: { seasonId_userId },
    select: currentSeasonParticipantSelect,
  });
  return participant && mapCurrentSeasonParticipantRecord(participant);
}

function liveActiveMatchOf({ id, seasonId }: CurrentSeasonParticipantRecord) {
  return {
    where: { seasonId, endedAt: null, OR: [{ participantAId: id }, { participantBId: id }] },
    select: { id: true },
  } satisfies Prisma.ActiveMatchFindFirstArgs;
}

export function createDeregisterSeasonParticipantCommand(
  deps: SeasonParticipantUseCaseDeps,
  lifecycleEventWriter: SeasonParticipantLifecycleEventWriter,
) {
  /** The withdrawal itself, after the caller's checks: the participation, what hangs on it and its record in one commit. */
  async function withdrawParticipantTx(
    tx: Prisma.TransactionClient,
    input: {
      participant: CurrentSeasonParticipantRecord;
      actor: SeasonDeregistrationActor;
      now: Date;
    },
  ): Promise<void> {
    const { participant, actor, now } = input;
    const target = { seasonId: participant.seasonId, participantId: participant.id, now };

    await tx.seasonParticipant.update({
      where: { id: participant.id },
      data: {
        participationIntent: 'DECLINED',
        declinedAt: participant.declinedAt ?? now,
        participantStatus: 'WITHDRAWN',
        withdrawnAt: participant.withdrawnAt ?? now,
      },
    });
    const { canceledPendingMatchRequests } =
      await deps.matchParticipantWithdrawal.cancelPendingRequestsForWithdrawnParticipant(
        tx,
        target,
      );
    const { updatedThreadIds } =
      await deps.chatThreadWithdrawal.markOpenDirectThreadsReadOnlyForWithdrawnParticipant(
        tx,
        target,
      );
    await lifecycleEventWriter.recordWithdrawn(tx, {
      participant,
      actor,
      occurredAt: now,
      canceledPendingMatchRequests,
      chatThreadsMarkedReadOnly: updatedThreadIds.length,
    });
  }

  async function deregisterCurrentSeasonParticipation(
    userId: string,
    now?: Date,
  ): Promise<CurrentSeasonParticipantRecord> {
    const referenceNow = now ?? (await deps.prisma.getDatabaseNow());
    const user = await getVerifiedUserForSeasonAction(deps, userId);
    const seasonContext = await deps.seasonsService.getCurrentSeasonContext(
      user.campus,
      referenceNow,
    );
    assertDeregistrationSeasonContext(seasonContext);

    const participant = await findParticipation(deps.prisma, {
      seasonId: seasonContext.season.id,
      userId,
    });
    if (!participant) {
      throw seasonParticipantsErrors.deregistrationNotAllowed();
    }
    assertParticipantAllowsDeregistration(participant);
    assertNoLiveActiveMatch(
      await deps.prisma.activeMatch.findFirst(liveActiveMatchOf(participant)),
    );

    await deps.prisma.runSerializableTransaction(async (tx) => {
      assertNoLiveActiveMatch(await tx.activeMatch.findFirst(liveActiveMatchOf(participant)));
      await withdrawParticipantTx(tx, {
        participant,
        actor: { type: 'USER', userId: user.id },
        now: referenceNow,
      });
    });

    const refreshed = await deps.prisma.seasonParticipant.findUnique({
      where: { id: participant.id },
      select: currentSeasonParticipantSelect,
    });

    if (!refreshed) {
      throw new Error('[DeregisterSeasonParticipantCommand] participant not found after update');
    }

    return mapCurrentSeasonParticipantRecord(refreshed);
  }

  /**
   * Takes a suspended or banned member out of the current season before an operator withdraws the account
   * (docs/policies/season-participation.md), on the terms a member leaves on. Whether the account is still restricted is
   * read in the transaction that writes, so a member whose sanction was lifted meanwhile keeps the participation.
   */
  async function deregisterRestrictedMember(
    userId: string,
    now: Date,
  ): Promise<RestrictedMemberDeregistration> {
    const member = await findMemberWithIdentities(deps.prisma, userId);
    const seasonContext =
      member && (await deps.seasonsService.getCurrentSeasonContext(member.campus, now));
    if (!seasonContext) {
      return { outcome: 'NOT_REGISTERED', season: null };
    }
    const { id: seasonId } = seasonContext.season;
    const outcome = await deps.prisma.runSerializableTransaction(async (tx) => {
      const restricted = await isMemberRestricted(tx, userId, now);
      const participant = await findParticipation(tx, { seasonId, userId });
      if (!participant || !isParticipantRegistered(participant)) return 'NOT_REGISTERED';
      if (!restricted) return 'RESTRICTION_ENDED';
      if (!isDeregistrationSeason(seasonContext)) return 'SEASON_STAGE';
      if (await tx.activeMatch.findFirst(liveActiveMatchOf(participant))) return 'ACTIVE_MATCH';
      await withdrawParticipantTx(tx, { participant, actor: { type: 'ADMIN' }, now });
      return 'WITHDRAWN';
    });
    return { outcome, season: { id: seasonId, endDate: seasonContext.schedule.seasonEnd } };
  }

  return { deregisterCurrentSeasonParticipation, deregisterRestrictedMember };
}

export type DeregisterSeasonParticipantCommand = ReturnType<
  typeof createDeregisterSeasonParticipantCommand
>;
