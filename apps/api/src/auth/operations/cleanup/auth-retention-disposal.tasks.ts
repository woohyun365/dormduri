import { Inject, Injectable } from '@nestjs/common';
import type { ConfigType } from '@nestjs/config';
import type { Prisma } from '@repo/database/client';
import {
  pruneExpiredAuthRealtimeTickets,
  pruneExpiredAuthSessions,
  pruneExpiredVerificationCodes,
  pruneOldAuthSecurityEvents,
  pruneOldLoginAttempts,
  pruneOldVerificationCodeRequestLogs,
} from '@repo/database/sql';
import type { RetentionTaskName } from '#compliance/retention/catalogue/retention-catalogue.types.js';
import {
  AUTH_VERIFICATION_MAIL_RETENTION_DAYS,
  RETENTION_DAY_MS,
} from '#compliance/retention/catalogue/retention-periods.js';
import type {
  RetentionDisposalBatch,
  RetentionDisposalStep,
  RetentionDisposalTask,
} from '#compliance/retention/disposal/retention-disposal-task.js';
import {
  findOldestAuthVerificationMailBases,
  pruneAuthVerificationMailsBefore,
} from '../../mail/auth-verification-mail-disposal.js';
import authOperationsConfig from '../config/auth-operations.config.js';

type DeletedCountRow = { deletedCount: number | null };

interface AuthDisposalBatch {
  cutoff: Date;
  limit: number;
  /** The task name; the statement adds the deleted count to today's DataDisposalRecord row of it. */
  task: string;
  now: Date;
}

/**
 * One auth table's disposal: the TypedSQL statement deletes the rows whose basis is older than the retention
 * period and records the count in the same statement, and the deadline query reads the same conditions through
 * the basis column indexes.
 */
class AuthRetentionDisposalTask implements RetentionDisposalTask {
  constructor(
    readonly name: RetentionTaskName,
    private readonly retentionDays: number,
    private readonly deleteBefore: (
      tx: Prisma.TransactionClient,
      batch: AuthDisposalBatch,
    ) => Promise<DeletedCountRow[]>,
    private readonly oldestBasis: (
      tx: Prisma.TransactionClient,
      cutoff: Date,
    ) => Promise<Array<Date | null | undefined>>,
  ) {}

  async disposeBatch({ tx, now, limit }: RetentionDisposalBatch): Promise<number> {
    const [row] = await this.deleteBefore(tx, {
      cutoff: this.cutoff(now),
      limit,
      task: this.name,
      now,
    });
    return row?.deletedCount ?? 0;
  }

  async findOldestDueAt({ tx, now }: RetentionDisposalStep): Promise<Date | null> {
    const bases = (await this.oldestBasis(tx, this.cutoff(now))).filter(
      (basis): basis is Date => basis instanceof Date,
    );
    if (bases.length === 0) {
      return null;
    }
    const oldest = Math.min(...bases.map((basis) => basis.getTime()));
    return new Date(oldest + this.retentionDays * RETENTION_DAY_MS);
  }

  private cutoff(now: Date) {
    return new Date(now.getTime() - this.retentionDays * RETENTION_DAY_MS);
  }
}

/** The auth disposal tasks, in the order the retention sweep runs them. */
@Injectable()
export class AuthRetentionDisposalTasks {
  readonly all: readonly RetentionDisposalTask[];

