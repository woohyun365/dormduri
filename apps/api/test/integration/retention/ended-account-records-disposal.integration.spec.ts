import type { Prisma } from '@repo/database/client';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { userAccountDisposalTask } from '../../../src/account-lifecycle/retention/user-account-disposal.task.js';
import { userNotificationDisposalTask } from '../../../src/notifications/retention/user-notification-disposal.task.js';
import { RetentionWorkerPrismaService } from '../../../src/platform/database/prisma.service.js';
import {
  ONE_YEAR_DAYS,
  RETENTION_DAY_MS,
  THREE_YEARS_DAYS,
} from '../../../src/retention/catalogue/retention-periods.js';
import {
  findRetentionDisposalOldestDueAt,
  runRetentionDisposalTask,
} from '../../../src/retention/application/retention-disposal-runner.js';
import type { RetentionDisposalTask } from '../../../src/retention/disposal/retention-disposal-task.js';
import { userBlockDisposalTask } from '../../../src/social-safety/blocks/retention/user-block-disposal.task.js';
import { useAccountLifecycleIntegrationFixture } from '../_support/account-lifecycle.fixture.js';

const NOW = new Date('2032-06-01T00:00:00.000Z');
const daysBefore = (days: number, laterMs = 0) =>
  new Date(NOW.getTime() - days * RETENTION_DAY_MS + laterMs);
const THREE_YEARS_AGO = daysBefore(THREE_YEARS_DAYS);
const ALMOST_THREE_YEARS_AGO = daysBefore(THREE_YEARS_DAYS, 1);
const YEAR_AGO = daysBefore(ONE_YEAR_DAYS);
const ALMOST_YEAR_AGO = daysBefore(ONE_YEAR_DAYS, 1);

