import { randomUUID } from 'node:crypto';
import { beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import type { AuthMailKind, AuthMailOutboxStatus } from '@repo/database/enums';
import { AccountDeletionService } from '#user/account-lifecycle/account-deletion/account-deletion.service.js';
import { AccountSessionEndSignal } from '#user/auth/sessions/account-session-end-signal.js';
import { createRestoreReplayDeps } from '../../../src/account-lifecycle/restore-replay/restore-replay.composition.js';
import {
  runRestoreReplay,
  type RestoreReplayDeps,
} from '../../../src/account-lifecycle/restore-replay/restore-replay.js';
import { useAccountLifecycleIntegrationFixture } from '#api-test/integration/_support/account-lifecycle.fixture.js';

const DAY_MS = 24 * 60 * 60 * 1_000;

// data-retention.md DR-R14: after a backup restore, the withdrawals after the restore point are applied again before
// traffic, every session ends, the verification code mails that had not gone out are discarded and nothing stays due.
describe('restore replay integration', () => {
  const fixture = useAccountLifecycleIntegrationFixture('restore_replay');
  const reportedErrors: unknown[] = [];

  beforeEach(() => {
    reportedErrors.length = 0;
  });

  function replayDeps(): RestoreReplayDeps {
    return createRestoreReplayDeps({
      accountDeletion: fixture.app.get(AccountDeletionService),
      retentionSweep: fixture.retentionSweepScheduler,
      prisma: fixture.prisma,
      sessionEndSignal: fixture.app.get(AccountSessionEndSignal),
      reportError: (_step, error) => reportedErrors.push(error),
    });
  }

  async function seedMember(label: string, options: { withParticipant?: boolean } = {}) {
    const userId = randomUUID();
    const email = `${label}@kangwon.ac.kr`;
    await fixture.seedVerifiedUser({
      userId,
      email,
      nickname: label,
      withParticipant: options.withParticipant,
    });
    return { userId, email };
  }

  async function seedSession(userId: string) {
    const now = await fixture.prisma.getDatabaseNow();
    const id = randomUUID();
    await fixture.prisma.authSession.create({
      data: {
        id,
        userId,
        sessionTokenHash: `${id}-session`,
        refreshTokenHash: `${id}-refresh`,
        expiresAt: new Date(now.getTime() + 14 * DAY_MS),
      },
    });
  }

  async function seedMail(input: {
    mailKind: AuthMailKind;
    status: AuthMailOutboxStatus;
    targetUserId?: string;
    completedAt?: Date;
  }) {
    const now = await fixture.prisma.getDatabaseNow();
    return fixture.prisma.authMailOutboxEvent.create({
      data: {
        mailKind: input.mailKind,
        status: input.status,
        targetUserId: input.targetUserId ?? null,
        payloadCiphertext: Buffer.from('ciphertext'),
        payloadIv: Buffer.from('iv'),
        payloadAuthTag: Buffer.from('tag'),
        keyVersion: 'auth-mail-v1',
        lockedAt: input.status === 'PROCESSING' ? now : null,
        lockedBy: input.status === 'PROCESSING' ? 'dispatcher-before-restore' : null,
        completedAt: input.completedAt ?? null,
        expiresAt: new Date(now.getTime() + 10 * 60 * 1_000),
      },
      select: { id: true },
    });
  }

  async function withdrawAsMember(member: { userId: string; email: string }, accessToken: string) {
    const response = await request(fixture.httpServer)
      .post('/api/users/me/delete')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ password: 'Pass1234' })
      .expect(201);
    return new Date((response.body as { deletedAt: string }).deletedAt);
  }

  // What a withdrawal leaves for one account, without the values that differ by account (ids, the random
  // de-identified label) and with the actor of the change apart.
  async function withdrawalState(userId: string) {
    const { prisma, adminPrisma } = fixture;
    const account = await prisma.userAccount.findUniqueOrThrow({
      where: { id: userId },
      select: { email: true, emailVerifiedAt: true, deletedAt: true, kind: true, status: true },
    });
    const retained = await adminPrisma.retainedIdentity.findUniqueOrThrow({
      where: { originalUserId: userId },
      select: {
        id: true,
        displayLabel: true,
        deletedAt: true,
        disposeAfter: true,
        holds: {
          select: { holdReason: true, holdUntil: true, releasedAt: true },
          orderBy: { holdReason: 'asc' },
        },
      },
    });
    const displayIdentity = await prisma.userDisplayIdentity.findUniqueOrThrow({
      where: { userId },
      select: { nickname: true, nicknameChangedAt: true },
    });
    const nicknameAudits = await adminPrisma.userDisplayIdentityNicknameChangeEvent.findMany({
      where: { userId, source: 'ACCOUNT_DELETION_DEIDENTIFICATION' },
      select: { reason: true, actorType: true, actorId: true, changedAt: true },
    });
    const changeEvents = await prisma.accountChangeEvent.findMany({
      where: { userId },
      select: { type: true, actorType: true, actorUserId: true, reason: true },
    });
    return {
      shared: {
        account: {
          deidentifiedEmail: account.email.startsWith('deleted+'),
          emailVerifiedAt: account.emailVerifiedAt,
          deletedAt: account.deletedAt,
          kind: account.kind,
          status: account.status,
        },
        rows: {
          credential: await prisma.userPasswordCredential.count({ where: { userId } }),
          profileBasics: await prisma.userProfileBasics.count({ where: { userId } }),
          academicIdentity: await prisma.userAcademicIdentity.count({ where: { userId } }),
          liveSessions: await prisma.authSession.count({ where: { userId, revokedAt: null } }),
          endedSessions: await prisma.authSession.count({
            where: { userId, revokedAt: { not: null } },
          }),
        },
        noticeMails: (
          await prisma.authMailOutboxEvent.findMany({
            where: { targetUserId: userId },
            select: { mailKind: true, status: true, payloadCiphertext: true },
          })
        ).map((mail) => ({
          mailKind: mail.mailKind,
          status: mail.status,
          envelope: mail.payloadCiphertext !== null,
        })),
        displayIdentity: {
          showsRetainedLabel: displayIdentity.nickname === retained.displayLabel,
          nicknameChangedAt: displayIdentity.nicknameChangedAt,
        },
        retained: {
          deletedAt: retained.deletedAt,
          disposeAfter: retained.disposeAfter,
          holds: retained.holds,
        },
        archiveJobs: (
          await adminPrisma.archiveJob.findMany({
            where: { retainedIdentityId: retained.id },
            select: { target: true, status: true, manualReviewRequired: true },
          })
        ).sort((left, right) => left.target.localeCompare(right.target)),
        nicknameAudits: nicknameAudits.map(({ actorId: _actorId, ...audit }) => audit),
      },
      actor: {
        nicknameAuditActorIds: nicknameAudits.map((audit) => audit.actorId),
        changeEvents,
      },
    };
  }

  it('withdraws a listed account again with its original time to the same state as the member withdrawal', async () => {
    const original = await seedMember('original-withdrawal');
    const restored = await seedMember('restored-copy');
    const accessTokens: string[] = [];
    for (const member of [original, restored]) {
      // The member withdrawal signs in with one session; the twin holds the same sessions.
      accessTokens.push(await fixture.issueAccessToken(member.userId, member.email));
      await seedSession(member.userId);
      await seedMail({
        mailKind: 'LEGAL_REVISION_NOTICE',
        status: 'PENDING',
        targetUserId: member.userId,
      });
    }

    // The member withdrew in the incident database; the restored copy still holds the twin account as it was.
    const deletedAt = await withdrawAsMember(original, accessTokens[0]!);
    const summary = await runRestoreReplay(replayDeps(), {
      accounts: [{ userId: restored.userId, deletedAt }],
    });

    expect(summary).toMatchObject({
      complete: true,
      accounts: {
        listed: 1,
        deleted: 1,
        alreadyDeleted: 0,
        notFound: 0,
        seasonBlocked: 0,
        failed: 0,
      },
      retentionSweep: { drained: true, failedTasks: [], disabledTasks: [] },
    });
    expect(JSON.stringify(summary)).not.toContain(restored.userId);

    const originalState = await withdrawalState(original.userId);
    const restoredState = await withdrawalState(restored.userId);
    expect(restoredState.shared).toEqual(originalState.shared);
    expect(restoredState.shared.account.deletedAt).toEqual(deletedAt);
    expect(restoredState.shared.retained.disposeAfter).toEqual(
      originalState.shared.retained.disposeAfter,
    );
    expect(originalState.actor).toEqual({
      nicknameAuditActorIds: ['account-deletion'],
      changeEvents: [
        {
          type: 'DELETION_REQUESTED',
          actorType: 'USER',
          actorUserId: original.userId,
          reason: null,
        },
      ],
    });
    expect(restoredState.actor).toEqual({
      nicknameAuditActorIds: ['account-deletion-restore-replay'],
      changeEvents: [
        {
          type: 'DELETION_REQUESTED',
          actorType: 'SYSTEM',
          actorUserId: null,
          reason: 'RESTORE_REPLAY',
        },
      ],
    });
    expect(reportedErrors).toEqual([]);
  });

  it('changes nothing more when it runs a second time with the same list', async () => {
    const restored = await seedMember('replayed-twice');
    const deletedAt = new Date((await fixture.prisma.getDatabaseNow()).getTime() - 30 * 60 * 1_000);
    const accounts = [{ userId: restored.userId, deletedAt }];

    const first = await runRestoreReplay(replayDeps(), { accounts });
    const afterFirst = await withdrawalState(restored.userId);
    const countsAfterFirst = {
      changeEvents: await fixture.prisma.accountChangeEvent.count(),
      archiveJobs: await fixture.adminPrisma.archiveJob.count(),
      retainedIdentities: await fixture.adminPrisma.retainedIdentity.count(),
    };
    const second = await runRestoreReplay(replayDeps(), { accounts });

    expect(first.accounts).toMatchObject({ deleted: 1, alreadyDeleted: 0 });
    expect(second).toMatchObject({
      complete: true,
      accounts: { listed: 1, deleted: 0, alreadyDeleted: 1, failed: 0 },
      sessionsRevoked: 0,
      verificationMailsDiscarded: 0,
    });
    await expect(withdrawalState(restored.userId)).resolves.toEqual(afterFirst);
    await expect(
      Promise.all([
        fixture.prisma.accountChangeEvent.count(),
        fixture.adminPrisma.archiveJob.count(),
        fixture.adminPrisma.retainedIdentity.count(),
      ]),
    ).resolves.toEqual([
      countsAfterFirst.changeEvents,
      countsAfterFirst.archiveJobs,
      countsAfterFirst.retainedIdentities,
    ]);
    expect(reportedErrors).toEqual([]);
  });

  it('skips a registered participant and a missing account, ends every session and discards only verification mails', async () => {
    const active = await seedMember('active-member');
    const registered = await seedMember('registered-member', { withParticipant: true });
    await seedSession(active.userId);
    await seedSession(active.userId);
    await seedSession(registered.userId);
    const waitingCode = await seedMail({ mailKind: 'SIGNUP_VERIFICATION', status: 'PENDING' });
    const claimedCode = await seedMail({
      mailKind: 'PASSWORD_RESET_VERIFICATION',
      status: 'PROCESSING',
      targetUserId: active.userId,
    });
    const passwordNotice = await seedMail({
      mailKind: 'PASSWORD_CHANGED',
      status: 'PENDING',
      targetUserId: active.userId,
    });
    const legalNotice = await seedMail({
      mailKind: 'LEGAL_REVISION_NOTICE',
      status: 'PENDING',
      targetUserId: active.userId,
    });
    const deletedAt = new Date((await fixture.prisma.getDatabaseNow()).getTime() - 5 * 60 * 1_000);

    const summary = await runRestoreReplay(replayDeps(), {
      accounts: [
        { userId: registered.userId, deletedAt },
        { userId: randomUUID(), deletedAt },
      ],
    });

    expect(summary).toMatchObject({
      complete: true,
      accounts: { listed: 2, deleted: 0, seasonBlocked: 1, notFound: 1, failed: 0 },
      sessionsRevoked: 3,
      verificationMailsDiscarded: 2,
    });
    await expect(
      fixture.prisma.userAccount.findUniqueOrThrow({
        where: { id: registered.userId },
        select: { deletedAt: true },
      }),
    ).resolves.toEqual({ deletedAt: null });
    await expect(fixture.prisma.authSession.count({ where: { revokedAt: null } })).resolves.toBe(0);
    const mails = await fixture.prisma.authMailOutboxEvent.findMany({
      where: { id: { in: [waitingCode.id, claimedCode.id, passwordNotice.id, legalNotice.id] } },
      select: {
        id: true,
        status: true,
        payloadCiphertext: true,
        lockedBy: true,
        completedAt: true,
      },
    });
    const byId = new Map(mails.map((mail) => [mail.id, mail]));
    for (const discarded of [waitingCode, claimedCode]) {
      expect(byId.get(discarded.id)).toMatchObject({
        status: 'SUPERSEDED',
        payloadCiphertext: null,
        lockedBy: null,
      });
      expect(byId.get(discarded.id)?.completedAt).not.toBeNull();
    }
    for (const kept of [passwordNotice, legalNotice]) {
      expect(byId.get(kept.id)).toMatchObject({ status: 'PENDING', completedAt: null });
      expect(byId.get(kept.id)?.payloadCiphertext).not.toBeNull();
    }
    expect(reportedErrors).toEqual([]);
  });

  // The change code mail (AU-R157) is a verification mail too: a replay discards it while it waits and the retention
  // sweep disposes of it after its 90 days, like the signup and reset code mails (DR-R14·DR-R19).
  it('discards a waiting change code mail and disposes of an old one like the other code mails', async () => {
    const member = await seedMember('change-code-member');
    const now = await fixture.prisma.getDatabaseNow();
    const waitingChangeCode = await seedMail({
      mailKind: 'PASSWORD_CHANGE_VERIFICATION',
      status: 'PENDING',
      targetUserId: member.userId,
    });
    const sentChangeCode = await seedMail({
      mailKind: 'PASSWORD_CHANGE_VERIFICATION',
      status: 'ACCEPTED',
      targetUserId: member.userId,
      completedAt: new Date(now.getTime() - 91 * DAY_MS),
    });

    const summary = await runRestoreReplay(replayDeps(), { accounts: null });

    expect(summary).toMatchObject({ complete: true, verificationMailsDiscarded: 1 });
    await expect(
      fixture.prisma.authMailOutboxEvent.findUniqueOrThrow({
        where: { id: waitingChangeCode.id },
        select: { status: true, payloadCiphertext: true },
      }),
    ).resolves.toEqual({ status: 'SUPERSEDED', payloadCiphertext: null });
    await expect(
      fixture.prisma.authMailOutboxEvent.count({ where: { id: sentChangeCode.id } }),
    ).resolves.toBe(0);
    expect(reportedErrors).toEqual([]);
  });

  // The recovery and find-email code mails (AU-R161) are verification mails too (DR-R14·DR-R19).
  it.each(['RECOVERY_EMAIL_VERIFICATION', 'FIND_EMAIL_VERIFICATION'] as const)(
    'discards a waiting %s mail and disposes of an old one like the other code mails',
    async (mailKind) => {
      const member = await seedMember(`${mailKind.toLowerCase().replaceAll('_', '-')}-member`);
      const now = await fixture.prisma.getDatabaseNow();
      const waiting = await seedMail({ mailKind, status: 'PENDING', targetUserId: member.userId });
      const sent = await seedMail({
        mailKind,
        status: 'ACCEPTED',
        targetUserId: member.userId,
        completedAt: new Date(now.getTime() - 91 * DAY_MS),
      });

      const summary = await runRestoreReplay(replayDeps(), { accounts: null });

      expect(summary).toMatchObject({ complete: true, verificationMailsDiscarded: 1 });
      await expect(
        fixture.prisma.authMailOutboxEvent.findUniqueOrThrow({
          where: { id: waiting.id },
          select: { status: true, payloadCiphertext: true },
        }),
      ).resolves.toEqual({ status: 'SUPERSEDED', payloadCiphertext: null });
      await expect(
        fixture.prisma.authMailOutboxEvent.count({ where: { id: sent.id } }),
      ).resolves.toBe(0);
      expect(reportedErrors).toEqual([]);
    },
  );

  it('runs the retention sweep until no row is due and the disposal is on the disposal record', async () => {
    const now = await fixture.prisma.getDatabaseNow();
    const expiredMail = await seedMail({
      mailKind: 'SIGNUP_VERIFICATION',
      status: 'ACCEPTED',
      completedAt: new Date(now.getTime() - 91 * DAY_MS),
    });

    const summary = await runRestoreReplay(replayDeps(), { accounts: null });

    expect(summary).toMatchObject({
      complete: true,
      accounts: null,
      retentionSweep: { drained: true, notDrainedTasks: [] },
    });
    expect(summary.retentionSweep.disposedRows).toBeGreaterThanOrEqual(1);
    await expect(
      fixture.prisma.authMailOutboxEvent.count({ where: { id: expiredMail.id } }),
    ).resolves.toBe(0);
    const record = await fixture.adminPrisma.dataDisposalRecord.findFirst({
      where: { task: 'auth-verification-mail' },
      select: { deletedCount: true },
    });
    expect(record?.deletedCount).toBeGreaterThanOrEqual(1);
    expect(reportedErrors).toEqual([]);
  });
});
