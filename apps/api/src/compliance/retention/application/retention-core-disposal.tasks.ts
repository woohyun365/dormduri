import type { Prisma } from '@repo/database/client';
import {
  disposeDetachedRetainedIdentityArchiveJobs,
  disposeDueRetainedIdentities,
  disposeDueRetainedVaultObjects,
  disposeDueRetentionAccessLogs,
  disposeEndedRegistrationBlocks,
  disposeOldDataDisposalRecords,
  disposeOrphanRetentionCases,
  findOldestOrphanRetentionCase,
  lockOrphanRetentionCases,
} from '@repo/database/sql';
import { disposeEndedAccountCarryoversTx } from '../account-carryovers/account-carryover.repository.js';
import type { RetentionTaskName } from '../catalogue/retention-catalogue.types.js';
import { RETENTION_DAY_MS, THREE_YEARS_DAYS } from '../catalogue/retention-periods.js';
import type {
  RetentionDisposalBatch,
  RetentionDisposalStep,
  RetentionDisposalTask,
} from '../disposal/retention-disposal-task.js';

type DeletedCountRow = { deletedCount: number | null };

/** Disposal records are kept for three years after the end of their KST day. */
export const DATA_DISPOSAL_RECORD_RETENTION_DAYS = THREE_YEARS_DAYS;
const KST_OFFSET_MS = 9 * 60 * 60 * 1_000;

/**
 * One retention core table's disposal. Each TypedSQL statement deletes the due rows and adds the count to today's
 * DataDisposalRecord row in the same statement, so a deletion is never left without its record.
 */
class RetentionCoreDisposalTask implements RetentionDisposalTask {
  constructor(
    readonly name: RetentionTaskName,
    private readonly dispose: (
      tx: Prisma.TransactionClient,
      batch: { now: Date; limit: number; task: string },
    ) => Promise<DeletedCountRow[]>,
    private readonly oldestDue: (step: RetentionDisposalStep) => Promise<Date | null>,
  ) {}

  async disposeBatch({ tx, now, limit }: RetentionDisposalBatch): Promise<number> {
    const [row] = await this.dispose(tx, { now, limit, task: this.name });
    return row?.deletedCount ?? 0;
  }

  findOldestDueAt(step: RetentionDisposalStep): Promise<Date | null> {
    return this.oldestDue(step);
  }
}

function dataDisposalRecordCutoff(now: Date) {
  return new Date(now.getTime() - DATA_DISPOSAL_RECORD_RETENTION_DAYS * RETENTION_DAY_MS);
}

/**
 * Deadline of a disposal record of a KST date: three years after the end of that day. Prisma reads a date column as
 * midnight UTC of that date.
 */
export function dataDisposalRecordDeadline(disposalDate: Date) {
  const nextKstMidnight = disposalDate.getTime() - KST_OFFSET_MS + RETENTION_DAY_MS;
  return new Date(nextKstMidnight + DATA_DISPOSAL_RECORD_RETENTION_DAYS * RETENTION_DAY_MS);
}

/**
 * Retention core's disposal tasks in run order. Vault objects go before anchors, and orphan cases after both, so a
 * case whose last hold went with them is removed in the same run. A deletion archive job that succeeds after its anchor
 * went (the archive job steps run before these tasks) goes in the same run as its success.
 */
