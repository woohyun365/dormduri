import type { Prisma } from '@repo/database/client';
import type { ReportReason, ReportResolution, SanctionKind } from '@repo/database/enums';
import {
  placeRetentionHoldTx,
  RETENTION_POLICY_VERSION,
  retainedEmailHash,
} from '@repo/retention-data-access';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { RetentionWorkerPrismaService } from '../../../src/platform/database/prisma.service.js';
import {
  RETENTION_SWEEP_PORT,
  type RetentionSweepPort,
} from '../../../src/retention/application/ports/retention-sweep.port.js';
import { RETENTION_CORE_DISPOSAL_TASKS } from '../../../src/retention/application/retention-core-disposal.tasks.js';
import { readRetentionIdentityHmacKey } from '../../../src/retention/config/retention-keys.js';
import { settleWithdrawnMemberRegistrationBlockTx } from '../../../src/social-safety/enforcements/retention/settle-registration-block.command.js';
import { useAccountLifecycleIntegrationFixture } from '../_support/account-lifecycle.fixture.js';

// A report about a withdrawn member closes: the backoffice leaves two requests, and the retention sweep releases what the
// report held (data-retention.md DR-R7) and decides again whether the email may sign up (incident-enforcement.md IE-R5).
const HOUR_MS = 60 * 60 * 1_000;
const DAY_MS = 24 * HOUR_MS;
const THREE_YEARS_MS = 365 * 3 * DAY_MS;

const REPORTER = { userId: 'reporter', email: 'reporter@kangwon.ac.kr', nickname: '신고자' };
const TARGET = 'reported';
const TARGET_EMAIL = `${TARGET}@kangwon.ac.kr`;

