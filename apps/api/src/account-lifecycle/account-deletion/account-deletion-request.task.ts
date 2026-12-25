import type { Prisma } from '@repo/database/client';
import type { AccountDeletionSkipReason } from '@repo/database/enums';
import {
  resolveAccountRestriction,
  type AccountRestrictionState,
} from '../../auth/sessions/account-restriction.policy.js';
import type { PrismaService } from '../../platform/database/prisma.service.js';
import { formatKstDate, toDateColumn } from '../../platform/time/kst-date.js';
import type { RetentionRequestTask } from '../../retention/requests/retention-request-task.js';
import type {
  RestrictedMemberDeregistration,
  RestrictedMemberDeregistrationPort,
} from '../ports/restricted-member-deregistration.port.js';
import { isAccountDeletionBlockedBySeasonParticipation } from './account-deletion-precondition.policy.js';
import type { AccountDeletionService } from './account-deletion.service.js';
import { accountDeletionParticipantSelect } from './account-deletion.repository.js';

interface AccountDeletionRequestTaskDeps {
  prisma: Pick<PrismaService, 'getDatabaseNow'>;
  seasonParticipants: RestrictedMemberDeregistrationPort;
  accountDeletion: Pick<AccountDeletionService, 'withdrawByOperatorTx'>;
}

interface PreparedAccountDeletion {
  readonly participation: RestrictedMemberDeregistration;
  /** The database time right before the handling transaction: when the member withdraws. */
  readonly now: Date;
}

const KIND = 'ACCOUNT_DELETION';

const requestSelect = {
  id: true,
  targetUserId: true,
  requestedAt: true,
  operatorAuditEventId: true,
  skippedAt: true,
  skipReason: true,
  seasonEndDate: true,
} as const satisfies Prisma.SafetyRetentionRequestSelect;
type AccountDeletionRequest = Prisma.SafetyRetentionRequestGetPayload<{
  select: typeof requestSelect;
}>;

const accountSelect = {
  status: true,
  suspendedUntil: true,
  deletedAt: true,
} as const satisfies Prisma.UserAccountSelect;
type AccountState = AccountRestrictionState & { readonly deletedAt: Date | null };

/**
 * Withdraws the accounts of restricted members who asked in a ticket or by mail, from the requests the backoffice left
 * (docs/policies/incident-enforcement.md IE-R8). A member registered in the current season is taken out of it first, in
 * the user API's own role; the withdrawal follows in the retention_worker transaction. A request that cannot be done
 * keeps the reason for the operator and is not tried again: another request makes another row, and this task only
 * deletes the old one when it has nothing left to tell.
 */
export function createAccountDeletionRequestTask(
  deps: AccountDeletionRequestTaskDeps,
): RetentionRequestTask<PreparedAccountDeletion | null> {
  return {
    name: 'account-deletion-request',

    async listWaiting({ tx, now, limit }) {
      const waiting = await tx.safetyRetentionRequest.findMany({
        where: { kind: KIND, skippedAt: null },
        orderBy: [{ requestedAt: 'asc' }, { id: 'asc' }],
        take: limit,
        select: { id: true },
      });
      // One row for each request an operator made and could not be done, so they are read whole.
      const skipped = await tx.safetyRetentionRequest.findMany({
        where: { kind: KIND, skippedAt: { not: null } },
        orderBy: [{ requestedAt: 'asc' }, { id: 'asc' }],
        select: requestSelect,
      });
      const accounts = await tx.userAccount.findMany({
        where: { id: { in: skipped.map(({ targetUserId }) => targetUserId) } },
        select: { id: true, ...accountSelect },
      });
      const accountOf = new Map(accounts.map((account) => [account.id, account]));
      const over = skipped.filter((request) =>
        isSkippedResultOver(request, accountOf.get(request.targetUserId) ?? null, now),
      );
      return [...waiting, ...over].slice(0, limit).map(({ id }) => id);
    },

    async prepare({ id, read }) {
      const request = await read((tx) =>
        tx.safetyRetentionRequest.findUnique({
          where: { id },
          select: { targetUserId: true, skippedAt: true },
        }),
      );
      if (!request || request.skippedAt) {
        return null;
      }
      const participation = await deps.seasonParticipants.deregisterRestrictedMember(
        request.targetUserId,
        await deps.prisma.getDatabaseNow(),
      );
      return { participation, now: await deps.prisma.getDatabaseNow() };
    },

    async handle({ tx, now: runAt, id, prepared }) {
      const request = await tx.safetyRetentionRequest.findUnique({
        where: { id },
        select: requestSelect,
      });
      if (!request) {
        return;
      }
      const userId = request.targetUserId;
      const account = await tx.userAccount.findUnique({
        where: { id: userId },
        select: accountSelect,
      });
      const deleteAll = () =>
        tx.safetyRetentionRequest.deleteMany({ where: { kind: KIND, targetUserId: userId } });
      const deleteThis = () => tx.safetyRetentionRequest.deleteMany({ where: { id } });

      if (request.skippedAt) {
        if (isSkippedResultOver(request, account, runAt)) await deleteThis();
        return;
      }
      if (!account || account.deletedAt) {
        await deleteAll();
        return;
      }
      if (!prepared || request.operatorAuditEventId === null) {
        throw new Error(
          '[AccountDeletionRequest] a waiting request needs its preparation and audit',
        );
      }

      const { participation, now } = prepared;
      const { season, outcome } = participation;
      const participant =
        season &&
        (await tx.seasonParticipant.findUnique({
          where: { seasonId_userId: { seasonId: season.id, userId } },
          select: { ...accountDeletionParticipantSelect, withdrawnAt: true },
        }));
      const skip = (skipReason: AccountDeletionSkipReason, endDate: string) =>
        tx.safetyRetentionRequest.updateMany({
          where: { id },
          data: { skippedAt: now, skipReason, seasonEndDate: toDateColumn(endDate) },
        });

      if (!resolveAccountRestriction(account, now)) {
        // The member can withdraw without an operator. The season they were taken out of does not come back, so that is told.
        const takenOut = participant?.withdrawnAt && participant.withdrawnAt >= request.requestedAt;
        await (season && takenOut ? skip('RESTRICTION_ENDED', season.endDate) : deleteThis());
        return;
      }
      if (season && isAccountDeletionBlockedBySeasonParticipation(participant)) {
        // Without a reason the season changed since the preparation, and the next run looks again.
        if (outcome === 'ACTIVE_MATCH' || outcome === 'SEASON_STAGE') {
          await skip(outcome, season.endDate);
        }
        return;
      }
      await deps.accountDeletion.withdrawByOperatorTx(tx, {
        userId,
        withdrawnAt: now,
        operatorAuditEventId: request.operatorAuditEventId,
      });
      await deleteAll();
    },
  };
}

/**
 * Whether a skipped request has nothing left to tell. A result about the season stays after the season ends, because the
 * operator can ask again from then on; one about a restriction that ended stays while the season it took away runs.
 */
function isSkippedResultOver(
  { skipReason, seasonEndDate }: Pick<AccountDeletionRequest, 'skipReason' | 'seasonEndDate'>,
  account: AccountState | null,
  now: Date,
): boolean {
  if (!account || account.deletedAt) {
    return true;
  }
  if (skipReason === 'RESTRICTION_ENDED') {
    return seasonEndDate !== null && seasonEndDate.toISOString().slice(0, 10) < formatKstDate(now);
  }
  return resolveAccountRestriction(account, now) === null;
}