export const RETENTION_CORE_DISPOSAL_TASKS: readonly RetentionDisposalTask[] = [
  new RetentionCoreDisposalTask(
    'retained-vault-object',
    (tx, { now, limit, task }) =>
      tx.$queryRawTyped<disposeDueRetainedVaultObjects.Result>(
        disposeDueRetainedVaultObjects(now, limit, task),
      ),
    async ({ tx, now }) => {
      const oldest = await tx.retainedVaultObject.findFirst({
        where: { disposeAfter: { lte: now } },
        orderBy: [{ disposeAfter: 'asc' }, { id: 'asc' }],
        select: { disposeAfter: true },
      });
      return oldest?.disposeAfter ?? null;
    },
  ),
  new RetentionCoreDisposalTask(
    'retained-identity-anchor',
    (tx, { now, limit, task }) =>
      tx.$queryRawTyped<disposeDueRetainedIdentities.Result>(
        disposeDueRetainedIdentities(now, limit, task),
      ),
    async ({ tx, now }) => {
      const oldest = await tx.retainedIdentity.findFirst({
        where: { disposeAfter: { lte: now } },
        orderBy: [{ disposeAfter: 'asc' }, { id: 'asc' }],
        select: { disposeAfter: true },
      });
      return oldest?.disposeAfter ?? null;
    },
  ),
  new RetentionCoreDisposalTask(
    'detached-archive-job',
    (tx, { now, limit, task }) =>
      tx.$queryRawTyped<disposeDetachedRetainedIdentityArchiveJobs.Result>(
        disposeDetachedRetainedIdentityArchiveJobs(now, limit, task),
      ),
    // Such a job is due as soon as it succeeds.
    async ({ tx }) => {
      const oldest = await tx.archiveJob.findFirst({
        where: { retainedIdentityId: null, status: 'SUCCEEDED' },
        orderBy: [{ lastSucceededAt: 'asc' }, { id: 'asc' }],
        select: { lastSucceededAt: true, updatedAt: true },
      });
      return oldest ? (oldest.lastSucceededAt ?? oldest.updatedAt) : null;
    },
  ),
  new RetentionCoreDisposalTask(
    'retention-case',
    // A hold writer locks the case before it writes the hold. The lock comes first here, and the disposal statement
    // checks the locked cases again under its own snapshot, so a hold committed meanwhile keeps its case.
    async (tx, { now, limit, task }) => {
      const locked = await tx.$queryRawTyped<lockOrphanRetentionCases.Result>(
        lockOrphanRetentionCases(limit),
      );
      if (locked.length === 0) {
        return [];
      }
      return tx.$queryRawTyped<disposeOrphanRetentionCases.Result>(
        disposeOrphanRetentionCases(
          locked.map((row) => row.id),
          now,
          task,
        ),
      );
    },
    // No column marks when the last hold went away; the creation time is the earliest it can have, so the age
    // reported is an upper bound.
    async ({ tx }) => {
      const [oldest] = await tx.$queryRawTyped<findOldestOrphanRetentionCase.Result>(
        findOldestOrphanRetentionCase(),
      );
      return oldest?.createdAt ?? null;
    },
  ),
  new RetentionCoreDisposalTask(
    'retention-access-log',
    (tx, { now, limit, task }) =>
      tx.$queryRawTyped<disposeDueRetentionAccessLogs.Result>(
        disposeDueRetentionAccessLogs(now, limit, task),
      ),
    async ({ tx, now }) => {
      const oldest = await tx.retentionAccessLog.findFirst({
        where: { logRetentionHoldUntil: { lte: now } },
        orderBy: [{ logRetentionHoldUntil: 'asc' }, { id: 'asc' }],
        select: { logRetentionHoldUntil: true },
      });
      return oldest?.logRetentionHoldUntil ?? null;
    },
  ),
  new RetentionCoreDisposalTask(
    'registration-block',
    (tx, { now, limit, task }) =>
      tx.$queryRawTyped<disposeEndedRegistrationBlocks.Result>(
        disposeEndedRegistrationBlocks(now, limit, task),
      ),
    async ({ tx, now }) => {
      const oldest = await tx.registrationBlock.findFirst({
        where: { blockedUntil: { lte: now } },
        orderBy: [{ blockedUntil: 'asc' }, { id: 'asc' }],
        select: { blockedUntil: true },
      });
      return oldest?.blockedUntil ?? null;
    },
  ),
  {
    name: 'account-carryover',
    disposeBatch: ({ tx, now, limit }) => disposeEndedAccountCarryoversTx(tx, { now, limit }),
    // A link with nothing left to carry goes in the next run; only its last day has a deadline to be late for.
    async findOldestDueAt({ tx, now }) {
      const oldest = await tx.accountCarryover.findFirst({
        where: { keepUntil: { lte: now } },
        orderBy: [{ keepUntil: 'asc' }, { id: 'asc' }],
        select: { keepUntil: true },
      });
      return oldest?.keepUntil ?? null;
    },
  },
  new RetentionCoreDisposalTask(
    'data-disposal-record',
    (tx, { now, limit, task }) =>
      tx.$queryRawTyped<disposeOldDataDisposalRecords.Result>(
        disposeOldDataDisposalRecords(dataDisposalRecordCutoff(now), limit, task, now),
      ),
    async ({ tx, now }) => {
      const oldest = await tx.dataDisposalRecord.findFirst({
        orderBy: [{ disposalDate: 'asc' }, { task: 'asc' }],
        select: { disposalDate: true },
      });
      if (!oldest) {
        return null;
      }
      const deadline = dataDisposalRecordDeadline(oldest.disposalDate);
      return deadline.getTime() <= now.getTime() ? deadline : null;
    },
  ),
];
