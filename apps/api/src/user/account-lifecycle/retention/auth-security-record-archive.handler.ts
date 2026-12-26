import type { Prisma } from '@repo/database/client';
import type { AuthSecurityEventType } from '@repo/database/enums';
import { forgetArchiveJobAuthSubjectTx } from '#compliance/retention/archive-jobs/archive-job.repository.js';
import {
  buildJobMetadata,
  buildVaultAad,
  readArchiveJobAuthSubject,
  toVaultJson,
} from '#compliance/retention/archive-jobs/archive-job.payload.js';
import { toArchiveStorageError } from '#compliance/retention/archive-jobs/archive-job-transition.policy.js';
import type {
  ArchiveDeletionJobHandlerContext,
  ArchiveStorageResult,
} from '#compliance/retention/archive-jobs/archive-job.types.js';
import { loadRetainedIdentityForCaseTx } from '#compliance/retention/retained-identities/retained-identity-hold.query.js';
import { ensureRetentionCaseTx } from '#compliance/retention/vault/retention-case.repository.js';
import { retainVaultPayloadTx } from '#compliance/retention/vault/retained-vault.service.js';

// One transaction moves at most this many events, so a member with a long sign-in history cannot outlast the
// interactive transaction limit.
const EVENT_BATCH_SIZE = 500;

// Sign-in, lockout, password change and session end (data-retention.md DR-R12). The other kinds (renewals, mail
// deliveries, verification codes, refused transports) are deleted without a copy.
const RETAINED_EVENT_TYPES: ReadonlySet<AuthSecurityEventType> = new Set([
  'LOGIN_SUCCESS',
  'LOGIN_FAILURE',
  'LOGIN_LOCKOUT',
  'PASSWORD_RESET_SUCCEEDED',
  'CHANGE_PASSWORD_SUCCEEDED',
  'SESSION_REVOKED',
  'SESSION_REVOKE_ALL',
  'SESSION_TOKEN_REUSE_DETECTED',
]);

// What the vault copy holds: times, the device name and the HMACs to compare against. No token hash, user agent or
// metadata.
const retainedSessionSelect = {
  id: true,
  deviceName: true,
  createdAt: true,
  expiresAt: true,
  revokedAt: true,
} as const satisfies Prisma.AuthSessionSelect;

const retainedEventSelect = {
  id: true,
  type: true,
  createdAt: true,
  sessionId: true,
  emailHash: true,
  requestIpHash: true,
} as const satisfies Prisma.AuthSecurityEventSelect;

type ArchiveContext = ArchiveDeletionJobHandlerContext & {
  userId: string;
  retainedIdentityId: string;
};

// Moves a withdrawn member's sessions and security events out of the member tables. Every attempt looks the rows up
// again, so the order keeps what the next attempt needs: first the events that carry only a session, then the events
// that name the member and tie those sessions to the member, and the session rows last.
export async function archiveAuthSecurityRecordJob(
  input: ArchiveDeletionJobHandlerContext,
  options: { batchSize?: number } = {},
): Promise<ArchiveStorageResult> {
  const { prisma, job } = input;
  if (!job.userId || !job.retainedIdentityId) {
    return { ok: false, errorCode: 'AUTH_SECURITY_RECORD_CONTEXT_MISSING' };
  }
  const context: ArchiveContext = {
    ...input,
    userId: job.userId,
    retainedIdentityId: job.retainedIdentityId,
  };

  try {
    const batchSize = options.batchSize ?? EVENT_BATCH_SIZE;
    for (const events of await resolveMemberEventFilters(context)) {
      let moved: number;
      do {
        moved = await prisma.runSerializableTransaction((tx) =>
          moveEventBatchTx(tx, context, events, batchSize),
        );
      } while (moved === batchSize);
    }
    await prisma.runSerializableTransaction(async (tx) => {
      await moveSessionsTx(tx, context);
      await forgetArchiveJobAuthSubjectTx(tx, job);
    });
    return { ok: true };
  } catch (error) {
    return toArchiveStorageError(error, 'AUTH_SECURITY_RECORD_ARCHIVE_ERROR');
  }
}