  constructor(
    @Inject(authOperationsConfig.KEY)
    settings: ConfigType<typeof authOperationsConfig>,
  ) {
    this.all = [
      new AuthRetentionDisposalTask(
        'auth-expired-session',
        settings.expiredSessionRetentionDays,
        (tx, { cutoff, limit, task, now }) =>
          tx.$queryRawTyped<pruneExpiredAuthSessions.Result>(
            pruneExpiredAuthSessions(cutoff, limit, task, now),
          ),
        async (tx, cutoff) => {
          const [expired, revoked] = await Promise.all([
            tx.authSession.findFirst({
              where: { expiresAt: { lt: cutoff } },
              orderBy: { expiresAt: 'asc' },
              select: { expiresAt: true },
            }),
            tx.authSession.findFirst({
              where: { revokedAt: { lt: cutoff } },
              orderBy: { revokedAt: 'asc' },
              select: { revokedAt: true },
            }),
          ]);
          return [expired?.expiresAt, revoked?.revokedAt];
        },
      ),
      new AuthRetentionDisposalTask(
        'auth-verification-code',
        settings.verificationCodeRetentionDays,
        (tx, { cutoff, limit, task, now }) =>
          tx.$queryRawTyped<pruneExpiredVerificationCodes.Result>(
            pruneExpiredVerificationCodes(cutoff, limit, task, now),
          ),
        async (tx, cutoff) => {
          const [expired, consumed] = await Promise.all([
            tx.verificationCode.findFirst({
              where: { codeExpiresAt: { lt: cutoff } },
              orderBy: { codeExpiresAt: 'asc' },
              select: { codeExpiresAt: true },
            }),
            tx.verificationCode.findFirst({
              where: { consumedAt: { lt: cutoff } },
              orderBy: { consumedAt: 'asc' },
              select: { consumedAt: true },
            }),
          ]);
          return [expired?.codeExpiresAt, consumed?.consumedAt];
        },
      ),
      new AuthRetentionDisposalTask(
        'auth-verification-request-log',
        settings.verificationRequestLogRetentionDays,
        (tx, { cutoff, limit, task, now }) =>
          tx.$queryRawTyped<pruneOldVerificationCodeRequestLogs.Result>(
            pruneOldVerificationCodeRequestLogs(cutoff, limit, task, now),
          ),
        async (tx, cutoff) => {
          const oldest = await tx.verificationCodeRequestLog.findFirst({
            where: { createdAt: { lt: cutoff } },
            orderBy: { createdAt: 'asc' },
            select: { createdAt: true },
          });
          return [oldest?.createdAt];
        },
      ),
      new AuthRetentionDisposalTask(
        'auth-login-attempt',
        settings.loginAttemptRetentionDays,
        (tx, { cutoff, limit, task, now }) =>
          tx.$queryRawTyped<pruneOldLoginAttempts.Result>(
            pruneOldLoginAttempts(cutoff, limit, task, now),
          ),
        async (tx, cutoff) => {
          const lockOver = { OR: [{ lockedUntil: null }, { lockedUntil: { lt: cutoff } }] };
          const [failed, cleared] = await Promise.all([
            tx.loginAttempt.findFirst({
              where: { lastFailedAt: { lt: cutoff }, ...lockOver },
              orderBy: { lastFailedAt: 'asc' },
              select: { lastFailedAt: true },
            }),
            // A row without a failure time is deleted at once; its deadline is the period before now.
            tx.loginAttempt.findFirst({
              where: { lastFailedAt: null, ...lockOver },
              select: { id: true },
            }),
          ]);
          return [failed?.lastFailedAt, cleared ? cutoff : null];
        },
      ),
      new AuthRetentionDisposalTask(
        'auth-security-event',
        settings.securityEventRetentionDays,
        (tx, { cutoff, limit, task, now }) =>
          tx.$queryRawTyped<pruneOldAuthSecurityEvents.Result>(
            pruneOldAuthSecurityEvents(cutoff, limit, task, now),
          ),
        async (tx, cutoff) => {
          const oldest = await tx.authSecurityEvent.findFirst({
            where: { createdAt: { lt: cutoff } },
            orderBy: { createdAt: 'asc' },
            select: { createdAt: true },
          });
          return [oldest?.createdAt];
        },
      ),
      new AuthRetentionDisposalTask(
        'auth-verification-mail',
        AUTH_VERIFICATION_MAIL_RETENTION_DAYS,
        pruneAuthVerificationMailsBefore,
        findOldestAuthVerificationMailBases,
      ),
      // An unused realtime ticket has no period after it expires (DR-R12): the first sweep after expiry deletes it.
      new AuthRetentionDisposalTask(
        'auth-realtime-ticket',
        0,
        (tx, { cutoff, limit, task, now }) =>
          tx.$queryRawTyped<pruneExpiredAuthRealtimeTickets.Result>(
            pruneExpiredAuthRealtimeTickets(cutoff, limit, task, now),
          ),
        async (tx, cutoff) => {
          const oldest = await tx.authRealtimeTicket.findFirst({
            where: { expiresAt: { lt: cutoff } },
            orderBy: { expiresAt: 'asc' },
            select: { expiresAt: true },
          });
          return [oldest?.expiresAt];
        },
      ),
    ];
  }
}