/** The ends of data-retention.md DR-R16 (blocks), #9 (inbox) and DR-R15 (withdrawn accounts). */
describe('ended account records disposal integration', () => {
  const fixture = useAccountLifecycleIntegrationFixture('ended_account_records');

  const worker = () => fixture.app.get(RetentionWorkerPrismaService);
  const dispose = (task: RetentionDisposalTask) =>
    runRetentionDisposalTask(worker(), task, { now: NOW, runDeadlineMs: Date.now() + 60_000 });
  const oldestDueAt = (task: RetentionDisposalTask) =>
    findRetentionDisposalOldestDueAt(worker(), task, NOW);

  async function accounts(deletedAt: Record<string, Date | null>) {
    await fixture.adminPrisma.userAccount.createMany({
      data: Object.entries(deletedAt).map(([id, at]) => ({
        id,
        email: `${id}@example.invalid`,
        emailNormalized: `${id}@example.invalid`,
        deletedAt: at,
        createdAt: daysBefore(4_000),
      })),
    });
  }

  async function accountIds() {
    const rows = await fixture.adminPrisma.userAccount.findMany({
      select: { id: true },
      orderBy: { id: 'asc' },
    });
    return rows.map(({ id }) => id);
  }

  function disposalRecords() {
    return fixture.adminPrisma.dataDisposalRecord.findMany({
      select: { task: true, deletedCount: true, oldestBasisAt: true },
      orderBy: { task: 'asc' },
    });
  }

  describe('끝난 차단', () => {
    beforeEach(() =>
      accounts({
        a: null,
        b: null,
        'gone-3y': THREE_YEARS_AGO,
        'gone-almost': ALMOST_THREE_YEARS_AGO,
        'gone-4y': daysBefore(4 * 365),
      }),
    );

    async function blocks(rows: Array<[string, string, string, Date | null]>) {
      await fixture.adminPrisma.userBlock.createMany({
        data: rows.map(([id, blockerUserId, blockedUserId, unblockedAt]) => ({
          id,
          blockerUserId,
          blockedUserId,
          note: '차단 메모',
          blockedAt: daysBefore(3_900),
          unblockedAt,
        })),
      });
      await fixture.adminPrisma.userBlockEvent.createMany({
        data: rows.map(([blockId, actorUserId, targetUserId]) => ({
          blockId,
          actorUserId,
          targetUserId,
          eventType: 'BLOCKED' as const,
        })),
      });
    }

    it('풀거나 한 명이 탈퇴한 때부터 3년에 사건 기록까지 지우고 유효한 차단은 남긴다', async () => {
      await blocks([
        ['lifted-3y', 'a', 'b', THREE_YEARS_AGO],
        ['lifted-almost', 'a', 'b', ALMOST_THREE_YEARS_AGO],
        ['in-force', 'b', 'a', null],
        ['blocker-gone-3y', 'gone-3y', 'a', null],
        ['blocked-gone-3y', 'a', 'gone-3y', null],
        ['blocked-gone-almost', 'a', 'gone-almost', null],
        // The earliest end counts, whichever it is.
        ['lifted-after-gone', 'a', 'gone-3y', daysBefore(10)],
        ['both-gone', 'gone-almost', 'gone-4y', null],
      ]);

      await expect(oldestDueAt(userBlockDisposalTask)).resolves.toEqual(daysBefore(365));
      await expect(dispose(userBlockDisposalTask)).resolves.toMatchObject({
        disposedCount: 5,
        oldestDueAt: null,
      });

      const left = ['blocked-gone-almost', 'in-force', 'lifted-almost'];
      const rows = await fixture.adminPrisma.userBlock.findMany({ select: { id: true } });
      expect(rows.map(({ id }) => id).sort()).toEqual(left);
      const events = await fixture.adminPrisma.userBlockEvent.findMany({
        select: { blockId: true },
      });
      expect(events.map(({ blockId }) => blockId).sort()).toEqual(left);
      expect(await disposalRecords()).toEqual([
        { task: 'user-block', deletedCount: 5, oldestBasisAt: daysBefore(4 * 365) },
      ]);
    });

    it('한 batch는 먼저 끝난 차단부터 정한 수만 지운다', async () => {
      await blocks([
        ['lifted-5y', 'a', 'b', daysBefore(5 * 365)],
        ['gone-4y', 'a', 'gone-4y', null],
        ['lifted-3y', 'b', 'a', THREE_YEARS_AGO],
      ]);

      const deleted = await worker().$transaction((tx) =>
        userBlockDisposalTask.disposeBatch({ tx, now: NOW, limit: 2 }),
      );

      expect(deleted).toBe(2);
      const rows = await fixture.adminPrisma.userBlock.findMany({ select: { id: true } });
      expect(rows).toEqual([{ id: 'lifted-3y' }]);
    });
  });

  describe('알림', () => {
    const notification = (
      id: string,
      createdAt: Date,
      readAt: Date | null,
    ): Prisma.UserNotificationCreateManyInput => ({
      id,
      recipientUserId: 'member',
      kind: 'SUPPORT_TICKET_RESOLVED',
      actorType: 'OPERATOR',
      sourceEventKey: id,
      targetType: 'SUPPORT_TICKET',
      targetId: id,
      payload: {},
      createdAt,
      readAt,
    });

    it('읽지 않았으면 만든 지 1년, 읽었으면 읽은 지 1년에 대기 중인 발행까지 지운다', async () => {
      await accounts({ member: null });
      await fixture.adminPrisma.userNotification.createMany({
        data: [
          notification('unread-1y', YEAR_AGO, null),
          notification('unread-almost', ALMOST_YEAR_AGO, null),
          notification('read-1y', daysBefore(500), YEAR_AGO),
          notification('read-almost', daysBefore(500), ALMOST_YEAR_AGO),
          notification('read-old', daysBefore(500), daysBefore(400)),
        ],
      });
      await fixture.adminPrisma.notificationOutboxEvent.createMany({
        data: ['unread-1y', 'unread-almost'].map((notificationId) => ({ notificationId })),
      });

      await expect(oldestDueAt(userNotificationDisposalTask)).resolves.toEqual(daysBefore(35));
      await expect(dispose(userNotificationDisposalTask)).resolves.toMatchObject({
        disposedCount: 3,
        oldestDueAt: null,
      });

      const rows = await fixture.adminPrisma.userNotification.findMany({ select: { id: true } });
      expect(rows.map(({ id }) => id).sort()).toEqual(['read-almost', 'unread-almost']);
      const outbox = await fixture.adminPrisma.notificationOutboxEvent.findMany({
        select: { notificationId: true },
      });
      expect(outbox).toEqual([{ notificationId: 'unread-almost' }]);
      expect(await disposalRecords()).toEqual([
        { task: 'user-notification', deletedCount: 3, oldestBasisAt: daysBefore(400) },
      ]);
    });

    it('오래됐지만 최근에 읽은 알림이 앞에 있어도 한 batch가 지울 알림을 찾는다', async () => {
      await accounts({ member: null });
      await fixture.adminPrisma.userNotification.createMany({
        data: [
          notification('read-lately', daysBefore(600), daysBefore(10)),
          notification('unread-old', daysBefore(400), null),
        ],
      });

      const deleted = await worker().$transaction((tx) =>
        userNotificationDisposalTask.disposeBatch({ tx, now: NOW, limit: 1 }),
      );

      expect(deleted).toBe(1);
      const rows = await fixture.adminPrisma.userNotification.findMany({ select: { id: true } });
      expect(rows).toEqual([{ id: 'read-lately' }]);
    });

    it('지우기를 기다리는 사이에 회원이 읽은 알림은 남긴다', async () => {
      await accounts({ member: null });
      await fixture.adminPrisma.userNotification.createMany({
        data: [notification('read-meanwhile', YEAR_AGO, null)],
      });

      let disposal: ReturnType<typeof dispose> | undefined;
      await fixture.adminPrisma.$transaction(async (tx) => {
        await tx.userNotification.update({
          where: { id: 'read-meanwhile' },
          data: { readAt: NOW },
        });
        disposal = dispose(userNotificationDisposalTask);
        await vi.waitFor(async () => {
          const waiting = await tx.$queryRaw<unknown[]>`
            SELECT 1 FROM pg_locks WHERE pg_backend_pid() = ANY(pg_blocking_pids(pid))
          `;
          expect(waiting).not.toEqual([]);
        });
      });

      await expect(disposal).resolves.toMatchObject({ disposedCount: 0 });
      const rows = await fixture.adminPrisma.userNotification.findMany({ select: { id: true } });
      expect(rows).toEqual([{ id: 'read-meanwhile' }]);
    });
  });

  describe('탈퇴한 계정 행', () => {
    const report = (
      member: Pick<Prisma.ReportCaseCreateManyInput, 'reporterUserId' | 'targetUserId'>,
    ) =>
      fixture.adminPrisma.reportCase.create({
        data: {
          ...member,
          targetType: 'PROFILE',
          targetId: 'profile',
          reason: 'OTHER',
          riskTier: 'LOW',
          // Closed: a report keeps the account until the report itself goes, not until it is closed.
          status: 'RESOLVED',
          closedAt: daysBefore(800),
          resolution: 'NO_ACTION',
          falseReportDisclaimerAcceptedAt: daysBefore(900),
          targetSnapshot: {},
        },
      });

    /** Every record that keeps the account row of `gone`, and how it ends. */
    const KEEPS: ReadonlyArray<
      readonly [string, { place: () => Promise<unknown>; end: () => Promise<unknown> }]
    > = [
      [
        '시즌 참여',
        {
          place: () =>
            fixture.adminPrisma.seasonParticipant.create({
              data: {
                seasonId: 'season-integration',
                userId: 'gone',
                campusCodeSnapshot: 'CHUNCHEON',
                genderSnapshot: 'M',
              },
            }),
          end: () => fixture.adminPrisma.seasonParticipant.deleteMany(),
        },
      ],
      [
        '문의',
        {
          place: () =>
            fixture.adminPrisma.supportTicket.create({
              data: { requesterUserId: 'gone', category: 'APPEAL', subject: '문의' },
            }),
          end: () => fixture.adminPrisma.supportTicket.deleteMany(),
        },
      ],
      [
        '신고자인 신고',
        {
          place: () => report({ reporterUserId: 'gone', targetUserId: 'member' }),
          end: () => fixture.adminPrisma.reportCase.deleteMany(),
        },
      ],
      [
        '대상인 신고',
        {
          place: () => report({ reporterUserId: 'member', targetUserId: 'gone' }),
          end: () => fixture.adminPrisma.reportCase.deleteMany(),
        },
      ],
      [
        '제재',
        {
          place: () =>
            fixture.adminPrisma.sanction.create({
              data: {
                targetUserId: 'gone',
                kind: 'WARNING',
                severity: 'MINOR',
                reason: 'OTHER',
                startsAt: daysBefore(1_200),
                operatorAuditEventId: 'audit',
              },
            }),
          end: () => fixture.adminPrisma.sanction.deleteMany(),
        },
      ],
      [
        '임시조치',
        {
          place: () =>
            fixture.adminPrisma.contentMeasure.create({
              data: {
                targetUserId: 'gone',
                targetType: 'SEASON_PROFILE_INTRO',
                targetId: 'profile',
                reason: 'OTHER',
                hiddenAt: daysBefore(1_200),
                deletionDueAt: daysBefore(1_170),
                operatorAuditEventId: 'audit',
              },
            }),
          end: () => fixture.adminPrisma.contentMeasure.deleteMany(),
        },
      ],
      [
        '재가입 제한',
        {
          place: () =>
            fixture.adminPrisma.registrationBlock.create({
              data: {
                emailHash: 'hash',
                hmacKeyVersion: 'v1',
                withdrawnUserId: 'gone',
                reason: 'PENDING_DECISION',
                blockedUntil: daysBefore(-1),
              },
            }),
          end: () => fixture.adminPrisma.registrationBlock.deleteMany(),
        },
      ],
      [
        '신고 보류 요청',
        {
          place: () =>
            fixture.adminPrisma.safetyRetentionRequest.create({
              data: {
                kind: 'HOLD_PLACE',
                targetUserId: 'gone',
                reportCaseId: 'report',
                requestedAt: daysBefore(1),
              },
            }),
          end: () => fixture.adminPrisma.safetyRetentionRequest.deleteMany(),
        },
      ],
      [
        '식별 anchor',
        {
          place: () =>
            fixture.adminPrisma.retainedIdentity.create({
              data: {
                originalUserId: 'gone',
                anonymizedActorKey: 'actor',
                displayLabel: '탈퇴한 회원',
                deletedAt: THREE_YEARS_AGO,
              },
            }),
          end: () => fixture.adminPrisma.retainedIdentity.deleteMany(),
        },
      ],
      [
        '법적 보존 case',
        {
          place: () =>
            fixture.adminPrisma.retentionCase.create({
              data: { reason: 'LEGAL_HOLD', triggerUserId: 'gone', policyVersion: 'v1' },
            }),
          end: () => fixture.adminPrisma.retentionCase.deleteMany(),
        },
      ],
      [
        '보관 객체',
        {
          place: () =>
            fixture.adminPrisma.retainedVaultObject.create({
              data: {
                target: 'AUTH_SECURITY_RECORD',
                sourceTable: 'AuthSession',
                sourceId: 'source',
                subjectUserId: 'gone',
                subjectRole: 'USER',
                payloadSchemaVersion: 2,
                keyPurpose: 'AUTH_SECURITY_RECORD',
                aad: 'aad',
              },
            }),
          end: () => fixture.adminPrisma.retainedVaultObject.deleteMany(),
        },
      ],
      [
        '끝나지 않은 보관 작업',
        {
          place: () =>
            fixture.adminPrisma.archiveJob.create({
              data: {
                target: 'AUTH_SECURITY_RECORD',
                status: 'FAILED_MANUAL_REVIEW',
                userId: 'gone',
              },
            }),
          // A finished job keeps nothing.
          end: () => fixture.adminPrisma.archiveJob.updateMany({ data: { status: 'SUCCEEDED' } }),
        },
      ],
    ];

    it('탈퇴 3년에 안내 메일 기록까지 지우고, 1 ms 전인 계정과 탈퇴하지 않은 계정은 남긴다', async () => {
      await accounts({
        'gone-3y': THREE_YEARS_AGO,
        'gone-almost': ALMOST_THREE_YEARS_AGO,
        member: null,
      });
      await fixture.adminPrisma.authMailOutboxEvent.createMany({
        data: ['gone-3y', 'gone-almost', 'member'].map((targetUserId) => ({
          mailKind: 'PASSWORD_CHANGED' as const,
          targetUserId,
          keyVersion: 'v1',
          status: 'ACCEPTED' as const,
          expiresAt: daysBefore(1_200),
        })),
      });

      await expect(oldestDueAt(userAccountDisposalTask)).resolves.toEqual(NOW);
      await expect(dispose(userAccountDisposalTask)).resolves.toMatchObject({
        disposedCount: 1,
        oldestDueAt: null,
      });

      expect(await accountIds()).toEqual(['gone-almost', 'member']);
      const mails = await fixture.adminPrisma.authMailOutboxEvent.findMany({
        select: { targetUserId: true },
        orderBy: { targetUserId: 'asc' },
      });
      expect(mails.map(({ targetUserId }) => targetUserId)).toEqual(['gone-almost', 'member']);
      expect(await disposalRecords()).toEqual([
        { task: 'user-account', deletedCount: 1, oldestBasisAt: THREE_YEARS_AGO },
      ]);
    });

    it.each(KEEPS)(
      '%s 기록이 남은 계정은 남기고 기한 지남으로 세지 않으며, 그 기록이 끝나면 지운다',
      async (_, record) => {
        await accounts({ gone: daysBefore(2_000), member: null });
        await record.place();

        await expect(oldestDueAt(userAccountDisposalTask)).resolves.toBeNull();
        await expect(dispose(userAccountDisposalTask)).resolves.toMatchObject({ disposedCount: 0 });
        expect(await accountIds()).toEqual(['gone', 'member']);

        await record.end();
        await expect(dispose(userAccountDisposalTask)).resolves.toMatchObject({ disposedCount: 1 });
        expect(await accountIds()).toEqual(['member']);
      },
    );

    it('다른 연결이 잡은 계정은 기다리지 않고 남긴다', async () => {
      await accounts({ held: daysBefore(2_000), free: daysBefore(1_900) });

      await fixture.adminPrisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM "UserAccount" WHERE id = 'held' FOR KEY SHARE`;
        await expect(dispose(userAccountDisposalTask)).resolves.toMatchObject({ disposedCount: 1 });
      });

      expect(await accountIds()).toEqual(['held']);
    });

    // Every text or JSON column of the schema, so a column added later is read too.
    async function columnsHolding(value: string) {
      const columns = await fixture.adminPrisma.$queryRaw<Array<{ table: string; column: string }>>`
        SELECT columns.table_name AS "table", columns.column_name AS "column"
        FROM information_schema.columns columns
        JOIN information_schema.tables tables USING (table_schema, table_name)
        WHERE columns.table_schema = current_schema()
          AND tables.table_type = 'BASE TABLE'
          AND columns.data_type IN ('text', 'character varying', 'json', 'jsonb', 'ARRAY')
      `;
      const holding: string[] = [];
      for (const { table, column } of columns) {
        const [row] = await fixture.adminPrisma.$queryRawUnsafe<Array<{ found: boolean }>>(
          `SELECT EXISTS (SELECT 1 FROM "${table}" WHERE "${column}"::text LIKE $1) AS found`,
          `%${value}%`,
        );
        if (row?.found) holding.push(`${table}.${column}`);
      }
      return holding.sort();
    }

    it('탈퇴 요청부터 3년 뒤 정리까지 지나면 계정 id가 어느 열에도 없고 상대방 자료는 남는다', async () => {
      const memberId = 'a7c1d0de-0000-4000-8000-000000000001';
      const otherId = 'a7c1d0de-0000-4000-8000-000000000002';
      await fixture.seedVerifiedUser({
        userId: memberId,
        email: 'leaver@kangwon.ac.kr',
        nickname: '떠나는사람',
      });
      await fixture.seedVerifiedUser({
        userId: otherId,
        email: 'stayer@kangwon.ac.kr',
        nickname: '남는사람',
      });
      await fixture.adminPrisma.userBlock.create({
        data: {
          blockerUserId: memberId,
          blockedUserId: otherId,
          events: {
            create: { actorUserId: memberId, targetUserId: otherId, eventType: 'BLOCKED' },
          },
        },
      });
      await fixture.adminPrisma.accountChangeEvent.create({
        data: {
          userId: memberId,
          type: 'PASSWORD_CHANGED',
          actorType: 'USER',
          actorUserId: memberId,
        },
      });
      const accessToken = await fixture.issueAccessToken(memberId, 'leaver@kangwon.ac.kr');
      const response = await request(fixture.httpServer)
        .post('/api/users/me/delete')
        .set('Authorization', `Bearer ${accessToken}`)
        .send({ password: 'Pass1234' })
        .expect(201);
      const deletedAt = new Date((response.body as { deletedAt: string }).deletedAt);
      const threeYearsLater = new Date(deletedAt.getTime() + THREE_YEARS_DAYS * RETENTION_DAY_MS);
      // The other member still has an inbox row this member sent, younger than its own year.
      await fixture.adminPrisma.userNotification.create({
        data: {
          id: 'from-leaver',
          recipientUserId: otherId,
          kind: 'CHAT_THREAD_CREATED',
          actorType: 'USER',
          actorUserId: memberId,
          sourceEventKey: 'thread',
          targetType: 'CHAT_THREAD',
          targetId: 'thread',
          payload: {},
          createdAt: new Date(threeYearsLater.getTime() - RETENTION_DAY_MS),
        },
      });

      const almost = await fixture.retentionSweepScheduler.runSweep(
        new Date(threeYearsLater.getTime() - 1),
      );
      expect(almost.failedTasks).toEqual([]);
      expect(await columnsHolding(memberId)).toContain('UserAccount.id');

      const ended = await fixture.retentionSweepScheduler.runSweep(threeYearsLater);
      expect(ended.failedTasks).toEqual([]);
      expect(await columnsHolding(memberId)).toEqual([]);

      const other = await fixture.adminPrisma.userAccount.findUniqueOrThrow({
        where: { id: otherId },
        include: { displayIdentity: true, academicIdentity: true, receivedNotifications: true },
      });
      expect(other.displayIdentity?.nickname).toBe('남는사람');
      expect(other.academicIdentity).not.toBeNull();
      expect(other.receivedNotifications).toMatchObject([{ id: 'from-leaver', actorUserId: null }]);
    });
  });
});