// An event names the member by id, by one of the member's sessions or by the address HMAC alone (failures and
// lockouts). The address is free again after the withdrawal, so the HMAC counts only up to that time: later rows
// belong to whoever uses the address next.
async function resolveMemberEventFilters({
  prisma,
  job,
  userId,
}: ArchiveContext): Promise<Prisma.AuthSecurityEventWhereInput[]> {
  const byMember = { OR: [{ actorUserId: userId }, { targetUserId: userId }] };
  const sessions = await prisma.authSession.findMany({ where: { userId }, select: { id: true } });
  // Session cleanup is faster than event cleanup, so events may outlive their session row. The events that name the
  // member still tell which sessions were the member's.
  const named = await prisma.authSecurityEvent.findMany({
    where: { ...byMember, sessionId: { not: null } },
    select: { sessionId: true },
    distinct: ['sessionId'],
  });
  const sessionIds = [
    ...new Set([
      ...sessions.map((session) => session.id),
      ...named.flatMap((event) => event.sessionId ?? []),
    ]),
  ];
  const bySession = { sessionId: { in: sessionIds } };
  const subject = readArchiveJobAuthSubject(job);

  return [
    { ...bySession, actorUserId: null, targetUserId: null },
    {
      OR: [
        ...byMember.OR,
        bySession,
        ...(subject
          ? [{ emailHash: subject.authSubjectKey, createdAt: { lte: subject.deletedAt } }]
          : []),
      ],
    },
  ];
}

async function moveEventBatchTx(
  tx: Prisma.TransactionClient,
  context: ArchiveContext,
  where: Prisma.AuthSecurityEventWhereInput,
  batchSize: number,
): Promise<number> {
  const batch = await tx.authSecurityEvent.findMany({
    where,
    select: retainedEventSelect,
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    take: batchSize,
  });
  const events = batch.filter((event) => RETAINED_EVENT_TYPES.has(event.type));
  const [first] = events;
  if (first) {
    await retainRecordTx(tx, context, 'AuthSecurityEvent', first.id, { events });
  }
  await tx.authSecurityEvent.deleteMany({ where: { id: { in: batch.map((event) => event.id) } } });
  return batch.length;
}

async function moveSessionsTx(tx: Prisma.TransactionClient, context: ArchiveContext) {
  const sessions = await tx.authSession.findMany({
    where: { userId: context.userId },
    select: retainedSessionSelect,
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
  });
  if (sessions.length === 0) {
    return;
  }
  await retainRecordTx(tx, context, 'AuthSession', context.userId, { sessions });
  await tx.authSession.deleteMany({ where: { userId: context.userId } });
}

// The copy takes the reason and end of the identity anchor (DR-R7), so both are disposed together.
async function retainRecordTx(
  tx: Prisma.TransactionClient,
  { job, now, userId, retainedIdentityId, retainedVaultOptions }: ArchiveContext,
  sourceTable: 'AuthSession' | 'AuthSecurityEvent',
  sourceId: string,
  records: Record<string, unknown>,
) {
  const anchor = await loadRetainedIdentityForCaseTx(tx, retainedIdentityId);
  const retentionCase = await ensureRetentionCaseTx(tx, {
    reason: anchor.retentionCaseReason,
    triggerUserId: userId,
    triggerRetainedIdentityId: retainedIdentityId,
    sourceTable: 'AuthSession',
    sourceId: userId,
    retentionHoldUntil: anchor.retentionHoldUntil,
    legalHoldReason: anchor.legalHoldReason,
    metadata: buildJobMetadata(job),
  });
  await retainVaultPayloadTx(
    tx,
    {
      target: 'AUTH_SECURITY_RECORD',
      sourceTable,
      sourceId,
      archiveJobId: job.id,
      subjectUserId: userId,
      subjectRetainedIdentityId: retainedIdentityId,
      subjectRole: 'USER',
      keyPurpose: 'AUTH_SECURITY_RECORD',
      payloadSchemaVersion: 1,
      plaintext: toVaultJson({ schemaVersion: 1, ...records }),
      aad: buildVaultAad('AUTH_SECURITY_RECORD', sourceId),
      retainedAt: now,
      metadata: buildJobMetadata(job),
      retentionCaseId: retentionCase.id,
      holdReason: anchor.retentionCaseReason,
      holdUntil: anchor.retentionHoldUntil,
    },
    retainedVaultOptions,
  );
}