describe('closed report about a withdrawn member integration', () => {
  const fixture = useAccountLifecycleIntegrationFixture('safety_report_closing');

  /** The reporter and a member they have a match request with; a draft participation does not stop the withdrawal. */
  async function seedPair() {
    await fixture.seedVerifiedUser({ ...REPORTER, withParticipant: true });
    await fixture.seedVerifiedUser({ userId: TARGET, email: TARGET_EMAIL, nickname: TARGET });
    await fixture.prisma.seasonParticipant.create({
      data: {
        id: `${TARGET}-participant`,
        seasonId: 'season-integration',
        userId: TARGET,
        campusCodeSnapshot: 'CHUNCHEON',
        genderSnapshot: 'M',
      },
    });
    const now = await fixture.prisma.getDatabaseNow();
    const [pairMin, pairMax] = [`${TARGET}-participant`, `${REPORTER.userId}-participant`].sort();
    await fixture.prisma.matchRequest.create({
      data: {
        id: 'match-request',
        seasonId: 'season-integration',
        pairKey: `${pairMin}:${pairMax}`,
        pairMinParticipantId: pairMin!,
        pairMaxParticipantId: pairMax!,
        requesterParticipantId: `${REPORTER.userId}-participant`,
        receiverParticipantId: `${TARGET}-participant`,
        status: 'EXPIRED',
        terminalReason: 'EXPIRED',
        createdAt: new Date(now.getTime() - 2 * DAY_MS),
        expiresAt: new Date(now.getTime() - DAY_MS),
        terminalAt: new Date(now.getTime() - DAY_MS),
      },
    });
  }

  async function withdraw(): Promise<Date> {
    const accessToken = await fixture.issueAccessToken(TARGET, TARGET_EMAIL);
    const response = await request(fixture.httpServer)
      .post('/api/users/me/delete')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ password: 'Pass1234' })
      .expect(201);
    return new Date((response.body as { deletedAt: string }).deletedAt);
  }

  async function report(reason: ReportReason = 'THREAT'): Promise<string> {
    const accessToken = await fixture.issueAccessToken(REPORTER.userId, REPORTER.email);
    await request(fixture.httpServer)
      .post('/api/reports')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({
        targetType: 'MATCH_REQUEST',
        targetId: 'match-request',
        reason,
        falseReportDisclaimerAccepted: true,
      })
      .expect(201);
    const { id } = await fixture.adminPrisma.reportCase.findFirstOrThrow({
      where: { reason },
      select: { id: true },
    });
    return id;
  }

  async function sanction(kind: SanctionKind, input: { endsAt?: Date } = {}) {
    const now = await fixture.prisma.getDatabaseNow();
    return fixture.adminPrisma.sanction.create({
      data: {
        targetUserId: TARGET,
        kind,
        severity: 'CRITICAL',
        reason: 'THREAT',
        startsAt: now,
        endsAt: input.endsAt ?? null,
        operatorAuditEventId: 'audit-1',
      },
      select: { id: true },
    });
  }

  /** What the backoffice decision leaves for a member who has withdrawn. */
  async function closeReport(reportCaseId: string, resolution: ReportResolution = 'NO_ACTION') {
    const now = await fixture.prisma.getDatabaseNow();
    await fixture.adminPrisma.$transaction([
      fixture.adminPrisma.reportCase.update({
        where: { id: reportCaseId },
        data: { status: 'RESOLVED', resolution, closedAt: now },
      }),
      fixture.adminPrisma.safetyRetentionRequest.createMany({
        data: (['HOLD_RELEASE', 'BLOCK_SETTLE'] as const).map((kind) => ({
          kind,
          targetUserId: TARGET,
          reportCaseId,
          requestedAt: now,
        })),
      }),
    ]);
  }

  async function sweep(deletedAt: Date, days: number) {
    const result = await fixture.retentionSweepScheduler.runSweep(
      new Date(deletedAt.getTime() + days * DAY_MS),
    );
    return result;
  }

  async function waitingKinds() {
    const rows = await fixture.adminPrisma.safetyRetentionRequest.findMany({
      orderBy: { kind: 'asc' },
      select: { kind: true },
    });
    return rows.map((row) => row.kind);
  }

  const openHolds = {
    where: { releasedAt: null },
    orderBy: { holdReason: 'asc' },
    select: { holdReason: true, holdUntil: true },
  } as const satisfies Prisma.RetainedIdentityHoldFindManyArgs;

  async function heldRows() {
    const anchor = await fixture.adminPrisma.retainedIdentity.findUnique({
      where: { originalUserId: TARGET },
      select: { id: true, disposeAfter: true, holds: openHolds },
    });
    const objects = await fixture.adminPrisma.retainedVaultObject.findMany({
      where: { subjectRetainedIdentityId: anchor?.id ?? 'none' },
      select: { disposeAfter: true, holds: openHolds },
    });
    return { anchor, objects };
  }

  const defaultEnd = (deletedAt: Date) => new Date(deletedAt.getTime() + 5 * DAY_MS - HOUR_MS);
  const reportEnd = (deletedAt: Date) => new Date(deletedAt.getTime() + THREE_YEARS_MS);

  /** Every row is held by the normal withdrawal period alone. */
  async function expectDefaultPeriod(deletedAt: Date) {
    const { anchor, objects } = await heldRows();
    const row = {
      disposeAfter: defaultEnd(deletedAt),
      holds: [{ holdReason: 'ACCOUNT_DELETION', holdUntil: defaultEnd(deletedAt) }],
    };
    expect(anchor).toMatchObject(row);
    expect(objects.length).toBeGreaterThan(0);
    expect(objects).toEqual(objects.map(() => row));
  }

  async function expectHeldByReport(deletedAt: Date) {
    const { anchor, objects } = await heldRows();
    expect(anchor?.disposeAfter).toEqual(reportEnd(deletedAt));
    expect(objects.length).toBeGreaterThan(0);
    expect(objects.map((object) => object.disposeAfter)).toEqual(
      objects.map(() => reportEnd(deletedAt)),
    );
  }

  describe('보존 해제', () => {
    it('탈퇴 뒤 접수된 신고가 제재 없이 끝나면 hold를 풀고 기본 기한으로 돌아간다', async () => {
      await seedPair();
      const deletedAt = await withdraw();
      const reportCaseId = await report();
      await sweep(deletedAt, 0.1);
      await expectHeldByReport(deletedAt);

      await closeReport(reportCaseId);
      const result = await sweep(deletedAt, 0.2);

      expect(result.failedTasks).toEqual([]);
      expect(result.results['safety-hold-release-request']).toEqual({ handledCount: 1 });
      await expect(waitingKinds()).resolves.toEqual([]);
      await expectDefaultPeriod(deletedAt);
      const released = await fixture.adminPrisma.retainedIdentityHold.findMany({
        where: { releasedAt: { not: null } },
        select: { releaseReason: true, retentionCase: { select: { sourceId: true } } },
      });
      expect(released).toEqual([
        { releaseReason: 'REPORT_CLOSED', retentionCase: { sourceId: reportCaseId } },
      ]);
    });

    it('열린 신고가 있는 채로 탈퇴했으면 탈퇴 hold를 기본 기한으로 바꾸고 5일 전에는 지우지 않는다', async () => {
      await seedPair();
      const reportCaseId = await report();
      const deletedAt = await withdraw();
      await sweep(deletedAt, 0.1);
      await expectHeldByReport(deletedAt);

      await closeReport(reportCaseId);
      await sweep(deletedAt, 0.2);

      await expectDefaultPeriod(deletedAt);
      await sweep(deletedAt, 4.9);
      await expectDefaultPeriod(deletedAt);
      await sweep(deletedAt, 5);
      await expect(heldRows()).resolves.toEqual({ anchor: null, objects: [] });
    });

    it('기본 기한이 지난 뒤에 끝난 신고면 같은 실행에서 지운다', async () => {
      await seedPair();
      const deletedAt = await withdraw();
      const reportCaseId = await report();
      await sweep(deletedAt, 0.1);
      await sweep(deletedAt, 30);
      await expectHeldByReport(deletedAt);

      await closeReport(reportCaseId);
      await sweep(deletedAt, 31);

      await expect(heldRows()).resolves.toEqual({ anchor: null, objects: [] });
    });

    it.each([
      {
        left: '다른 열린 신고',
        leave: async () => {
          await report('SPAM_OR_AD');
        },
      },
      {
        left: '열린 이의',
        leave: async () => {
          await fixture.adminPrisma.supportTicket.create({
            data: { requesterUserId: TARGET, category: 'APPEAL', subject: '이의', status: 'OPEN' },
          });
        },
      },
      {
        left: '탈퇴 뒤에 난 제재',
        leave: async () => {
          await sanction('WARNING');
        },
      },
    ])('$left 때문에 남길 이유가 있으면 아무것도 풀지 않고 요청만 끝낸다', async ({ leave }) => {
      await seedPair();
      const deletedAt = await withdraw();
      const reportCaseId = await report();
      await leave();
      await sweep(deletedAt, 0.1);

      await closeReport(reportCaseId);
      const result = await sweep(deletedAt, 0.2);

      expect(result.failedTasks).toEqual([]);
      await expect(waitingKinds()).resolves.toEqual([]);
      await expectHeldByReport(deletedAt);
      await expect(
        fixture.adminPrisma.retainedIdentityHold.count({ where: { releasedAt: { not: null } } }),
      ).resolves.toBe(0);
    });

    it('마지막 신고가 끝나면 앞서 끝난 신고의 hold도 함께 풀리고, 쌓인 요청은 한 번에 처리된다', async () => {
      await seedPair();
      const before = await report('SPAM_OR_AD');
      const deletedAt = await withdraw();
      const first = await report('THREAT');
      const second = await report('HATE_OR_DISCRIMINATION');
      await sweep(deletedAt, 0.1);
      await closeReport(before);
      await sweep(deletedAt, 0.2);
      await expectHeldByReport(deletedAt);

      await closeReport(first);
      await closeReport(second);
      const result = await sweep(deletedAt, 0.3);

      expect(result.results['safety-hold-release-request']).toEqual({ handledCount: 2 });
      await expectDefaultPeriod(deletedAt);
    });

    it('hold를 건 뒤에 옮긴 보관 객체도 풀고, 푼 뒤에 옮긴 보관 객체는 기본 기한을 받는다', async () => {
      await seedPair();
      const reportCaseId = await report();
      const deletedAt = await withdraw();
      const [firstJob, ...laterJobs] = await fixture.adminPrisma.archiveJob.findMany({
        where: { status: { not: 'SUCCEEDED' } },
        orderBy: { target: 'desc' },
        select: { id: true },
      });
      expect(firstJob).toBeDefined();
      expect(laterJobs.length).toBeGreaterThan(0);
      await fixture.adminPrisma.archiveJob.updateMany({
        where: { id: { in: laterJobs.map((job) => job.id) } },
        data: { nextRunAt: new Date(deletedAt.getTime() + 2 * DAY_MS) },
      });
      await sweep(deletedAt, 0.1);

      await closeReport(reportCaseId);
      await sweep(deletedAt, 0.2);
      await sweep(deletedAt, 3);

      await expectDefaultPeriod(deletedAt);
    });

    it('탈퇴 뒤 접수된 신고의 hold를 이어받은 보관 객체도 신고가 끝나면 기본 기한으로 돌아간다', async () => {
      await seedPair();
      const deletedAt = await withdraw();
      const reportCaseId = await report();
      await fixture.adminPrisma.archiveJob.updateMany({
        where: { status: { not: 'SUCCEEDED' } },
        data: { nextRunAt: new Date(deletedAt.getTime() + DAY_MS) },
      });
      await sweep(deletedAt, 0.1);
      expect((await heldRows()).objects).toEqual([]);
      await sweep(deletedAt, 2);
      await expectHeldByReport(deletedAt);

      await closeReport(reportCaseId);
      await sweep(deletedAt, 2.1);

      await expectDefaultPeriod(deletedAt);
    });

    it('운영자가 승인을 받아 건 보존은 이유가 신고여도 풀지 않는다', async () => {
      await seedPair();
      const deletedAt = await withdraw();
      const reportCaseId = await report();
      await sweep(deletedAt, 0.1);
      const anchor = await fixture.adminPrisma.retainedIdentity.findUniqueOrThrow({
        where: { originalUserId: TARGET },
        select: { id: true, subjectVaultObjects: { select: { id: true } } },
      });
      await fixture.adminPrisma.$transaction(async (tx) => {
        const { id: retentionCaseId } = await tx.retentionCase.create({
          data: {
            reason: 'REPORT_REVIEW',
            adminApprovalRequestId: 'approved-request',
            policyVersion: RETENTION_POLICY_VERSION,
          },
          select: { id: true },
        });
        for (const subject of [
          { kind: 'retained-identity' as const, id: anchor.id },
          ...anchor.subjectVaultObjects.map(({ id }) => ({
            kind: 'retained-vault-object' as const,
            id,
          })),
        ]) {
          await placeRetentionHoldTx(tx, {
            subject,
            retentionCaseId,
            holdReason: 'REPORT_REVIEW',
            holdUntil: null,
          });
        }
      });

      await closeReport(reportCaseId);
      await sweep(deletedAt, 6);

      await expect(waitingKinds()).resolves.toEqual([]);
      const held = await heldRows();
      const row = {
        disposeAfter: null,
        holds: [
          { holdReason: 'ACCOUNT_DELETION', holdUntil: defaultEnd(deletedAt) },
          { holdReason: 'REPORT_REVIEW', holdUntil: null },
        ],
      };
      expect(held.anchor).toMatchObject(row);
      expect(held.objects.length).toBeGreaterThan(0);
      expect(held.objects).toEqual(held.objects.map(() => row));
    });

    describe('신고 없이 정해진 탈퇴 보존', () => {
      /** What the backoffice leaves once it took a measure of a withdrawn member back. */
      async function askToSettle() {
        const requestedAt = await fixture.prisma.getDatabaseNow();
        await fixture.adminPrisma.safetyRetentionRequest.createMany({
          data: (['HOLD_RELEASE', 'BLOCK_SETTLE'] as const).map((kind) => ({
            kind,
            targetUserId: TARGET,
            requestedAt,
          })),
        });
      }
      const revokeSanctions = () =>
        fixture.adminPrisma.sanction.updateMany({
          data: { revokedAt: new Date(), revokeReason: '철회 이유' },
        });
      const openAppeal = () =>
        fixture.adminPrisma.supportTicket.create({
          data: { requesterUserId: TARGET, category: 'APPEAL', subject: '이의', status: 'OPEN' },
        });
      it('제재 기록으로 정해진 hold는 제재가 철회되면 기본 기한으로 돌아가고, 기한이 지났으면 지워진다', async () => {
        await seedPair();
        await sanction('WARNING');
        const deletedAt = await withdraw();
        await sweep(deletedAt, 0.1);
        await expectHeldByReport(deletedAt);

        await revokeSanctions();
        await askToSettle();
        const result = await sweep(deletedAt, 0.2);

        expect(result.failedTasks).toEqual([]);
        await expect(waitingKinds()).resolves.toEqual([]);
        await expectDefaultPeriod(deletedAt);
        await sweep(deletedAt, 5);
        await expect(heldRows()).resolves.toEqual({ anchor: null, objects: [] });
      });

      it('열린 이의로 정해진 hold는 이의가 끝나고 제재가 철회되면 기본 기한으로 돌아간다', async () => {
        await seedPair();
        await sanction('WARNING');
        const { id } = await openAppeal();
        const deletedAt = await withdraw();
        await sweep(deletedAt, 0.1);
        await expectHeldByReport(deletedAt);
        expect((await heldRows()).anchor?.holds).toMatchObject([
          { holdReason: 'DISPUTE_RESPONSE' },
        ]);

        await fixture.adminPrisma.supportTicket.update({
          where: { id },
          data: { status: 'CLOSED', closedAt: new Date() },
        });
        await revokeSanctions();
        await askToSettle();
        await sweep(deletedAt, 0.2);

        await expectDefaultPeriod(deletedAt);
      });

      it.each([
        { left: '철회되지 않은 다른 제재', leave: () => sanction('WARNING') },
        { left: '열린 이의', leave: openAppeal },
      ])('$left 하나라도 남으면 풀지 않는다', async ({ leave }) => {
        await seedPair();
        await sanction('WARNING');
        const deletedAt = await withdraw();
        await sweep(deletedAt, 0.1);
        await revokeSanctions();
        await leave();

        await askToSettle();
        await sweep(deletedAt, 0.2);

        await expect(waitingKinds()).resolves.toEqual([]);
        await expectHeldByReport(deletedAt);
      });

      it('정지가 철회되면 재가입 제한도 지운다', async () => {
        await seedPair();
        await sanction('SUSPENSION');
        const deletedAt = await withdraw();
        expect(await fixture.adminPrisma.registrationBlock.count()).toBe(1);

        await revokeSanctions();
        await askToSettle();
        await sweep(deletedAt, 0.1);

        expect(await fixture.adminPrisma.registrationBlock.count()).toBe(0);
      });
    });

    it('hold가 아직 걸리지 않은 채 신고가 제재 없이 끝나면 건 뒤에 푼다', async () => {
      await seedPair();
      const deletedAt = await withdraw();
      const reportCaseId = await report();
      await closeReport(reportCaseId);
      await expect(waitingKinds()).resolves.toEqual(['HOLD_PLACE', 'HOLD_RELEASE', 'BLOCK_SETTLE']);

      const result = await sweep(deletedAt, 0.1);

      expect(result.failedTasks).toEqual([]);
      await expect(waitingKinds()).resolves.toEqual([]);
      await expectDefaultPeriod(deletedAt);
    });

    it('hold가 아직 걸리지 않은 채 신고가 영구정지로 끝나면 hold를 걸고 풀지 않는다', async () => {
      await seedPair();
      const deletedAt = await withdraw();
      const reportCaseId = await report();
      await sanction('PERMANENT_BAN');
      await closeReport(reportCaseId, 'ACTION_TAKEN');

      await sweep(deletedAt, 0.1);

      await expect(waitingKinds()).resolves.toEqual([]);
      await expectHeldByReport(deletedAt);
    });

    it('hold 걸기가 거듭 실패하는 동안 해제 요청은 남고 보존 신원은 기한이 지나도 남는다', async () => {
      await seedPair();
      const deletedAt = await withdraw();
      const reportCaseId = await report();
      await closeReport(reportCaseId);
      await fixture.adminPrisma.$executeRawUnsafe(
        `CREATE FUNCTION fail_hold() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'injected hold failure'; END $$`,
      );
      await fixture.adminPrisma.$executeRawUnsafe(
        `CREATE TRIGGER fail_hold BEFORE INSERT ON "RetainedIdentityHold" FOR EACH ROW EXECUTE FUNCTION fail_hold()`,
      );
      try {
        for (const days of [6, 7]) {
          const result = await sweep(deletedAt, days);
          expect(result.failedTasks).toEqual(['safety-retention-request']);
          expect(result.results['safety-hold-release-request']).toEqual({ handledCount: 0 });
        }
      } finally {
        await fixture.adminPrisma.$executeRawUnsafe(
          'DROP TRIGGER fail_hold ON "RetainedIdentityHold"',
        );
        await fixture.adminPrisma.$executeRawUnsafe('DROP FUNCTION fail_hold()');
      }

      await expect(waitingKinds()).resolves.toEqual(['HOLD_PLACE', 'HOLD_RELEASE']);
      expect((await heldRows()).anchor).not.toBeNull();
      await sweep(deletedAt, 8);
      await expect(waitingKinds()).resolves.toEqual([]);
      await expect(heldRows()).resolves.toEqual({ anchor: null, objects: [] });
    });
  });

  describe('재가입 제한 다시 정하기', () => {
    function block() {
      return fixture.adminPrisma.registrationBlock.findUnique({
        where: { withdrawnUserId: TARGET },
        select: { reason: true, sanctionId: true, blockedUntil: true, emailHash: true },
      });
    }

    it('탈퇴 전 신고가 제재 없이 끝나면 제한을 지운다', async () => {
      await seedPair();
      const reportCaseId = await report();
      const deletedAt = await withdraw();
      await expect(block()).resolves.toMatchObject({ reason: 'PENDING_DECISION' });

      await closeReport(reportCaseId);
      await sweep(deletedAt, 0.1);

      await expect(block()).resolves.toBeNull();
      await expect(waitingKinds()).resolves.toEqual([]);
    });

    it('탈퇴 전 신고가 하나라도 열려 있으면 제한을 두고, 탈퇴 뒤에 온 열린 신고만 남으면 지운다', async () => {
      await seedPair();
      const first = await report('THREAT');
      const second = await report('SPAM_OR_AD');
      const deletedAt = await withdraw();
      await report('HATE_OR_DISCRIMINATION');

      await closeReport(first);
      await sweep(deletedAt, 0.1);
      await expect(block()).resolves.toMatchObject({
        reason: 'PENDING_DECISION',
        blockedUntil: reportEnd(deletedAt),
      });

      await closeReport(second);
      await sweep(deletedAt, 0.2);
      await expect(block()).resolves.toBeNull();
    });

    it('탈퇴 전 신고가 정지로 끝나면 제한의 이유와 끝을 그 제재로 바꾼다', async () => {
      await seedPair();
      const reportCaseId = await report();
      const deletedAt = await withdraw();
      const endsAt = new Date(deletedAt.getTime() + 30 * DAY_MS);
      const { id: sanctionId } = await sanction('SUSPENSION', { endsAt });

      await closeReport(reportCaseId, 'ACTION_TAKEN');
      await sweep(deletedAt, 0.1);

      await expect(block()).resolves.toMatchObject({
        reason: 'SUSPENSION',
        sanctionId,
        blockedUntil: endsAt,
      });
    });

    it('탈퇴 뒤 신고가 영구정지로 끝나면 보존 신원의 값으로 제한을 만든다', async () => {
      await seedPair();
      const deletedAt = await withdraw();
      const reportCaseId = await report();
      const { id: sanctionId } = await sanction('PERMANENT_BAN');
      await expect(block()).resolves.toBeNull();

      await closeReport(reportCaseId, 'ACTION_TAKEN');
      await sweep(deletedAt, 0.1);

      await expect(block()).resolves.toEqual({
        reason: 'PERMANENT_BAN',
        sanctionId,
        blockedUntil: reportEnd(deletedAt),
        emailHash: retainedEmailHash(readRetentionIdentityHmacKey(), TARGET_EMAIL),
      });
    });

    it('다시 정할 때 이미 끝난 정지는 제한을 만들지 않는다', async () => {
      await seedPair();
      const deletedAt = await withdraw();
      const reportCaseId = await report();
      await sanction('SUSPENSION', { endsAt: new Date(deletedAt.getTime() + DAY_MS) });

      await closeReport(reportCaseId, 'ACTION_TAKEN');
      await sweep(deletedAt, 2);

      await expect(block()).resolves.toBeNull();
      await expect(waitingKinds()).resolves.toEqual([]);
    });

    it('보존 신원이 이미 지워졌으면 제한 없이 요청만 끝낸다', async () => {
      await seedPair();
      const deletedAt = await withdraw();
      await sweep(deletedAt, 5);
      const reportCaseId = await report();
      await sanction('PERMANENT_BAN');

      await closeReport(reportCaseId, 'ACTION_TAKEN');
      const result = await sweep(deletedAt, 6);

      expect(result.failedTasks).toEqual([]);
      await expect(waitingKinds()).resolves.toEqual([]);
      await expect(block()).resolves.toBeNull();
    });

    it('시행 시각보다 먼저 탈퇴한 계정에는 제한을 새로 만들지 않는다', async () => {
      await seedPair();
      const deletedAt = await withdraw();
      await sanction('PERMANENT_BAN');
      const settle = (effectiveAt: Date) =>
        fixture.app.get(RetentionWorkerPrismaService).runSerializableTransaction((tx) =>
          settleWithdrawnMemberRegistrationBlockTx(tx, {
            userId: TARGET,
            now: deletedAt,
            effectiveAt,
          }),
        );

      await settle(new Date(deletedAt.getTime() + 1));
      await expect(block()).resolves.toBeNull();
      await settle(deletedAt);
      await expect(block()).resolves.toMatchObject({ reason: 'PERMANENT_BAN' });
    });

    it('다시 정하기를 기다리는 회원의 보존 신원은 기한이 지나도 지우지 않는다', async () => {
      await seedPair();
      const deletedAt = await withdraw();
      const now = new Date(deletedAt.getTime() + 6 * DAY_MS);
      await fixture.adminPrisma.safetyRetentionRequest.create({
        data: {
          kind: 'BLOCK_SETTLE',
          targetUserId: TARGET,
          reportCaseId: 'report',
          requestedAt: now,
        },
      });
      const anchorTask = RETENTION_CORE_DISPOSAL_TASKS.find(
        (task) => task.name === 'retained-identity-anchor',
      )!;
      const dispose = () =>
        fixture.app
          .get<RetentionSweepPort>(RETENTION_SWEEP_PORT, { strict: false })
          .runDisposalTask(anchorTask, now, Date.now() + 60_000);

      await expect(dispose()).resolves.toMatchObject({ disposedCount: 0 });
      await fixture.adminPrisma.safetyRetentionRequest.deleteMany();
      await expect(dispose()).resolves.toMatchObject({ disposedCount: 1 });
    });
  });
});
